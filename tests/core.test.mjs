// lab-core.js 核心逻辑测试（Node + matter-js 0.20.0）
// 运行: npm test
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';

LabCore.bindMatter(Matter);
const { Engine, Bodies, Body, Composite } = Matter;
const STEP = 1000 / 60;
const step = (e, n) => { for (let i = 0; i < n; i++) Engine.update(e, STEP); };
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

console.log('lab-core 核心逻辑测试');

/* ---------- 单位制 ---------- */
test('单位换算自洽: 1m≈101.94px, 冲量→N≈35.316', () => {
  near(LabCore.PX_PER_M, 101.9368, 0.01);
  near(LabCore.IMPULSE_TO_N, 35.316, 0.01);
  near(LabCore.VEL_TO_MS, 0.5886, 0.001);
  near(LabCore.PX_PER_M * 9810, 1e6, 100); // SPRING_K_TO_MATTER=1e-6 的依据
});

/* ---------- 几何 ---------- */
test('三角形面积质心 = 顶点均值', () => {
  const v = [{ x: -100, y: 40 }, { x: 100, y: 40 }, { x: -100, y: -40 }];
  const c = LabCore.polygonCentroid(v);
  near(c.x, -100 / 3, 0.01); near(c.y, 40 / 3, 0.01);
});
test('createRampBody 左右斜面均与预览框一致', () => {
  for (const isLeft of [true, false]) {
    const r = LabCore.createRampBody(Matter, 500, 300, 200, 80, isLeft);
    near(r.bounds.min.x, 400, 0.01); near(r.bounds.max.x, 600, 0.01);
    near(r.bounds.min.y, 260, 0.01); near(r.bounds.max.y, 340, 0.01);
  }
});
test('anchorWorld 随物体旋转', () => {
  const b = Bodies.rectangle(0, 0, 40, 40);
  Body.setAngle(b, Math.PI / 2);
  const p = LabCore.anchorWorld(b, { x: 20, y: 0 }, 0);
  near(p.x, 0, 0.01); near(p.y, 20, 0.01);
});

/* ---------- 接触力 / 受力分析 ---------- */
test('静止方块: N≈mg 向上, 含重力 G', () => {
  const e = mkEngine();
  const ground = Bodies.rectangle(0, 400, 2000, 40, { isStatic: true });
  const box = Bodies.rectangle(0, 300, 50, 50, { density: 0.001 });
  Composite.add(e.world, [ground, box]);
  step(e, 180);
  const fs = LabCore.analyzeForces(e, box, { g: 9.81 });
  const G = fs.find(f => f.type === 'gravity');
  const N = fs.find(f => f.type === 'normal');
  assert.ok(G && N, '应含 G 与 N');
  near(G.mag, box.mass * 9.81, 0.01, 'G');
  near(N.mag, box.mass * 9.81, 1.0, 'N');
  assert.ok(N.fy < 0, 'N 应向上');
});
test('30°斜面静止滑块: N=mg·cosθ, 静摩擦沿斜面向上', () => {
  const e = mkEngine();
  const w = 300, h = 173.2, th = Math.atan2(h, w);
  const ramp = LabCore.createRampBody(Matter, 0, 0, w, h, true, { friction: 0.8, frictionStatic: 1.2 });
  const px = -60, py = 0.577 * px;
  const box = Bodies.rectangle(px + 0.5 * 12, py - 0.866 * 12, 60, 24,
    { friction: 0.8, frictionStatic: 1.2, density: 0.001, angle: th });
  Composite.add(e.world, [ramp, box]);
  step(e, 40);
  const fs = LabCore.analyzeForces(e, box, { g: 9.81 });
  const N = fs.find(f => f.type === 'normal');
  const f = fs.find(f => f.type === 'friction');
  const mg = box.mass * 9.81;
  assert.ok(N && f, '应含 N 与静摩擦 f');
  near(N.mag, mg * Math.cos(th), 0.5, 'N');
  near(f.mag, mg * Math.sin(th), 0.8, 'f');
  assert.ok(f.fx < 0 && f.fy < 0, '静摩擦沿斜面向上');
});
test('弹簧拉伸: F=k·Δx 指向对方; 压缩: 背离对方', () => {
  const e = mkEngine(); e.gravity.y = 0;
  const a = Bodies.circle(0, 0, 5, { isStatic: true });
  const b = Bodies.circle(200, 0, 15, { density: 0.001 });
  const c = Matter.Constraint.create({ bodyA: a, bodyB: b, length: 100, stiffness: 0.0001, label: 'spring' });
  c.plugin = { k: 20, c: 0 };
  Composite.add(e.world, [a, b, c]);
  // 拉伸 100px ≈ 0.981m → F≈19.6N 指向 a（-x）
  let fs = LabCore.analyzeForces(e, b, { g: 0 });
  let sp = fs.find(f => f.type === 'spring');
  assert.ok(sp, '拉伸应有弹力');
  near(sp.mag, 20 * 100 / LabCore.PX_PER_M, 0.2, 'F=kΔx');
  assert.ok(sp.fx < 0, '拉伸指向对方');
  // 压缩: b 移到 50px 处
  Body.setPosition(b, { x: 50, y: 0 });
  fs = LabCore.analyzeForces(e, b, { g: 0 });
  sp = fs.find(f => f.type === 'spring');
  assert.ok(sp, '压缩也应有弹力（修复 B8）');
  assert.ok(sp.fx > 0, '压缩背离对方');
});
test('单摆最低点张力 T≈mg+mv²/L（动力学反推）', () => {
  const e = mkEngine();
  const pivot = Bodies.circle(0, 0, 5, { isStatic: true });
  const L = 2 * LabCore.PX_PER_M;
  const bob = Bodies.circle(0, L, 20, { density: 0.001, frictionAir: 0 });
  Body.setMass(bob, 1);
  const rod = Matter.Constraint.create({ bodyA: pivot, bodyB: bob, length: L, stiffness: 0.95, damping: 0, label: 'rod' });
  Composite.add(e.world, [pivot, bob, rod]);
  Body.setVelocity(bob, { x: 3 / LabCore.VEL_TO_MS, y: 0 });
  stepWithForces(e, 8);
  const fs = LabCore.analyzeForces(e, bob, { g: 9.81, accel: bob.plugin._accel });
  const T = fs.find(f => f.type === 'tension');
  assert.ok(T, '应有张力');
  const v = Math.hypot(bob.velocity.x, bob.velocity.y) * LabCore.VEL_TO_MS;
  near(T.mag, 1 * (9.81 + v * v / 2), 3.0, 'T=mg+mv²/L');
});

