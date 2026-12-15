// M44 理想绳动态回归（D 交付，U 合并入库）：松弛时可动/可变形，张紧时仍不可伸长
import assert from 'node:assert/strict';
import Matter from '../src/vendor/matter.min.js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const step = e => {
  LabCore.applyCustomForces(Matter, e, { dragOn: false });
  Matter.Engine.update(e, 1000 / 60);
  LabCore.enforceRopes(Matter, e, 4);
  LabCore.solvePulleys(Matter, e, 1 / 60);
  LabCore.trackAccel(Matter, e, 1 / 60);
};
function slackScene(scale = 1.4) {
  const e = Matter.Engine.create(); e.gravity.y = 1;
  const left = Matter.Bodies.rectangle(-100, 0, 20, 20, { isStatic: true, label: 'anchor-left' });
  const right = Matter.Bodies.rectangle(100, 0, 20, 20, { isStatic: true, label: 'anchor-right' });
  Matter.Composite.add(e.world, [left, right]);
  const rope = LabCore.makeRope(Matter, e, left, { x: -100, y: 0 }, { x: 100, y: 0 }, right, { stiffness: 1, density: 0.02 });
  const joints = LabCore.ropeParts(e, rope.ropeId).joints;
  joints.forEach(j => { j.length *= scale; });
  return { e, rope, links: LabCore.ropeParts(e, rope.ropeId).links, joints };
}

const s = slackScene();
const mid0 = { ...s.links[Math.floor(s.links.length / 2)].position };
for (let i = 0; i < 45; i++) step(s.e);
const mid1 = s.links[Math.floor(s.links.length / 2)].position;
ok(mid1.y > mid0.y + 10, `松弛绳在重力下必须下移（实际 Δy=${(mid1.y - mid0.y).toFixed(3)}）`);
ok(Math.hypot(s.links[Math.floor(s.links.length / 2)].velocity.x, s.links[Math.floor(s.links.length / 2)].velocity.y) > 0.02, '松弛链节必须保留真实速度，不能每帧清零');
ok(Math.abs(mid1.x) < 5, `对称场景不应被求解器挤出横向漂移（mid.x=${mid1.x.toFixed(3)}）`);
ok(s.links.every(b => Number.isFinite(b.position.x) && Number.isFinite(b.position.y) && Number.isFinite(b.velocity.x)), '动态松弛无 NaN');
const over = s.joints.map(j => {
  const a = LabCore.anchorWorld(j.bodyA, j.pointA), b = LabCore.anchorWorld(j.bodyB, j.pointB);
  return Math.hypot(b.x - a.x, b.y - a.y) / j.length;
});
ok(Math.max(...over) < 1.03, `松弛运动仍满足逐段不可伸长（最大比=${Math.max(...over).toFixed(3)}）`);

// live 拖拽中间链节：被抓件可临时静态，但其他松弛链节不得被压缩放样清零。
const d = slackScene();
for (let i = 0; i < 8; i++) step(d.e);
const grabbed = d.links[Math.floor(d.links.length / 2)];
Matter.Body.setStatic(grabbed, true);
Matter.Body.setPosition(grabbed, { x: grabbed.position.x + 3, y: grabbed.position.y - 2 });
const other = d.links[2], otherV0 = { ...other.velocity };
LabCore.enforceRopes(Matter, d.e, 2, { compressSlack: false });
ok(Math.hypot(other.velocity.x, other.velocity.y) > 0.02 && Math.hypot(other.velocity.x - otherV0.x, other.velocity.y - otherV0.y) < 0.05,
  `live 拖拽不得冻结其他松弛链节（v=${other.velocity.x.toFixed(3)},${other.velocity.y.toFixed(3)}）`);

// 张紧悬挂端点：总跨距不得超过自然长，且持续运动不是静态摆造型。
const e = Matter.Engine.create(); e.gravity.y = 1;
const anchor = Matter.Bodies.rectangle(0, -150, 20, 20, { isStatic: true, label: 'anchor' });
const ball = Matter.Bodies.circle(120, 100, 20, { label: 'ball' });
Matter.Composite.add(e.world, [anchor, ball]);
const made = LabCore.makeRope(Matter, e, anchor, { x: 0, y: -150 }, { x: 120, y: 100 }, ball, { stiffness: 1 });
const rest = LabCore.ropeParts(e, made.ropeId).joints.reduce((sum, j) => sum + j.length, 0);
for (let i = 0; i < 120; i++) step(e);
const span = Math.hypot(ball.position.x, ball.position.y + 150);
ok(span <= rest + 2, `张紧端点跨距≤自然长（${span.toFixed(2)}≤${(rest + 2).toFixed(2)}）`);
ok(Number.isFinite(ball.position.x) && ball.position.y < 400, '张紧端点运动稳定且未异常飞走');

console.log(`m44: ${n} 项全部通过`);
