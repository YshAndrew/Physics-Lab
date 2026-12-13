// M12 鲁棒(索引对齐/断裂两段) + 测g预设 回归断言
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
const { PRESETS, makeRope, ropeParts, checkRopeBreak, serializeScene, deserializeScene, listPulleys, G0, trackAccel } = LabCore;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ✓', m); };
const mk = () => { const e = Matter.Engine.create(); e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8; return e; };
const runP = (e, steps) => { for (let i = 0; i < steps; i++) { LabCore.applyCustomForces(Matter, e, { dragOn: false, dragK: 0.002, dragModel: 'linear' }); Matter.Engine.update(e, 1000 / 60); LabCore.enforceRopes(Matter, e); LabCore.solvePulleys(Matter, e, 1 / 60); trackAccel(Matter, e, 1 / 60); } };

// 1) 索引漂移：含 NaN body 时 serialize/deserialize 后滑轮/约束仍指向正确物体
const e1 = mk();
PRESETS.find(p => p.id === 'pulley').build(Matter, e1);
const bad = Matter.Bodies.rectangle(NaN, 0, 10, 10); Matter.Composite.add(e1.world, bad);
const data = serializeScene(e1, {});
const e2 = mk();
deserializeScene(Matter, e2, data);
const pl2 = listPulleys(e2)[0];
const byId = id => Matter.Composite.allBodies(e2.world).find(b => b.id === id);
ok(byId(pl2.a).label === 'm=2kg' && byId(pl2.b).label === 'm=1kg', 'NaN 过滤后滑轮索引仍正确');
ok(!Matter.Composite.allBodies(e2.world).some(b => !Number.isFinite(b.position.x)), 'NaN body 被丢弃');
// 2) 断裂后两段独立 ropeId
const e3 = mk();
const anchor = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
const load = Matter.Bodies.rectangle(0, 220, 30, 30); Matter.Body.setMass(load, 1);
Matter.Composite.add(e3.world, [anchor, load]);
const r3 = makeRope(Matter, e3, anchor, { x: 0, y: 0 }, { x: 0, y: 200 }, load, { segLen: 0.1, density: 0.2, stiffness: 0.95, mode: 'solid' });
ropeParts(e3, r3.ropeId).links.forEach(l => { l.plugin.rope.break = 5; });
let broke = null;
for (let i = 0; i < 400 && !broke; i++) { Matter.Engine.update(e3, 1000 / 60); LabCore.enforceRopes(Matter, e3); trackAccel(Matter, e3, 1 / 60); const b = checkRopeBreak(Matter, e3); if (b.length) broke = b[0]; }
ok(broke && broke.newRopeId, '断裂返回新 ropeId');
// 自然断裂在张力最大的顶端 joint → 整条下游链归新绳，旧绳无链节（符合物理）
const downLinks = ropeParts(e3, broke.newRopeId).links;
const upLinks = ropeParts(e3, r3.ropeId).links;
ok(downLinks.length > 0 && upLinks.length === 0, '顶端断裂：下游链整体归新绳');
ok(downLinks.every(l => l.plugin.ropeId === broke.newRopeId), '下游链节 ropeId 一致');
const downJ = ropeParts(e3, broke.newRopeId).joints;
ok(downJ.length > 0 && downJ.every(j => j.plugin.ropeId === broke.newRopeId), '下游关节归新绳');
// 3) 断裂后序列化往返保留新绳
const d3 = serializeScene(e3, {});
const e4 = mk();
deserializeScene(Matter, e4, d3);
ok(ropeParts(e4, broke.newRopeId).links.length === downLinks.length, '序列化往返保留新绳链节');
// 4) 测g预设：a=(3−1)g/4=4.905，反推 g=9.81
ok(PRESETS.length === 14 && PRESETS.some(p => p.id === 'atwood-g'), '预设14个含测g');
const e5 = mk();
PRESETS.find(p => p.id === 'atwood-g').build(Matter, e5);
const m1 = Matter.Composite.allBodies(e5.world).find(b => b.label === 'm=3kg');
runP(e5, 10); const v10 = m1.velocity.y; runP(e5, 10);
const a = (m1.velocity.y - v10) * LabCore.VEL_TO_MS / (10 / 60);
const gBack = a * (3 + 1) / (3 - 1);
ok(Math.abs(gBack - G0) < 0.3, '反推 g=9.81 (实测 ' + gBack.toFixed(2) + ')');
console.log(`m12: ${n} 项全部通过`);