/* ---------- 自定义力: 弹簧振子周期 ---------- */
test('弹簧振子周期 ≈ 2π√(m/k)（误差<12%）', () => {
  const e = mkEngine();
  const preset = LabCore.PRESETS.find(p => p.id === 'spring');
  preset.build(Matter, e);
  const bob = Composite.allBodies(e.world).find(b => b.label === '振子 1kg');
  const xs = [];
  for (let i = 0; i < 900; i++) {
    LabCore.applyCustomForces(Matter, e, {});
    Engine.update(e, STEP);
    xs.push(bob.position.x);
  }
  // 找极大值点
  const peaks = [];
  for (let i = 2; i < xs.length - 2; i++) {
    if (xs[i] > xs[i - 1] && xs[i] > xs[i + 1] && xs[i] > xs[i - 2] && xs[i] > xs[i + 2]) peaks.push(i);
  }
  assert.ok(peaks.length >= 3, '应有≥3个波峰, 实际' + peaks.length);
  const periods = peaks.slice(1).map((p, i) => (p - peaks[i]) / 60);
  const avg = periods.reduce((a, b) => a + b, 0) / periods.length;
  const theory = 2 * Math.PI * Math.sqrt(1 / 20);
  near(avg, theory, theory * 0.12, '周期');
});

