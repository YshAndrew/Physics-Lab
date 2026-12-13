// M7 关系图线：关系函数库 + 物理量目录 回归断言
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
const { RELATIONS, relationCurve, QUANTITIES, sampleQuantity, G0 } = LabCore;
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

// 1) 关系库覆盖高中力学核心关系
ok(RELATIONS.length >= 16, '关系库>=16条');
const ids = RELATIONS.map(r => r.id);
['n2-aF', 'n2-am', 'ff-vt', 'ff-ht', 'ff-vh', 'spr-Fx', 'pend-TL', 'proj-Rθ', 'fric-fN', 'ramp-aθ', 'ek-v', 'cent-Fv'].forEach(id => ok(ids.includes(id), '含 ' + id));

// 2) 牛二 a=F/m：F=10,m=2 → a=5
const c1 = relationCurve('n2-aF', { m: 2 }, 20);
ok(Math.abs(c1.points.find(p => Math.abs(p.x - 10) < 1e-9).y - 5) < 1e-9, 'a=F/m=5');
// 3) a–m 反比：m 加倍 a 减半
const c2 = relationCurve('n2-am', { F: 10 }, 200);
const a2 = c2.points.find(p => Math.abs(p.x - 2) < 0.06).y, a4 = c2.points.find(p => Math.abs(p.x - 4) < 0.06).y;
ok(Math.abs(a2 / a4 - 2) < 0.05, 'a–m 反比');
// 4) 自由落体 v=g t：t=2 → 19.62
const c3 = relationCurve('ff-vt', {}, 50);
ok(Math.abs(c3.points[c3.points.length - 1].y - G0 * 5) < 1e-9, 'v=g t');
// 5) 胡克 F=kx 线性 & 单摆 T=2π√(L/g)
const c4 = relationCurve('spr-Fx', { k: 50 }, 10);
ok(Math.abs(c4.points[10].y - 25) < 1e-9, 'F=kx=25');
const c5 = relationCurve('pend-TL', {}, 100);
ok(Math.abs(c5.points.find(p => Math.abs(p.x - 1) < 0.02).y - 2 * Math.PI * Math.sqrt(1 / G0)) < 0.02, 'T–L');
// 6) 斜面 a–θ：θ=30,μ=0 → g/2；μ 大到 tanθ<μ 时 a=0（静止不滑）
const c6 = relationCurve('ramp-aθ', { mu: 0 }, 90);
ok(Math.abs(c6.points.find(p => Math.abs(p.x - 30) < 1).y - G0 / 2) < 0.1, '斜面30°无摩擦 a=g/2');
const c7 = relationCurve('ramp-aθ', { mu: 1 }, 90);
ok(c7.points.find(p => Math.abs(p.x - 30) < 1).y === 0, 'tanθ<μ 时 a=0');
// 7) 斜抛射程 45° 最大
const c8 = relationCurve('proj-Rθ', { v0: 10 }, 90);
const maxP = c8.points.reduce((a, b) => (b.y > a.y ? b : a));
ok(Math.abs(maxP.x - 45) <= 1, '射程45°最大');
// 8) 物理量目录：headless 自由落体采样 v / Ek / h 自洽
const engine = Matter.Engine.create();
engine.gravity.y = 1;
const ball = Matter.Bodies.circle(0, 0, 10, { frictionAir: 0 });
Matter.Composite.add(engine.world, ball);
const ctx0 = { t: 0, x0: 0, y0: 0, groundY: 1000, forces: [] };
for (let i = 0; i < 60; i++) { Matter.Engine.update(engine, 1000 / 60); LabCore.enforceRopes(Matter, engine); LabCore.trackAccel(Matter, engine, 1 / 60); }
const ctx = { ...ctx0, t: 1 };
const v = sampleQuantity('v', ball, ctx), ek = sampleQuantity('Ek', ball, ctx), h = sampleQuantity('h', ball, ctx);
ok(v > 9 && v < 10.5, '1s 自由落体 v≈9.8');
ok(Math.abs(ek - 0.5 * ball.mass * v * v) < 1e-9, 'Ek=½mv²');
ok(h > 4 && h < 5.5, '1s 下落约4.9m');
ok(QUANTITIES.every(q => typeof q.get === 'function' && q.unit != null), '目录完整');
// 9) 未知关系返回 null（MCP 优雅报错依赖）
ok(relationCurve('nope', {}) === null, '未知关系 null');

console.log(`m7: ${n} 项全部通过`);