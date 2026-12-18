import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LC from '../src/lab-core.js';
LC.bindMatter(Matter);
const { Engine, Composite, Bodies, Body } = Matter;
function scene(...bodies) {
  const e = Engine.create(); e.gravity.y = 0;
  Composite.add(e.world, bodies);
  return e;
}
function step(e) {
  LC.applyCustomForces(Matter, e, {});
  const prev = LC.captureMotion(Matter, e);
  Engine.update(e, 1000 / 60);
  LC.enforceRopes(Matter, e); LC.solvePulleys(Matter, e, 1 / 60);
  const count = LC.preventTunneling(Matter, e, prev);
  LC.trackAccel(Matter, e, 1 / 60);
  return count;
}
const wall = x => Bodies.rectangle(x, 0, 2, 200, { isStatic: true });
const box = x => Bodies.rectangle(x, 0, 10, 10);
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

// 反序放置的多堵薄墙：只挡在最近一堵，持续设置摇杆初速度不能顶穿。
for (const sign of [1, -1]) {
  const b = box(0), e = scene(b, wall(sign * 60), wall(sign * 20));
  for (let n = 0; n < 60; n++) {
    const v = LC.projectVelocity(Matter, e, b, { x: sign * 30 / LC.VEL_TO_MS, y: 0 });
    Body.setVelocity(b, v);
    assert.equal(step(e), 1); near(b.position.x, sign * 14); near(b.velocity.x, 0);
  }
}

// 首步恰好落在薄墙内：原生求解的残余穿深、旋转和暖启动不能让下一步漏检。
for (const b of [Bodies.circle(0, 0, 34), Bodies.rectangle(0, 0, 68, 68)]) {
  const e = scene(b, wall(51));
  for (let n = 0; n < 10; n++) {
    Body.setVelocity(b, { x: 30 / LC.VEL_TO_MS, y: 0 });
    step(e); assert.ok(Math.max(...b.vertices.map(v => v.x)) <= 50.5);
  }
}

// 大力从静止加速，切向速度保留。
{
  const b = box(0), e = scene(b, wall(20));
  b.plugin.fx = 100000; Body.setVelocity(b, { x: 0, y: 2 });
  for (let n = 0; n < 5; n++) { step(e); near(b.position.x, 14); near(b.velocity.y, 2); }
}

// 两种斜面方向：拦住球且沿斜面滑动。
for (const left of [true, false]) {
  const ramp = LC.createRampBody(Matter, 0, 0, 100, 60, left);
  const b = Bodies.circle(0, -80, 5), e = scene(b, ramp);
  Body.setVelocity(b, { x: 0, y: 160 });
  assert.equal(step(e), 1); assert.ok(b.position.y < 0);
  assert.ok(left ? b.velocity.x > 0 : b.velocity.x < 0);
}

// 地面：穿越、已在地下、速度扩展包围盒但尚未接触。
for (const [y, vy, end] of [[0, 200, 44], [90, 2, 44], [0, 30, 30]]) {
  const ground = Bodies.rectangle(0, 50, 500, 2, { label: 'ground', isStatic: true });
  const b = box(0); Body.setPosition(b, { x: 0, y }); Body.setVelocity(b, { x: 0, y: vy });
  step(scene(ground, b)); near(b.position.y, end); near(b.velocity.y, end === 30 ? 30 : 0);
}

// 相向高速对撞，不等质量，弹性碰撞守恒动量及动能。
{
  const a = box(-40), b = box(40), e = scene(a, b);
  Body.setMass(a, 2); Body.setMass(b, 1); a.restitution = 1;
  Body.setVelocity(a, { x: 60, y: 0 }); Body.setVelocity(b, { x: -90, y: 0 });
  assert.equal(step(e), 2); near(b.position.x - a.position.x, 10);
  near(a.velocity.x, -40); near(b.velocity.x, 110);
}

// 不拦截传感器、禁碰物体或从墙的端点外掠过的物体。
for (const mode of ['sensor', 'mask', 'miss']) {
  const w = wall(20), b = box(0), e = scene(w, b);
  if (mode === 'sensor') w.isSensor = true;
  if (mode === 'mask') w.collisionFilter.mask = 0;
  if (mode === 'miss') Body.setPosition(b, { x: 0, y: 106 });
  Body.setVelocity(b, { x: 80, y: 0 }); assert.equal(step(e), 0); near(b.position.x, 80);
}
console.log('CCD：持续顶墙、大力、斜面、地面兜底、动态互撞、碰撞过滤全部通过');