/* ---------- 预设场景物理正确性 ---------- */
test('自由落体: 不同质量同时落地（40步后同一高度）', () => {
  const e = mkEngine();
  LabCore.PRESETS.find(p => p.id === 'freefall').build(Matter, e);
  step(e, 40);
  const balls = Composite.allBodies(e.world).filter(b => b.label.includes('球'));
  near(balls[0].position.y, balls[1].position.y, 1.0, '两球高度');
});
test('碰撞预设: 总动量守恒（|Σp|<0.3）', () => {
  const e = mkEngine();
  LabCore.PRESETS.find(p => p.id === 'collision').build(Matter, e);
  const balls = Composite.allBodies(e.world).filter(b => b.label.startsWith('m'));
  const p0 = balls.reduce((s, b) => s + b.mass * b.velocity.x * LabCore.VEL_TO_MS, 0);
  near(p0, 0, 0.05, '初始总动量');
  stepWithForces(e, 300);
  const p1 = balls.reduce((s, b) => s + b.mass * b.velocity.x * LabCore.VEL_TO_MS, 0);
  near(p1, 0, 0.3, '碰撞后总动量');
});
test('牛顿第二定律: a=F/m（1s 后 v₁≈10, v₂≈5 m/s）', () => {
  const e = mkEngine();
  LabCore.PRESETS.find(p => p.id === 'newton2').build(Matter, e);
  stepWithForces(e, 60);
  const boxes = Composite.allBodies(e.world).filter(b => b.label.startsWith('m='));
  const b1 = boxes.find(b => b.label === 'm=1kg'), b2 = boxes.find(b => b.label === 'm=2kg');
  near(b1.velocity.x * LabCore.VEL_TO_MS, 10, 1.0, 'v₁');
  near(b2.velocity.x * LabCore.VEL_TO_MS, 5, 0.5, 'v₂');
});
test('全部 8 个预设可构建且 120 步后无 NaN', () => {
  for (const p of LabCore.PRESETS) {
    const e = mkEngine();
    p.build(Matter, e);
    stepWithForces(e, 120);
    const bodies = Composite.allBodies(e.world);
    assert.ok(bodies.length >= 2, p.id + ' 应有物体');
    for (const b of bodies) {
      assert.ok(Number.isFinite(b.position.x) && Number.isFinite(b.position.y), p.id + ' 位置 NaN');
      assert.ok(Number.isFinite(b.velocity.x), p.id + ' 速度 NaN');
    }
  }
});

/* ---------- 序列化 / 撤销 ---------- */
test('序列化往返: 物体/约束/属性/弹簧k 完整保留', () => {
  const e = mkEngine();
  LabCore.PRESETS.find(p => p.id === 'demo').build(Matter, e);
  const spr = Matter.Constraint.create({
    bodyA: Composite.allBodies(e.world)[0], bodyB: Composite.allBodies(e.world)[2],
    length: 150, stiffness: 0.0001, label: 'spring',
  });
  spr.plugin = { k: 15, c: 0.2 };
  Composite.add(e.world, spr);
  const data = LabCore.serializeScene(e, { note: 'test' });
  const json = JSON.stringify(data);
  const e2 = mkEngine();
  LabCore.deserializeScene(Matter, e2, JSON.parse(json));
  const b1 = Composite.allBodies(e.world), b2 = Composite.allBodies(e2.world);
  assert.equal(b1.length, b2.length, '物体数');
  const c1 = Composite.allConstraints(e.world), c2 = Composite.allConstraints(e2.world);
  assert.equal(c1.length, c2.length, '约束数');
  const s2 = c2.find(c => c.label === 'spring');
  assert.equal(s2.plugin.k, 15, '弹簧 k');
  near(b2[1].position.x, b1[1].position.x, 0.01, '位置');
  near(b2[1].angle, b1[1].angle, 0.01, '角度');
  assert.equal(e2.gravity.y, e.gravity.y, '重力');
});
test('撤销栈: push/undo/redo/截断/容量', () => {
  const u = new LabCore.UndoStack(3);
  u.push('a'); u.push('b'); u.push('c');
  assert.equal(u.canUndo(), true);
  assert.equal(u.undo(), 'b');
  assert.equal(u.undo(), 'a');
  assert.equal(u.canUndo(), false);
  assert.equal(u.redo(), 'b');
  u.push('d'); // 截断 redo
  assert.equal(u.canRedo(), false);
  u.push('e'); u.push('f'); // 容量 3
  assert.equal(u.stack.length, 3);
  assert.equal(u.current(), 'f');
});
test('斜面克隆保持三角形（修复 B4）', () => {
  const ramp = LabCore.createRampBody(Matter, 0, 0, 200, 80, true);
  const clone = LabCore.cloneBody(Matter, ramp, 30);
  assert.equal(clone.vertices.length, 3, '克隆应为三角形');
  near(clone.bounds.max.x - clone.bounds.min.x, 200, 0.01, '宽');
  near(clone.bounds.max.y - clone.bounds.min.y, 80, 0.01, '高');
});
test('绳索成组: ropeId 贯穿链节与关节', () => {
  const e = mkEngine();
  const a = Bodies.circle(0, 0, 10, { isStatic: true });
  const b = Bodies.circle(200, 0, 10);
  Composite.add(e.world, [a, b]);
  const { ropeId, links } = LabCore.makeRope(Matter, e, a, { x: 0, y: 0 }, { x: 200, y: 0 }, b);
  assert.ok(links.length >= 2);
  assert.ok(links.every(l => l.plugin.ropeId === ropeId));
  const joints = Composite.allConstraints(e.world).filter(c => c.label === 'rope_joint');
  assert.ok(joints.every(j => j.plugin.ropeId === ropeId));
});
test('输入钳制: num/clamp 防御非法值', () => {
  assert.equal(LabCore.num('abc', 5), 5);
  assert.equal(LabCore.num('-3', 5), -3);
  assert.equal(LabCore.clamp(-1, 0.1, 50), 0.1);
  assert.equal(LabCore.clamp(999, 0.1, 50), 50);
});

