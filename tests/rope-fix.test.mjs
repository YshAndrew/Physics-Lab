import assert from 'node:assert/strict';
import M from '../src/vendor/matter.min.js';
import L from '../src/lab-core.js';
import R from '../src/rope-render.js';
L.bindMatter(M);
const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const point = (x, y) => ({ x, y });
const step = e => { M.Engine.update(e, 1000 / 60); L.enforceRopes(M, e); };
const fixed = (x, y) => M.Bodies.circle(x, y, 5, { isStatic: true });

// 先导入 rope_1，再创建新绳，验证序列号不依赖当前页面创建历史。
const e = M.Engine.create(), a = fixed(0, 0), b = fixed(100, 0);
M.Composite.add(e.world, [a, b]);
const rope = L.makeRope(M, e, a, a.position, b.position, b, { ropeId: 'rope_1' });
L.setRopeTuning(M, e, rope.ropeId, { damping: 0.25 });
assert.equal(rope.links[0].plugin.rope.stiffness, 1);
const saved = L.serializeScene(e, {}), copy = M.Engine.create();
L.deserializeScene(M, copy, saved);
const old = L.ropeParts(copy, rope.ropeId);
assert.ok(old.joints.every(j => j.plugin.ideal && j.stiffness === 0));
near(old.links[0].mass, rope.links[0].mass);
const second = L.makeRope(M, copy, old.joints[0].bodyA, point(0, 0), point(0, 120), null);
assert.notEqual(second.ropeId, rope.ropeId);
near(second.links.at(-1).position.y, 120);
near(second.meta.length * L.PX_PER_M, 120);
assert.ok(Number.isFinite(L.ropeTensions(copy, rope.ropeId).maxT));
const longer = L.rebuildRope(M, copy, rope.ropeId, { length: 2 });
near(longer.meta.length, 2);
const parts = L.ropeParts(copy, rope.ropeId);
near(parts.joints.reduce((s, j) => s + j.length, 0), 2 * L.PX_PER_M);
const cut = L.cutRope(M, copy, rope.ropeId, 3);
for (const id of [cut.ropeId, cut.newRopeId]) {
  const p = L.ropeParts(copy, id);
  near(L.ropeInfo(copy, id).restLength * L.PX_PER_M, p.joints.reduce((s, j) => s + j.length, 0));
}

// 固定 B，旋转 A 的非中心锚点：只能拉不能推。
const rev = M.Engine.create(), load = M.Bodies.rectangle(0, 110, 20, 20, { angle: Math.PI / 2 }), top = fixed(0, 0);
M.Composite.add(rev.world, [load, top]);
const reverse = L.makeRope(M, rev, load, point(0, 100), top.position, top);
near(L.ropeInfo(rev, reverse.ropeId).length * L.PX_PER_M, 100);
near(L.projectDrag(M, rev, load, point(0, 400)).y, 110);
near(L.projectVelocity(M, rev, load, point(0, 4)).y, 0);
near(L.projectVelocity(M, rev, load, point(0, -4)).y, -4);
M.Body.setVelocity(load, point(0, 4));
for (let i = 0; i < 120; i++) step(rev);
near(load.position.y, 110, 0.1);
near(load.velocity.y, 0, 0.1);

// 虚拟链节保持 mask=0；地面既约束软绳，也约束理想绳及刚创建的自由端。
for (const stiffness of [1, 0.5]) {
  const world = M.Engine.create(), root = fixed(0, 0);
  M.Composite.add(world.world, [root, M.Bodies.rectangle(0, 70, 1000, 20, { label: 'ground', isStatic: true })]);
  const free = L.makeRope(M, world, root, root.position, point(0, 160), null, { stiffness });
  for (let i = 0; i < 90; i++) {
    assert.ok(free.links.every(l => !l.collisionFilter.mask && l.position.y + l.circleRadius <= 60.00001));
    step(world);
  }
}
for (const end of [point(100, 0), point(0, 0), point(0, 10)]) {
  const geo = R.drapePoints(point(0, 0), end, 175, 40, 10);
  assert.ok(geo.points.every(p => p.y <= 10));
  assert.deepEqual(geo.points[0], point(0, 0));
  assert.deepEqual(geo.points.at(-1), end);
  near(R.pathLength(geo.points), 175, 0.001);
}

// 反向悬挂同样有张力；两端同速不应被绝对速度投影刹停。
assert.ok(L.ropeTensions(rev, reverse.ropeId).endB >= load.mass * L.G0 - 0.01);
const pair = M.Engine.create(), left = M.Bodies.circle(0,0,5), right = M.Bodies.circle(100,0,5);
M.Composite.add(pair.world, [left, right]);
M.Body.setMass(left, 2); M.Body.setMass(right, 1);
L.makeRope(M, pair, left, left.position, right.position, right);
for (const body of [left, right]) M.Body.setVelocity(body, point(3,0));
L.enforceRopes(M, pair); near(left.velocity.x,3); near(right.velocity.x,3);
near(L.projectVelocity(M,pair,right,point(3,0)).x,3);
M.Body.translate(right,point(30,0)); M.Body.setVelocity(right,point(9,0));
L.enforceRopes(M, pair); near(left.position.x,10); near(right.position.x,110);
near(left.velocity.x,5); near(right.velocity.x,5);
// 暂停中改变端点角度，存读前后锚点相同。
M.Body.setAngle(load, Math.PI);
const before = L.ropeInfo(rev, reverse.ropeId).length;
L.deserializeScene(M, rev, L.serializeScene(rev, {}));
near(L.ropeInfo(rev, reverse.ropeId).length,before);
console.log('rope-fix: 存读、重建、剪断、反向拖拽、旋转锚点、地面约束和松弛绘制通过');
