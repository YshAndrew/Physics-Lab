// M13 剪断两段 + 摩擦连接体 + 张力自由侧读数 回归断言
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
const { PRESETS, makeRope, ropeParts, cutRope, serializeScene, deserializeScene, G0, trackAccel } = LabCore;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ✓', m); };
const mk = () => { const e = Matter.Engine.create(); e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8; return e; };
const runP = (e, steps) => { for (let i = 0; i < steps; i++) { LabCore.applyCustomForces(Matter, e, { dragOn: false, dragK: 0.002, dragModel: 'linear' }); Matter.Engine.update(e, 1000 / 60); LabCore.enforceRopes(Matter, e); LabCore.solvePulleys(Matter, e, 1 / 60); trackAccel(Matter, e, 1 / 60); } };

// 1) 中段剪断 → 两段各自有链节
const e1 = mk();
const anchor = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
const load = Matter.Bodies.rectangle(0, 220, 30, 30); Matter.Body.setMass(load, 1);
Matter.Composite.add(e1.world, [anchor, load]);
const r1 = makeRope(Matter, e1, anchor, { x: 0, y: 0 }, { x: 0, y: 200 }, load, { segLen: 0.1, density: 0.2, stiffness: 0.95 });
const jBefore = ropeParts(e1, r1.ropeId).joints.length;
const cut = cutRope(Matter, e1, r1.ropeId, Math.floor(jBefore / 2));
ok(cut && cut.newRopeId, '剪断返回新 ropeId');
const up = ropeParts(e1, r1.ropeId), down = ropeParts(e1, cut.newRopeId);
ok(up.links.length > 0 && down.links.length > 0, '中段剪断：两段各有链节');
ok(up.joints.length + down.joints.length === jBefore - 1, '合计少一个 joint');
const d1 = serializeScene(e1, {});
const e2 = mk();
deserializeScene(Matter, e2, d1);
ok(ropeParts(e2, r1.ropeId).links.length === up.links.length && ropeParts(e2, cut.newRopeId).links.length === down.links.length, '两段序列化往返保留');
// 2) 斜面滑轮平衡条件：m₂g=m₁g sinθ → a≈0，T=m₂g=9.81（自由侧读数）
ok(PRESETS.length === 14 && PRESETS.some(p => p.id === 'ramp-pulley-eq'), '预设14个含平衡连接体');
const e3 = mk();
PRESETS.find(p => p.id === 'ramp-pulley-eq').build(Matter, e3);
const m2 = Matter.Composite.allBodies(e3.world).find(b => b.label === 'm=1kg');
const blk = Matter.Composite.allBodies(e3.world).find(b => b.label === 'm=2kg');
const x0 = blk.position.x;
runP(e3, 60);
ok(Math.abs(m2.plugin._accel.y) < 0.1, '平衡 a≈0 (实测 ' + m2.plugin._accel.y.toFixed(2) + ')');
ok(Math.hypot(blk.velocity.x, blk.velocity.y) < 0.1 && Math.abs(m2.velocity.y) < 0.1, '平衡：a=0 近静止（无摩擦中性平衡）');
const T3 = LabCore.listPulleys(e3)[0].T;
ok(Math.abs(T3 - 1 * G0) < 0.4, 'T=m₂g=9.81N (实测 ' + T3.toFixed(2) + ')');
console.log(`m13: ${n} 项全部通过`);