// M11 连接体经典 + 绳材质预设 + 断裂模型 回归断言
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
const { PRESETS, ROPE_PRESETS, registerRopePreset, makeRope, ropeParts, ropeTensions, checkRopeBreak, serializeScene, deserializeScene, G0, trackAccel } = LabCore;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ✓', m); };
const mk = () => { const e = Matter.Engine.create(); e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8; return e; };
const runP = (e, steps) => { for (let i = 0; i < steps; i++) { LabCore.applyCustomForces(Matter, e, { dragOn: false, dragK: 0.002, dragModel: 'linear' }); Matter.Engine.update(e, 1000 / 60); LabCore.enforceRopes(Matter, e); LabCore.solvePulleys(Matter, e, 1 / 60); trackAccel(Matter, e, 1 / 60); } };

// 1) 斜面+滑轮连接体：a=(m2−m1 sinθ)g/(m1+m2)=4.905，T=m2(g−a)=9.81
ok(PRESETS.length === 14 && PRESETS.some(p => p.id === 'ramp-pulley'), '预设14个含斜面滑轮');
const e1 = mk();
PRESETS.find(p => p.id === 'ramp-pulley').build(Matter, e1);
const m2 = Matter.Composite.allBodies(e1.world).find(b => b.label === 'm=2kg');
const blk = Matter.Composite.allBodies(e1.world).find(b => b.label === 'm=1kg');
const x0 = blk.position.x;
runP(e1, 25); // 接触瞬态
const v25 = m2.velocity.y;
runP(e1, 15); // 落地前窗口
const idealA = (2 - 1 * Math.sin(Math.PI / 6)) * G0 / 3;
const measA = (m2.velocity.y - v25) * LabCore.VEL_TO_MS / (15 / 60);
ok(Math.abs(measA - idealA) < 0.3, '悬挂块 a=4.905 (实测 ' + measA.toFixed(2) + ')');
ok(blk.position.x < x0, '斜面块沿斜面上滑');
const T1 = LabCore.listPulleys(e1)[0].T;
ok(Math.abs(T1 - 2 * (G0 - idealA)) < 0.4, '张力 T=9.81N (实测 ' + T1.toFixed(2) + ')');
// 2) 绳材质预设：3 个内置 + 注册/卸载/重复抛错
ok(ROPE_PRESETS.length === 3, '内置棉绳/橡皮绳/钢丝');
const un = registerRopePreset({ id: 'silk', name: '丝绳', patch: { stiffness: 0.8, density: 0.1 } });
ok(ROPE_PRESETS.length === 4, '注册后+1');
un();
ok(ROPE_PRESETS.length === 3, '卸载恢复');
let threw = false;
try { registerRopePreset({ id: 'cotton', name: 'dup', patch: {} }); } catch (e) { threw = true; }
ok(threw, '重复 id 抛错');
// 3) 断裂模型：阈值 5N < 静挂张力 → 断最弱 joint，阈值清零防连断
const e3 = mk();
const anchor = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
const load = Matter.Bodies.rectangle(0, 220, 30, 30); Matter.Body.setMass(load, 1);
Matter.Composite.add(e3.world, [anchor, load]);
const r3 = makeRope(Matter, e3, anchor, { x: 0, y: 0 }, { x: 0, y: 200 }, load, { segLen: 0.1, density: 0.2, stiffness: 0.95 });
const jBefore = ropeParts(e3, r3.ropeId).joints.length;
ropeParts(e3, r3.ropeId).links.forEach(l => { l.plugin.rope.break = 5; });
let broke = null;
for (let i = 0; i < 400 && !broke; i++) {
  Matter.Engine.update(e3, 1000 / 60); LabCore.enforceRopes(Matter, e3); trackAccel(Matter, e3, 1 / 60);
  const b = checkRopeBreak(Matter, e3);
  if (b.length) broke = b[0];
}
ok(broke && broke.T > 5, '超阈值断裂 (T=' + (broke ? broke.T.toFixed(1) : '-') + ')');
const totalJ = ropeParts(e3, r3.ropeId).joints.length + (broke.newRopeId ? ropeParts(e3, broke.newRopeId).joints.length : 0);
ok(totalJ === jBefore - 1, '断一个 joint（两段合计）');
const allLinks = Matter.Composite.allBodies(e3.world).filter(b => b.plugin && b.plugin.ropeId);
ok(allLinks.every(l => !l.plugin.rope.break), '断后阈值清零');
// 4) 断裂阈值进序列化往返
const e4 = mk();
const a4 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
Matter.Composite.add(e4.world, a4);
const r4 = makeRope(Matter, e4, a4, { x: 0, y: 0 }, { x: 0, y: 100 }, null, {});
ropeParts(e4, r4.ropeId).links.forEach(l => { l.plugin.rope.break = 42; });
const data = serializeScene(e4, {});
const e5 = mk();
deserializeScene(Matter, e5, data);
const meta5 = ropeParts(e5, r4.ropeId).links[0].plugin.rope;
ok(meta5 && meta5.break === 42, '断裂阈值序列化往返保留');
console.log(`m11: ${n} 项全部通过`);