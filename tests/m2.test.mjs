// M2 教学核心测试：正交分解 / 平衡 / 受力匹配 / 参数化模板 / 手动受力序列化
// 运行: npm test
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';

LabCore.bindMatter(Matter);
const { Engine, Composite } = Matter;
const STEP = 1000 / 60;
const stepWithForces = (e, n, opts) => {
  for (let i = 0; i < n; i++) {
    LabCore.applyCustomForces(Matter, e, opts || {});
    Engine.update(e, STEP);
    LabCore.trackAccel(Matter, e, STEP / 1000);
  }
};
function mkEngine() {
  const e = Engine.create();
  e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8;
  return e;
}
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} 期望≈${b}, 实际${a} (容差${tol})`);

console.log('M2 教学核心测试');

/* ---------- 正交分解 / 平衡 / 匹配 ---------- */
test('decomposeAlong 沿30°方向分解水平力', () => {
  const th = Math.PI / 6;
  const d = LabCore.decomposeAlong(10, 0, Math.cos(th), Math.sin(th));
  near(d.along, 10 * Math.cos(th), 1e-6, '沿向分量');
  near(d.normal, 10 * Math.sin(th), 1e-6, '法向分量');
});
test('balanceOf 平衡判定', () => {
  const bal = LabCore.balanceOf([{ fx: 0, fy: 19.62 }, { fx: 0, fy: -19.62 }]);
  assert.ok(bal.balanced, 'G+N 应平衡');
  const bal2 = LabCore.balanceOf([{ fx: 0, fy: 19.62 }, { fx: 0, fy: -19.62 }, { fx: 5, fy: 0 }]);
  assert.ok(!bal2.balanced, '加水平力应不平衡');
});
test('matchForces 缺力/正确判定', () => {
  const truth = [{ label: 'G', fx: 0, fy: 19.62 }, { label: 'N', fx: 0, fy: -19.62 }];
  const ok = LabCore.matchForces([{ label: 'G', fx: 0, fy: 19.6 }, { label: 'N', fx: 0, fy: -19.6 }], truth);
  assert.ok(ok.correct, '方向大小一致应判正确');
  const miss = LabCore.matchForces([{ label: 'G', fx: 0, fy: 19.6 }], truth);
  assert.ok(!miss.correct && miss.missing.length === 1, '缺 N 应判缺1');
});

/* ---------- 参数化模板 ---------- */
test('模板斜面 静止时 N=mg·cosθ、f=mg·sinθ', () => {
  const t = LabCore.TEMPLATES.find(x => x.id === 'tpl-ramp');
  const e = mkEngine();
  const info = t.build(Matter, e, { m: 2, theta: 30, mu: 0.8 });
  stepWithForces(e, 90, { dragOn: false });
  const block = Composite.allBodies(e.world).find(b => b.label.startsWith('滑块'));
  const fs = LabCore.analyzeForces(e, block, { g: 9.81, accel: block.plugin._accel, dragOn: false });
  const N = fs.find(f => f.type === 'normal'), f = fs.find(f => f.type === 'friction');
  near(N.mag, 2 * 9.81 * Math.cos(Math.PI / 6), 1.5, 'N');
  near(f.mag, 2 * 9.81 * Math.sin(Math.PI / 6), 1.5, '静摩擦');
  assert.ok(info.known.length >= 3, '已知量标注 m/θ/μ');
});
test('模板斜面 讲解数值正确', () => {
  const t = LabCore.TEMPLATES.find(x => x.id === 'tpl-ramp');
  const steps = t.steps({ m: 2, theta: 30, mu: 0.8 });
  assert.ok(steps[1].includes('17.0'), 'N=16.99→17.0 应出现在分解步骤');
  assert.ok(steps[2].includes('静止'), 'μ=0.8>tan30° 应判静止');
});
test('模板平抛 水平速度恒定=v₀', () => {
  const t = LabCore.TEMPLATES.find(x => x.id === 'tpl-projectile');
  const e = mkEngine();
  t.build(Matter, e, { v0: 6, h: 3 });
  stepWithForces(e, 20, { dragOn: false });
  const ball = Composite.allBodies(e.world).find(b => b.label === '抛体');
  near(ball.velocity.x * LabCore.VEL_TO_MS, 6, 0.05, '水平匀速');
});
test('模板单摆 摆长=L·PX_PER_M', () => {
  const t = LabCore.TEMPLATES.find(x => x.id === 'tpl-pendulum');
  const e = mkEngine();
  t.build(Matter, e, { L: 2, m: 1, theta0: 45 });
  const rod = Composite.allConstraints(e.world).find(c => c.label === 'rod');
  near(rod.length, 2 * LabCore.PX_PER_M, 1, '摆长');
});

/* ---------- 手动受力序列化 ---------- */
test('manualForces 序列化往返保留', () => {
  const e = mkEngine();
  const b = Matter.Bodies.circle(0, 0, 20);
  b.plugin = { manualForces: [{ label: 'G', fx: 0, fy: 19.62 }] };
  Composite.add(e.world, b);
  const data = LabCore.serializeScene(e);
  const e2 = mkEngine();
  LabCore.deserializeScene(Matter, e2, data);
  const b2 = Composite.allBodies(e2.world)[0];
  assert.ok(Array.isArray(b2.plugin.manualForces) && b2.plugin.manualForces[0].label === 'G', '手动受力应保留');
  near(b2.plugin.manualForces[0].fy, 19.62, 1e-6, 'fy');
});

console.log(`\n${passed} 项全部通过`);