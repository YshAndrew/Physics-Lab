/* ============================================================
 * Physics Lab · lab-core.js
 * 纯逻辑核心（无 DOM）：单位制 / 几何 / 受力分析 / 自定义力 /
 * 序列化 / 撤销栈 / 教学场景预设。
 * 浏览器: <script src="lab-core.js"> → window.LabCore
 * Node:   require('./lab-core.js') → 同一对象（供单元测试）
 * ============================================================ */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LabCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- 单位制（经 matter-js 0.20.0 实证） ----------------
   * 引擎重力映射: gravity.y = g / 9.81，默认 gravity.scale = 0.001
   * 推导: gravity.y=1 时加速度 = 0.001 * (1000/60)^2 * 3600 = 1000 px/s²
   * 故 1m = 1000/9.81 px，所有换算由此派生。 */
  const G0 = 9.81;
  const PX_PER_M = 1000 / G0;          // ≈101.94 px/m
  const VEL_TO_MS = 60 / PX_PER_M;     // px/step → m/s ≈0.5886
  const IMPULSE_TO_N = 3600 / PX_PER_M; // 接触冲量 → N ≈35.316
  const FORCE_TO_MATTER = 1 / (G0 * 1000); // N → 引擎力单位 (÷9810)
  const SPRING_K_TO_MATTER = 1e-6;     // k(N/m)·Δx(px) → 引擎力（=1/(PX_PER_M·9810)）

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const num = (v, fallback) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : fallback;
  };

  /* ---------------- 几何 ---------------- */
  // 任意多边形面积质心（鞋带公式）；三角形退化为顶点均值
  function polygonCentroid(verts) {
    let a = 0, cx = 0, cy = 0;
    for (let i = 0; i < verts.length; i++) {
      const p = verts[i], q = verts[(i + 1) % verts.length];
      const cross = p.x * q.y - q.x * p.y;
      a += cross; cx += (p.x + q.x) * cross; cy += (p.y + q.y) * cross;
    }
    if (Math.abs(a) < 1e-9) {
      const n = verts.length;
      return { x: verts.reduce((s, v) => s + v.x, 0) / n, y: verts.reduce((s, v) => s + v.y, 0) / n };
    }
    a *= 0.5;
    return { x: cx / (6 * a), y: cy / (6 * a) };
  }

  // 直角三角形斜面顶点（局部坐标，外接矩形中心为原点）
  function rampVertices(w, h, isLeft) {
    return isLeft
      ? [{ x: -w / 2, y: h / 2 }, { x: w / 2, y: h / 2 }, { x: -w / 2, y: -h / 2 }]
      : [{ x: -w / 2, y: h / 2 }, { x: w / 2, y: h / 2 }, { x: w / 2, y: -h / 2 }];
  }

  // 斜面创建：补偿 fromVertices 的质心对齐偏移，使实体与预览框一致
  function createRampBody(Matter, cx, cy, w, h, isLeft, opts) {
    const verts = rampVertices(w, h, isLeft);
    const cen = polygonCentroid(verts);
    return Matter.Bodies.fromVertices(cx + cen.x, cy + cen.y, verts, Object.assign({
      isStatic: true, friction: 0.3, frictionStatic: 0.5, restitution: 0.1,
      density: 0.001, label: 'ramp',
    }, opts || {}));
  }

  // 约束锚点世界坐标（必须随物体旋转：angleA 为创建时角度）
  function anchorWorld(body, point, angleAtCreate) {
    const a = (body.angle || 0) - (angleAtCreate || 0);
    const px = point ? point.x : 0, py = point ? point.y : 0;
    const c = Math.cos(a), s = Math.sin(a);
    return { x: body.position.x + px * c - py * s, y: body.position.y + px * s + py * c };
  }

  /* ---------------- 接触力（真实牛顿） ----------------
   * 实证约定: F_onB = n·ΣnormalImpulse + t·ΣtangentImpulse，F_onA 取反。
   * 仅计 contact.vertex 存在的活动接触。支持力方向: bodyA 取 +n，bodyB 取 −n。 */
  function contactForces(engine, body) {
    const out = [];
    const pairs = engine.pairs.list;
    for (let i = 0; i < pairs.length; i++) {
      const pair = pairs[i];
      if (!pair.isActive || !pair.collision) continue;
      if (pair.bodyA !== body && pair.bodyB !== body) continue;
      const n = pair.collision.normal;
      const t = { x: -n.y, y: n.x };
      let sN = 0, sT = 0, px = 0, py = 0, nc = 0;
      const contacts = pair.contacts || [];
      for (let j = 0; j < contacts.length; j++) {
        const c = contacts[j];
        if (!c.vertex) continue;
        sN += c.normalImpulse || 0;
        sT += c.tangentImpulse || 0;
        px += c.vertex.x; py += c.vertex.y; nc++;
      }
      if (nc === 0) continue;
      px /= nc; py /= nc;
      const isB = pair.bodyB === body;
      const sgn = isB ? 1 : -1;
      // 支持力（垂直接触面、指向本物体）
      const nd = isB ? { x: -n.x, y: -n.y } : { x: n.x, y: n.y };
      const N = Math.abs(sN) * IMPULSE_TO_N;
      // 摩擦力（冲量切向分量，天然含静摩擦）
      const fx = sgn * t.x * sT * IMPULSE_TO_N;
      const fy = sgn * t.y * sT * IMPULSE_TO_N;
      out.push({
        other: isB ? pair.bodyA : pair.bodyB,
        nx: nd.x, ny: nd.y, N,
        fx, fy, fMag: Math.hypot(fx, fy),
        px, py,
      });
    }
    return out;
  }

  /* ---------------- 完整受力分析 ----------------
   * 返回 [{type,label,fx,fy(N),px,py(世界作用点),mag}]
   * opts: { g(m/s²), accel:{x,y}(m/s²), dragK(N·s/m), dragOn } */
  function analyzeForces(engine, body, opts) {
    opts = opts || {};
    const g = opts.g != null ? opts.g : G0;
    const forces = [];
    const pos = body.position;
    const m = body.mass;
    if (!Number.isFinite(m) || body.isStatic) return forces;

    // 1. 重力
    forces.push({ type: 'gravity', label: 'G', fx: 0, fy: m * g, px: pos.x, py: pos.y, mag: m * g });

    // 2. 接触力（支持力 + 摩擦力）
    const contacts = contactForces(engine, body);
    let cFx = 0, cFy = 0;
    contacts.forEach((c, i) => {
      const suffix = contacts.length > 1 ? String(i + 1) : '';
      if (c.N > 0.05) {
        forces.push({ type: 'normal', label: 'N' + suffix, fx: c.nx * c.N, fy: c.ny * c.N, px: c.px, py: c.py, mag: c.N });
      }
      if (c.fMag > 0.05) {
        forces.push({ type: 'friction', label: 'f' + suffix, fx: c.fx, fy: c.fy, px: c.px, py: c.py, mag: c.fMag });
      }
      cFx += c.nx * c.N + c.fx; cFy += c.ny * c.N + c.fy;
    });

    // 3. 外加恒力 / 空气阻力（与所施加的力严格一致）
    const pl = body.plugin || {};
    let otherFx = 0, otherFy = 0;
    if (pl.fx || pl.fy) {
      const fx = pl.fx || 0, fy = pl.fy || 0;
      forces.push({ type: 'applied', label: 'F', fx, fy, px: pos.x, py: pos.y, mag: Math.hypot(fx, fy) });
      otherFx += fx; otherFy += fy;
    }
    const vxMs = body.velocity.x * VEL_TO_MS, vyMs = body.velocity.y * VEL_TO_MS;
    if (opts.dragOn && opts.dragK > 0) {
      let dx, dy;
      if (opts.dragModel === 'quadratic') { const sp = Math.hypot(vxMs, vyMs); dx = -opts.dragK * sp * vxMs; dy = -opts.dragK * sp * vyMs; }
      else { dx = -opts.dragK * vxMs; dy = -opts.dragK * vyMs; }
      if (Math.hypot(dx, dy) > 0.05) {
        forces.push({ type: 'airResistance', label: 'D', fx: dx, fy: dy, px: pos.x, py: pos.y, mag: Math.hypot(dx, dy) });
      }
      otherFx += dx; otherFy += dy;
    }

    // 4. 约束力
    const constraints = Matter_allConstraints(engine);
    const accel = opts.accel || { x: 0, y: 0 };
    // 动力学残差: F约束 = m·a − G − F接触 − F其他（用于杆/绳张力）
    const resFx = m * accel.x - 0 - cFx - otherFx;
    const resFy = m * accel.y - m * g - cFy - otherFy;
    constraints.forEach(c => {
      if (c.bodyA !== body && c.bodyB !== body) return;
      const isA = c.bodyA === body;
      const myBody = isA ? c.bodyA : c.bodyB;
      const otherBody = isA ? c.bodyB : c.bodyA;
      if (!myBody || !otherBody) return;
      const myPoint = anchorWorld(myBody, isA ? c.pointA : c.pointB, isA ? c.angleA : c.angleB);
      const otherPoint = anchorWorld(otherBody, isA ? c.pointB : c.pointA, isA ? c.angleB : c.angleA);
      const dx = otherPoint.x - myPoint.x, dy = otherPoint.y - myPoint.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) return;
      const ux = dx / dist, uy = dy / dist;
      const kind = c.label;
      if (kind === 'spring' && c.plugin && c.plugin.k > 0) {
        // 真实胡克力: F = k·Δx（拉伸向内、压缩向外）
        const stretchM = (dist - c.length) / PX_PER_M;
        const F = c.plugin.k * stretchM;
        if (Math.abs(F) > 0.05) {
          forces.push({ type: 'spring', label: 'F弹', fx: ux * F, fy: uy * F, px: myPoint.x, py: myPoint.y, mag: Math.abs(F) });
        }
      } else if (kind === 'rod' || kind === 'rope_joint' || kind === 'rope') {
        // 张力 = 残差沿约束轴投影（杆可推可拉，绳只能拉）
        let T = resFx * ux + resFy * uy;
        if (kind !== 'rod' && T < 0) T = 0;
        if (Math.abs(T) > 0.05) {
          forces.push({ type: 'tension', label: 'T', fx: ux * T, fy: uy * T, px: myPoint.x, py: myPoint.y, mag: Math.abs(T) });
        }
      }
    });
    return forces;
  }

  // 兼容浏览器/Node 的 Composite 访问（避免顶层依赖 Matter 全局）
  let _MatterRef = null;
  function bindMatter(M) { _MatterRef = M; }
  function Matter_allConstraints(engine) {
    const M = _MatterRef || (typeof Matter !== 'undefined' ? Matter : null);
    return M ? M.Composite.allConstraints(engine.world) : [];
  }

  /* ---------------- 每子步自定义力 ----------------
   * 真实弹簧（胡克+阻尼）、外加恒力、空气阻力。
   * 在 Engine.update 之前调用。 */
  function applyCustomForces(Matter, engine, opts) {
    opts = opts || {};
    const Body = Matter.Body;
    const constraints = Matter.Composite.allConstraints(engine.world);
    for (const c of constraints) {
      if (c.label !== 'spring' || !c.plugin || !(c.plugin.k > 0)) continue;
      const a = anchorWorld(c.bodyA, c.pointA, c.angleA);
      const b = anchorWorld(c.bodyB, c.pointB, c.angleB);
      const dx = b.x - a.x, dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-6) continue;
      const ux = dx / dist, uy = dy / dist;
      const stretchM = (dist - c.length) / PX_PER_M;
      let F = c.plugin.k * stretchM; // N，拉伸时把两端拉近
      // 阻尼: 沿轴相对速度 (m/s)
      if (c.plugin.c > 0) {
        const va = c.bodyA.velocity, vb = c.bodyB.velocity;
        const relV = (vb.x - va.x) * ux + (vb.y - va.y) * uy;
        F += c.plugin.c * relV * VEL_TO_MS;
      }
      const Fm = F * FORCE_TO_MATTER;
      if (!c.bodyA.isStatic) Body.applyForce(c.bodyA, a, { x: ux * Fm, y: uy * Fm });
      if (!c.bodyB.isStatic) Body.applyForce(c.bodyB, b, { x: -ux * Fm, y: -uy * Fm });
    }
    const bodies = Matter.Composite.allBodies(engine.world);
    for (const b of bodies) {
      if (b.isStatic) continue;
      const pl = b.plugin || {};
      if (pl.fx || pl.fy) {
        Body.applyForce(b, b.position, { x: (pl.fx || 0) * FORCE_TO_MATTER, y: (pl.fy || 0) * FORCE_TO_MATTER });
      }
      if (opts.dragOn) {
        const k = opts.dragPerMass ? opts.dragPerMass * b.mass : (opts.dragK || 0);
        if (k > 0) {
          const vx = b.velocity.x * VEL_TO_MS, vy = b.velocity.y * VEL_TO_MS; // m/s
          let fx, fy;
          if (opts.dragModel === 'quadratic') { const sp = Math.hypot(vx, vy); fx = -k * sp * vx; fy = -k * sp * vy; }
          else { fx = -k * vx; fy = -k * vy; }
          Body.applyForce(b, b.position, { x: fx * FORCE_TO_MATTER, y: fy * FORCE_TO_MATTER });
        }
      }
    }
  }

  /* ---------------- 运动学（SI） ---------------- */
  function kinematics(body) {
    const vx = body.velocity.x * VEL_TO_MS, vy = body.velocity.y * VEL_TO_MS;
    const pl = body.plugin || {};
    const ax = pl._accel ? pl._accel.x : 0, ay = pl._accel ? pl._accel.y : 0;
    const speed = Math.hypot(vx, vy);
    return {
      vx, vy, speed, ax, ay, aMag: Math.hypot(ax, ay),
      ke: 0.5 * body.mass * speed * speed,
      px: body.mass * vx, py: body.mass * vy,
    };
  }

  // 每子步记录加速度（供数据面板与张力反推）
  function trackAccel(Matter, engine, dtSec) {
    const bodies = Matter.Composite.allBodies(engine.world);
    for (const b of bodies) {
      const pl = b.plugin || (b.plugin = {});
      const vx = b.velocity.x * VEL_TO_MS, vy = b.velocity.y * VEL_TO_MS;
      if (pl._prevV && dtSec > 0) {
        pl._accel = { x: (vx - pl._prevV.x) / dtSec, y: (vy - pl._prevV.y) / dtSec };
      } else {
        pl._accel = { x: 0, y: 0 };
      }
      pl._prevV = { x: vx, y: vy };
    }
  }

  /* ---------------- 克隆 / 绳索 ---------------- */
  function localVertices(body) {
    const c = Math.cos(-body.angle), s = Math.sin(-body.angle);
    return body.vertices.map(v => {
      const dx = v.x - body.position.x, dy = v.y - body.position.y;
      return { x: dx * c - dy * s, y: dx * s + dy * c };
    });
  }

  function cloneBody(Matter, body, offset) {
    offset = offset || 30;
    const opts = {
      isStatic: body.isStatic, friction: body.friction, frictionStatic: body.frictionStatic,
      restitution: body.restitution, density: body.density, angle: body.angle, label: body.label,
      isSensor: body.isSensor,
    };
    let nb;
    if (body.circleRadius) {
      nb = Matter.Bodies.circle(body.position.x + offset, body.position.y + offset, body.circleRadius, opts);
    } else if (body.label === 'ramp' || (body.vertices && body.vertices.length === 3)) {
      const lv = localVertices(body);
      const cen = polygonCentroid(lv);
      nb = Matter.Bodies.fromVertices(body.position.x + offset + cen.x, body.position.y + offset + cen.y, lv, opts);
    } else {
      // 用局部顶点包围盒尺寸，避免旋转后 bounds 膨胀
      const lv = localVertices(body);
      const xs = lv.map(v => v.x), ys = lv.map(v => v.y);
      const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
      nb = Matter.Bodies.rectangle(body.position.x + offset, body.position.y + offset, w, h, opts);
    }
    if (nb) {
      nb.plugin = Object.assign({}, body.plugin, { _prevV: null, _accel: null, ropeId: null });
    }
    return nb;
  }

  let _ropeSeq = 1;
  function makeRope(Matter, engine, bodyA, start, end, bodyB) {
    const ropeId = 'rope_' + (_ropeSeq++);
    const chainLen = Math.hypot(end.x - start.x, end.y - start.y);
    const linkSize = 6, linkGap = linkSize * 2.8;
    const linkCount = Math.max(2, Math.min(16, Math.floor(chainLen / linkGap)));
    const dx = (end.x - start.x) / linkCount, dy = (end.y - start.y) / linkCount;
    const links = [];
    let prev = bodyA;
    for (let i = 1; i < linkCount; i++) {
      const link = Matter.Bodies.circle(start.x + dx * i, start.y + dy * i, linkSize, {
        friction: 0.1, restitution: 0.05, density: 0.0005, isSensor: true, label: 'rope_link',
      });
      link.plugin = { ropeId };
      Matter.Composite.add(engine.world, link);
      links.push(link);
      const joint = Matter.Constraint.create({
        bodyA: prev, bodyB: link, length: Math.hypot(dx, dy),
        stiffness: 0.6, damping: 0.2, label: 'rope_joint',
      });
      joint.plugin = { ropeId }; // Constraint.create 会丢弃 plugin 选项，须创建后赋值
      Matter.Composite.add(engine.world, joint);
      prev = link;
    }
    if (bodyB && bodyB !== bodyA) {
      const joint = Matter.Constraint.create({
        bodyA: prev, bodyB, length: Math.hypot(dx, dy),
        stiffness: 0.6, damping: 0.2, label: 'rope_joint',
      });
      joint.plugin = { ropeId };
      Matter.Composite.add(engine.world, joint);
    }
    return { ropeId, links };
  }

  /* ---------------- 序列化 ---------------- */
  const SCHEMA_VERSION = 2;

  function serializeScene(engine, extra) {
    const bodies = Matter_allBodies(engine);
    const constraints = Matter_allConstraints(engine);
    const idx = new Map();
    bodies.forEach((b, i) => idx.set(b, i));
    const data = {
      version: SCHEMA_VERSION,
      gravity: engine.gravity.y * G0,
      bodies: bodies.map(b => {
        const pl = b.plugin || {};
        const base = {
          label: b.label, x: b.position.x, y: b.position.y, angle: b.angle,
          vx: b.velocity.x, vy: b.velocity.y, av: b.angularVelocity,
          isStatic: b.isStatic, isSensor: !!b.isSensor,
          friction: b.friction, frictionStatic: b.frictionStatic,
          restitution: b.restitution, density: b.density,
          showForces: pl.showForces !== false,
          fx: pl.fx || 0, fy: pl.fy || 0,
          ropeId: pl.ropeId || null,
        };
        if (b.circleRadius) base.kind = 'circle', base.r = b.circleRadius;
        else if (b.label === 'ramp' || (b.vertices && b.vertices.length === 3)) {
          base.kind = 'polygon'; base.verts = localVertices(b);
        } else {
          base.kind = 'rect';
          // 用局部顶点包围盒尺寸，避免旋转后 bounds 膨胀
          const lv = localVertices(b);
          const xs = lv.map(v => v.x), ys = lv.map(v => v.y);
          base.w = Math.max(...xs) - Math.min(...xs);
          base.h = Math.max(...ys) - Math.min(...ys);
        }
        return base;
      }),
      constraints: constraints.map(c => ({
        label: c.label,
        bodyA: c.bodyA ? idx.get(c.bodyA) : null,
        bodyB: c.bodyB ? idx.get(c.bodyB) : null,
        pointA: c.pointA ? { x: c.pointA.x, y: c.pointA.y } : { x: 0, y: 0 },
        pointB: c.pointB ? { x: c.pointB.x, y: c.pointB.y } : { x: 0, y: 0 },
        length: c.length, stiffness: c.stiffness, damping: c.damping,
        k: c.plugin && c.plugin.k ? c.plugin.k : 0,
        c: c.plugin && c.plugin.c ? c.plugin.c : 0,
        ropeId: c.plugin && c.plugin.ropeId ? c.plugin.ropeId : null,
      })),
      extra: extra || {},
    };
    return data;
  }

  function Matter_allBodies(engine) {
    const M = _MatterRef || (typeof Matter !== 'undefined' ? Matter : null);
    return M ? M.Composite.allBodies(engine.world) : [];
  }

  function deserializeScene(Matter, engine, data) {
    if (!data || !Array.isArray(data.bodies)) throw new Error('无效场景数据');
    Matter.Composite.clear(engine.world, false);
    engine.gravity.y = (data.gravity != null ? data.gravity : G0) / G0;
    const bodies = data.bodies.map(bd => {
      const opts = {
        isStatic: !!bd.isStatic, isSensor: !!bd.isSensor,
        friction: num(bd.friction, 0.1), frictionStatic: num(bd.frictionStatic, 0.5),
        restitution: clamp(num(bd.restitution, 0.2), 0, 1),
        density: num(bd.density, 0.001), angle: num(bd.angle, 0), label: bd.label || 'body',
      };
      let b;
      if (bd.kind === 'circle') b = Matter.Bodies.circle(bd.x, bd.y, Math.max(2, num(bd.r, 20)), opts);
      else if (bd.kind === 'polygon' && Array.isArray(bd.verts) && bd.verts.length >= 3) {
        const cen = polygonCentroid(bd.verts);
        b = Matter.Bodies.fromVertices(bd.x + cen.x, bd.y + cen.y, bd.verts, opts);
        if (!b) b = Matter.Bodies.rectangle(bd.x, bd.y, 40, 40, opts);
      } else b = Matter.Bodies.rectangle(bd.x, bd.y, Math.max(4, num(bd.w, 40)), Math.max(4, num(bd.h, 40)), opts);
      Matter.Body.setVelocity(b, { x: num(bd.vx, 0), y: num(bd.vy, 0) });
      Matter.Body.setAngularVelocity(b, num(bd.av, 0));
      b.plugin = {
        showForces: bd.showForces !== false,
        fx: clamp(num(bd.fx, 0), -500, 500), fy: clamp(num(bd.fy, 0), -500, 500),
        ropeId: bd.ropeId || null, _prevV: null, _accel: null,
      };
      return b;
    });
    Matter.Composite.add(engine.world, bodies);
    (data.constraints || []).forEach(cd => {
      const bA = cd.bodyA != null ? bodies[cd.bodyA] : null;
      const bB = cd.bodyB != null ? bodies[cd.bodyB] : null;
      if (!bA || !bB) return;
      const c = Matter.Constraint.create({
        bodyA: bA, bodyB: bB, pointA: cd.pointA, pointB: cd.pointB,
        length: Math.max(1, num(cd.length, 50)),
        stiffness: clamp(num(cd.stiffness, 0.9), 0.0001, 1),
        damping: clamp(num(cd.damping, 0.05), 0, 1),
        label: cd.label || 'rod',
      });
      c.plugin = { k: num(cd.k, 0), c: num(cd.c, 0), ropeId: cd.ropeId || null };
      Matter.Composite.add(engine.world, c);
    });
    return { bodies };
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
    return Matter.Bodies.rectangle(0, 400, w || 2400, 40, {
      isStatic: true, friction: 0.5, restitution: 0.2, label: 'ground',
    });
  }
  function ball(Matter, x, y, r, opts) {
    return Matter.Bodies.circle(x, y, r, Object.assign({
      friction: 0.08, restitution: 0.4, density: 0.001, label: 'ball',
    }, opts || {}));
  }
  function box(Matter, x, y, w, h, opts) {
    return Matter.Bodies.rectangle(x, y, w, h, Object.assign({
      friction: 0.2, restitution: 0.15, density: 0.001, label: 'box',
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
        const ramp = createRampBody(Matter, -300, 240, 300, 160, true);
        const b = ball(Matter, -400, 50, 25, { density: 0.002 });
        const bx = box(Matter, 100, 300, 50, 50);
        const pivot = Matter.Bodies.circle(400, 50, 8, { isStatic: true, label: 'pivot' });
        const bob = Matter.Bodies.circle(520, 230, 22, { density: 0.003, friction: 0.01, label: 'pendulum' });
        const rope = Matter.Constraint.create({ bodyA: pivot, bodyB: bob, length: 200, stiffness: 0.95, damping: 0.02, label: 'rod' });
        Matter.Composite.add(engine.world, [g, ramp, b, bx, pivot, bob, rope]);
      },
    },
    {
      id: 'freefall', name: '自由落体', desc: '不同质量两球同时下落——重力加速度与质量无关',
      build(Matter, engine) {
        const g = ground(Matter);
        const b1 = setMass(Matter, ball(Matter, -120, -150, 22, { restitution: 0.3, label: '轻球 1kg' }), 1);
        const b2 = setMass(Matter, ball(Matter, 120, -150, 34, { restitution: 0.3, label: '重球 5kg' }), 5);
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
      id: 'projectile', name: '平抛运动', desc: '水平初速度 6 m/s，轨迹为抛物线（默认开启轨迹）',
      build(Matter, engine) {
        const g = ground(Matter);
        const plat = Matter.Bodies.rectangle(-350, 100, 160, 16, { isStatic: true, label: 'platform' });
        const b = ball(Matter, -350, 70, 18, { restitution: 0.3, label: '抛体' });
        velMs(Matter, b, 6, 0);
        b.plugin = { trail: true };
        Matter.Composite.add(engine.world, [g, plat, b]);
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
        const g = ground(Matter, 2400);
        g.friction = 0;
        const wall = Matter.Bodies.rectangle(-450, 250, 20, 300, { isStatic: true, label: 'wall' });
        const b = box(Matter, -50, 355, 50, 50, { friction: 0, frictionAir: 0, restitution: 0, label: '振子 1kg' });
        setMass(Matter, b, 1);
        const spr = Matter.Constraint.create({
          bodyA: wall, bodyB: b, pointA: { x: 10, y: 100 }, pointB: { x: -25, y: 0 },
          length: 300, stiffness: 0.0001, damping: 0, label: 'spring',
        });
        spr.plugin = { k: 20, c: 0.1 };
        Matter.Composite.add(engine.world, [g, wall, b, spr]);
      },
    },
    {
      id: 'collision', name: '碰撞与动量', desc: '1kg@+4m/s 对撞 2kg@−2m/s，总动量为零（弹性碰撞）',
      build(Matter, engine) {
        const g = ground(Matter, 2400);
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
        const g = ground(Matter, 2400);
        g.friction = 0;
        const b1 = setMass(Matter, box(Matter, -400, 355, 50, 50, { friction: 0, frictionAir: 0, label: 'm=1kg' }), 1);
        const b2 = setMass(Matter, box(Matter, 100, 345, 70, 70, { friction: 0, frictionAir: 0, label: 'm=2kg' }), 2);
        b1.plugin = { fx: 10 };
        b2.plugin = { fx: 10 };
        Matter.Composite.add(engine.world, [g, b1, b2]);
      },
    },
  ];

  return {
    G0, PX_PER_M, VEL_TO_MS, IMPULSE_TO_N, FORCE_TO_MATTER, SPRING_K_TO_MATTER,
    clamp, num, polygonCentroid, rampVertices, createRampBody, anchorWorld,
    contactForces, analyzeForces, applyCustomForces, kinematics, trackAccel,
    localVertices, cloneBody, makeRope, serializeScene, deserializeScene,
    UndoStack, PRESETS, bindMatter, SCHEMA_VERSION,
  };
});
