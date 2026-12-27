// v3.32.0 契约修复与绳索重大缺陷回归：世界锚约束、原始下标映射、静态摩擦回写、MCP 状态一致、AI 工具方向、受力批改、理想/实体绳动力学
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
import PE from '../src/physics-engine/physics-engine.mjs';

LabCore.bindMatter(Matter);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DT = 1000 / 60;
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} 期望≈${b}±${tol}，实际 ${a}`);

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('  ✓ ' + name); }

console.log('v3.32.0 物理契约与绳索回归测试');

await test('世界锚定弹簧（bodyA:null 与 bodyB:null）步进不崩、受力箭头含弹簧力且方向正确、往返不丢约束', () => {
  const e = Matter.Engine.create();
  const b1 = Matter.Bodies.circle(0, 150, 20), b2 = Matter.Bodies.circle(200, 150, 20);
  Matter.Body.setMass(b1, 2); Matter.Body.setMass(b2, 2);
  Matter.Composite.add(e.world, [b1, b2]);
  // b1 悬挂在上方世界锚点 (0,0) 下，弹簧被拉长，对球应向上拉（fy < 0，Matter y 向下）
  const s1 = Matter.Constraint.create({ bodyA: null, bodyB: b1, pointA: { x: 0, y: 0 }, pointB: { x: 0, y: -20 }, length: 100, stiffness: 0.0001, label: 'spring' });
  s1.plugin = { k: 40, c: 0 };
  // b2 被下方世界锚点 (200,300) 拉住，拉伸时弹力向下（fy > 0）
  const s2 = Matter.Constraint.create({ bodyA: b2, bodyB: null, pointA: { x: 0, y: 20 }, pointB: { x: 200, y: 300 }, length: 80, stiffness: 0.0001, label: 'spring' });
  s2.plugin = { k: 40, c: 0 };
  Matter.Composite.add(e.world, [s1, s2]);

  for (let i = 0; i < 120; i++) PE.stepSimulation(Matter, e, { dt: DT });
  assert.ok(Number.isFinite(b1.position.y) && Number.isFinite(b2.position.y), '世界锚弹簧位置有限');
  const f1 = LabCore.analyzeForces(e, b1, { g: 9.81, accel: b1.plugin._accel }).filter(f => f.type === 'spring');
  const f2 = LabCore.analyzeForces(e, b2, { g: 9.81, accel: b2.plugin._accel }).filter(f => f.type === 'spring');
  assert.ok(f1.length === 1 && f1[0].fy < 0, '上方世界锚弹簧对球产生向上拉力');
  assert.ok(f2.length === 1 && f2[0].fy > 0, '下方世界锚弹簧对球产生向下拉力');

  const saved = LabCore.serializeScene(e, {});
  const springsSaved = saved.constraints.filter(c => c.label === 'spring');
  assert.equal(springsSaved.length, 2);
  assert.ok(springsSaved.some(c => c.bodyA === null) && springsSaved.some(c => c.bodyB === null), '显式 null 世界锚点被写入存档');

  const copy = Matter.Engine.create();
  LabCore.deserializeScene(Matter, copy, saved);
  assert.equal(Matter.Composite.allConstraints(copy.world).filter(c => c.label === 'spring').length, 2, '往返后 2 条世界锚弹簧都在');
  for (let i = 0; i < 60; i++) PE.stepSimulation(Matter, copy, { dt: DT });
  assert.ok(Matter.Composite.allBodies(copy.world).every(b => Number.isFinite(b.position.x) && Number.isFinite(b.position.y)));
});

await test('外部 JSON 非法坐标体被过滤时，约束与滑轮按原始下标映射且不误接世界锚', () => {
  const data = {
    version: 2, gravity: 9.81,
    bodies: [
      { label: 'bad', x: NaN, y: 0, kind: 'rect', w: 10, h: 10 },
      { label: 'L', x: -100, y: 0, kind: 'rect', w: 20, h: 20, isStatic: true },
      { label: 'R', x: 0, y: 0, kind: 'rect', w: 20, h: 20, isStatic: false },
      { label: 'P', x: 200, y: 0, kind: 'circle', r: 20, isStatic: true },
      { label: 'PA', x: 180, y: 80, kind: 'circle', r: 10, isStatic: false },
      { label: 'PB', x: 220, y: 80, kind: 'circle', r: 10, isStatic: false },
    ],
    constraints: [
      { label: 'rod', bodyA: 2, bodyB: 1, pointA: { x: 0, y: 0 }, pointB: { x: 0, y: 0 }, length: 100, stiffness: 1 },
      { label: 'rod', bodyA: 0, bodyB: 2, pointA: { x: 0, y: 0 }, pointB: { x: 0, y: 0 }, length: 50, stiffness: 1 }, // 引用被丢弃体 0，必须丢弃
      { label: 'spring', bodyA: null, bodyB: 2, pointA: { x: 0, y: -80 }, pointB: { x: 0, y: -10 }, length: 70, stiffness: 0.0001, k: 20 },
    ],
    pulleys: [{ pulley: 3, a: 4, b: 5, tA: { x: 0, y: -1 }, tB: { x: 0, y: -1 } }],
  };
  const e = Matter.Engine.create();
  LabCore.deserializeScene(Matter, e, data);
  const rods = Matter.Composite.allConstraints(e.world).filter(c => c.label === 'rod');
  assert.equal(rods.length, 1, '引用丢弃体的约束被丢弃，正确约束保留');
  assert.equal(rods[0].bodyA.label, 'R');
  assert.equal(rods[0].bodyB.label, 'L');
  const springs = Matter.Composite.allConstraints(e.world).filter(c => c.label === 'spring');
  assert.equal(springs.length, 1);
  assert.equal(springs[0].bodyA, null);
  assert.equal(springs[0].bodyB.label, 'R');
  const pl = LabCore.listPulleys(e);
  assert.equal(pl.length, 1);
  const byId = id => Matter.Composite.allBodies(e.world).find(b => b.id === id);
  assert.equal(byId(pl[0].pulley).label, 'P');
  assert.equal(byId(pl[0].a).label, 'PA');
  assert.equal(byId(pl[0].b).label, 'PB');

  // serializeScene 对 view_wall 的约束不得输出缺下标的半悬空记录
  const e2 = Matter.Engine.create();
  const w = Matter.Bodies.rectangle(0, -100, 10, 200, { isStatic: true, label: 'view_wall' });
  const r = Matter.Bodies.circle(0, 0, 10);
  Matter.Composite.add(e2.world, [w, r]);
  const c = Matter.Constraint.create({ bodyA: w, bodyB: r, length: 50, stiffness: 1, label: 'rod' });
  Matter.Composite.add(e2.world, c);
  const s = LabCore.serializeScene(e2, {});
  assert.ok(s.constraints.every(x => x.bodyA !== undefined && x.bodyB !== undefined), '序列化不含 undefined 下标');
});

await test('createRampBody 与 ground 回写静态摩擦参数；光滑斜面不受高摩擦滑块干扰', () => {
  const r0 = LabCore.createRampBody(Matter, 0, 0, 100, 50, true, { friction: 0, frictionStatic: 0 });
  assert.equal(r0.friction, 0); assert.equal(r0.frictionStatic, 0);
  const r3 = LabCore.createRampBody(Matter, 0, 0, 100, 50, true, { friction: 0.3, frictionStatic: 0.45 });
  assert.equal(r3.friction, 0.3); near(r3.frictionStatic, 0.45, 1e-9);

  for (const p of LabCore.PRESETS) {
    const e = Matter.Engine.create(); p.build(Matter, e);
    const grounds = Matter.Composite.allBodies(e.world).filter(b => b.label === 'ground');
    // spring/collision/newton2 预设显式把地面设为 0 属设计；ground() 工厂本身必须为 0.5 而非 setStatic 的 1
    for (const g of grounds) assert.ok(g.friction === 0.5 || g.friction === 0, `${p.id} 地面摩擦为设计值 0.5 或显式光滑 0，实际 ${g.friction}`);
    if (!['spring', 'collision', 'newton2'].includes(p.id)) for (const g of grounds) assert.equal(g.friction, 0.5, `${p.id} 默认地面摩擦为 0.5`);
  }
  for (const id of ['ramp-pulley', 'ramp-pulley-eq']) {
    const e = Matter.Engine.create(); LabCore.PRESETS.find(p => p.id === id).build(Matter, e);
    const ramp = Matter.Composite.allBodies(e.world).find(b => b.label === 'ramp');
    assert.equal(ramp.friction, 0, `${id} 斜面 b.friction=0`);
    assert.equal(ramp.frictionStatic, 0);
  }

  // 把 μ=0.8 的滑块放到 μ=0 的 30° 斜面上：若斜面 friction 被错写为 1，min(1,0.8)=0.8>tan30° 滑块不会下滑
  const th = Math.PI / 6, e = Matter.Engine.create();
  const ramp = LabCore.createRampBody(Matter, 0, 200, 360, 360 * Math.tan(th), true, { friction: 0, frictionStatic: 0 });
  Matter.Composite.add(e.world, ramp);
  const bx = -80 + Math.sin(th) * 14, by = 200 + Math.tan(th) * -80 - Math.cos(th) * 14;
  const blk = Matter.Bodies.rectangle(bx, by, 60, 24, { friction: 0.8, frictionStatic: 1, angle: th, label: '高摩擦滑块' });
  Matter.Composite.add(e.world, blk);
  for (let i = 0; i < 50; i++) PE.stepSimulation(Matter, e, { dt: DT });
  const alongSpeed = Math.hypot(blk.velocity.x, blk.velocity.y) * LabCore.VEL_TO_MS;
  assert.ok(blk.position.x > bx + 30 && alongSpeed > 3.8, `μ=0 斜面上的高摩擦滑块应顺利下滑（沿斜面速率 ${alongSpeed.toFixed(2)} m/s，理论≈4.09）`);
});

await test('matchForces 区分画错(wrong)、缺力(missing)、多余(extra)，大小错不再同时报缺力', () => {
  const truth = [{ label: 'G', fx: 0, fy: 19.62, mag: 19.62 }, { label: 'N', fx: 0, fy: -19.62, mag: 19.62 }];
  const wrongMag = LabCore.matchForces([{ label: 'G', fx: 0, fy: 19.6 }, { label: 'N', fx: 0, fy: -5 }], truth);
  assert.equal(wrongMag.correct, false);
  assert.equal(wrongMag.wrong.length, 1);
  assert.equal(wrongMag.wrong[0].kind, 'magnitude');
  assert.equal(wrongMag.missing.length, 0, 'N 画小了不应同时报“缺少 N”');
  assert.equal(wrongMag.extra.length, 0);

  const wrongDir = LabCore.matchForces([{ label: 'G', fx: 0, fy: 19.6 }, { label: 'N', fx: 14, fy: -14 }], truth);
  assert.equal(wrongDir.wrong.length, 1);
  assert.equal(wrongDir.wrong[0].kind, 'direction');
  assert.equal(wrongDir.missing.length, 0);
  assert.equal(wrongDir.correct, false);
  const extraOnly = LabCore.matchForces([{ label: 'G', fx: 0, fy: 19.62 }, { label: 'N', fx: 0, fy: -19.62 }, { label: 'F', fx: 10, fy: 0 }], truth);
  assert.equal(extraOnly.extra.length, 1);
  assert.equal(extraOnly.wrong.length, 0);
  assert.equal(extraOnly.missing.length, 0);
});

await test('理想绳单摆回摆并与杆轨迹一致（修复只落一半不返回的大 bug）', () => {
  const eRope = Matter.Engine.create(), eRod = Matter.Engine.create();
  const a1 = Matter.Bodies.circle(0, 0, 8, { isStatic: true }), b1 = Matter.Bodies.circle(150, 0, 15, { friction: 0, frictionAir: 0 });
  const a2 = Matter.Bodies.circle(0, 0, 8, { isStatic: true }), b2 = Matter.Bodies.circle(150, 0, 15, { friction: 0, frictionAir: 0 });
  Matter.Body.setMass(b1, 1); Matter.Body.setMass(b2, 1);
  Matter.Composite.add(eRope.world, [a1, b1]); Matter.Composite.add(eRod.world, [a2, b2]);
  LabCore.makeRope(Matter, eRope, a1, a1.position, b1.position, b1, { segLen: 0.15 });
  Matter.Composite.add(eRod.world, Matter.Constraint.create({ bodyA: a2, bodyB: b2, length: 150, stiffness: 1, damping: 0 }));

  let minX = Infinity, maxChord = 0;
  for (let i = 0; i < 600; i++) {
    PE.stepSimulation(Matter, eRope, { dt: DT });
    PE.stepSimulation(Matter, eRod, { dt: DT });
    minX = Math.min(minX, b1.position.x);
    maxChord = Math.max(maxChord, Math.hypot(b1.position.x, b1.position.y));
    if (i % 30 === 29) near(b1.position.x, b2.position.x, 1.0, `第 ${i + 1} 步绳单摆与杆单摆位置接近`);
  }
  assert.ok(minX < -130, `10 秒内摆到负半区（minX=${minX.toFixed(1)}px）`);
  assert.ok(maxChord <= 150 * 1.005, `绳不拉长（最大弦长 ${maxChord.toFixed(2)}px）`);
});

await test('实体绳（默认刚度 1）不再与端锚物体自撞拉伸飞走，切回虚拟后 mask 恢复，剪断后两段连续', () => {
  const e = Matter.Engine.create();
  const ground = Matter.Bodies.rectangle(0, 400, 10000, 40, { isStatic: true, friction: 0.5, label: 'ground' });
  const A = Matter.Bodies.rectangle(-150, 200, 40, 40), B = Matter.Bodies.rectangle(50, 200, 40, 40);
  Matter.Composite.add(e.world, [ground, A, B]);
  const baseMaskA = A.collisionFilter.mask, baseMaskB = B.collisionFilter.mask;
  const r = LabCore.makeRope(Matter, e, A, A.position, B.position, B, { mode: 'solid', stiffness: 1, segLen: 0.12 });
  assert.ok(LabCore.ropeParts(e, r.ropeId).joints.every(j => j.stiffness > 0 && !j.plugin.ideal), 'solid 绳使用原生非零刚度链式约束');
  const restPx = r.meta.length * LabCore.PX_PER_M;
  for (let i = 0; i < 600; i++) {
    PE.stepSimulation(Matter, e, { dt: DT });
    if (i === 300 || i === 599) {
      const linkSet = new Set(LabCore.ropeParts(e, r.ropeId).links);
      const badPairs = (e.pairs.list || []).filter(p => p.isActive &&
        ((p.bodyA === A || p.bodyA === B) && linkSet.has(p.bodyB) || (p.bodyB === A || p.bodyB === B) && linkSet.has(p.bodyA)));
      assert.equal(badPairs.length, 0, '实体链节与自身端锚物体无生效碰撞对');
    }
  }
  const span = Math.hypot(B.position.x - A.position.x, B.position.y - A.position.y);
  assert.ok(span < restPx * 1.1, `solid 绳 10 秒跨度稳定（${span.toFixed(1)}px，自然长 ${restPx.toFixed(1)}px）`);

  LabCore.rebuildRope(Matter, e, r.ropeId, { mode: 'virtual' });
  assert.equal(A.collisionFilter.mask, baseMaskA, '切回虚拟绳后 A mask 恢复');
  assert.equal(B.collisionFilter.mask, baseMaskB, '切回虚拟绳后 B mask 恢复');
  assert.equal(A.plugin._ropeMaskSaved, undefined);

  // 剪断固定-固定自由端两种绳：每段节点连续、总关节少 1、跑 3 秒无 NaN 且自然长与段长一致
  for (const freeEnd of [false, true]) {
    const ew = Matter.Engine.create();
    const a = Matter.Bodies.circle(-100, 0, 8, { isStatic: true }), b = Matter.Bodies.circle(100, 0, 8, { isStatic: true });
    Matter.Composite.add(ew.world, freeEnd ? [a] : [a, b]);
    const rr = LabCore.makeRope(Matter, ew, a, a.position, { x: 100, y: 0 }, freeEnd ? null : b, { segLen: 0.1 });
    for (let i = 0; i < 60; i++) PE.stepSimulation(Matter, ew, { dt: DT });
    const j0 = LabCore.ropeParts(ew, rr.ropeId).joints.length;
    const cut = LabCore.cutRope(Matter, ew, rr.ropeId, Math.floor(j0 / 2));
    for (let i = 0; i < 180; i++) PE.stepSimulation(Matter, ew, { dt: DT });
    const totalJ = [cut.ropeId, cut.newRopeId].reduce((s, id) => s + LabCore.ropeParts(ew, id).joints.length, 0);
    assert.equal(totalJ, j0 - 1, '剪断只移除 1 个关节');
    for (const id of [cut.ropeId, cut.newRopeId]) {
      const info = LabCore.ropeInfo(ew, id);
      if (!info) continue;
      const p = LabCore.ropeParts(ew, id);
      const sumJ = p.joints.reduce((s, j) => s + j.length, 0);
      near(info.restLength * LabCore.PX_PER_M, sumJ, 1e-6, '剪断后自然长等于剩余段长之和');
      assert.ok(p.links.every(l => Number.isFinite(l.position.x) && Number.isFinite(l.position.y)));
    }
    const srcLink = LabCore.ropeParts(ew, cut.ropeId).links[0] || LabCore.ropeParts(ew, cut.newRopeId).links[0];
    if (srcLink) {
      const nb = LabCore.cloneBody(Matter, srcLink, 25);
      assert.equal(nb.plugin.ropeId, null);
      assert.equal(nb.plugin.rope, null, '复制链节不携带原绳 rope 元数据');
    }
  }
});

await test('E S M/UMD 共享同版本单例；扫描调用统一 stepSimulation；源码无乱码', async () => {
  const m2 = await import('../src/physics-engine/physics-engine.mjs?dedupe-check=1');
  assert.equal(m2.default, PE, '不同 ESM URL 加载与已有实例仍指向同一引擎对象');

  const origStep = PE.stepSimulation;
  let called = 0;
  PE.stepSimulation = function (...args) { called++; return origStep.apply(this, args); };
  try {
    const res = LabCore.simulateScan(Matter, 'n2-aF', { m: 2 }, { samples: 3 });
    assert.ok(res.points.length === 3 && called >= 3, `扫描复用 stepSimulation（调用 ${called} 次）`);
  } finally { PE.stepSimulation = origStep; }

  for (const f of ['src/physics-engine/physics-engine.js', 'src/lab-core.js']) {
    const txt = fs.readFileSync(path.join(root, f), 'utf8');
    assert.ok(!txt.includes('????'), `${f} 头部乱码已清理`);
  }
});

await test('AI 老师 simulate 工具 fy 向上为正正确换算到世界 y 向下', async () => {
  const b = Matter.Bodies.circle(0, 100, 10, { label: 'box' });
  const calls = [];
  let lastSteps = 0;
  const fakePL = {
    _debug: () => ({ running: false }),
    setPaused() {},
    bodies: () => [b],
    byId: () => b,
    engine: () => ({ gravity: { y: 1 } }),
    getScene: () => ({ extra: { airDrag: { on: false, k: 0.5, model: 'linear' } } }),
    applyForce: (id, fx, fy) => { calls.push({ id, fx, fy }); b.plugin.fx = fx; b.plugin.fy = fy; return true; },
    step() {},
  };
  const sandbox = {
    window: { PhysicsLab: fakePL, LabCore, Matter }, Matter,
    document: { readyState: 'loading', addEventListener() {}, getElementById: () => null },
    performance, console, AbortController,
    setTimeout: () => 0, clearTimeout() {},
    requestAnimationFrame: () => 0,
  };
  vm.runInNewContext(
    fs.readFileSync(path.join(root, 'src/agent-lab.js'), 'utf8').replace('function initAll() {', [
      'window.__runSim = (args) => executeApiTool("simulate", args, AL.epoch);',
      'animateTicks = async function(n) { lastStepsRef.n = n; return { cancelled: false, done: n }; };',
      'function initAll() {',
    ].join('\n')),
    Object.assign(sandbox, { lastStepsRef: { n: 0 } }),
  );
  const res = await sandbox.window.__runSim({ bodyId: 'box', fx: 5, fy: 12, ms: 1000 });
  assert.equal(res.ok, true);
  assert.equal(calls.at(-1).fx, 5);
  assert.equal(calls.at(-1).fy, -12, '传正 fy（向上）在世界坐标中应为负 fy');
  await sandbox.window.__runSim({ bodyId: 'box', fx: 0, fy: -10, ms: 1e9 });
  assert.ok(sandbox.lastStepsRef.n <= 3600, 'simulate 步数有上限保护');
});

async function withMcp(fn) {
  const child = spawn(process.execPath, [path.join(root, 'mcp/server.mjs'), '--no-bridge', '--port', '0'], {
    cwd: root, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buf = '', seq = 0;
  const pending = new Map();
  child.stdout.on('data', d => {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let msg; try { msg = JSON.parse(line); } catch (e) { continue; }
      if (pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    }
  });
  const rpc = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error('MCP 响应超时: ' + method)); }, 12000);
    pending.set(id, m => { clearTimeout(timer); resolve(m); });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const raw = (name, args) => rpc('tools/call', { name, arguments: args });
  const call = async (name, args) => {
    const r = await raw(name, args);
    const t = r.result && r.result.content && r.result.content[0] && r.result.content[0].text || '';
    try { return JSON.parse(t); } catch (e) { return { _raw: t, isError: !!(r.result && r.result.isError) }; }
  };
  try {
    await rpc('initialize', { protocolVersion: '2024-11-05' });
    await fn({ call, raw });
  } finally {
    child.kill();
  }
}

await test('MCP headless frictionless 跨预设与开关状态自洽、存档往返能恢复原摩擦、超限参数拒绝', async () => {
  await withMcp(async ({ call, raw }) => {
    await call('load_preset', { id: 'freefall' });
    await call('set_frictionless', { on: true });
    await call('load_preset', { id: 'freefall' });
    let sc = await call('get_scene', {});
    assert.equal(sc.extra.frictionless, true);
    assert.ok(sc.bodies.every(b => b.friction === 0 && b.frictionStatic === 0), '开启光滑后新加载的球与地面摩擦全为 0');

    // 存档在光滑开启态：文件里仍保留原始摩擦，重新读入仍光滑，关闭后能恢复
    await call('load_scene', { scene: sc });
    sc = await call('get_scene', {});
    assert.ok(sc.bodies.filter(b => !b.isStatic).every(b => b.friction === 0), '读档后仍按 extra.frictionless 施加零摩擦');
    await call('set_frictionless', { on: false });
    sc = await call('get_scene', {});
    const ground = sc.bodies.find(b => b.label === 'ground');
    const balls = sc.bodies.filter(b => !b.isStatic);
    assert.ok(Math.abs(ground.friction - 0.5) < 1e-9, `地面恢复原摩擦 0.5，实际 ${ground.friction}`);
    assert.ok(balls.every(b => Math.abs(b.friction - 0.08) < 1e-9), '球恢复原摩擦 0.08');

    // 加载 ramp-pulley 在光滑开关开启时：全局标志与物体摩擦同步为零，关闭后恢复设计值
    await call('set_frictionless', { on: true });
    await call('load_preset', { id: 'ramp-pulley' });
    sc = await call('get_scene', {});
    assert.equal(sc.extra.frictionless, true);
    assert.ok(sc.bodies.every(b => b.friction === 0), 'ramp-pulley 全部刚体摩擦被清零');
    await call('set_frictionless', { on: false });
    sc = await call('get_scene', {});
    assert.ok(sc.bodies.some(b => b.friction > 0.05), '关闭光滑后非零摩擦物体恢复');

    const err = await raw('step', { n: 1e9 });
    assert.equal(err.result.isError, true, '超大 step 参数被拒绝而不是卡死');
  });
});

await test('MCP 空气阻力步进与受力查询在 perMass true/false 两种模式下均自洽', async () => {
  await withMcp(async ({ call }) => {
    await call('build_scene', {
      gravity: 0, ground: false,
      bodies: [
        { type: 'ball', label: '轻块', r: 0.15, mass: 1, x: -3, y: 0, vx: 10 },
        { type: 'ball', label: '重块', r: 0.15, mass: 5, x: 3, y: 0, vx: 10 },
      ],
    });
    const dragMag = async label => {
      const r = await call('inspect', { body: label, what: 'forces' });
      const f = (r.forces || []).find(x => x.type === 'airResistance');
      return f ? f.mag : 0;
    };
    const speeds = async () => {
      const s = await call('state', {});
      const l = s.bodies.find(b => b.label === '轻块'), h = s.bodies.find(b => b.label === '重块');
      return { l: l.speed, h: h.speed };
    };

    // perMass:true：加速度（减速度）与质量无关，阻力 N 按 m 放大
    await call('set_air_drag', { on: true, k: 0.4, model: 'linear', perMass: true });
    await call('step', { n: 60 });
    const sPer = await speeds(), fLPer = await dragMag('轻块'), fHPer = await dragMag('重块');
    assert.ok(Math.abs(sPer.l - sPer.h) < 0.4, `perMass=true 两质量减速幅度一致（vL=${sPer.l}, vH=${sPer.h}）`);
    assert.ok(sPer.l < 9.8 && fHPer > fLPer * 3.5, `perMass=true 阻力随质量增大（F_L=${fLPer}, F_H=${fHPer}）`);

    // perMass:false：总阻力系数固定 F=-k·v，重块减速更慢；查询阻力不再多乘质量
    await call('apply', { ops: [{ body: '轻块', velocity: { vx: 10, vy: 0 } }, { body: '重块', velocity: { vx: 10, vy: 0 } }] });
    await call('set_air_drag', { on: true, k: 0.4, model: 'linear', perMass: false });
    await call('step', { n: 60 });
    const sTot = await speeds(), fLTot = await dragMag('轻块'), fHTot = await dragMag('重块');
    assert.ok(sTot.h > sTot.l + 1.5, `perMass=false 重块减速更慢（vL=${sTot.l}, vH=${sTot.h}）`);
    near(fHTot / Math.max(0.01, fLTot), sTot.h / sTot.l, 0.25, 'perMass=false 查询阻力比应等于速度比（不乘质量比 5）');
  });
});

console.log(`\ncontracts-3-32: ${passed} 组全部通过`);
