// M27：曲面（圆弧槽/凸弧）创建/参数重建/序列化/删除
import assert from 'node:assert';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Matter = require('../src/vendor/matter.min.js');
const LC = require('../src/lab-core.js');
LC.bindMatter(Matter);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('  ✓ ' + name); };

ok('createCurve 分段静态且 curveId 贯穿', () => {
  const e = Matter.Engine.create();
  const c = LC.createCurve(Matter, e, { cx: 0, cy: 300 });
  assert.ok(c.segs.length >= 8);
  assert.ok(c.segs.every(b => b.isStatic && b.plugin.curveId === c.curveId));
  assert.strictEqual(LC.curveParts(e, c.curveId).length, c.segs.length);
});

ok('曲面槽预设：球往复且不出界/无 NaN', () => {
  const e = Matter.Engine.create();
  LC.PRESETS.find(p => p.id === 'curve').build(Matter, e);
  const b = Matter.Composite.allBodies(e.world).find(x => x.label === '曲面球');
  const signs = new Set();
  for (let i = 0; i < 600; i++) { Matter.Engine.update(e, 1000 / 60); LC.enforceRopes(Matter, e); if (i > 60) signs.add(Math.sign(b.velocity.x)); }
  assert.ok(signs.size >= 2, '应往复');
  assert.ok(Number.isFinite(b.position.x) && Number.isFinite(b.position.y));
  assert.ok(b.position.y < 320, '不应漏出槽底');
});

ok('序列化往返保留 curveId 与 meta', () => {
  const e = Matter.Engine.create();
  const c = LC.createCurve(Matter, e, { cx: 10, cy: 200, spanDeg: 90 });
  const data = LC.serializeScene(e);
  const e2 = Matter.Engine.create();
  LC.deserializeScene(Matter, e2, data);
  const segs = LC.curveParts(e2, c.curveId);
  assert.strictEqual(segs.length, c.segs.length);
  assert.strictEqual(segs[0].plugin.curve.spanDeg, 90);
});

ok('setCurve 重建跨度/凹凸，deleteCurve 整组清空', () => {
  const e = Matter.Engine.create();
  const c = LC.createCurve(Matter, e, { cx: 0, cy: 300, spanDeg: 120 });
  const r = LC.setCurve(Matter, e, c.curveId, { spanDeg: 180 });
  assert.ok(r.segs.length > c.segs.length);
  const h = LC.setCurve(Matter, e, c.curveId, { kind: 'hill' });
  assert.strictEqual(h.meta.kind, 'hill');
  LC.deleteCurve(Matter, e, c.curveId);
  assert.strictEqual(LC.curveParts(e, c.curveId).length, 0);
});

ok('凸弧几何：段心在顶点下方材质侧', () => {
  const e = Matter.Engine.create();
  const c = LC.createCurve(Matter, e, { cx: 0, cy: 100, kind: 'hill', spanDeg: 60 });
  const mid = c.segs[Math.floor(c.segs.length / 2)];
  assert.ok(mid.position.y > 100 - 1 && mid.position.y < 100 + 40, '凸弧顶段应贴近顶点下方');
});

console.log('m27: ' + n + ' 组断言通过');