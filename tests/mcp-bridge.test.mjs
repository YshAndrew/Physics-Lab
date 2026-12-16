// MCP 桥端到端测试：stdio + 本地 HTTP 长轮询桥（用假页面客户端模拟浏览器）
// 验证：静态托管/token 鉴权 → 握手识别页面模式 → 工具转发并原样回传 → 串行 → 讲解类工具 → 断开回退 headless
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = spawn(process.execPath, [path.join(here, '..', 'mcp', 'server.mjs'), '--port', '0'], {
  stdio: ['pipe', 'pipe', 'pipe'],
  env: Object.assign({}, process.env, { PHYSICS_LAB_BRIDGE_TTL_MS: '700' }),
});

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
    setTimeout(() => rej(new Error('timeout: ' + method)), 12000);
  });
}
const call = (name, args) => req('tools/call', { name, arguments: args });
const parse = r => JSON.parse(r.result.content[0].text);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 从 stderr 解析桥地址与 token */
let bridgePort = 0, bridgeToken = '';
let errBuf = '';
const bridgeReady = new Promise((resolve, reject) => {
  const to = setTimeout(() => reject(new Error('bridge not ready: ' + errBuf)), 8000);
  server.stderr.on('data', d => {
    errBuf += d.toString();
    const m = errBuf.match(/bridge http:\/\/127\.0\.0\.1:(\d+)\/\?token=([0-9a-f]+)/);
    if (m) { bridgePort = Number(m[1]); bridgeToken = m[2]; clearTimeout(to); resolve(); }
  });
});

