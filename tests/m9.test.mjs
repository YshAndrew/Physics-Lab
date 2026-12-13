// M9 绳张力可视化 + 滑轮组(阿特伍德)预设 回归断言
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
const { makeRope, ropeTensions, ropeInfo, PRESETS, G0, trackAccel } = LabCore;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const mk = () => { const e = Matter.Engine.create(); e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8; return e; };
const run = (e, steps) => { for (let i = 0; i < steps; i++) { Matter.Engine.update(e, 1000 / 60); LabCore.enforceRopes(Matter, e); LabCore.solvePulleys(Matter, e, 1 / 60); trackAccel(Matter, e, 1 / 60); } };
const runP = (e, steps) => { for (let i = 0; i < steps; i++) { LabCore.applyCustomForces(Matter, e, { dragOn: false, dragK: 0.002, dragModel: 'linear' }); Matter.Engine.update(e, 1000 / 60); LabCore.enforceRopes(Matter, e); LabCore.solvePulleys(Matter, e, 1 / 60); trackAccel(Matter, e, 1 / 60); } };

// 1) 静挂绳：顶端张力 ≈ 下游总重（链节+末端物体）
const e1 = mk();
const a1 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
const mB = Matter.Bodies.rectangle(0, 220, 30, 30); Matter.Body.setMass(mB, 1);
Matter.Composite.add(e1.world, [a1, mB]);
const r1 = makeRope(Matter, e1, a1, { x: 0, y: 0 }, { x: 0, y: 200 }, mB, { segLen: 0.1, density: 0.2, stiffness: 0.95 });
run(e1, 400); // 沉降至准静态（张力估算静/准静态精确）
const t1 = ropeTensions(e1, r1.ropeId);
const weight = (r1.links.length * 0.2 * 0.1 + 1) * G0;
ok(Math.abs(t1.endA - weight) / weight < 0.08, '顶端张力≈下游总重');
ok(t1.tensions[0].T >= t1.tensions[t1.tensions.length - 1].T, '张力自顶向下递减');
// 2) 轻绳：张力近似处处相等
const e2 = mk();
const a2 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
const mB2 = Matter.Bodies.rectangle(0, 220, 30, 30); Matter.Body.setMass(mB2, 1);
Matter.Composite.add(e2.world, [a2, mB2]);
const r2 = makeRope(Matter, e2, a2, { x: 0, y: 0 }, { x: 0, y: 200 }, mB2, { segLen: 0.1, density: 0.01, stiffness: 0.95 });
run(e2, 400);
const t2 = ropeTensions(e2, r2.ropeId);
ok(Math.abs(t2.endA - t2.endB) / t2.endB < 0.1, '轻绳张力处处近似相等');
// 3) 理想滑轮预设：a = (m1−m2)g/(m1+m2) = 3.27，两侧反向等值，绳长守恒
const e3 = mk();
PRESETS.find(p => p.id === 'pulley').build(Matter, e3);
const m1 = Matter.Composite.allBodies(e3.world).find(b => b.label === 'm=2kg');
const m2 = Matter.Composite.allBodies(e3.world).find(b => b.label === 'm=1kg');
const sum0 = m1.position.y + m2.position.y;
runP(e3, 20); // 轻侧接触滑轮前的自由行程窗口
const a1y = m1.plugin._accel.y, a2y = m2.plugin._accel.y;
const ideal = (2 - 1) * G0 / (2 + 1);
ok(Math.abs(a1y - ideal) < 0.15, '阿特伍德 a=3.27 (实测 ' + a1y.toFixed(2) + ')');
ok(Math.abs(a2y + ideal) < 0.15, '轻侧反向等值');
ok(Math.abs(m1.position.y + m2.position.y - sum0) < 0.5, '绳长守恒 yA+yB=常值');
// 4) 两侧张力相等 = 2 m1 m2 g/(m1+m2) = 13.08N
const pl = LabCore.listPulleys(e3)[0];
const idealT = 2 * 2 * 1 * G0 / (2 + 1);
ok(Math.abs(pl.T - idealT) < 0.4, '张力=13.08N (实测 ' + pl.T.toFixed(2) + ')');
// 5) 未知绳返回 null；预设含 pulley 共 9 个
ok(ropeTensions(e3, 'nope') === null, '未知绳 null');
ok(PRESETS.length === 14 && PRESETS.some(p => p.id === 'pulley'), '预设14个含滑轮');
console.log(`m9: ${n} 项全部通过`);