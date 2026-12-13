// Node 端扩展示例：注册自定义预设 + 模板 + 订阅事件（headless，无 UI）。
// 运行：node examples/plugin-example.mjs
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Matter = require('matter-js');
const LC = require('../src/lab-core.js');
LC.bindMatter(Matter);

// 1) 注册自定义预设：两物块绳连接（连接体骨架）
const un1 = LC.registerPreset({
  id: 'example-connected', name: '示例·连接体', desc: '绳连两物块，观察张力传递',
  build(M, engine) {
    const ground = M.Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, label: 'ground' });
    const a = M.Bodies.rectangle(-100, 0, 50, 50, { label: 'A' });
    const b = M.Bodies.rectangle(100, 0, 50, 50, { label: 'B' });
    const rope = M.Constraint.create({ bodyA: a, bodyB: b, length: 200, stiffness: 0.9, label: 'rope' });
    M.Composite.add(engine.world, [ground, a, b, rope]);
  },
});

// 2) 注册自定义模板
const un2 = LC.registerTemplate({
  id: 'example-tpl', name: '示例·自由落体计时',
  params: { h: { label: '高度/m', min: 1, max: 20, step: 1, value: 5 } },
  build(M, engine, p) {
    const ground = M.Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, label: 'ground' });
    const ball = M.Bodies.circle(0, 400 - p.h * LC.PX_PER_M, 20, { label: 'ball' });
    M.Composite.add(engine.world, [ground, ball]);
    return { known: [{ label: 'h', text: p.h + ' m' }], focus: ball };
  },
  problem(p) { return `小球自 ${p.h} m 高处自由下落，求落地时间（g=9.81）。`; },
  steps(p) { const t = Math.sqrt(2 * p.h / LC.G0); return [`h=½gt² → t=√(2h/g)=√(2·${p.h}/9.81)≈${t.toFixed(2)} s`]; },
});

// 3) 订阅事件
LC.on('register', e => console.log('[event] register', e.kind, e.id));
let steps = 0;
const offStep = LC.on('step', () => { steps++; });

// 4) headless 跑自定义预设
const engine = Matter.Engine.create();
const preset = LC.PRESETS.find(p => p.id === 'example-connected');
preset.build(Matter, engine);
for (let i = 0; i < 60; i++) { LC.applyCustomForces(Matter, engine, { dragOn: false, dragPerMass: 0, dragModel: 'linear' }); Matter.Engine.update(engine, 1000 / 60); LC.emit('step', { t: i / 60 }); }
const a = Matter.Composite.allBodies(engine.world).find(b => b.label === 'A');
console.log('[run] A 位置(m):', (a.position.x / LC.PX_PER_M).toFixed(2), (a.position.y / LC.PX_PER_M).toFixed(2), 'step 事件次数:', steps);

// 5) 模板数值
const tpl = LC.TEMPLATES.find(t => t.id === 'example-tpl');
console.log('[tpl]', tpl.problem({ h: 5 }), '→', tpl.steps({ h: 5 })[0]);

// 6) M10/M11 扩展：自定义关系曲线 + 绳材质预设
const unRel = LC.registerRelation({
  id: 'example-rel', name: '示例 y=3x²', formula: 'y = 3 x²',
  x: { key: 'x', label: 'x', unit: '', min: 0, max: 3 },
  y: { label: 'y', unit: '' }, params: [],
  fn: (p, x) => 3 * x * x,
});
const curve = LC.relationCurve('example-rel', {}, 3);
console.log('[rel] 自定义关系末点 y=', curve.points[curve.points.length - 1].y);
const unRope = LC.registerRopePreset({ id: 'example-rope', name: '示例麻绳', patch: { stiffness: 0.7, density: 0.4, segLen: 0.2 } });
console.log('[rope] 材质预设数:', LC.ROPE_PRESETS.length);

offStep(); un1(); un2(); unRel(); unRope();
console.log('[cleanup] 卸载后预设数:', LC.PRESETS.length, '模板数:', LC.TEMPLATES.length, '关系数:', LC.RELATIONS.length, '材质数:', LC.ROPE_PRESETS.length);