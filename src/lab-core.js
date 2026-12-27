/* ============================================================
 * Physics Lab · lab-core.js 教学与扩展层
 * 委托 physics-engine/physics-engine.js 完成核心物理
 * （单位 / 几何 / 受力 / 绳滑轮 / 曲面 / CCD / 序列化 / PhysicsWorld）。
 * 本层保留教学 PRESETS、参数化 TEMPLATES、关系曲线、仿真扫描、
 * 受力匹配、撤销栈、事件总线与扩展注册接口。
 * 浏览器: 先加载 <script src="physics-engine/physics-engine.js">，再加载本文件得到 window.LabCore。
 * Node:   require('./lab-core.js') 自动 require ./physics-engine/physics-engine.js。
 * ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./physics-engine/physics-engine.js'));
  else root.LabCore = factory(root.PhysicsEngine);
})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : this), function (PE) {
  'use strict';

  if (!PE) throw new Error('lab-core: 缺少 PhysicsEngine，请先加载 physics-engine/physics-engine.js');

  /* ---------------- 透传 physics-engine 核心 API ---------------- */
  const {
    G0, PX_PER_M, VEL_TO_MS, IMPULSE_TO_N, FORCE_TO_MATTER, SPRING_K_TO_MATTER,
    clamp, num, polygonCentroid, rampVertices, createRampBody, anchorWorld,
    CURVE_DEFAULTS, createCurve, curveFromThreePoints, curveArcBounds, curveParts, setCurve, deleteCurve,
    contactForces, analyzeForces, applyCustomForces, kinematics, trackAccel,
    captureMotion, preventTunneling, localVertices, cloneBody,
    makeRope, ropeParts, ropeInfo, setRopeTuning, rebuildRope, ropeTensions, checkRopeBreak, cutRope,
    ROPE_DEFAULTS, serializeScene, deserializeScene,
    projectDrag, projectVelocity, enforceRopes, makePulley, listPulleys, solvePulleys,
    boxedBounds, screenWallSpecs, SCHEMA_VERSION, bindMatter,
  } = PE;

  // M11 绳材质预设：一键切换棉绳/橡皮绳/钢丝（教学对比弹性与线密度）
  const ROPE_PRESETS = [
    { id: 'cotton', name: '棉绳(轻·不可拉伸)', patch: { stiffness: 1, damping: 0.1, density: 0.1, segLen: 0.16, radius: 4 } },
    { id: 'rubber', name: '橡皮绳(明显伸长)', patch: { stiffness: 0.5, damping: 0.08, density: 0.3, segLen: 0.16, radius: 5 } },
    { id: 'steel', name: '钢丝(重·刚性)', patch: { stiffness: 1, damping: 0.2, density: 3, segLen: 0.12, radius: 3 } },
  ];
  function registerRopePreset(def) {
    if (!def || !def.id || !def.name || !def.patch) throw new Error('registerRopePreset 需 {id,name,patch}');
    if (ROPE_PRESETS.some(p => p.id === def.id)) throw new Error('绳材质 id 重复: ' + def.id);
    ROPE_PRESETS.push(def);
    emit('register', { kind: 'ropePreset', id: def.id });
    return () => { const i = ROPE_PRESETS.findIndex(p => p.id === def.id); if (i >= 0) ROPE_PRESETS.splice(i, 1); };
  }

  /* ---------------- 撤销 / 重做 ---------------- */
  class UndoStack {
    constructor(limit) { this.limit = limit || 50; this.stack = []; this.ptr = -1; }
    push(snapshot) {
      this.stack = this.stack.slice(0, this.ptr + 1);
      this.stack.push(snapshot);
      if (this.stack.length > this.limit) this.stack.shift();
      this.ptr = this.stack.length - 1;
    }
    canUndo() { return this.ptr > 0; }
    canRedo() { return this.ptr < this.stack.length - 1; }
    undo() { if (this.canUndo()) { this.ptr--; return this.stack[this.ptr]; } return null; }
    redo() { if (this.canRedo()) { this.ptr++; return this.stack[this.ptr]; } return null; }
    current() { return this.ptr >= 0 ? this.stack[this.ptr] : null; }
    clear() { this.stack = []; this.ptr = -1; }
  }

  /* ---------------- 教学场景预设 ---------------- */
  function ground(Matter, w) {
    const g = Matter.Bodies.rectangle(0, 400, w || 1000000, 40, { // M42 无限地面：真宽固定静态体（1e6 px≈10km）
      isStatic: true, friction: 0.5, frictionStatic: 0.5, restitution: 0, label: 'ground',
    });
    // Matter setStatic 会把 friction 强写为 1，创建后显式回写设计值
    g.friction = 0.5; g.frictionStatic = 0.5;
    return g;
  }
  function ball(Matter, x, y, r, opts) {
    return Matter.Bodies.circle(x, y, r, Object.assign({
      friction: 0.08, restitution: 0, density: 0.001, label: 'ball',
    }, opts || {}));
  }
  function box(Matter, x, y, w, h, opts) {
    return Matter.Bodies.rectangle(x, y, w, h, Object.assign({
      friction: 0.2, restitution: 0, density: 0.001, label: 'box',
    }, opts || {}));
  }
  function setMass(Matter, b, kg) { Matter.Body.setMass(b, kg); return b; }
  function velMs(Matter, b, vx, vy) {
    Matter.Body.setVelocity(b, { x: vx / VEL_TO_MS, y: vy / VEL_TO_MS }); return b;
  }

  const PRESETS = [
    {
      id: 'demo', name: '综合演示', desc: '斜面、滑块、单摆与地面的综合场景',
      build(Matter, engine) {
        const g = ground(Matter);
        engine.enableSleeping = true; // 压制 Matter 静摩擦蠕滑：近静止滑块休眠（根治见 DEV_GUIDE §24.1 留 D）
        const ramp = createRampBody(Matter, -300, 240, 300, 160, true, { friction: 1.2, frictionStatic: 1.5 });
        const b = ball(Matter, -600, 50, 25, { density: 0.002 }); // 落在斜面左侧地面，避免滚出地面边缘飞走
        // 滑块沿斜面外法线轻放于坡面中段（世界 x=-300；坡面 x∈[-450,-150]），μ=0.8>tanθ≈0.53 应静止
        const th = Math.atan2(160, 300);
        const bx = box(Matter, -300 + Math.sin(th) * 25.5, 160 + Math.tan(th) * 150 - Math.cos(th) * 25.5, 50, 50,
          { friction: 1.2, frictionStatic: 1.5, angle: th, label: '滑块' });
        const pivot = Matter.Bodies.circle(400, 50, 8, { isStatic: true, label: 'pivot' });
        const bob = Matter.Bodies.circle(520, 230, 22, { density: 0.003, friction: 0.01, label: 'pendulum' });
        const rope = Matter.Constraint.create({ bodyA: pivot, bodyB: bob, length: 200, stiffness: 0.95, damping: 0.02, label: 'rod' });
        Matter.Composite.add(engine.world, [g, ramp, b, bx, pivot, bob, rope]);
      },
    },
    {
      id: 'freefall', name: '自由落体', desc: '不同质量两球同时下落——重力加速度与质量无关', follow: '轻球 1kg',
      build(Matter, engine) {
        const g = ground(Matter);
        const b1 = setMass(Matter, ball(Matter, -120, -150, 22, { restitution: 0, label: '轻球 1kg' }), 1);
        const b2 = setMass(Matter, ball(Matter, 120, -150, 34, { restitution: 0, label: '重球 5kg' }), 5);
        Matter.Composite.add(engine.world, [g, b1, b2]);
      },
    },
    {
      id: 'ramp', name: '斜面滑块', desc: '30° 斜面，观察 N=mg·cosθ 与静摩擦 f=mg·sinθ',
      build(Matter, engine) {
        const g = ground(Matter);
        const w = 360, h = w * Math.tan(Math.PI / 6);
        const ramp = createRampBody(Matter, 0, 200, w, h, true, { friction: 0.8, frictionStatic: 1.2 });
        const th = Math.atan2(h, w);
        // 补偿后斜面表面: y = 200 + tanθ·x；滑块沿外法线轻放于 x=-80 处
        const bx = box(Matter, -80 + Math.sin(th) * 14, 200 + Math.tan(th) * -80 - Math.cos(th) * 14, 70, 26,
          { friction: 0.8, frictionStatic: 1.2, angle: th, label: '滑块' });
        Matter.Composite.add(engine.world, [g, ramp, bx]);
      },
    },
    {
      id: 'projectile', name: '平抛运动', desc: '水平初速度 6 m/s，轨迹为抛物线（默认开启轨迹+镜头跟随）', follow: '抛体',
      build(Matter, engine) {
        const g = ground(Matter);
        const plat = Matter.Bodies.rectangle(-350, 100, 160, 16, { isStatic: true, label: 'platform' });
        const b = ball(Matter, -350, 70, 18, { restitution: 0, label: '抛体' });
        velMs(Matter, b, 6, 0);
        b.plugin = { trail: true };
        Matter.Composite.add(engine.world, [g, plat, b]);
      },
    },
    {
      id: 'coaster', name: '凸弧过山车(拱顶失稳)', desc: '球以初速过拱顶：N=mg−mv²/r，速度够大即脱离（默认跟随）', follow: '过山车球', segDeg: 3,
      build(Matter, engine) {
        const g = ground(Matter);
        const r = 2 * PX_PER_M;
        createCurve(Matter, engine, { cx: 0, cy: 200, r, spanDeg: 160, kind: 'hill', friction: 0.02, segDeg: 3 });
        const b = ball(Matter, -6, 200 - r - 16, 14, { restitution: 0, label: '过山车球', friction: 0.02 });
        Matter.Body.setVelocity(b, { x: 3.2 / VEL_TO_MS, y: 0 }); // 3.2 m/s < √(gr)=4.43 → 贴弧滚落；摇杆加大即脱离
        Matter.Composite.add(engine.world, [g, b]);
      },
    },
    {
      id: 'curve', name: '曲面槽(能量守恒)', desc: '圆弧槽内小球往复：最低点速度最大、N>mg，势能与动能互换（定性；60Hz 分段接触有数值耗散，默认跟随）', follow: '曲面球', segDeg: 3,
      build(Matter, engine) {
        const g = ground(Matter);
        const r = 2.5 * PX_PER_M;
        createCurve(Matter, engine, { cx: 0, cy: 300, r, spanDeg: 140, kind: 'valley', segDeg: 3 });
        const th = -70 * Math.PI / 180;
        const cyC = 300 - r;
        const px = Math.sin(th) * r, py = cyC + Math.cos(th) * r;
        const b = ball(Matter, px - Math.sin(th) * 20, py - Math.cos(th) * 20, 18, { restitution: 0, label: '曲面球', friction: 1 });
        Matter.Composite.add(engine.world, [g, b]);
      },
    },
    {
      id: 'pendulum', name: '单摆', desc: '摆长 2m，观察周期与最低点张力 T=mg+mv²/L',
      build(Matter, engine) {
        const g = ground(Matter);
        const pivot = Matter.Bodies.circle(0, -100, 8, { isStatic: true, label: 'pivot' });
        const L = 2 * PX_PER_M;
        const th = Math.PI / 4;
        const bob = Matter.Bodies.circle(L * Math.sin(th), -100 + L * Math.cos(th), 24,
          { density: 0.003, friction: 0.01, frictionAir: 0.0005, label: '摆球' });
        const rod = Matter.Constraint.create({ bodyA: pivot, bodyB: bob, length: L, stiffness: 0.95, damping: 0.005, label: 'rod' });
        Matter.Composite.add(engine.world, [g, pivot, bob, rod]);
      },
    },
    {
      id: 'spring', name: '弹簧振子', desc: 'k=20 N/m，光滑水平面，验证 T=2π√(m/k)',
      build(Matter, engine) {
        const g = ground(Matter);
        g.friction = 0;
        const wall = Matter.Bodies.rectangle(-450, 250, 20, 300, { isStatic: true, label: 'wall' });
        const b = box(Matter, -50, 355, 50, 50, { friction: 0, frictionAir: 0, restitution: 0, label: '振子 1kg' });
        setMass(Matter, b, 1);
        const spr = Matter.Constraint.create({
          bodyA: wall, bodyB: b, pointA: { x: 10, y: 105 }, pointB: { x: -25, y: 0 },
          length: 300, stiffness: 0.0001, damping: 0, label: 'spring',
        });
        spr.plugin = { k: 20, c: 0.1 };
        Matter.Composite.add(engine.world, [g, wall, b, spr]);
      },
    },
    {
      id: 'collision', name: '碰撞与动量', desc: '1kg@+4m/s 对撞 2kg@−2m/s，总动量为零（弹性碰撞）', follow: 'm₁=1kg',
      build(Matter, engine) {
        const g = ground(Matter);
        g.friction = 0;
        const b1 = setMass(Matter, ball(Matter, -300, 357, 22, { friction: 0, frictionAir: 0, restitution: 1, label: 'm₁=1kg' }), 1);
        const b2 = setMass(Matter, ball(Matter, 300, 347, 32, { friction: 0, frictionAir: 0, restitution: 1, label: 'm₂=2kg' }), 2);
        velMs(Matter, b1, 4, 0);
        velMs(Matter, b2, -2, 0);
        Matter.Composite.add(engine.world, [g, b1, b2]);
      },
    },
    {
      id: 'newton2', name: '牛顿第二定律', desc: '相同恒力 10N 拉 1kg 与 2kg 滑块，a=F/m 对比',
      build(Matter, engine) {
        const g = ground(Matter);
        g.friction = 0;
        const b1 = setMass(Matter, box(Matter, -400, 355, 50, 50, { friction: 0, frictionAir: 0, label: 'm=1kg' }), 1);
        const b2 = setMass(Matter, box(Matter, 100, 345, 70, 70, { friction: 0, frictionAir: 0, label: 'm=2kg' }), 2);
        b1.plugin = { fx: 10 };
        b2.plugin = { fx: 10 };
        Matter.Composite.add(engine.world, [g, b1, b2]);
      },
    },
    {
      id: 'pulley', name: '滑轮组(阿特伍德)', desc: '理想定滑轮+不可伸长绳+2kg/1kg：a=(m₁−m₂)g/(m₁+m₂)=3.27m/s²，两侧张力相等=13.1N（滑轮只改方向）',
      build(Matter, engine) {
        const g = ground(Matter);
        const pulley = Matter.Bodies.circle(0, -160, 30, { isStatic: true, label: 'pulley', friction: 0.02 });
        const m1 = setMass(Matter, box(Matter, -30, -60, 40, 40, { friction: 0.1, label: 'm=2kg' }), 2);
        const m2 = setMass(Matter, box(Matter, 30, -60, 40, 40, { friction: 0.1, label: 'm=1kg' }), 1);
        Matter.Composite.add(engine.world, [g, pulley, m1, m2]);
        makePulley(Matter, engine, pulley, m1, m2, { tA: { x: 0, y: -1 }, tB: { x: 0, y: -1 } });
      },
    },
    {
      id: 'ramp-pulley', name: '斜面+滑轮连接体', desc: '光滑30°斜面1kg块经定滑轮连2kg悬挂块：a=(m₂−m₁sinθ)g/(m₁+m₂)=4.9m/s²，T=9.8N（高考经典连接体）',
      build(Matter, engine) {
        const th = Math.PI / 6, w = 360, h = w * Math.tan(th);
        const g = ground(Matter);
        const ramp = createRampBody(Matter, 0, 200, w, h, true, { friction: 0, frictionStatic: 0 });
        const bx = -60 + Math.sin(th) * 14, by = 200 + Math.tan(th) * -60 - Math.cos(th) * 14;
        const block = setMass(Matter, box(Matter, bx, by, 60, 24, { friction: 0, frictionStatic: 0, angle: th, label: 'm=1kg' }), 1);
        // 滑轮沿斜面方向外移抬高：悬挂块不接触斜面侧面，斜面块上滑在测量窗口内不撞滑轮
        const pul = Matter.Bodies.circle(bx - Math.cos(th) * 240, by - Math.sin(th) * 240, 24, { isStatic: true, label: 'pulley', friction: 0.02 });
        const m2 = setMass(Matter, box(Matter, pul.position.x, 120, 40, 40, { friction: 0.1, label: 'm=2kg' }), 2);
        Matter.Composite.add(engine.world, [g, ramp, block, pul, m2]);
        makePulley(Matter, engine, pul, block, m2, { tA: { x: -Math.cos(th), y: -Math.sin(th) }, tB: { x: 0, y: -1 } });
      },
    },
    {
      id: 'atwood-g', name: '阿特伍德测 g', desc: '已知 m₁=3kg/m₂=1kg，读加速度 a 反推 g=a(m₁+m₂)/(m₁−m₂)=9.81——实验测重力加速度',
      build(Matter, engine) {
        const g = ground(Matter);
        const pulley = Matter.Bodies.circle(0, -200, 30, { isStatic: true, label: 'pulley', friction: 0.02 });
        const m1 = setMass(Matter, box(Matter, -30, -80, 40, 40, { friction: 0.1, label: 'm=3kg' }), 3);
        const m2 = setMass(Matter, box(Matter, 30, -80, 40, 40, { friction: 0.1, label: 'm=1kg' }), 1);
        Matter.Composite.add(engine.world, [g, pulley, m1, m2]);
        makePulley(Matter, engine, pulley, m1, m2, { tA: { x: 0, y: -1 }, tB: { x: 0, y: -1 } });
      },
    },
    {
      id: 'ramp-pulley-eq', name: '斜面滑轮·平衡条件', desc: '光滑斜面 m₂=1kg：m₂g=m₁g·sinθ=9.8N → 沿绳合力为零，系统平衡（连接体平衡条件；含摩擦场景请用实体绳搭滑轮）',
      build(Matter, engine) {
        const th = Math.PI / 6, w = 360, h = w * Math.tan(th);
        const g = ground(Matter);
        const ramp = createRampBody(Matter, 0, 200, w, h, true, { friction: 0, frictionStatic: 0 });
        const bx = -60 + Math.sin(th) * 12.5, by = 200 + Math.tan(th) * -60 - Math.cos(th) * 12.5;
        const block = setMass(Matter, box(Matter, bx, by, 60, 24, { friction: 0, frictionStatic: 0, angle: th, label: 'm=2kg' }), 2);
        const pul = Matter.Bodies.circle(bx - Math.cos(th) * 240, by - Math.sin(th) * 240, 24, { isStatic: true, label: 'pulley', friction: 0.02 });
        const m2 = setMass(Matter, box(Matter, pul.position.x, 120, 40, 40, { friction: 0.1, label: 'm=1kg' }), 1);
        Matter.Composite.add(engine.world, [g, ramp, block, pul, m2]);
        makePulley(Matter, engine, pul, block, m2, { tA: { x: -Math.cos(th), y: -Math.sin(th) }, tB: { x: 0, y: -1 } });
      },
    },
  ];

  /* ---------------- M2: 正交分解 / 平衡 / 受力匹配 ---------------- */
  // 沿单位向量 u 分解：返回沿向/法向分量标量与分量矢量
  function decomposeAlong(fx, fy, ux, uy) {
    const L = Math.hypot(ux, uy) || 1; ux /= L; uy /= L;
    const along = fx * ux + fy * uy;
    const ax = along * ux, ay = along * uy;
    return { along, ax, ay, nx: fx - ax, ny: fy - ay, normal: Math.hypot(fx - ax, fy - ay) };
  }
  function balanceOf(forces, tol) {
    let sx = 0, sy = 0;
    (forces || []).forEach(f => { sx += f.fx; sy += f.fy; });
    const mag = Math.hypot(sx, sy);
    return { sumFx: sx, sumFy: sy, mag, balanced: mag <= (tol == null ? 0.5 : tol) };
  }
  // 学生手动受力 vs 真实受力：一对一匹配，区分 正确 ok / 缺力 missing / 多余 extra / 画错 wrong（大小或方向不符）
  function matchForces(student, truth, angTol, magTol) {
    angTol = angTol == null ? 20 : angTol; magTol = magTol == null ? 0.2 : magTol;
    student = Array.isArray(student) ? student : [];
    truth = Array.isArray(truth) ? truth : [];
    const used = new Set(), usedS = new Set(), ok = [], wrong = [], extra = [];
    const angleBetween = (a, b) => {
      const sa = Math.hypot(a.fx, a.fy), sb = Math.hypot(b.fx, b.fy);
      if (sa < 1e-6 || sb < 1e-6) return 180;
      return Math.acos(clamp((a.fx * b.fx + a.fy * b.fy) / (sa * sb), -1, 1)) * 180 / Math.PI;
    };
    student.forEach((s, si) => {
      const sm = Math.hypot(s.fx, s.fy);
      let best = -1, bestScore = Infinity;
      truth.forEach((t, i) => {
        if (used.has(i)) return;
        const tm = Math.hypot(t.fx, t.fy);
        if (sm < 1e-6 || tm < 1e-6) return;
        const ang = angleBetween(s, t), rel = Math.abs(sm - tm) / tm;
        if (ang <= angTol && rel <= magTol) { const score = ang + rel * 100; if (score < bestScore) { bestScore = score; best = i; } }
      });
      if (best >= 0) { used.add(best); usedS.add(si); ok.push({ student: s, truth: truth[best] }); }
    });
    // 未精确匹配的力：若对应某个未用真值（方向接近或标签一致且不过于反向），归入 wrong 并消耗该真值，避免同时报“缺 N”和“多 N”。
    student.forEach((s, si) => {
      if (usedS.has(si)) return;
      const sm = Math.hypot(s.fx, s.fy);
      let best = -1, bestScore = Infinity;
      truth.forEach((t, i) => {
        if (used.has(i)) return;
        const tm = Math.hypot(t.fx, t.fy);
        if (sm < 1e-6 || tm < 1e-6) return;
        const ang = angleBetween(s, t), rel = Math.abs(sm - tm) / tm;
        const sameLabel = s.label && t.label && s.label === t.label;
        if (ang > Math.max(30, angTol * 1.5) && !(sameLabel && ang <= 90)) return;
        const score = ang + rel * 30 - (sameLabel ? 15 : 0);
        if (score < bestScore) { bestScore = score; best = i; }
      });
      if (best < 0) { extra.push(s); return; }
      used.add(best);
      const t = truth[best], tm = Math.hypot(t.fx, t.fy);
      const ang = angleBetween(s, t), rel = tm > 1e-6 ? Math.abs(sm - tm) / tm : 0;
      const kind = ang > angTol && rel > magTol ? 'both' : (ang > angTol ? 'direction' : 'magnitude');
      wrong.push({ student: s, truth: t, label: s.label || t.label, angleDeg: ang, relError: rel, kind });
    });
    const missing = truth.filter((t, i) => !used.has(i) && Math.hypot(t.fx, t.fy) > 0.5);
    return { ok, missing, extra, wrong, correct: missing.length === 0 && extra.length === 0 && wrong.length === 0 };
  }

  /* ---------------- M2: 参数化题目模板 ---------------- */
  const TEMPLATES = [
    {
      id: 'tpl-ramp', name: '斜面滑块', desc: '填 m/θ/μ 生成斜面题，含受力与滑动判断',
      params: [
        { key: 'm', label: '质量 m', unit: 'kg', min: 0.5, max: 10, step: 0.5, def: 2 },
        { key: 'theta', label: '倾角 θ', unit: '°', min: 10, max: 60, step: 5, def: 30 },
        { key: 'mu', label: '摩擦系数 μ', unit: '', min: 0, max: 1, step: 0.05, def: 0.3 },
      ],
      build(Matter, engine, p) {
        const th = p.theta * Math.PI / 180;
        const g = ground(Matter);
        const w = 360, h = w * Math.tan(th);
        const ramp = createRampBody(Matter, 0, 200, w, h, true, { friction: p.mu, frictionStatic: p.mu * 1.5 });
        const bx = box(Matter, -80 + Math.sin(th) * 14, 200 + Math.tan(th) * -80 - Math.cos(th) * 14, 70, 26,
          { friction: p.mu, frictionStatic: p.mu * 1.5, angle: th, label: '滑块 m=' + p.m + 'kg' });
        setMass(Matter, bx, p.m);
        Matter.Composite.add(engine.world, [g, ramp, bx]);
        return { known: [
          { text: 'm=' + p.m + 'kg', x: bx.position.x, y: bx.position.y - 40 },
          { text: 'θ=' + p.theta + '°', x: 120, y: 190 },
          { text: 'μ=' + p.mu, x: -140, y: 190 },
        ], focus: bx };
      },
      problem(p) { return '质量 m=' + p.m + ' kg 的滑块放在倾角 θ=' + p.theta + '°、摩擦系数 μ=' + p.mu + ' 的斜面上（g=9.81 m/s²）。求支持力 N 与摩擦力 f，并判断滑块是否下滑。'; },
      steps(p) {
        const th = p.theta * Math.PI / 180, m = p.m, g = G0;
        const N = m * g * Math.cos(th), down = m * g * Math.sin(th), fmax = p.mu * N;
        const slides = down > fmax;
        const f = slides ? fmax : down;
        const a = slides ? g * (Math.sin(th) - p.mu * Math.cos(th)) : 0;
        return [
          '① 受力：重力 G=mg=' + (m * g).toFixed(1) + ' N（竖直向下）、支持力 N（垂直斜面）、摩擦力 f（沿斜面）。',
          '② 正交分解（沿斜面/垂直斜面）：N=mg·cosθ=' + N.toFixed(1) + ' N；下滑分量 mg·sinθ=' + down.toFixed(1) + ' N。',
          '③ 最大静摩擦 f_max=μN=' + fmax.toFixed(1) + ' N。比较：mg·sinθ ' + (slides ? '>' : '≤') + ' f_max → ' + (slides ? '下滑' : '静止') + '。',
          slides ? '④ 滑动摩擦 f=μN=' + f.toFixed(1) + ' N；加速度 a=g(sinθ−μcosθ)=' + a.toFixed(2) + ' m/s²。'
                 : '④ 静摩擦 f=mg·sinθ=' + f.toFixed(1) + ' N（与下滑分量平衡），a=0。',
        ];
      },
    },
    {
      id: 'tpl-projectile', name: '平抛运动', desc: '填 v₀/h 生成平抛题，含射程与落地速度',
      params: [
        { key: 'v0', label: '初速 v₀', unit: 'm/s', min: 1, max: 15, step: 1, def: 6 },
        { key: 'h', label: '高度 h', unit: 'm', min: 1, max: 8, step: 0.5, def: 3 },
      ],
      build(Matter, engine, p) {
        const g = ground(Matter);
        const py = 380 - p.h * PX_PER_M;
        const plat = Matter.Bodies.rectangle(-350, py, 160, 16, { isStatic: true, label: 'platform' });
        const b = ball(Matter, -268, py - 30, 18, { restitution: 0, label: '抛体' });
        velMs(Matter, b, p.v0, 0);
        b.plugin = { trail: true };
        Matter.Composite.add(engine.world, [g, plat, b]);
        return { known: [
          { text: 'v₀=' + p.v0 + 'm/s', x: -268, y: py - 60 },
          { text: 'h=' + p.h + 'm', x: -250, y: (py + 380) / 2 },
        ], focus: b };
      },
      problem(p) { return '从高 h=' + p.h + ' m 的平台以 v₀=' + p.v0 + ' m/s 水平抛出一小球（忽略空气阻力，g=9.81 m/s²）。求落地时间 t、水平射程 x 与落地速度大小。'; },
      steps(p) {
        const t = Math.sqrt(2 * p.h / G0), x = p.v0 * t, vy = G0 * t, v = Math.hypot(p.v0, vy);
        return [
          '① 分解：水平匀速 v₀=' + p.v0 + ' m/s；竖直自由落体。',
          '② 落地时间由 h=½gt² → t=√(2h/g)=' + t.toFixed(2) + ' s。',
          '③ 水平射程 x=v₀t=' + x.toFixed(2) + ' m。',
          '④ 落地竖直分速 vy=gt=' + vy.toFixed(2) + ' m/s；合速度 v=√(v₀²+vy²)=' + v.toFixed(2) + ' m/s。',
        ];
      },
    },
    {
      id: 'tpl-pendulum', name: '单摆', desc: '填 L/m/θ₀ 生成单摆题，含周期与最低点张力',
      params: [
        { key: 'L', label: '摆长 L', unit: 'm', min: 0.5, max: 4, step: 0.5, def: 2 },
        { key: 'm', label: '摆球 m', unit: 'kg', min: 0.5, max: 5, step: 0.5, def: 1 },
        { key: 'theta0', label: '初摆角 θ₀', unit: '°', min: 10, max: 60, step: 5, def: 45 },
      ],
      build(Matter, engine, p) {
        const g = ground(Matter);
        const pivot = Matter.Bodies.circle(0, -100, 8, { isStatic: true, label: 'pivot' });
        const L = p.L * PX_PER_M, th = p.theta0 * Math.PI / 180;
        const bob = Matter.Bodies.circle(L * Math.sin(th), -100 + L * Math.cos(th), 24,
          { density: 0.003, friction: 0.01, frictionAir: 0.0005, label: '摆球 m=' + p.m + 'kg' });
        setMass(Matter, bob, p.m);
        const rod = Matter.Constraint.create({ bodyA: pivot, bodyB: bob, length: L, stiffness: 0.95, damping: 0.005, label: 'rod' });
        Matter.Composite.add(engine.world, [g, pivot, bob, rod]);
        return { known: [
          { text: 'L=' + p.L + 'm', x: L * Math.sin(th) / 2 + 30, y: -100 + L * Math.cos(th) / 2 },
          { text: 'θ₀=' + p.theta0 + '°', x: 40, y: -60 },
          { text: 'm=' + p.m + 'kg', x: bob.position.x, y: bob.position.y - 40 },
        ], focus: bob };
      },
      problem(p) { return '摆长 L=' + p.L + ' m、摆球质量 m=' + p.m + ' kg，从摆角 θ₀=' + p.theta0 + '° 静止释放（g=9.81 m/s²）。求小角近似周期 T 与最低点绳的张力。'; },
      steps(p) {
        const T = 2 * Math.PI * Math.sqrt(p.L / G0);
        const th = p.theta0 * Math.PI / 180;
        const v = Math.sqrt(2 * G0 * p.L * (1 - Math.cos(th)));
        const Tb = p.m * G0 + p.m * v * v / p.L;
        return [
          '① 小角近似周期 T=2π√(L/g)=' + T.toFixed(2) + ' s（与 m 无关）。',
          '② 能量守恒求最低点速度：½mv²=mgL(1−cosθ₀) → v=' + v.toFixed(2) + ' m/s。',
          '③ 最低点牛顿第二定律：T−mg=mv²/L → T=mg+mv²/L=' + Tb.toFixed(1) + ' N。',
        ];
      },
    },
    {
      id: 'tpl-curve', name: '圆弧槽压力', desc: '填 m/r/μ 生成圆弧槽题，含槽底速度与向心支持力',
      params: [
        { key: 'm', label: '球质量 m', unit: 'kg', min: 0.5, max: 5, step: 0.5, def: 1 },
        { key: 'r', label: '槽半径 r', unit: 'm', min: 1, max: 4, step: 0.5, def: 2.5 },
        { key: 'mu', label: '摩擦系数 μ', unit: '', min: 0, max: 0.5, step: 0.05, def: 0 },
      ],
      build(Matter, engine, p) {
        const g = ground(Matter);
        const r = p.r * PX_PER_M;
        createCurve(Matter, engine, { cx: 0, cy: 300, r, spanDeg: 140, kind: 'valley', friction: p.mu, segDeg: 3 });
        const th = -70 * Math.PI / 180, cyC = 300 - r;
        const px = Math.sin(th) * r, py = cyC + Math.cos(th) * r;
        const b = ball(Matter, px - Math.sin(th) * 20, py - Math.cos(th) * 20, 18, { restitution: 0, label: '球 m=' + p.m + 'kg', friction: 1 });
        setMass(Matter, b, p.m);
        Matter.Composite.add(engine.world, [g, b]);
        return { known: [
          { text: 'm=' + p.m + 'kg', x: b.position.x, y: b.position.y - 40 },
          { text: 'r=' + p.r + 'm', x: 60, y: 300 - r / 2 },
          { text: 'μ=' + p.mu, x: -120, y: 320 },
        ], focus: b };
      },
      problem(p) { return '半径 r=' + p.r + ' m 的圆弧槽，质量 m=' + p.m + ' kg 的小球从与竖直方向成 70° 的槽缘静止释放（g=9.81 m/s²，摩擦 μ=' + p.mu + '）。求理想(μ=0)时槽底速度与槽底支持力；并讨论 μ>0 时回摆高度如何变。'; },
      steps(p) {
        const th = 70 * Math.PI / 180, h = p.r * (1 - Math.cos(th));
        const v = Math.sqrt(2 * G0 * h);
        const N = p.m * G0 + p.m * v * v / p.r;
        return [
          '① 释放点相对槽底高度 h=r(1−cos70°)=' + h.toFixed(2) + ' m。',
          '② 理想能量守恒 ½mv²=mgh → v=√(2gh)=' + v.toFixed(2) + ' m/s。',
          '③ 槽底向心：N−mg=mv²/r → N=mg+mv²/r=mg(3−2cos70°)=' + N.toFixed(1) + ' N（>mg）。',
          p.mu > 0 ? '④ μ=' + p.mu + '>0：摩擦耗散机械能，回摆高度逐次降低（仿真定性观察；60Hz 分段接触另有数值耗散）。'
                   : '④ μ=0：理想回摆应回到释放高度（仿真为定性演示，定量耗散见 DEV_GUIDE §35）。',
        ];
      },
    },
  ];


  /* ---------------- 扩展平台（M4）：注册 + 事件总线 ----------------
   * 开发者可注册自定义预设/模板/力类型，并订阅生命周期事件。
   * 注册即生效：应用层预设/模板弹窗每次打开重建列表。 */
  // coach:msg（M50）：AI 面板/导师面板每条对话消息 {source:'ai-panel'|'agent-lab', role, passive}，供 quest 等按事件判定而非数 DOM
  const EVENTS = ['preset:load', 'template:load', 'scene:load', 'scene:export', 'scene:save', 'select', 'step', 'force:change', 'register', 'coach:msg'];
  const _listeners = {};
  function on(evt, fn) {
    if (EVENTS.indexOf(evt) < 0) throw new Error('未知事件: ' + evt + '（可用: ' + EVENTS.join(',') + '）');
    (_listeners[evt] = _listeners[evt] || []).push(fn);
    return () => off(evt, fn);
  }
  function off(evt, fn) {
    const a = _listeners[evt]; if (!a) return;
    const i = a.indexOf(fn); if (i >= 0) a.splice(i, 1);
  }
  function emit(evt, payload) {
    (_listeners[evt] || []).slice().forEach(fn => { try { fn(payload); } catch (e) { /* 插件异常不拖垮主程序 */ } });
  }
  function registerPreset(def) {
    if (!def || !def.id || !def.name || typeof def.build !== 'function') throw new Error('registerPreset 需 {id,name,build}');
    if (PRESETS.some(p => p.id === def.id)) throw new Error('预设 id 重复: ' + def.id);
    PRESETS.push(Object.assign({ desc: '' }, def));
    emit('register', { kind: 'preset', id: def.id });
    return () => { const i = PRESETS.findIndex(p => p.id === def.id); if (i >= 0) PRESETS.splice(i, 1); };
  }
  function registerTemplate(def) {
    if (!def || !def.id || !def.name || !def.params || typeof def.build !== 'function' || typeof def.problem !== 'function' || typeof def.steps !== 'function')
      throw new Error('registerTemplate 需 {id,name,params,build,problem,steps}');
    if (TEMPLATES.some(t => t.id === def.id)) throw new Error('模板 id 重复: ' + def.id);
    TEMPLATES.push(def);
    emit('register', { kind: 'template', id: def.id });
    return () => { const i = TEMPLATES.findIndex(t => t.id === def.id); if (i >= 0) TEMPLATES.splice(i, 1); };
  }
  function registerRelation(def) {
    if (!def || !def.id || !def.name || !def.x || !def.y || typeof def.fn !== 'function') throw new Error('registerRelation 需 {id,name,x,y,fn}');
    if (RELATIONS.some(r => r.id === def.id)) throw new Error('关系 id 重复: ' + def.id);
    RELATIONS.push(Object.assign({ formula: '', params: [] }, def));
    emit('register', { kind: 'relation', id: def.id });
    return () => { const i = RELATIONS.findIndex(r => r.id === def.id); if (i >= 0) RELATIONS.splice(i, 1); };
  }
  const FORCE_TYPES = ['gravity', 'normal', 'friction', 'tension', 'spring', 'drag', 'applied'];
  function registerForceType(def) {
    if (!def || !def.id || !def.label) throw new Error('registerForceType 需 {id,label}');
    if (FORCE_TYPES.indexOf(def.id) < 0) FORCE_TYPES.push(def.id);
    emit('register', { kind: 'force', id: def.id });
    return def.id;
  }

  /* ---------------- M7 关系图线：物理量目录 + 关系函数库 ---------------- */
  // 实时图采样目录。ctx = { t, x0, y0, groundY, forces }；竖直方向一律"向上为正"
  function forceMag(forces, type) { const f = (forces || []).find(f => f.type === type); return f ? f.mag : 0; }
  const QUANTITIES = [
    { key: 't', label: '时间 t', unit: 's', get: (b, c) => c.t },
    { key: 'x', label: '水平位移 x', unit: 'm', get: (b, c) => (b.position.x - c.x0) / PX_PER_M },
    { key: 'y', label: '竖直位移 y(上+)', unit: 'm', get: (b, c) => (c.y0 - b.position.y) / PX_PER_M },
    { key: 'h', label: '离地高度 h', unit: 'm', get: (b, c) => Math.max(0, (c.groundY - b.position.y) / PX_PER_M) },
    { key: 'vx', label: '水平速度 vx', unit: 'm/s', get: b => b.velocity.x * VEL_TO_MS },
    { key: 'vy', label: '竖直速度 vy(上+)', unit: 'm/s', get: b => -b.velocity.y * VEL_TO_MS },
    { key: 'v', label: '速率 v', unit: 'm/s', get: b => kinematics(b).speed },
    { key: 'a', label: '加速度 a', unit: 'm/s²', get: b => kinematics(b).aMag },
    { key: 'Ek', label: '动能 Ek', unit: 'J', get: b => kinematics(b).ke },
    { key: 'Ep', label: '重力势能 Ep', unit: 'J', get: (b, c) => b.mass * G0 * Math.max(0, (c.groundY - b.position.y) / PX_PER_M) },
    { key: 'E', label: '机械能 E', unit: 'J', get: (b, c) => kinematics(b).ke + b.mass * G0 * Math.max(0, (c.groundY - b.position.y) / PX_PER_M) },
    { key: 'p', label: '动量 p', unit: 'kg·m/s', get: b => b.mass * kinematics(b).speed },
    { key: 'N', label: '支持力 N', unit: 'N', get: (b, c) => forceMag(c.forces, 'normal') },
    { key: 'f', label: '摩擦力 f', unit: 'N', get: (b, c) => forceMag(c.forces, 'friction') },
    { key: 'T', label: '张力 T', unit: 'N', get: (b, c) => forceMag(c.forces, 'tension') },
    { key: 'Fnet', label: '合力 F合', unit: 'N', get: (b, c) => balanceOf(c.forces).mag },
    { key: 'theta', label: '转角 θ', unit: '°', get: b => b.angle * 180 / Math.PI },
  ];
  function sampleQuantity(key, body, ctx) { const q = QUANTITIES.find(q => q.key === key); return q ? q.get(body, ctx) : NaN; }

  function rel(id, name, formula, x, y, params, fn) { return { id, name, formula, x, y, params, fn }; }
  const RAD = Math.PI / 180;
  // 关系函数库："一个量变，另一个量怎么变"。x 为自变量扫描区间，params 为可调常量
  const RELATIONS = [
    rel('n2-aF', '牛二 a–F（m 一定）', 'a = F / m', { key: 'F', label: '合力 F', unit: 'N', min: 0, max: 20 }, { label: '加速度 a', unit: 'm/s²' }, [{ key: 'm', label: '质量 m', unit: 'kg', min: 0.5, max: 10, step: 0.5, def: 2 }], (p, x) => x / p.m),
    rel('n2-am', '牛二 a–m（F 一定）', 'a = F / m', { key: 'm', label: '质量 m', unit: 'kg', min: 0.5, max: 10 }, { label: '加速度 a', unit: 'm/s²' }, [{ key: 'F', label: '合力 F', unit: 'N', min: 1, max: 20, step: 1, def: 10 }], (p, x) => p.F / x),
    rel('ff-vt', '自由落体 v–t', 'v = g t', { key: 't', label: '时间 t', unit: 's', min: 0, max: 5 }, { label: '速度 v', unit: 'm/s' }, [], (p, x) => G0 * x),
    rel('ff-ht', '自由落体 h–t', 'h = ½ g t²', { key: 't', label: '时间 t', unit: 's', min: 0, max: 5 }, { label: '下落高度 h', unit: 'm' }, [], (p, x) => 0.5 * G0 * x * x),
    rel('ff-vh', '自由落体 v–h', 'v = √(2 g h)', { key: 'h', label: '下落高度 h', unit: 'm', min: 0, max: 20 }, { label: '速度 v', unit: 'm/s' }, [], (p, x) => Math.sqrt(2 * G0 * x)),
    rel('ua-vt', '匀变速 v–t', 'v = v₀ + a t', { key: 't', label: '时间 t', unit: 's', min: 0, max: 5 }, { label: '速度 v', unit: 'm/s' }, [{ key: 'v0', label: '初速 v₀', unit: 'm/s', min: -10, max: 10, step: 1, def: 0 }, { key: 'a', label: '加速度 a', unit: 'm/s²', min: -10, max: 10, step: 0.5, def: 2 }], (p, x) => p.v0 + p.a * x),
    rel('ua-st', '匀变速 s–t', 's = v₀ t + ½ a t²', { key: 't', label: '时间 t', unit: 's', min: 0, max: 5 }, { label: '位移 s', unit: 'm' }, [{ key: 'v0', label: '初速 v₀', unit: 'm/s', min: -10, max: 10, step: 1, def: 0 }, { key: 'a', label: '加速度 a', unit: 'm/s²', min: -10, max: 10, step: 0.5, def: 2 }], (p, x) => p.v0 * x + 0.5 * p.a * x * x),
    rel('spr-Fx', '胡克 F–Δx', 'F = k Δx', { key: 'dx', label: '形变量 Δx', unit: 'm', min: 0, max: 0.5 }, { label: '弹力 F', unit: 'N' }, [{ key: 'k', label: '劲度 k', unit: 'N/m', min: 10, max: 200, step: 10, def: 50 }], (p, x) => p.k * x),
    rel('pend-TL', '单摆 T–L', 'T = 2π√(L/g)', { key: 'L', label: '摆长 L', unit: 'm', min: 0.1, max: 2 }, { label: '周期 T', unit: 's' }, [], (p, x) => 2 * Math.PI * Math.sqrt(x / G0)),
    rel('proj-Rθ', '平抛/斜抛射程 R–θ', 'R = v₀² sin2θ / g', { key: 'th', label: '抛射角 θ', unit: '°', min: 0, max: 90 }, { label: '射程 R', unit: 'm' }, [{ key: 'v0', label: '初速 v₀', unit: 'm/s', min: 2, max: 20, step: 1, def: 10 }], (p, x) => p.v0 * p.v0 * Math.sin(2 * x * RAD) / G0),
    rel('proj-Hθ', '斜抛射高 H–θ', 'H = v₀² sin²θ / (2g)', { key: 'th', label: '抛射角 θ', unit: '°', min: 0, max: 90 }, { label: '射高 H', unit: 'm' }, [{ key: 'v0', label: '初速 v₀', unit: 'm/s', min: 2, max: 20, step: 1, def: 10 }], (p, x) => p.v0 * p.v0 * Math.pow(Math.sin(x * RAD), 2) / (2 * G0)),
    rel('fric-fN', '滑动摩擦 f–N', 'f = μ N', { key: 'N', label: '正压力 N', unit: 'N', min: 0, max: 100 }, { label: '摩擦力 f', unit: 'N' }, [{ key: 'mu', label: '摩擦因数 μ', unit: '', min: 0, max: 1, step: 0.05, def: 0.3 }], (p, x) => p.mu * x),
    rel('ramp-aθ', '斜面下滑 a–θ', 'a = g(sinθ − μcosθ)', { key: 'th', label: '倾角 θ', unit: '°', min: 0, max: 90 }, { label: '加速度 a', unit: 'm/s²' }, [{ key: 'mu', label: '摩擦因数 μ', unit: '', min: 0, max: 1, step: 0.05, def: 0.2 }], (p, x) => Math.max(0, G0 * (Math.sin(x * RAD) - p.mu * Math.cos(x * RAD)))),
    rel('ek-v', '动能 Ek–v', 'Ek = ½ m v²', { key: 'v', label: '速率 v', unit: 'm/s', min: 0, max: 10 }, { label: '动能 Ek', unit: 'J' }, [{ key: 'm', label: '质量 m', unit: 'kg', min: 0.5, max: 10, step: 0.5, def: 1 }], (p, x) => 0.5 * p.m * x * x),
    rel('p-v', '动量 p–v', 'p = m v', { key: 'v', label: '速率 v', unit: 'm/s', min: 0, max: 10 }, { label: '动量 p', unit: 'kg·m/s' }, [{ key: 'm', label: '质量 m', unit: 'kg', min: 0.5, max: 10, step: 0.5, def: 1 }], (p, x) => p.m * x),
    rel('cent-Fv', '向心力 F–v', 'F = m v² / r', { key: 'v', label: '速率 v', unit: 'm/s', min: 0, max: 10 }, { label: '向心力 F', unit: 'N' }, [{ key: 'm', label: '质量 m', unit: 'kg', min: 0.5, max: 10, step: 0.5, def: 1 }, { key: 'r', label: '半径 r', unit: 'm', min: 0.5, max: 5, step: 0.5, def: 2 }], (p, x) => p.m * x * x / p.r),
  ];
  function relationCurve(id, params, n) {
    const r = RELATIONS.find(r => r.id === id);
    if (!r) return null;
    const p = {};
    r.params.forEach(q => { p[q.key] = params && params[q.key] != null ? params[q.key] : q.def; });
    const N = n || 120, pts = [];
    for (let i = 0; i <= N; i++) {
      const x = r.x.min + (r.x.max - r.x.min) * i / N;
      const y = r.fn(p, x);
      if (isFinite(y)) pts.push({ x, y });
    }
    return { rel: r, params: p, points: pts };
  }

  /* ---------------- M39 仿真扫描：headless 实测点 vs 解析曲线 ----------------
   * 每个样本使用全新 Engine；步进顺序与 app/MCP 完全一致。
   * 仅登记可定义明确测量口径的关系，其他关系仍保留纯解析扫描。 */
  const SIMULATION_SCANS = {
    'n2-aF': { label: '牛二：水平恒力加速度', domain: { min: 0, max: 20 }, defaultSamples: 9 },
    'n2-am': { label: '牛二：质量与加速度', domain: { min: 0.5, max: 10 }, defaultSamples: 9 },
    'ff-vt': { label: '自由落体：速度', domain: { min: 0, max: 5 }, defaultSamples: 9 },
    'ff-ht': { label: '自由落体：下落高度', domain: { min: 0, max: 5 }, defaultSamples: 9 },
    'ff-vh': { label: '自由落体：落地速度', domain: { min: 0.2, max: 20 }, defaultSamples: 9 },
    'ramp-aθ': { label: '斜面：沿斜面加速度', domain: { min: 5, max: 60 }, defaultSamples: 9 },
    'pend-TL': { label: '单摆：小角周期', domain: { min: 0.5, max: 2 }, defaultSamples: 7 },
    'proj-Rθ': { label: '斜抛：同高度射程', domain: { min: 15, max: 85 }, defaultSamples: 9 },
    'proj-Hθ': { label: '斜抛：最大高度', domain: { min: 15, max: 85 }, defaultSamples: 9 },
  };
  function scanStep(Matter, engine) {
    // 与页面、MCP、PhysicsWorld 共用唯一物理步进管线（扫描工况固定关空气阻力）
    PE.stepSimulation(Matter, engine, { dt: 1000 / 60, airDrag: { on: false }, snapshot: false });
  }
  function scanNewton2(Matter, relationId, x, params) {
    const engine = Matter.Engine.create(); engine.gravity.y = 0;
    const m = relationId === 'n2-am' ? x : params.m;
    const F = relationId === 'n2-aF' ? x : params.F;
    const b = Matter.Bodies.rectangle(0, 0, 40, 40, { frictionAir: 0, label: 'scan-n2' });
    setMass(Matter, b, m); b.plugin.fx = F;
    Matter.Composite.add(engine.world, b);
    let v0 = 0;
    for (let i = 0; i < 45; i++) {
      if (i === 15) v0 = b.velocity.x * VEL_TO_MS;
      scanStep(Matter, engine);
    }
    const a = (b.velocity.x * VEL_TO_MS - v0) / (30 / 60);
    Matter.Composite.clear(engine.world, false); Matter.Engine.clear(engine);
    return Math.abs(a) < 1e-8 ? 0 : a;
  }
  function scanFreefall(Matter, relationId, x) {
    const engine = Matter.Engine.create(); engine.gravity.y = 1;
    const b = Matter.Bodies.circle(0, 0, 12, { frictionAir: 0, restitution: 0, label: 'scan-freefall' });
    Matter.Composite.add(engine.world, b);
    let y = 0, prevY = 0, prevV = 0;
    if (relationId === 'ff-vh') {
      const target = x * PX_PER_M;
      for (let i = 0; i < 600 && b.position.y < target; i++) {
        prevY = b.position.y; prevV = b.velocity.y * VEL_TO_MS; scanStep(Matter, engine);
      }
      const v1 = b.velocity.y * VEL_TO_MS, f = clamp((target - prevY) / ((b.position.y - prevY) || 1), 0, 1);
      y = prevV + (v1 - prevV) * f;
    } else {
      const steps = Math.round(x * 60);
      for (let i = 0; i < steps; i++) scanStep(Matter, engine);
      y = relationId === 'ff-vt' ? b.velocity.y * VEL_TO_MS : b.position.y / PX_PER_M;
    }
    Matter.Composite.clear(engine.world, false); Matter.Engine.clear(engine);
    return Math.abs(y) < 1e-8 ? 0 : y;
  }
  function scanRamp(Matter, x, params) {
    const engine = Matter.Engine.create(); engine.gravity.y = 1;
    const th = x * RAD, w = 900, h = w * Math.tan(th);
    // 足够长的独立斜面避免样本尚未测完就离开坡面；不放地面，排除无关接触。
    const ramp = createRampBody(Matter, 0, 0, w, h, true, { friction: params.mu, frictionStatic: params.mu * 1.5, restitution: 0 });
    const px = -w / 4, py = -h / 4;
    const b = Matter.Bodies.rectangle(px + Math.sin(th) * 10.5, py - Math.cos(th) * 10.5, 50, 20,
      { friction: params.mu, frictionStatic: params.mu * 1.5, restitution: 0, angle: th, label: 'scan-ramp' });
    setMass(Matter, b, 2); Matter.Composite.add(engine.world, [ramp, b]);
    // 沿斜面向下的单位向量是 (cosθ,sinθ)，不是法线 (sinθ,−cosθ)。
    let v0 = 0;
    for (let i = 0; i < 40; i++) {
      if (i === 12) v0 = (b.velocity.x * Math.cos(th) + b.velocity.y * Math.sin(th)) * VEL_TO_MS;
      scanStep(Matter, engine);
    }
    const v1 = (b.velocity.x * Math.cos(th) + b.velocity.y * Math.sin(th)) * VEL_TO_MS;
    let a = (v1 - v0) / (28 / 60);
    if (Math.abs(a) < 0.02 || params.mu >= Math.tan(th)) a = 0;
    Matter.Composite.clear(engine.world, false); Matter.Engine.clear(engine);
    return a;
  }
  function scanPendulum(Matter, L) {
    const engine = Matter.Engine.create(); engine.gravity.y = 1;
    const built = TEMPLATES.find(t => t.id === 'tpl-pendulum').build(Matter, engine, { L, m: 1, theta0: 8 });
    const b = built.focus, crossings = [];
    let px = b.position.x;
    for (let i = 1; i <= 1200 && crossings.length < 2; i++) {
      scanStep(Matter, engine);
      const nx = b.position.x;
      if ((px > 0 && nx <= 0) || (px < 0 && nx >= 0)) crossings.push((i - 1 + Math.abs(px) / ((Math.abs(px) + Math.abs(nx)) || 1)) / 60);
      px = nx;
    }
    Matter.Composite.clear(engine.world, false); Matter.Engine.clear(engine);
    if (crossings.length < 2) throw new Error('单摆周期测量超时');
    return 2 * (crossings[1] - crossings[0]);
  }
  function scanProjectile(Matter, relationId, angle, params) {
    const engine = Matter.Engine.create(); engine.gravity.y = 1;
    const b = Matter.Bodies.circle(0, 0, 8, { frictionAir: 0, restitution: 0, label: 'scan-projectile' });
    const th = angle * RAD, v = params.v0 / VEL_TO_MS;
    Matter.Body.setVelocity(b, { x: v * Math.cos(th), y: -v * Math.sin(th) });
    Matter.Composite.add(engine.world, b);
    let minY = 0, prev = { x: 0, y: 0 };
    for (let i = 1; i <= 900; i++) {
      prev = { x: b.position.x, y: b.position.y }; scanStep(Matter, engine);
      minY = Math.min(minY, b.position.y);
      if (relationId === 'proj-Rθ' && i > 2 && b.position.y >= 0 && b.velocity.y > 0) {
        const f = clamp(-prev.y / ((b.position.y - prev.y) || 1), 0, 1);
        const range = (prev.x + (b.position.x - prev.x) * f) / PX_PER_M;
        Matter.Composite.clear(engine.world, false); Matter.Engine.clear(engine);
        return range;
      }
    }
    const result = relationId === 'proj-Hθ' ? -minY / PX_PER_M : NaN;
    Matter.Composite.clear(engine.world, false); Matter.Engine.clear(engine);
    if (!isFinite(result)) throw new Error('抛体测量超时');
    return result;
  }
  function simulateScan(Matter, relationId, params, opts) {
    if (!Matter || !Matter.Engine) throw new Error('simulateScan 需要 Matter');
    const spec = SIMULATION_SCANS[relationId], rel = RELATIONS.find(r => r.id === relationId);
    if (!spec || !rel) throw new Error('该关系暂不支持仿真扫描: ' + relationId);
    opts = opts || {}; params = params || {};
    const p = {}; rel.params.forEach(q => { p[q.key] = params[q.key] != null ? num(params[q.key], q.def) : q.def; });
    if (relationId === 'ramp-aθ' && Math.abs(p.mu) > 1e-9)
      throw new Error('带摩擦斜面受 Matter 静摩擦锁定影响，暂不输出失真实测点；请先设 μ=0，根治依赖约束-接触同环求解。');
    const count = Math.round(clamp(opts.samples == null ? spec.defaultSamples : opts.samples, 3, 21));
    const lo = opts.min != null ? num(opts.min, spec.domain.min) : spec.domain.min;
    const hi = opts.max != null ? num(opts.max, spec.domain.max) : spec.domain.max;
    if (!(hi > lo)) throw new Error('仿真扫描区间无效');
    const points = [], errors = [], started = Date.now();
    for (let i = 0; i < count; i++) {
      const x = lo + (hi - lo) * i / (count - 1);
      try {
        let y;
        if (relationId === 'n2-aF' || relationId === 'n2-am') y = scanNewton2(Matter, relationId, x, p);
        else if (relationId.indexOf('ff-') === 0) y = scanFreefall(Matter, relationId, x);
        else if (relationId === 'ramp-aθ') y = scanRamp(Matter, x, p);
        else if (relationId === 'pend-TL') y = scanPendulum(Matter, x);
        else y = scanProjectile(Matter, relationId, x, p);
        if (!isFinite(y)) throw new Error('测量值非有限数');
        const expected = rel.fn(p, x), error = Math.abs(y - expected);
        points.push({ x, y, expected, error, relativeError: Math.abs(expected) > 1e-8 ? error / Math.abs(expected) : error });
      } catch (e) { errors.push({ x, message: e.message || String(e) }); }
      if (typeof opts.onProgress === 'function') opts.onProgress(i + 1, count);
    }
    return { relationId, label: spec.label, params: p, points, errors, samples: count, elapsedMs: Date.now() - started };
  }

  function clampInfiniteCam(cam, zoom, groundY, W, H, margin) {
    const m = margin == null ? 160 : margin;
    const minY = H - m - groundY * zoom;
    return { x: cam.x, y: Math.max(cam.y, minY), zoom: zoom };
  }

  /* ---------------- 受力比例平滑（显示层，不改物理数值） ----------------
   * 问题：自动档 px/N = 目标长度 / 本帧最大力。球落地那一两帧接触力冲到几百 N，
   * 比例瞬间塌到下限，整屏箭头跟着抽搐；下一帧又弹回去。
   * 解法：比例不看"本帧最大力"，而看**最近 window 秒里的高分位力**（p85）。
   *   1) 时间窗高分位：一两帧的冲击尖峰在窗口里只占 2~5%，抬不动 p85；
   *      持续的大力（支持力、张力）在 ~0.6s 内自然接管比例。窗口按时间算，
   *      所以 30Hz / 120Hz 表现一致（刷新率上限可调不影响手感）。
   *   2) 对数域缓动：比例是乘性量，log 域趋近才不会"大比例慢、小比例快"。
   *   3) 死区（保持语义）：与目标相差 <0.8% 时**沿用旧值不动**，不是吸附到目标——
   *      吸附会让 ±0.5% 的力波动照样传成比例抖动。稳态误差因此 ≤0.8%，肉眼不可见。
   * 手动档完全 bypass。被忽略的尖峰其箭头仍照实画，只是长度受 maxLen 截断，
   * 不会为了"画面好看"把真实力值改小。 */
  const FORCE_SCALE_CFG = { budget: 140, min: 0.5, max: 40, window: 0.75, pct: 0.85, ease: 0.22, dead: 0.008, floor: 0.01 };
  function createForceScale(opts) {
    const cfg = Object.assign({}, FORCE_SCALE_CFG, opts || {});
    let hist = [], clock = 0, value = clamp(cfg.budget / 2.2, cfg.min, cfg.max), inited = false;
    function percentile() {
      if (!hist.length) return cfg.floor;
      const arr = hist.map(h => h.m).sort((a, b) => a - b);
      const i = Math.min(arr.length - 1, Math.max(0, Math.floor(cfg.pct * arr.length)));
      return Math.max(arr[i], cfg.floor);
    }
    return {
      cfg,
      get value() { return value; },
      get peak() { return percentile(); },
      get samples() { return hist.length; },
      reset() { hist = []; clock = 0; inited = false; },
      /* maxMag: 本帧最大力(N)；dt: 真实秒；manual: 非 null 表示手动档 px/N */
      update(maxMag, dt, manual) {
        const m = Math.max(0, +maxMag || 0);
        if (manual != null) { value = clamp(+manual, cfg.min, cfg.max); inited = true; return value; }
        const step = clamp(+dt || 0, 0, 0.25); // 后台标签页/长帧不要把比例一步拽到底
        clock += step;
        hist.push({ t: clock, m });
        while (hist.length && clock - hist[0].t > cfg.window) hist.shift();
        const target = clamp(cfg.budget / percentile(), cfg.min, cfg.max);
        if (!inited) { value = target; inited = true; return value; }
        if (Math.abs(target / value - 1) < cfg.dead) return value; // 死区内保持不动
        const k = 1 - Math.exp(-step / cfg.ease);
        value = clamp(Math.exp(Math.log(value) + (Math.log(target) - Math.log(value)) * k), cfg.min, cfg.max);
        return value;
      },
    };
  }

  return {
    // LabCore 教学/扩展层公共导出（核心物理委托上方 PE）
    G0, PX_PER_M, VEL_TO_MS, IMPULSE_TO_N, FORCE_TO_MATTER, SPRING_K_TO_MATTER,
    clampInfiniteCam, screenWallSpecs, boxedBounds,
    clamp, num, polygonCentroid, rampVertices, createRampBody, anchorWorld,
    CURVE_DEFAULTS, createCurve, curveFromThreePoints, curveArcBounds, curveParts, setCurve, deleteCurve,
    FORCE_SCALE_CFG, createForceScale,
    projectDrag, projectVelocity, enforceRopes,
    contactForces, analyzeForces, applyCustomForces, kinematics, trackAccel,
    captureMotion, preventTunneling,
    localVertices, cloneBody, makeRope, serializeScene, deserializeScene,
    UndoStack, PRESETS, TEMPLATES, decomposeAlong, balanceOf, matchForces,
    bindMatter, SCHEMA_VERSION, engine: PE,
    on, off, emit, EVENTS, registerPreset, registerTemplate, registerForceType, registerRelation, FORCE_TYPES,
    QUANTITIES, RELATIONS, relationCurve, sampleQuantity,
    SIMULATION_SCANS, simulateScan,
    ROPE_DEFAULTS, ROPE_PRESETS, registerRopePreset, ropeParts, ropeInfo, setRopeTuning, rebuildRope, ropeTensions, checkRopeBreak, cutRope,
    makePulley, listPulleys, solvePulleys,
  };
});
