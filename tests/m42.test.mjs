// M42 无限地面真宽固定（去相机跟随）+ 旧存档加宽口径
import assert from 'node:assert';
import Matter from '../src/vendor/matter.min.js';
import LC from '../src/lab-core.js';
LC.bindMatter(Matter);
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

const e0 = Matter.Engine.create();
LC.PRESETS[0].build(Matter, e0);
const gb = Matter.Composite.allBodies(e0.world).find(b => b.label === 'ground');
ok(gb.bounds.max.x - gb.bounds.min.x >= 100000, '预设地面真宽≥1e5');
ok(gb.isStatic && gb.position.x === 0, '地面固定静态不随相机');

let narrow = 0;
for (const p of LC.PRESETS) {
  const e = Matter.Engine.create(); p.build(Matter, e);
  const gg = Matter.Composite.allBodies(e.world).find(b => b.label === 'ground');
  if (gg && gg.bounds.max.x - gg.bounds.min.x < 100000) narrow++;
}
ok(narrow === 0, '全部预设地面真宽');

const e2 = Matter.Engine.create();
const wide = Matter.Bodies.rectangle(0, 400, 1000000, 40, { isStatic: true, label: 'ground' });
Matter.Composite.add(e2.world, wide);
const data = LC.serializeScene(e2, {});
const e3 = Matter.Engine.create();
LC.deserializeScene(Matter, e3, data);
const g3 = Matter.Composite.allBodies(e3.world).find(b => b.label === 'ground');
ok(Math.round(g3.bounds.max.x - g3.bounds.min.x) === 1000000, '序列化往返保留真宽');

console.log(`m42: ${n} 项全部通过`);