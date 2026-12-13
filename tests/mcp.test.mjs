// MCP server 端到端测试：stdio 握手 + tools/list + load_preset + step + query_forces
// 运行: npm test
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = spawn(process.execPath, [path.join(here, '..', 'mcp', 'server.mjs')], { stdio: ['pipe', 'pipe', 'pipe'] });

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
const call = (name, args) => req('tools/call', { name, arguments: args });
const parse = r => JSON.parse(r.result.content[0].text);

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('  ✓ ' + name); }

console.log('MCP server 端到端测试');
await test('initialize 握手', async () => {
  const r = await req('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  assert.equal(r.result.serverInfo.name, 'physics-lab');
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
});
await test('tools/list 含核心工具', async () => {
  const r = await req('tools/list');
  const names = r.result.tools.map(t => t.name);
  ['load_preset', 'query_forces', 'step', 'load_template'].forEach(n => assert.ok(names.includes(n), n));
});
await test('load_preset + step + query_forces 斜面 N=mg·cosθ', async () => {
  await call('load_preset', { id: 'ramp' });
  await call('step', { n: 90 });
  const sc = parse(await call('get_scene', {}));
  const block = sc.bodies.find(b => b.label === '滑块');
  const fs = parse(await call('query_forces', { bodyId: String(block.id) }));
  const N = fs.find(f => f.type === 'normal');
  const G = fs.find(f => f.type === 'gravity');
  assert.ok(N && G, '应有支持力与重力');
  assert.ok(Math.abs(N.mag - G.mag * Math.cos(Math.PI / 6)) <= 1.5, `N≈mg·cos30°: N=${N.mag}, G·cos30=${(G.mag * Math.cos(Math.PI / 6)).toFixed(2)}`);
});
await test('load_template 返回题目+讲解', async () => {
  const r = parse(await call('load_template', { id: 'tpl-ramp', params: { m: 2, theta: 30, mu: 0.8 } }));
  assert.ok(r.problem.includes('2') && Array.isArray(r.steps) && r.steps.length >= 3, '题目+分步');
});
await test('set_air_drag / set_frictionless 生效', async () => {
  const a = parse(await call('set_air_drag', { on: true, k: 1, model: 'quadratic' }));
  assert.equal(a.airDrag.on, true);
  const f = parse(await call('set_frictionless', { on: true }));
  assert.equal(f.frictionless, true);
});

server.kill();
console.log(`\n${passed} 项全部通过`);
process.exit(0);