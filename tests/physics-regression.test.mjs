// 物理回归测试：锁定两个紧急 bug 的修复结论（matter-js 0.20.0 实证）
// 运行: npm test
import assert from 'node:assert/strict';
import Matter from 'matter-js';

const { Engine, Bodies, Body, Composite, Vertices } = Matter;
const STEP = 1000 / 60;
const IMPULSE_TO_N = 3600 * 9.81 / 1000; // ≈35.316，冲量→牛顿（1m≈101.94px）

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('  ✓ ' + name);
}
function mkEngine() {
  const e = Engine.create();
  e.gravity.y = 1;
  e.positionIterations = 10;
  e.velocityIterations = 8;
  return e;
}
const step = (e, n) => { for (let i = 0; i < n; i++) Engine.update(e, STEP); };

// 与 src/index.html finishCreate 中一致的斜面创建逻辑（含质心补偿）
function createRampLikeApp(cx, cy, w, h, isLeftRamp) {
  const vertices = isLeftRamp
    ? [{ x: -w/2, y: h/2 }, { x: w/2, y: h/2 }, { x: -w/2, y: -h/2 }]
    : [{ x: -w/2, y: h/2 }, { x: w/2, y: h/2 }, { x: w/2, y: -h/2 }];
  const centroid = Vertices.centre(vertices);
  return Bodies.fromVertices(cx + centroid.x, cy + centroid.y, vertices, { isStatic: true, label: 'ramp' });
}

console.log('紧急 bug 回归测试');

test('bug#2 斜面实体与预览框完全一致（左斜面）', () => {
  const cx = 500, cy = 300, w = 200, h = 80;
  const ramp = createRampLikeApp(cx, cy, w, h, true);
  assert.ok(Math.abs(ramp.bounds.min.x - (cx - w/2)) < 0.01, 'minX 应等于预览框左边界');
  assert.ok(Math.abs(ramp.bounds.max.x - (cx + w/2)) < 0.01, 'maxX 应等于预览框右边界');
  assert.ok(Math.abs(ramp.bounds.min.y - (cy - h/2)) < 0.01, 'minY 应等于预览框上边界');
  assert.ok(Math.abs(ramp.bounds.max.y - (cy + h/2)) < 0.01, 'maxY 应等于预览框下边界');
});

test('bug#2 斜面实体与预览框完全一致（右斜面镜像）', () => {
  const cx = -120, cy = 40, w = 260, h = 130;
  const ramp = createRampLikeApp(cx, cy, w, h, false);
  assert.ok(Math.abs(ramp.bounds.min.x - (cx - w/2)) < 0.01);
  assert.ok(Math.abs(ramp.bounds.max.x - (cx + w/2)) < 0.01);
  assert.ok(Math.abs(ramp.bounds.min.y - (cy - h/2)) < 0.01);
  assert.ok(Math.abs(ramp.bounds.max.y - (cy + h/2)) < 0.01);
});

test('bug#2 未补偿的旧写法确实偏移（对照）', () => {
  const w = 200, h = 80;
  const verts = [{ x: -w/2, y: h/2 }, { x: w/2, y: h/2 }, { x: -w/2, y: -h/2 }];
  const old = Bodies.fromVertices(500, 300, verts, { isStatic: true });
  assert.ok(Math.abs(old.bounds.min.x - 400) > 20, '旧写法 minX 偏移约 w/6');
});

test('bug#1 静止方块支持力方向向上（修复后规则）', () => {
  const e = mkEngine();
  const ground = Bodies.rectangle(0, 400, 2000, 40, { isStatic: true, label: 'ground' });
  const box = Bodies.rectangle(0, 300, 50, 50, { density: 0.001, label: 'box' });
  Composite.add(e.world, [ground, box]);
  step(e, 180);
  const pair = e.pairs.list.find(p => p.isActive && (p.bodyA === box || p.bodyB === box));
  assert.ok(pair, '应存在接触对');
  const n = pair.collision.normal;
  // 修复后规则：bodyA 取 +n，bodyB 取 -n
  const dir = pair.bodyA === box ? { x: n.x, y: n.y } : { x: -n.x, y: -n.y };
  assert.ok(dir.y < -0.9, '支持力应竖直向上，实际 dir.y=' + dir.y);
});

