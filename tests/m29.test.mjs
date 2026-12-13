// M29：圆弧槽题目模板 + 凸弧过山车预设
import assert from 'node:assert';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Matter = require('../src/vendor/matter.min.js');
const LC = require('../src/lab-core.js');
LC.bindMatter(Matter);

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('  ✓ ' + name); };
const clearAir = e => Matter.Composite.allBodies(e.world).forEach(b => { if (!b.isStatic) b.frictionAir = 0; });

ok('14 预设 / 4 模板（含 coaster 与 tpl-curve）', () => {
  assert.strictEqual(LC.PRESETS.length, 14);
  assert.ok(LC.PRESETS.some(p => p.id === 'coaster'));
  assert.strictEqual(LC.TEMPLATES.length, 4);
  assert.ok(LC.TEMPLATES.some(t => t.id === 'tpl-curve'));
});

ok('tpl-curve 构建：已知量3条+焦点球+μ贯穿', () => {
  const e = Matter.Engine.create();
  const t = LC.TEMPLATES.find(x => x.id === 'tpl-curve');
  const r = t.build(Matter, e, { m: 2, r: 3, mu: 0.2 });
  assert.strictEqual(r.known.length, 3);
  assert.strictEqual(r.focus.label, '球 m=2kg');
  assert.ok(Math.abs(r.focus.mass - 2) < 1e-6);
  const seg = Matter.Composite.allBodies(e.world).find(b => b.label === '曲面');
  assert.ok(Math.abs(seg.friction - 0.2) < 1e-9, '静态μ回写生效');
});

ok('tpl-curve 解析：v=√(2gh)、N=mg(3−2cos70°)', () => {
  const t = LC.TEMPLATES.find(x => x.id === 'tpl-curve');
  const p = { m: 1, r: 2.5, mu: 0 };
  const th = 70 * Math.PI / 180, h = p.r * (1 - Math.cos(th));
  const v = Math.sqrt(2 * LC.G0 * h), N = p.m * LC.G0 * (3 - 2 * Math.cos(th));
  const steps = t.steps(p);
  assert.ok(steps[1].indexOf(v.toFixed(2)) >= 0, '速度数值');
  assert.ok(steps[2].indexOf(N.toFixed(1)) >= 0, '支持力数值');
  assert.ok(t.problem(p).indexOf('70°') >= 0);
});

ok('coaster 预设：拱顶贴弧滚落、无 NaN、默认跟随标签', () => {
  const meta = LC.PRESETS.find(p => p.id === 'coaster');
  assert.strictEqual(meta.follow, '过山车球');
  const e = Matter.Engine.create();
  meta.build(Matter, e);
  const b = Matter.Composite.allBodies(e.world).find(x => x.label === '过山车球');
  for (let i = 0; i < 240; i++) { clearAir(e); Matter.Engine.update(e, 1000 / 60); LC.enforceRopes(Matter, e); }
  assert.ok(Math.abs(b.position.x) > 40, '应滚离拱顶 x=' + b.position.x.toFixed(1));
  assert.ok(Number.isFinite(b.position.x) && Number.isFinite(b.position.y));
});

console.log('\n' + n + ' 项全部通过');