/* ---------- 空气阻力可控 ---------- */
test('空气阻力默认关: 无阻力时匀速运动不衰减', () => {
  const e = mkEngine(); e.gravity.y = 0;
  const b = Bodies.circle(0, 0, 10, { frictionAir: 0 });
  Composite.add(e.world, b);
  Body.setVelocity(b, { x: 10 / LabCore.VEL_TO_MS, y: 0 });
  stepWithForces(e, 60, { dragOn: false });
  near(b.velocity.x * LabCore.VEL_TO_MS, 10, 0.05, '无阻力应保持 10 m/s');
  const f = LabCore.analyzeForces(e, b, { g: 0, dragOn: false, dragK: 1 });
  assert.ok(!f.some(x => x.type === 'airResistance'), '关闭时不应有阻力箭头');
});
test('线性阻力: 开启后减速且阻力方向与速度相反', () => {
  const e = mkEngine(); e.gravity.y = 0;
  const b = Bodies.circle(0, 0, 10, { frictionAir: 0 });
  Composite.add(e.world, b);
  Body.setVelocity(b, { x: 10 / LabCore.VEL_TO_MS, y: 0 });
  const f = LabCore.analyzeForces(e, b, { g: 0, dragOn: true, dragK: 0.5 * b.mass, dragModel: 'linear' });
  const d = f.find(x => x.type === 'airResistance');
  assert.ok(d && d.fx < 0, '阻力应与 +x 速度反向');
  stepWithForces(e, 60, { dragOn: true, dragPerMass: 0.5, dragModel: 'linear' });
  const v = b.velocity.x * LabCore.VEL_TO_MS;
  assert.ok(v < 9.5 && v > 0, `线性阻力应减速, 实际 ${v}`);
});
test('二次阻力: 阻力大小 ∝ v²', () => {
  const e = mkEngine(); e.gravity.y = 0;
  const b = Bodies.circle(0, 0, 10, { frictionAir: 0 });
  Composite.add(e.world, b);
  const magAt = v => {
    Body.setVelocity(b, { x: v / LabCore.VEL_TO_MS, y: 0 });
    const f = LabCore.analyzeForces(e, b, { g: 0, dragOn: true, dragK: 1, dragModel: 'quadratic' });
    return f.find(x => x.type === 'airResistance').mag;
  };
  const m2 = magAt(2), m4 = magAt(4);
  near(m4 / m2, 4, 0.05, '二次阻力 v 翻倍 → 力 ×4');
});

test('自由落体无阻力: 清零引擎内置 frictionAir 后加速度恒定=g', () => {
  const e = mkEngine();
  const b = Bodies.circle(0, -300, 20); // 默认 frictionAir=0.01（引擎内置阻尼）
  Composite.add(e.world, b);
  const aAt = [];
  for (let i = 0; i < 180; i++) {
    b.frictionAir = 0; // 应用层每步清零，空气阻力唯一由开关控制
    LabCore.applyCustomForces(Matter, e, { dragOn: false });
    Engine.update(e, STEP); LabCore.trackAccel(Matter, e, STEP / 1000);
    if (i === 5 || i === 179) aAt.push(b.plugin._accel.y);
  }
  near(aAt[0], 9.81, 0.05, '早期 a=g');
  near(aAt[1], 9.81, 0.05, '后期 a=g（不随速度衰减）');
});

console.log(`\n${passed} 项全部通过`);
