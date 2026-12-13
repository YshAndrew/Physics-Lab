// M26：场景默认镜头跟随 meta + 平抛理想化（e=0）
import assert from 'node:assert';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Matter = require('../src/vendor/matter.min.js');
const LC = require('../src/lab-core.js');

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log('  ✓ ' + name); };

ok('freefall/projectile/collision 带默认跟随 meta', () => {
  const get = id => LC.PRESETS.find(p => p.id === id);
  assert.strictEqual(get('freefall').follow, '轻球 1kg');
  assert.strictEqual(get('projectile').follow, '抛体');
  assert.strictEqual(get('collision').follow, 'm₁=1kg');
});

ok('跟随 meta 指向真实存在的物体标签', () => {
  for (const id of ['freefall', 'projectile', 'collision']) {
    const p = LC.PRESETS.find(x => x.id === id);
    const e = Matter.Engine.create();
    p.build(Matter, e);
    assert.ok(Matter.Composite.allBodies(e.world).some(b => b.label === p.follow), id);
  }
});

ok('平抛/斜抛抛体默认 e=0（理想落地不弹）', () => {
  for (const id of ['projectile', 'proj-angle']) {
    const p = LC.PRESETS.find(x => x.id === id);
    if (!p) continue;
    const e = Matter.Engine.create();
    p.build(Matter, e);
    const b = Matter.Composite.allBodies(e.world).find(x => x.label === '抛体');
    assert.strictEqual(b.restitution, 0, id);
  }
});

console.log('m26: ' + n + ' 组断言通过');