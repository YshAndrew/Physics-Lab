// M48 三点定弧 / 弧包围盒 / 对称回退 / 序列化兼容（Node 侧几何断言）
import assert from 'node:assert';
import Matter from 'matter-js';
import LC from '../src/lab-core.js';
LC.bindMatter(Matter);

let pass = 0;
const test = (name, fn) => { fn(); pass++; console.log('  ✓ ' + name); };
const PXM = LC.PX_PER_M;

function engine() { const e = Matter.Engine.create(); e.gravity.y = 1; return e; }
function segsOf(e, id) { return Matter.Composite.allBodies(e.world).filter(b => b.plugin && b.plugin.curveId === id); }

test('三点共线返回 null', () => {
  assert.equal(LC.curveFromThreePoints({ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 200, y: 0 }), null);
});
test('半径越界返回 null（过平/过尖）', () => {
  assert.equal(LC.curveFromThreePoints({ x: 0, y: 0 }, { x: 100, y: 0.01 }, { x: 200, y: 0 }), null); // r 巨大
  assert.equal(LC.curveFromThreePoints({ x: 0, y: 0 }, { x: 1, y: -1 }, { x: 2, y: 0 }), null); // r < 0.4m
});
test('下凹三点 = valley，弧过三点且存角度区间', () => {
  const L = { x: -2 * PXM, y: 0 }, M = { x: 0, y: 1 * PXM }, R = { x: 2 * PXM, y: 0 };
  const g = LC.curveFromThreePoints(L, M, R);
  assert.ok(g && g.kind === 'valley');
  assert.ok(g.a0 != null && g.a1 > g.a0);
  // 外接圆过三点
  for (const p of [L, M, R]) assert.ok(Math.abs(Math.hypot(p.x - g.ocx, p.y - g.ocy) - g.r) < 1e-6);
  // 弧底 = M（对称情形）
  assert.ok(Math.abs(g.cy - M.y) < 1e-6 && Math.abs(g.cx - M.x) < 1e-6);
});
test('上凸三点 = hill', () => {
  const g = LC.curveFromThreePoints({ x: -2 * PXM, y: 0 }, { x: 0, y: -1 * PXM }, { x: 2 * PXM, y: 0 });
  assert.ok(g && g.kind === 'hill');
});
test('点击顺序任意：按 x 归位左/中/右', () => {
  const a = { x: 2 * PXM, y: 0 }, b = { x: -2 * PXM, y: 0 }, c = { x: 0, y: 1 * PXM };
  const g1 = LC.curveFromThreePoints(a, b, c), g2 = LC.curveFromThreePoints(b, c, a);
  assert.ok(Math.abs(g1.r - g2.r) < 1e-6 && Math.abs(g1.a0 - g2.a0) < 1e-6);
});
test('非对称三点：弧仍经过三点，span 与角度区间自洽', () => {
  const L = { x: -2 * PXM, y: 0 }, M = { x: -0.3 * PXM, y: 1.2 * PXM }, R = { x: 1.5 * PXM, y: -0.4 * PXM };
  const g = LC.curveFromThreePoints(L, M, R);
  assert.ok(g);
  const norm = a => { while (a < g.a0) a += 2 * Math.PI; while (a > g.a1) a -= 2 * Math.PI; return a; };
  for (const p of [L, M, R]) {
    const a = Math.atan2(p.y - g.ocy, p.x - g.ocx);
    assert.ok(a >= g.a0 - 1e-9 && a <= g.a1 + 1e-9, 'point angle in sweep');
  }
  assert.ok(Math.abs((g.a1 - g.a0) * 180 / Math.PI - g.spanDeg) < 1e-6);
});
test('buildCurveSegs 三点弧：段数按 span、段中心落在圆上', () => {
  const e = engine();
  const g = LC.curveFromThreePoints({ x: -2 * PXM, y: 0 }, { x: 0, y: 1 * PXM }, { x: 2 * PXM, y: 0 });
  const res = LC.createCurve(Matter, e, g);
  const segs = segsOf(e, res.curveId);
  assert.ok(segs.length >= 8);
  const rr = res.meta.kind === 'hill' ? res.meta.r - res.meta.thick / 2 : res.meta.r + res.meta.thick / 2; // thick 由 CURVE_DEFAULTS 合并而来
  segs.forEach(b => {
    const d = Math.hypot(b.position.x - g.ocx, b.position.y - g.ocy);
    assert.ok(Math.abs(d - rr) < 1e-6, 'seg on circle');
  });
});
test('curveArcBounds 与段包围盒同口径（±thick）', () => {
  const g = LC.curveFromThreePoints({ x: -2 * PXM, y: 0 }, { x: 0, y: 1 * PXM }, { x: 2 * PXM, y: 0 });
  const bb = LC.curveArcBounds(g);
  assert.ok(Math.abs(bb.y1 - g.cy) < 1e-6); // valley 底 = 弧底
  assert.ok(bb.x0 < g.cx && bb.x1 > g.cx);
  const sym = { cx: 0, cy: 1 * PXM, r: 2 * PXM, kind: 'valley', spanDeg: 120, thick: 0.15 * PXM };
  const sb = LC.curveArcBounds(sym);
  assert.ok(Math.abs(sb.y1 - sym.cy) < 1e-6);
});
test('setCurve 改半径/跨度/凹凸 → 回到对称弧（丢角度区间）', () => {
  const e = engine();
  const g = LC.curveFromThreePoints({ x: -2 * PXM, y: 0 }, { x: 0, y: 1 * PXM }, { x: 2 * PXM, y: 0 });
  const res = LC.createCurve(Matter, e, g);
  const r2 = LC.setCurve(Matter, e, res.curveId, { r: 3 * PXM });
  assert.ok(r2.meta.a0 == null && r2.meta.ocy == null);
  assert.ok(Math.abs(r2.meta.r - 3 * PXM) < 1e-9);
  // 仅改摩擦不应丢三点区间
  const e2 = engine();
  const res2 = LC.createCurve(Matter, e2, g);
  const r3 = LC.setCurve(Matter, e2, res2.curveId, { friction: 0.2 });
  assert.ok(r3.meta.a0 != null);
});
test('序列化往返保留三点角度区间', () => {
  const e = engine();
  const g = LC.curveFromThreePoints({ x: -2 * PXM, y: 0 }, { x: -0.3 * PXM, y: 1.2 * PXM }, { x: 1.5 * PXM, y: -0.4 * PXM });
  LC.createCurve(Matter, e, g);
  const data = LC.serializeScene(e, {});
  const e2 = engine();
  LC.deserializeScene(Matter, e2, data);
  const segs = Matter.Composite.allBodies(e2.world).filter(b => b.plugin && b.plugin.curveId);
  assert.ok(segs.length >= 8);
  const m = segs[0].plugin.curve;
  assert.ok(m.a0 != null && Math.abs(m.a0 - g.a0) < 1e-9 && Math.abs(m.ocy - g.ocy) < 1e-6);
});
test('旧对称存档（无 a0）仍按原口径重建', () => {
  const e = engine();
  LC.createCurve(Matter, e, { cx: 0, cy: 200, r: 2 * PXM, spanDeg: 140, kind: 'valley' });
  const data = LC.serializeScene(e, {});
  const e2 = engine();
  LC.deserializeScene(Matter, e2, data);
  const segs = Matter.Composite.allBodies(e2.world).filter(b => b.plugin && b.plugin.curveId);
  const m = segs[0].plugin.curve;
  assert.ok(m.a0 == null && m.spanDeg === 140 && m.kind === 'valley');
});

console.log(`m48-curve: ${pass} 项全部通过`);