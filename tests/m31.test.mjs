// M31 绳理想化默认 + 自然长/拉伸长分离 + 约束拖拽/初速投影
import assert from 'node:assert';
import Matter from '../src/vendor/matter.min.js';
import LC from '../src/lab-core.js';
LC.bindMatter(Matter);
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const mk = () => Matter.Engine.create();
const L = 2 * LC.PX_PER_M; // 2m 自然长对应像素
const run = (e, steps) => {
  for (let i = 0; i < steps; i++) {
    Matter.Composite.allBodies(e.world).forEach(b => { if (!b.isStatic) b.frictionAir = 0; });
    Matter.Engine.update(e, 1000 / 60);
    LC.enforceRopes(Matter, e);
  }
};
// 1) 默认=理想轻质不可拉伸细绳
const e1 = mk();
const a1 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
const b1 = Matter.Bodies.rectangle(0, L + 60, 30, 30); Matter.Body.setMass(b1, 2);
Matter.Composite.add(e1.world, [a1, b1]);
const r1 = LC.makeRope(Matter, e1, a1, { x: 0, y: 0 }, { x: 0, y: L }, b1, {});
ok(r1.meta.stiffness === 1 && r1.meta.density === 0.02, '默认理想轻质(stiffness1/density0.02)');
ok(r1.links.every(l => l.plugin.showForces === false), '链节默认不显示受力箭头(防刷屏)');
run(e1, 300);
const i1 = LC.ropeInfo(e1, r1.ropeId);
ok(Math.abs(i1.length - i1.restLength) / i1.restLength < 0.005, '理想绳伸长<0.5%');
ok(Math.abs(b1.position.y - (L + 60)) < 1.5, '悬挂质心=自然长+锚点偏移');
// 2) 材质：棉绳/钢丝不可拉伸，橡皮绳明显弹性
for (const [pid, maxStretch] of [['cotton', 0.01], ['steel', 0.01], ['rubber', 0.2]]) {
  const e = mk();
  const a = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
  const b = Matter.Bodies.rectangle(0, L + 60, 30, 30); Matter.Body.setMass(b, 2);
  Matter.Composite.add(e.world, [a, b]);
  const preset = LC.ROPE_PRESETS.find(p => p.id === pid);
  const r = LC.makeRope(Matter, e, a, { x: 0, y: 0 }, { x: 0, y: L }, b, preset.patch);
  run(e, 300);
  const inf = LC.ropeInfo(e, r.ropeId);
  const st = (inf.length - inf.restLength) / inf.restLength;
  if (pid === 'rubber') ok(st > 0.05, '橡皮绳明显伸长(' + (st * 100).toFixed(0) + '%)');
  else ok(st < maxStretch, pid + ' 不可拉伸(' + (st * 100).toFixed(2) + '%)');
  ok(Math.abs(inf.restLength - 2) < 1e-6, pid + ' 自然长恒定=2m');
}
// 3) 橡皮绳拉伸时 restLength 不变、length 单独反映实测
const e3 = mk();
const a3 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
const b3 = Matter.Bodies.rectangle(0, L + 60, 30, 30); Matter.Body.setMass(b3, 3);
Matter.Composite.add(e3.world, [a3, b3]);
const r3 = LC.makeRope(Matter, e3, a3, { x: 0, y: 0 }, { x: 0, y: L }, b3, { stiffness: 0.5, density: 0.1 });
run(e3, 240);
const i3 = LC.ropeInfo(e3, r3.ropeId);
ok(i3.restLength === 2 && i3.length > 2.05, '拉伸长与自然长分离读数');
// 4) projectDrag：刚性杆圆周投影 / 张紧绳自然长截断 / 弹簧自由
const e4 = mk();
const piv = Matter.Bodies.circle(0, 0, 6, { isStatic: true });
const bob = Matter.Bodies.circle(0, 150, 12); Matter.Body.setMass(bob, 1);
Matter.Composite.add(e4.world, [piv, bob]);
const rod = Matter.Constraint.create({ bodyA: piv, bodyB: bob, length: 150, stiffness: 1, label: 'rod' });
Matter.Composite.add(e4.world, rod);
const pd = LC.projectDrag(Matter, e4, bob, { x: 300, y: 400 });
ok(Math.abs(Math.hypot(pd.x, pd.y) - 150) < 0.5, '杆上拖拽投影到圆周');
const e5 = mk();
const a5 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
const b5 = Matter.Bodies.circle(0, L, 12); Matter.Body.setMass(b5, 1);
Matter.Composite.add(e5.world, [a5, b5]);
const r5 = LC.makeRope(Matter, e5, a5, { x: 0, y: 0 }, { x: 0, y: L }, b5, {});
const pd5 = LC.projectDrag(Matter, e5, b5, { x: 0, y: 600 });
ok(Math.abs(pd5.y - L) < 1, '张紧绳拖拽截断到自然长');
const pd5b = LC.projectDrag(Matter, e5, b5, { x: 0, y: 100 });
ok(Math.abs(pd5b.y - 100) < 1, '绳松弛方向拖拽自由');
// 5) projectVelocity：杆去径向(双向)、绳只去向外
const pv = LC.projectVelocity(Matter, e4, bob, { x: 3, y: 4 });
ok(Math.abs(pv.x * 0 + pv.y) < 1e-6 || Math.abs((pv.x * 0 + pv.y * 1)) < 1e-6, '杆径向速度清零');
ok(Math.abs(pv.x - 3) < 1e-6, '杆切向速度保留');
const pv5 = LC.projectVelocity(Matter, e5, b5, { x: 0, y: 5 });
ok(Math.abs(pv5.y) < 1e-6, '绳向外初速清零');
const pv5b = LC.projectVelocity(Matter, e5, b5, { x: 0, y: -5 });
ok(Math.abs(pv5b.y + 5) < 1e-6, '绳向内初速保留');
Matter.Body.setPosition(b5, { x: 0, y: L * 0.5 }); // 松弛态
const pv5c = LC.projectVelocity(Matter, e5, b5, { x: 0, y: 5 });
ok(Math.abs(pv5c.y - 5) < 1e-6, '松弛绳向外初速保留');
// 6) 理想滑轮阿特伍德：a=(m1-m2)g/(m1+m2)=3.27（预设含切向锚点+搭绳）
const e6 = mk();
LC.PRESETS.find(p => p.id === 'pulley').build(Matter, e6);
const m1 = Matter.Composite.allBodies(e6.world).find(b => b.label === 'm=2kg');
const m2 = Matter.Composite.allBodies(e6.world).find(b => b.label === 'm=1kg');
let v20 = null, v40 = null;
for (let i = 0; i < 16; i++) { // 轻侧碰轮前自由行程窗口
  Matter.Composite.allBodies(e6.world).forEach(b => { if (!b.isStatic) b.frictionAir = 0; });
  Matter.Engine.update(e6, 1000 / 60); LC.enforceRopes(Matter, e6); LC.solvePulleys(Matter, e6, 1 / 60);
  if (i === 4) v20 = m1.velocity.y;
  if (i === 14) v40 = m1.velocity.y;
}
const a6 = (v40 - v20) / (10 / 60) * LC.VEL_TO_MS;
ok(Math.abs(a6 - 3.27) < 0.3, '阿特伍德 a≈3.27 (实得' + a6.toFixed(2) + ')');
ok(Math.abs(m1.velocity.y + m2.velocity.y) < 0.05, '两侧反向等速(绳长守恒)');
console.log('m31: ' + n + ' assertions ✓');
