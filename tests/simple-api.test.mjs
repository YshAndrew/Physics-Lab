// 简化调用层测试（headless）：page/state/catalog/load(bank)/advance/inspect/apply(ops)/curve/build_scene
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = spawn(process.execPath, [path.join(here, '..', 'mcp', 'server.mjs'), '--no-bridge'], { stdio: ['pipe', 'pipe', 'pipe'] });
let buf = '';
const pending = new Map();
server.stdout.on('data', d => {
  buf += d.toString();
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i); buf = buf.slice(i + 1);
    if (!line.trim()) continue;
    const msg = JSON.parse(line);
    if (msg.id != null && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  }
});
let seq = 0;
function req(method, params) {
  const id = ++seq;
  return new Promise((res, rej) => {
    pending.set(id, res);
    server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    setTimeout(() => rej(new Error('timeout: ' + method)), 8000);
  });
}
const call = (name, args) => req('tools/call', { name, arguments: args || {} });
const parse = r => {
  assert.ok(!r.result.isError, r.result.isError ? r.result.content[0].text : '');
  return JSON.parse(r.result.content[0].text);
};

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('  ✓ ' + name); }
console.log('MCP 简化调用层测试（headless）');

await req('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');

await test('tools/list 含简化层 11 个工具', async () => {
  const r = await req('tools/list');
  const names = r.result.tools.map(t => t.name);
  ['page', 'state', 'catalog', 'load', 'advance', 'inspect', 'apply', 'curve', 'teach', 'ask', 'build_scene'].forEach(n => assert.ok(names.includes(n), n));
});
await test('catalog 返回 presets/templates/relations/bank', async () => {
  const c = parse(await call('catalog'));
  assert.ok(c.presets.length === 14 && c.templates.length === 4 && c.relations.length >= 16);
  assert.ok(c.templates.find(t => t.id === 'tpl-ramp').params.length === 3);
  assert.ok(Array.isArray(c.bank) && c.bank.length >= 7);
  assert.ok(c.bank.every(x => x.id && x.title && x.topic && typeof x.hasScene === 'boolean'));
  assert.equal(c.bank.find(x => x.id === 'M#104').hasScene, true);
  assert.equal(c.bank.find(x => x.id === 'M#105').hasScene, false);
});
await test('page 无页面时返回 headless 模式', async () => {
  const p = parse(await call('page'));
  assert.equal(p.connected, false);
  assert.equal(p.mode, 'headless');
});
await test('load 自动识别预设并返回精简状态（不含整段 scene）', async () => {
  const r = parse(await call('load', { id: 'ramp-pulley' }));
  assert.equal(r.ok, true); assert.equal(r.kind, 'preset'); assert.equal(r.paused, true);
  assert.ok(r.bodies.some(b => b.label === 'm=2kg'));
  assert.equal(r.scene, undefined, '默认不回传完整 scene');
});
await test('load 模板返回题目与讲解步骤', async () => {
  const r = parse(await call('load', { id: 'tpl-projectile', params: { v0: 6, h: 3 } }));
  assert.equal(r.kind, 'template');
  assert.ok(r.problem.includes('6') && Array.isArray(r.steps) && r.steps.length >= 3);
  assert.ok(r.bodies.length >= 1);
});
await test('advance steps 推进并返回运动状态', async () => {
  await call('load', { id: 'ramp-pulley' });
  const r = parse(await call('advance', { steps: 30 }));
  assert.equal(r.ok, true);
  const a = r.bodies.find(b => b.label === 'm=1kg'), b = r.bodies.find(b => b.label === 'm=2kg');
  assert.ok(Math.abs(a.speed - b.speed) < 0.05 && a.speed > 0.5, '连接体同速率 ' + a.speed);
});
await test('inspect 支持模糊 body + y 向上为正 + sumF', async () => {
  const r = parse(await call('inspect', { body: 'm=2kg' }));
  assert.equal(r.body.label, 'm=2kg');
  assert.ok(r.forces.some(f => f.type === 'gravity'));
  assert.ok(Math.abs(r.kinematics.a - 4.905) < 0.2, 'a≈4.905: ' + r.kinematics.a);
  assert.ok(r.kinematics.vy < 0, '悬挂块下落：y 向上为正时 vy<0，实际 ' + r.kinematics.vy);
  assert.ok(r.sumF && typeof r.sumF.mag === 'number');
});
await test('apply 恒力/初速度/理想化开关并返回状态', async () => {
  await call('load', { id: 'newton2' });
  const r = parse(await call('apply', { body: '1kg', force: { x: 0, y: 0 }, ideal: { airDrag: { on: true, k: 1, model: 'quadratic' } } }));
  assert.equal(r.ok, true);
  assert.equal(r.applied.airDrag.on, true);
  const r2 = parse(await call('apply', { ideal: { airDrag: { on: false } } }));
  assert.equal(r2.applied.airDrag.on, false);
});
await test('curve 返回精简点列', async () => {
  const c = parse(await call('curve', { id: 'n2-aF', params: { m: 2 }, n: 5 }));
  assert.ok(c.count >= 5 && c.points.length === c.count);
  assert.ok(Array.isArray(c.points) && c.points[0].x === 0);
});
await test('build_scene：声明式建板块/小球场景并按统一坐标运行', async () => {
  const built = parse(await call('build_scene', {
    bodies: [
      { type: 'box', label: '板A', w: 4, h: 0.3, mass: 2, x: 0, friction: 0.2 },
      { type: 'box', label: '块B', w: 0.4, h: 0.4, mass: 1, x: -1.5, y: 0.5, vx: 4, friction: 0.2 },
    ],
  }));
  assert.equal(built.ok, true); assert.equal(built.loaded, true);
  assert.ok(built.bodies.find(b => b.label === '板A').y > 0);
  const st = parse(await call('advance', { steps: 6 }));
  const b = st.bodies.find(x => x.label === '块B');
  assert.ok(b.vx > 0.5, '块B 仍向右运动: ' + b.vx);
  assert.ok(Math.abs(b.y - 0.5) < 0.15, '块B 停在板上 y≈0.5: ' + b.y);
});
await test('build_scene：斜面/滑轮/绳 可构建且能推进', async () => {
  const built = parse(await call('build_scene', {
    bodies: [
      { type: 'ramp', label: '斜面', width: 2, height: 1 },
      { type: 'pulley', label: '滑轮', x: -1, y: 1.4 },
      { type: 'box', label: '块', w: 0.3, h: 0.3, mass: 1, x: 0.3, y: 0.9 },
      { type: 'ball', label: '球', r: 0.15, mass: 2, x: -1, y: 0.6 },
    ],
    ropes: [{ a: '块', b: '球' }],
  }));
  assert.equal(built.ok, true);
  const st = parse(await call('advance', { steps: 10 }));
  assert.ok(st.bodies.some(b => b.label === '球'));
});
await test('teach/ask 在无页面时明确返回 delivered:false', async () => {
  const t = parse(await call('teach', { text: '测试', focus: { bodyId: '块' } }));
  assert.equal(t.delivered, false);
  const a = parse(await call('ask', { q: '选哪个？', opts: ['A', 'B'] }));
  assert.equal(a.delivered, false);
});

