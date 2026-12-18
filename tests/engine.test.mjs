// 抽离出的独立物理引擎（src/physics-engine）测试：固定步进、世界封装、平台/跑酷常用能力
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import PE, {
  createWorld, stepSimulation, isGrounded, raycast, getContacts,
  PX_PER_M, VEL_TO_MS, FIXED_DT,
} from '../src/physics-engine/physics-engine.mjs';
import LabCore from '../src/lab-core.js';

const require = createRequire(import.meta.url);
const PE_CJS = require('../src/physics-engine/physics-engine.js');
const Matter = require('matter-js');

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('  ✓ ' + name);
}
const near = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= (eps == null ? 1e-6 : eps), (msg || '') + ` ${a} vs ${b}`);

console.log('独立物理引擎（physics-engine）测试');

test('CJS / ESM 同一实现，LabCore 透传引擎核心', () => {
  assert.equal(PE_CJS, PE);
  assert.equal(LabCore.engine, PE);
  assert.equal(typeof PE.createWorld, 'function');
  assert.equal(typeof PE.stepSimulation, 'function');
});

test('createWorld：默认重力映射 9.81 m/s² ↔ Matter gravity.y=1，支持 px/s²', () => {
  const w = createWorld();
  near(w.getGravity(), 9.81, 1e-9);
  near(w.engine.gravity.y, 1, 1e-9);
  const w2 = createWorld({ gravityPx: 1500 });
  near(w2.engine.gravity.y, 1.5, 1e-9);
  w2.setGravity(4.905);
  near(w2.engine.gravity.y, 0.5, 1e-9);
});

test('固定步进：advance 累加器 / time / steps / alpha / timeScale', () => {
  const w = createWorld({ gravity: 0 });
  const b = w.addBox(0, 0, 20, 20, { frictionAir: 0.01 });
  w.setVelocityPx(b, 600, 0); // 600 px/s = 10 px/step
  assert.equal(w.advance(FIXED_DT / 2), 0, '不足一步不推进');
  assert.equal(w.advance(FIXED_DT / 2), 1, '累计满一步推进 1 次');
  near(b.position.x, 10, 1e-6, '10 px/step');
  near(w.time, 1 / 60, 1e-9);
  assert.equal(w.steps, 1);
  near(w.alpha, 0, 1e-9);
  w.setTimeScale(2);
  assert.equal(w.advance(FIXED_DT / 2), 1, '2 倍速半帧走一步');
  w.clear();
  assert.equal(w.time, 0); assert.equal(w.steps, 0); assert.equal(w.bodies().length, 0);
});

test('平台落地：重力下落 + 地面碰撞 + isGrounded / contacts', () => {
  const w = createWorld({ gravity: 9.81 });
  const ground = w.addGround(0, 400, 2000, 40);
  const box = w.addBox(0, 200, 40, 40, { restitution: 0 });
  assert.equal(isGrounded(w.engine, box), false);
  for (let i = 0; i < 120; i++) w.step();
  near(box.position.y, 360, 0.5, '落在地面顶面 (-20px 半高)');
  assert.equal(w.isGrounded(box), true, 'isGrounded');
  const cs = w.contacts(box);
  assert.ok(cs.length >= 1 && cs[0].body === ground && cs[0].ny < -0.5, '地面接触法线向上');
  assert.equal(w.isGrounded(box, { filter: b => b !== ground }), false);
});

test('静态体摩擦回写：addBox / addRamp / addGround 不被 setStatic 强写为 1', () => {
  const w = createWorld({ gravity: 0 });
  const plat = w.addBox(0, 0, 100, 20, { isStatic: true, friction: 0.2, frictionStatic: 0.7 });
  assert.equal(plat.friction, 0.2);
  assert.equal(plat.frictionStatic, 0.7);
  const ramp = w.addRamp(0, 0, 120, 60, true, { friction: 0.4 });
  assert.equal(ramp.friction, 0.4);
  assert.equal(ramp.frictionStatic, 0.5);
  const ground = w.addGround(0, 300);
  assert.equal(ground.friction, 0.5);
  const dyn = w.addBox(0, -100, 20, 20);
  assert.equal(dyn.friction, 0.1);
});