test('bug#1 支持力大小 ≈ mg（接触冲量换算）', () => {
  const e = mkEngine();
  const ground = Bodies.rectangle(0, 400, 2000, 40, { isStatic: true });
  const box = Bodies.rectangle(0, 300, 50, 50, { density: 0.001 });
  Composite.add(e.world, [ground, box]);
  step(e, 180);
  const pair = e.pairs.list.find(p => p.isActive && (p.bodyA === box || p.bodyB === box));
  let sN = 0;
  for (const c of pair.contacts) if (c.vertex) sN += c.normalImpulse || 0;
  const N = Math.abs(sN) * IMPULSE_TO_N;
  const mg = box.mass * 9.81;
  assert.ok(Math.abs(N - mg) / mg < 0.05, `N=${N.toFixed(2)} 应≈ mg=${mg.toFixed(2)}`);
});

test('bug#1 斜面上 N=mg·cosθ 且静摩擦沿斜面向上', () => {
  const e = mkEngine();
  const w = 300, h = 173.2, th = Math.atan2(h, w);
  const verts = [{ x: -w/2, y: h/2 }, { x: w/2, y: h/2 }, { x: -w/2, y: -h/2 }];
  const cen = Vertices.centre(verts);
  const ramp = Bodies.fromVertices(cen.x, cen.y, verts, { isStatic: true, friction: 0.8, frictionStatic: 1.2 });
  const px = -60, py = 0.577 * px;
  const box = Bodies.rectangle(px + 0.5 * 12, py - 0.866 * 12, 60, 24,
    { friction: 0.8, frictionStatic: 1.2, density: 0.001, angle: th });
  Composite.add(e.world, [ramp, box]);
  step(e, 40);
  const pair = e.pairs.list.find(p => p.isActive && (p.bodyA === box || p.bodyB === box));
  assert.ok(pair, '应存在接触对');
  const n = pair.collision.normal, t = { x: -n.y, y: n.x };
  let sN = 0, sT = 0;
  for (const c of pair.contacts) if (c.vertex) { sN += c.normalImpulse || 0; sT += c.tangentImpulse || 0; }
  const isB = pair.bodyB === box, sgn = isB ? 1 : -1;
  const nd = isB ? { x: -n.x, y: -n.y } : { x: n.x, y: n.y };
  const mg = box.mass * 9.81;
  // N 垂直斜面向外（右上）
  assert.ok(nd.x > 0.4 && nd.y < -0.8, 'N 应指向右上');
  assert.ok(Math.abs(Math.abs(sN) * IMPULSE_TO_N - mg * Math.cos(th)) < 0.5, 'N≈mg·cosθ');
  // 静摩擦沿斜面向上（左上）
  const fx = sgn * t.x * sT, fy = sgn * t.y * sT;
  assert.ok(fx < 0 && fy < 0, '静摩擦应沿斜面向上');
  assert.ok(Math.abs(Math.hypot(fx, fy) * IMPULSE_TO_N - mg * Math.sin(th)) < 0.8, 'f≈mg·sinθ');
});

test('滑动摩擦力与相对运动方向相反（冲量约定）', () => {
  const e = mkEngine();
  const ground = Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, friction: 0.5 });
  const box = Bodies.rectangle(0, 370, 40, 40, { friction: 0.5, density: 0.001 });
  Composite.add(e.world, [ground, box]);
  step(e, 60);
  Body.setVelocity(box, { x: 8, y: 0 });
  step(e, 5);
  const pair = e.pairs.list.find(p => p.isActive && (p.bodyA === box || p.bodyB === box));
  const n = pair.collision.normal, t = { x: -n.y, y: n.x };
  let sT = 0;
  for (const c of pair.contacts) if (c.vertex) sT += c.tangentImpulse || 0;
  const sgn = pair.bodyB === box ? 1 : -1;
  const fx = sgn * t.x * sT;
  assert.ok(fx < 0, '向右滑动时摩擦力应向左');
  assert.ok(box.velocity.x < 8, '方块应减速');
});

console.log(`\n${passed} 项全部通过`);