await test('catalog bank：what:"bank" 只列题库条目（id/title/topic/hasScene）', async () => {
  const c = parse(await call('catalog', { what: 'bank' }));
  assert.ok(Array.isArray(c.bank) && c.bank.length >= 7);
  assert.equal(c.presets, undefined);
  const m = c.bank.find(x => x.id === 'M#104');
  assert.ok(m && m.hasScene === true && m.title.includes('木板') && m.topic);
});

await test('load bank M#104：自动读取 scene 并返回 bank/problem/answer/trap（g=10、fx 校准）', async () => {
  const r = parse(await call('load', { id: 'M#104' }));
  assert.equal(r.ok, true); assert.equal(r.kind, 'bank'); assert.equal(r.id, 'M#104'); assert.equal(r.loaded, true);
  assert.equal(r.bank.id, 'M#104'); assert.equal(r.bank.title, r.title);
  assert.ok(r.bank.stem.includes('物块B') && r.bank.answer.includes('4 m') && r.bank.trap && r.bank.errorType);
  assert.equal(r.problem, r.bank.stem); assert.equal(r.answer, r.bank.answer); assert.equal(r.trap, r.bank.trap);
  assert.ok(Array.isArray(r.steps) && r.steps.length >= 2);
  assert.ok(r.bodies.some(b => b.label === '木板A 2kg'));
  assert.ok(r.bodies.some(b => b.label === '物块B 1kg' && b.vx === 8), 'B 初速仍为 8 m/s');
  const full = parse(await call('state', { full: true }));
  assert.equal(full.gravity, 10, 'scene.gravity=10 必须被 load 保留');
  const A = full.bodies.find(b => b.label === '木板A 2kg'), B = full.bodies.find(b => b.label === '物块B 1kg');
  assert.equal(A.fx, 6); assert.equal(B.fx, -5);
});