/* 假页面客户端：长轮询接命令并回执 */
function startFakePage(handler) {
  let stopped = false, ctrl = null;
  const got = [];
  (async function loop() {
    while (!stopped) {
      try {
        ctrl = new AbortController();
        const r = await fetch(`http://127.0.0.1:${bridgePort}/bridge/next?token=${bridgeToken}&wait=1200`, { signal: ctrl.signal });
        if (stopped) break;
        if (r.status === 204 || !r.ok) { await sleep(100); continue; }
        const cmd = await r.json();
        got.push(cmd);
        const result = await handler(cmd);
        await fetch(`http://127.0.0.1:${bridgePort}/bridge/result?token=${bridgeToken}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id: cmd.id, ok: true, result }),
        });
      } catch (e) { await sleep(150); }
    }
  })();
  return { got, stop() { stopped = true; if (ctrl) ctrl.abort(); return sleep(200); } };
}

let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log('  ✓ ' + name); }

console.log('MCP 桥端到端测试');
await bridgeReady;
await test('initialize 握手', async () => {
  const r = await req('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '0' } });
  assert.equal(r.result.serverInfo.name, 'physics-lab');
  server.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
});
await test('tools/list 含讲解类新工具 + bridge_info', async () => {
  const r = await req('tools/list');
  const names = r.result.tools.map(t => t.name);
  ['explain', 'highlight', 'annotate', 'focus', 'set_paused', 'bridge_info', 'load_scene', 'teach_step', 'ask_user', 'get_state', 'open_page'].forEach(n => assert.ok(names.includes(n), n));
});
await test('bridge_info 返回托管地址与状态', async () => {
  const r = parse(await call('bridge_info', {}));
  assert.equal(r.port, bridgePort);
  assert.ok(r.url.startsWith('http://127.0.0.1:' + bridgePort + '/'));
  assert.equal(r.connected, false);
  assert.equal(r.mode, 'headless');
});
await test('open_page dryRun 不真正开浏览器，只返回 connectUrl', async () => {
  const r = parse(await call('open_page', { dryRun: true }));
  assert.equal(r.opened, false);
  assert.equal(r.dryRun, true);
  assert.ok(r.connectUrl.includes('token='));
});
await test('headless 下 get_state 精简状态；teach_step/ask_user 返回 delivered:false', async () => {
  const st = parse(await call('get_state', {}));
  assert.equal(st.mode, 'headless');
  assert.ok(Array.isArray(st.bodies));
  assert.equal(st.chat.available, false);
  const t = parse(await call('teach_step', { text: '测试' }));
  assert.equal(t.delivered, false);
  const a = parse(await call('ask_user', { question: '测试问题' }));
  assert.equal(a.delivered, false);
});
await test('静态托管注入桥配置；无 token 拒绝', async () => {
  const html = await (await fetch(`http://127.0.0.1:${bridgePort}/`)).text();
  assert.ok(html.includes('mcp-bridge.js'), '含 bridge 脚本');
  assert.ok(html.includes('__PHYSICS_LAB_BRIDGE__'), '注入桥配置');
  assert.ok(html.includes(bridgeToken), '注入 token');
  const bad = await fetch(`http://127.0.0.1:${bridgePort}/bridge/next?token=wrong`);
  assert.equal(bad.status, 403);
  const js = await fetch(`http://127.0.0.1:${bridgePort}/mcp-bridge.js`);
  assert.equal(js.status, 200);
  // CORS：允许任意静态托管页面跨源接入
  const pre = await fetch(`http://127.0.0.1:${bridgePort}/bridge/hello`, { method: 'OPTIONS', headers: { origin: 'http://localhost:3000' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), '*');
});
await test('无页面连接时讲解类工具返回 delivered:false', async () => {
  const r = parse(await call('explain', { text: '测试' }));
  assert.equal(r.delivered, false);
  assert.equal(r.mode, 'headless');
});

const fakeScene = { version: 2, gravity: 9.81, bodies: [], constraints: [], extra: { airDrag: { on: false, k: 0.5, model: 'linear' }, frictionless: false }, _fromPage: true };
let page = null;
await test('页面握手 + load_preset 转发到页面并原样回传', async () => {
  const h = await fetch(`http://127.0.0.1:${bridgePort}/bridge/hello?token=${bridgeToken}`);
  assert.equal(h.status, 200);
  page = startFakePage(cmd => {
    if (cmd.tool === 'load_preset') return Object.assign({}, fakeScene, { _echo: cmd.args.id });
    if (cmd.tool === 'explain') { const q = /？|\?$/.test(String(cmd.args.text || '')) ? { action: 'question', question: cmd.args.text } : { action: 'continue' }; return { delivered: true, title: cmd.args.title || 'AI 讲解', step: cmd.args.step || null, ...(cmd.args.wait ? q : {}) }; }
    return Object.assign({}, fakeScene, { _echo: cmd.tool });
  });
  const r = parse(await call('load_preset', { id: 'ramp-pulley' }));
  assert.equal(r._echo, 'ramp-pulley', '转发到页面并回传');
  assert.ok(page.got.some(c => c.tool === 'load_preset'), '页面收到命令');
  const r2 = parse(await call('explain', { text: '第一步', title: '受力分析', step: 1, total: 3 }));
  assert.equal(r2.delivered, true);
  assert.equal(r2.step, 1);
  const r3 = parse(await call('explain', { text: '等用户点击继续', wait: true, waitTimeoutMs: 2000 }));
  assert.equal(r3.action, 'continue');
  assert.ok(page.got.some(c => c.tool === 'explain' && c.args.wait === true), 'wait 参数原样转发');
  const r4 = parse(await call('teach_step', { text: '第1步', ask: { question: '向哪边滑？', options: ['向下', '向上'] }, action: { run: { ms: 200, speed: 2 } } }));
  assert.equal(r4._echo, 'teach_step');
  assert.ok(page.got.some(c => c.tool === 'teach_step' && c.args.ask.question === '向哪边滑？' && c.args.action.run.ms === 200), 'teach_step 复合参数原样转发');
  const r5 = parse(await call('ask_user', { question: '你觉得呢？', options: ['对', '错'] }));
  assert.equal(r5._echo, 'ask_user');
  assert.ok(page.got.some(c => c.tool === 'ask_user' && c.args.options.length === 2));
});
await test('explain 学生举手提问：question 字段原样透传（M45）', async () => {
  const r = parse(await call('explain', { text: '为什么支持力不是 mg？', wait: true, waitTimeoutMs: 2000 }));
  assert.equal(r.action, 'question');
  assert.equal(r.question, '为什么支持力不是 mg？');
  assert.equal(r.delivered, true, '提问同样是一次送达');
});
await test('并发调用按顺序串行转发', async () => {
  page.stop();
  await sleep(50);
  const order = [];
  page = startFakePage(async cmd => {
    order.push(cmd.tool);
    await sleep(cmd.tool === 'step' ? 120 : 20);
    return Object.assign({}, fakeScene, { _echo: cmd.tool });
  });
  await sleep(120);
  // 先发 step（慢），立刻发 get_scene（快）：队列必须保证 step 先到先执行
  const p1 = call('step', { n: 2 });
  await sleep(30);
  const p2 = call('get_scene', {});
  const r2 = parse(await p2);
  const r1 = parse(await p1);
  assert.deepEqual(order.slice(-2), ['step', 'get_scene']);
  assert.equal(r1._echo, 'step');
  assert.equal(r2._echo, 'get_scene');
});
await test('页面断开后自动回退 headless', async () => {
  await page.stop();
  await sleep(900); // 超过 CLIENT_TTL(700ms)
  const sc = parse(await call('load_preset', { id: 'ramp' }));
  assert.equal(sc.version, 2);
  assert.ok(sc.bodies.some(b => b.label === 'ramp'), '真实 headless 场景');
  const ex = parse(await call('explain', { text: 'x' }));
  assert.equal(ex.delivered, false);
});
await test('可见页面接管：后台标签不抢桥，可见新页接管并令旧等待者立即 409', async () => {
  const H = (cid, vis, title) => fetch(`http://127.0.0.1:${bridgePort}/bridge/hello?token=${bridgeToken}&cid=${cid}&vis=${vis}&title=${encodeURIComponent(title)}&focus=1`).then(r => r.json());
  const hA = await H('pgA', '1', 'LabA');
  assert.equal(hA.active, true);
  const hB = await H('pgB', '0', 'BackB');
  assert.equal(hB.active, false, '后台标签页不能抢走活动页面');
  let info = parse(await call('bridge_info', {}));
  assert.equal(info.page.cid, 'pgA');
  assert.equal(info.page.title, 'LabA');
  assert.equal(info.page.visible, true);
  assert.equal(info.connected, true);
  const nextA = fetch(`http://127.0.0.1:${bridgePort}/bridge/next?token=${bridgeToken}&cid=pgA&wait=5000&vis=1`).then(r => r.status).catch(() => 0);
  await sleep(120);
  const hC = await H('pgC', '1', 'LabC');
  assert.equal(hC.active, true, '新的可见页面接管桥');
  assert.equal(await nextA, 409, '旧页面的长轮询立即收到 409');
  info = parse(await call('bridge_info', {}));
  assert.equal(info.page.cid, 'pgC');
  assert.equal(info.page.title, 'LabC');
  const nextC = fetch(`http://127.0.0.1:${bridgePort}/bridge/next?token=${bridgeToken}&cid=pgC&wait=200&vis=1`).then(r => r.status);
  assert.equal(await nextC, 204, '新页面正常轮询');
});

server.kill();
console.log(`\n${passed} 项全部通过`);
process.exit(0);
