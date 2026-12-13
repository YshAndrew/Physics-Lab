// MCP 演示脚本：spawn server → 握手 → 加载斜面 → 查受力 → 步进 → 打印"苏格拉底式"问答素材。
// 运行：node scripts/mcp-demo.mjs   （无需任何依赖，复用项目内 mcp/server.mjs）
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const server = spawn(process.execPath, [path.join(here, '..', 'mcp', 'server.mjs')], { stdio: ['pipe', 'pipe', 'inherit'] });
let buf = ''; const pending = new Map();
server.stdout.on('data', d => {
  buf += d.toString(); let i;
  while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue; const m = JSON.parse(line); if (m.id != null && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } }
});
let seq = 0;
const req = (method, params) => new Promise((res, rej) => { const id = ++seq; pending.set(id, res); server.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); setTimeout(() => rej(new Error('timeout ' + method)), 8000); });
const call = (name, args) => req('tools/call', { name, arguments: args });
const parse = r => JSON.parse(r.result.content[0].text);

console.log('== Physics-Lab MCP 演示 ==');
await req('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'demo', version: '0' } });
server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
const tools = (await req('tools/list')).result.tools.map(t => t.name);
console.log('可用 tools(' + tools.length + '):', tools.join(', '));

await call('load_preset', { id: 'ramp' });
await call('step', { n: 90 });
const sc = parse(await call('get_scene', {}));
const block = sc.bodies.find(b => b.label === '滑块');
const fs = parse(await call('query_forces', { bodyId: String(block.id) }));
const kin = parse(await call('get_kinematics', { bodyId: String(block.id) }));
console.log('\n[场景] 斜面滑块，受力:');
fs.forEach(f => console.log('  -', f.label, f.mag.toFixed(2), 'N'));
console.log('[运动学] v=', kin.speed.toFixed(2), 'm/s  a=', kin.aMag.toFixed(2), 'm/s²');

const G = fs.find(f => f.type === 'gravity'), N = fs.find(f => f.type === 'normal');
console.log('\n[苏格拉底素材]');
console.log('  问: 支持力 N 与重力 G 的关系？  答: N≈G·cosθ =', (G.mag * Math.cos(Math.PI / 6)).toFixed(2), 'N，实测 N=', N.mag.toFixed(2), 'N');
console.log('  问: 滑块是否平衡？  答: 看 ΣF 与 a；a=', kin.aMag.toFixed(2), 'm/s²');

await call('set_frictionless', { on: true });
await call('step', { n: 60 });
const kin2 = parse(await call('get_kinematics', { bodyId: String(block.id) }));
console.log('  问: 去掉摩擦后加速度如何变？  答: a 从', kin.aMag.toFixed(2), '→', kin2.aMag.toFixed(2), 'm/s²（增大）');
server.kill();
console.log('\n== 演示结束 ==');
process.exit(0);