await test('M#104 校准后：aA=3、aB=−5，60 步共速 v≈3，相对位移≈4 m（60Hz 离散 3.93）', async () => {
  const before = parse(await call('load', { id: 'M#104' }));
  const A0 = before.bodies.find(b => b.label === '木板A 2kg'), B0 = before.bodies.find(b => b.label === '物块B 1kg');
  const st = parse(await call('advance', { steps: 60 }));
  const A = st.bodies.find(b => b.label === '木板A 2kg'), B = st.bodies.find(b => b.label === '物块B 1kg');
  assert.ok(Math.abs(A.vx - 3) < 0.05 && Math.abs(B.vx - 3) < 0.05, '共速 v≈3: A=' + A.vx + ' B=' + B.vx);
  const rel = (B.x - A.x) - (B0.x - A0.x);
  assert.ok(Math.abs(rel - 4) < 0.1, '相对位移≈4 m（解析 4.0，离散约 3.93）: ' + rel);
  const iB = parse(await call('inspect', { body: '物块B' }));
  assert.ok(Math.abs(iB.kinematics.ax + 5) < 0.1, 'aB=−5: ' + iB.kinematics.ax);
  assert.ok(Math.abs(iB.kinematics.vx - 3) < 0.05, 'vx=+3: ' + iB.kinematics.vx);
  const iA = parse(await call('inspect', { body: '木板A' }));
  assert.ok(Math.abs(iA.kinematics.ax - 3) < 0.1, 'aA=3: ' + iA.kinematics.ax);
});

await test('load 无 scene 的 bank 题：返回 scene:null，不加载场景', async () => {
  await call('load', { id: 'M#104' });
  const r = parse(await call('load', { id: 'M#105' }));
  assert.equal(r.kind, 'bank'); assert.equal(r.id, 'M#105'); assert.equal(r.loaded, false); assert.equal(r.scene, null);
  assert.equal(r.problem, r.bank.stem); assert.ok(r.answer && r.trap && r.errorType);
  assert.ok(/scene:null|暂无/.test(r.note), r.note);
  const st = parse(await call('state', {}));
  assert.ok(st.bodies.some(b => b.label === '木板A 2kg'), '未加载场景：保留原场景不变');
});

await test('inspect x 方向符号：vx/ax 与 state 同号（修复前为负），vy/ay 仍 y 向上为正', async () => {
  await call('load', { id: 'newton2' });
  const st = parse(await call('advance', { steps: 30 }));
  const b = st.bodies.find(x => x.label === 'm=1kg');
  const r = parse(await call('inspect', { body: 'm=1kg' }));
  assert.ok(r.kinematics.vx > 0 && Math.abs(r.kinematics.vx - b.vx) < 0.05, 'inspect.vx=' + r.kinematics.vx + ' state.vx=' + b.vx);
  assert.ok(r.kinematics.ax > 0 && Math.abs(r.kinematics.ax - 10) < 0.5, 'a=10: ' + r.kinematics.ax);
  assert.equal(r.kinematics.vy, 0); assert.equal(r.kinematics.ay, 0);
});

await test('apply.ops 批量：一次给 A、B 两物体设不同恒力并生效', async () => {
  await call('load', { id: 'newton2' });
  const r = parse(await call('apply', { ops: [
    { body: '1kg', force: { x: 3, y: 0 } },
    { body: '2kg', force: { x: 4, y: 0 } },
  ] }));
  assert.equal(r.ok, true);
  assert.ok(Array.isArray(r.applied.ops) && r.applied.ops.length === 2, 'applied.ops 数组');
  assert.equal(r.applied.ops[0].body, 'm=1kg'); assert.deepEqual(r.applied.ops[0].force, { x: 3, y: 0 });
  assert.equal(r.applied.ops[1].body, 'm=2kg'); assert.deepEqual(r.applied.ops[1].force, { x: 4, y: 0 });
  const st = parse(await call('advance', { steps: 30 }));
  const a = st.bodies.find(b => b.label === 'm=1kg'), b = st.bodies.find(b => b.label === 'm=2kg');
  assert.ok(Math.abs(a.vx - 1.5) < 0.15, '1kg v=1.5: ' + a.vx);
  assert.ok(Math.abs(b.vx - 1.0) < 0.15, '2kg v=1.0: ' + b.vx);
});

await test('apply ops 可与单个 body/force 及 ideal 混用', async () => {
  await call('load', { id: 'newton2' });
  const r = parse(await call('apply', { body: '1kg', force: { x: 4, y: 0 }, ops: [{ body: '2kg', force: { x: 2, y: 0 }, velocity: { vx: 1, vy: 0 } }], ideal: { airDrag: { on: false } } }));
  assert.equal(r.ok, true);
  assert.equal(r.applied.force.body, 'm=1kg'); assert.equal(r.applied.force.x, 4);
  assert.equal(r.applied.ops[0].body, 'm=2kg'); assert.deepEqual(r.applied.ops[0].velocity, { vx: 1, vy: 0 });
  assert.equal(r.applied.airDrag.on, false);
  const st = parse(await call('advance', { steps: 30 }));
  const a = st.bodies.find(b => b.label === 'm=1kg'), b = st.bodies.find(b => b.label === 'm=2kg');
  assert.ok(Math.abs(a.vx - 2) < 0.15, '1kg a=4 → v=2: ' + a.vx);
  assert.ok(Math.abs(b.vx - 1.5) < 0.15, '2kg v0=1, a=1 → v=1.5: ' + b.vx);
});

server.kill();
console.log(`\n${passed} 项全部通过`);
process.exit(0);
