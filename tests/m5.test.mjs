// M5 健壮性测试：deserialize 校验（丢弃非法坐标/钳制超大值/过滤非法顶点）
// 运行: npm test
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Matter = require('matter-js');
const LC = require('../src/lab-core.js');
LC.bindMatter(Matter);

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }
console.log('M5 健壮性测试');

function engine() { return Matter.Engine.create(); }
const good = { kind: 'circle', x: 0, y: 0, r: 20, label: 'ok' };

test('丢弃 NaN/Infinity 坐标物体', () => {
  const e = engine();
  LC.deserializeScene(Matter, e, { bodies: [good, { kind: 'circle', x: NaN, y: 0, r: 10 }, { kind: 'circle', x: 0, y: Infinity, r: 10 }] });
  const bs = Matter.Composite.allBodies(e.world);
  assert.equal(bs.length, 1);
  assert.equal(bs[0].label, 'ok');
});
test('钳制超大坐标不崩溃', () => {
  const e = engine();
  LC.deserializeScene(Matter, e, { bodies: [{ kind: 'circle', x: 1e12, y: -1e12, r: 20 }] });
  const b = Matter.Composite.allBodies(e.world)[0];
  assert.ok(Math.abs(b.position.x) <= 1e6 && Math.abs(b.position.y) <= 1e6);
});
test('过滤非法多边形顶点回退矩形', () => {
  const e = engine();
  LC.deserializeScene(Matter, e, { bodies: [{ kind: 'polygon', x: 0, y: 0, verts: [{ x: 0, y: 0 }, { x: NaN, y: 1 }, { x: 1, y: NaN }] }] });
  const b = Matter.Composite.allBodies(e.world)[0];
  assert.ok(Number.isFinite(b.position.x) && Number.isFinite(b.position.y));
});
test('非法场景数据抛错', () => {
  assert.throws(() => LC.deserializeScene(Matter, engine(), null), /无效场景/);
  assert.throws(() => LC.deserializeScene(Matter, engine(), { bodies: 'x' }), /无效场景/);
});

console.log(`\n${passed} 项全部通过`);