test('速度/位置/恒力辅助：px/s 与 m/s 换算、恒力 F=ma', () => {
  const w = createWorld({ gravity: 0 });
  const b = w.addBox(0, 0, 20, 20);
  w.setVelocityPx(b, 120, -60);
  near(w.getVelocityPx(b).x, 120, 1e-6);
  near(w.getVelocityPx(b).y, -60, 1e-6);
  near(w.getVelocityMs(b).x, 120 / 60 * VEL_TO_MS, 1e-6);
  w.setVelocityPx(b, 0, 0);
  w.setVelocityMs(b, 3, 0);
  near(w.getVelocityPx(b).x, 3 / VEL_TO_MS * 60, 1e-5);
  w.setVelocity(b, 0, 0);
  w.setForce(b, 9.81, 0); // 1 kg? 默认密度质量未知，用质量算 a
  const a = 9.81 / b.mass;
  for (let i = 0; i < 60; i++) w.step();
  near(w.getVelocityMs(b).x, a * 1, 0.1, '恒力加速');
  w.setPosition(b, 50, 60);
  w.setAngle(b, 0.3);
  near(b.position.x, 50, 1e-6); near(b.angle, 0.3, 1e-9);
});

test('空气阻力开关（perMass）与无摩擦开关', () => {
  const w = createWorld({ gravity: 0 });
  const b = w.addBox(0, 0, 20, 20);
  w.setVelocityPx(b, 600, 0);
  w.setAirDrag(true, 2, 'linear', true);
  for (let i = 0; i < 60; i++) w.step();
  assert.ok(w.getVelocityPx(b).x < 150, '线性阻力衰减 ' + w.getVelocityPx(b).x);
  assert.ok(w.getVelocityPx(b).x > 0, '速度方向不变');

  const w2 = createWorld({ gravity: 0 });
  const g2 = w2.addGround(0, 300);
  const box = w2.addBox(0, 200, 20, 20, { friction: 0.5 });
  w2.setFrictionless(true);
  assert.equal(g2.friction, 0); assert.equal(box.friction, 0);
  const later = w2.addBox(100, 100, 20, 20, { friction: 0.4 });
  assert.equal(later.friction, 0, '开启期间新增物体也光滑');
  w2.setFrictionless(false);
  assert.equal(g2.friction, 0.5);
  assert.equal(box.friction, 0.5);
  assert.equal(later.friction, 0.4);
});

test('碰撞事件：collisionStart 转发给 world.on，返回取消订阅', () => {
  const w = createWorld({ gravity: 9.81 });
  const ground = w.addGround(0, 400, 2000, 40);
  const box = w.addBox(0, 300, 40, 40, { restitution: 0 });
  let starts = 0, pairOk = false;
  const off = w.on('collisionStart', ev => {
    starts++;
    if (ev.pairs.some(p => (p.bodyA === box && p.bodyB === ground) || (p.bodyB === box && p.bodyA === ground))) pairOk = true;
  });
  for (let i = 0; i < 120; i++) w.step();
  assert.equal(pairOk, true);
  assert.ok(starts >= 1);
  const n = starts;
  off();
  for (let i = 0; i < 10; i++) w.step();
  assert.equal(starts, n, '取消订阅生效');
  assert.throws(() => w.on('nope', () => {}));
});

test('CCD 防穿透：高速方块撞薄墙不穿过，低/高速都能被挡住', () => {
  const w = createWorld({ gravity: 0 });
  const wall = w.addBox(60, 0, 2, 200, { isStatic: true });
  const box = w.addBox(0, 0, 10, 10);
  w.setVelocityPx(box, 6000, 0); // 100 px/step，远超墙厚
  w.step();
  assert.ok(Math.max(...box.vertices.map(v => v.x)) <= 60.5, '不穿过薄墙 x=' + box.position.x);
  assert.ok(box.position.x < 60 && box.position.x > 0);
  assert.equal(w.antiTunneling, true);
  const res = stepSimulation(Matter, w.engine, { antiTunneling: false });
  assert.equal(res.ccdCount, 0);
});

test('世界边界反弹：setBounds 钳制 + 反弹系数', () => {
  const w = createWorld({ gravity: 0, bounds: { x0: -100, y0: -100, x1: 100, y1: 100, restitution: 0.5 } });
  const b = w.addBox(90, 0, 10, 10, { friction: 0.1 });
  w.setVelocityPx(b, 600, 0); // 10 px/step
  w.step();
  near(b.position.x, 95, 1e-6, '钳制在边界内');
  near(w.getVelocityPx(b).x, -300, 1e-6, '速度反向 ×0.5');
  w.setBounds(null);
  w.setVelocityPx(b, 600, 0);
  w.step();
  assert.ok(b.position.x > 95, '取消边界后不再钳制');
});

test('射线检测：地面/墙壁/圆，最近命中与法线', () => {
  const w = createWorld({ gravity: 0 });
  const ground = w.addGround(0, 400, 2000, 40); // 顶面 y=380
  const wall = w.addBox(120, 300, 20, 160, { isStatic: true }); // x=110..130
  const ball = w.addCircle(50, 300, 10);
  const hitG = w.raycast({ x: 0, y: 300 }, { x: 0, y: 500 }, { ignore: [ball] });
  assert.ok(hitG && hitG.body === ground);
  near(hitG.point.y, 380, 1e-6);
  near(hitG.normal.y, -1, 1e-6);
  const hitW = w.raycast({ x: 0, y: 350 }, { x: 300, y: 350 });
  assert.ok(hitW && hitW.body === wall);
  near(hitW.point.x, 110, 1e-6);
  near(hitW.normal.x, -1, 1e-6);
  const hitB = w.raycast({ x: 0, y: 300 }, { x: 100, y: 300 }, { includeSensors: true, ignore: [ground, wall] });
  assert.ok(hitB && hitB.body === ball);
  near(hitB.point.x, 40, 1e-6);
  near(hitB.distance, 40, 1e-6);
  const none = w.raycast({ x: 0, y: 0 }, { x: 10, y: 0 });
  assert.equal(none, null);
  // 从内部发射：distance=0
  const inside = raycast(w.engine, { x: 50, y: 300 }, { x: 50, y: 500 }, { ignore: [ground, wall] });
  assert.ok(inside && inside.body === ball && inside.distance === 0);
});

test('绳索：世界步进自动 enforceRopes，理想绳不可伸长', () => {
  const w = createWorld({ gravity: 9.81 });
  const anchor = w.addBox(0, 0, 20, 20, { isStatic: true });
  const bob = w.addCircle(0, 2 * PX_PER_M + 50, 12);
  const rope = w.addRope(anchor, { x: 0, y: 0 }, { x: 0, y: 2 * PX_PER_M }, bob, {});
  for (let i = 0; i < 180; i++) w.step();
  const info = PE.ropeInfo(w.engine, rope.ropeId);
  const stretch = (info.length - info.restLength) / info.restLength;
  assert.ok(Math.abs(stretch) < 0.01, '伸长 ' + stretch);
  assert.ok(bob.position.y > 2 * PX_PER_M, '悬挂在锚点下方');
});

test('序列化往返：toJSON / load 恢复物体、重力、绳索与速度', () => {
  const w = createWorld({ gravity: 6.5 });
  w.addGround(0, 400, 2000, 40);
  const box = w.addBox(30, 200, 30, 30, { friction: 0.3 });
  w.setVelocityPx(box, 120, 0);
  w.addRamp(200, 300, 150, 75, true, { friction: 0.4 });
  const scene = w.toJSON({ tag: 'parkour-level-1' });
  assert.equal(scene.version, 2);
  assert.equal(scene.bodies.length, 3);
  const w2 = createWorld();
  w2.load(scene);
  near(w2.getGravity(), 6.5, 1e-9);
  const box2 = w2.bodies().find(b => b.label === 'box');
  assert.ok(box2);
  near(box2.position.x, 30, 0.1);
  near(w2.getVelocityPx(box2).x, 120, 0.5);
  assert.equal(w2.toJSON().extra.tag, 'parkour-level-1');
});

test('曲线/斜面/多边形工厂可直接加入世界', () => {
  const w = createWorld({ gravity: 9.81 });
  const curve = w.addCurve({ cx: 0, cy: 300, r: PX_PER_M, kind: 'valley', friction: 0.05 });
  assert.ok(curve.segs.length > 10);
  const tri = w.addPolygon(100, 100, [{ x: -30, y: -20 }, { x: 30, y: -20 }, { x: 0, y: 20 }], { isStatic: true });
  assert.ok(tri && tri.vertices.length >= 3);
  const list = w.bodies();
  assert.ok(list.length === curve.segs.length + 1);
  w.step();
  assert.ok(list.every(b => Number.isFinite(b.position.x) && Number.isFinite(b.position.y)));
  w.clear();
  assert.equal(PE.listPulleys(w.engine).length, 0);
});

test('静态体切换保留摩擦；世界事件 step 载荷完整', () => {
  const w = createWorld({ gravity: 0 });
  const b = w.addBox(0, 0, 20, 20, { friction: 0.25, frictionStatic: 0.8 });
  w.setStatic(b, true);
  assert.equal(b.isStatic, true);
  assert.equal(b.friction, 0.25);
  assert.equal(b.frictionStatic, 0.8);
  w.setStatic(b, false);
  assert.equal(b.isStatic, false);
  assert.equal(b.friction, 0.25);
  let steps = [];
  w.on('step', p => steps.push(p));
  w.on('beforeStep', () => steps.push('before'));
  w.step();
  assert.equal(steps[0], 'before');
  assert.equal(steps[1].steps, 1);
  near(steps[1].time, 1 / 60, 1e-9);
});

console.log(`\nengine: ${passed} 项全部通过`);
