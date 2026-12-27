// 零 npm 依赖的浏览器回归 runner：静态托管 src/ + 本机 Chrome/Edge（headless + CDP）运行 selftest.html。
// 支持环境变量 CHROME_BIN 指定浏览器路径；GitHub Actions ubuntu-latest 可直接运行（已预装 Chrome）。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = path.join(root, 'src');
const timeoutMs = Number(process.env.SELFTEST_TIMEOUT_MS || 120000);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
};

function findBrowser() {
  const candidates = [];
  if (process.env.CHROME_BIN) candidates.push(process.env.CHROME_BIN);
  if (process.platform === 'win32') {
    candidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    );
  } else if (process.platform === 'darwin') {
    candidates.push('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome');
  }
  for (const c of candidates) if (c && fs.existsSync(c)) return c;
  const names = process.platform === 'win32' ? ['chrome', 'msedge'] : ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'msedge'];
  for (const name of names) {
    const r = spawnSync(process.platform === 'win32' ? 'where' : 'which', [name], { encoding: 'utf8' });
    if (r.status === 0 && r.stdout.trim()) {
      const first = r.stdout.trim().split(/\r?\n/)[0];
      if (fs.existsSync(first)) return first;
    }
  }
  throw new Error('未找到 Chrome/Edge/Chromium，请设置环境变量 CHROME_BIN');
}

const server = http.createServer((req, res) => {
  try {
    const u = new URL(req.url, 'http://127.0.0.1');
    const rel = decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname).replace(/^\/+/, '');
    const fp = path.resolve(srcRoot, rel);
    if (fp !== srcRoot && !fp.startsWith(srcRoot + path.sep)) { res.writeHead(403); res.end(); return; }
    const data = fs.readFileSync(fp);
    res.writeHead(200, { 'content-type': MIME[path.extname(fp).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (e) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
  }
});

await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'physics-lab-selftest-'));
const browserBin = findBrowser();
let chrome = null, ws = null;
let timer = null;

async function cleanup() {
  if (timer) clearTimeout(timer);
  if (ws) { try { ws.close(); } catch (e) {} }
  if (chrome && chrome.pid) {
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(chrome.pid), '/T', '/F'], { stdio: 'ignore' });
      else chrome.kill('SIGKILL');
    } catch (e) {}
  }
  await new Promise(resolve => server.close(resolve));
  if (server.closeAllConnections) server.closeAllConnections();
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch (e) {}
}

const main = async () => {
  chrome = spawn(browserBin, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0',
    '--user-data-dir=' + profile, 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const cdpPort = await new Promise((resolve, reject) => {
    let buf = '';
    const t = setTimeout(() => reject(new Error('等待浏览器 CDP 就绪超时')), 20000);
    const onData = chunk => {
      buf += chunk.toString('utf8');
      const m = /DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//.exec(buf);
      if (m) { clearTimeout(t); resolve(Number(m[1])); }
    };
    chrome.stderr.on('data', onData);
    chrome.once('exit', code => { clearTimeout(t); reject(new Error('浏览器提前退出 code=' + code + '\n' + buf.slice(-800))); });
  });

  const targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json/list`)).json();
  const page = targets.find(t => t.type === 'page');
  if (!page) throw new Error('未找到可用的 page target');
  ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });

  let seq = 0;
  const pending = new Map(), pageErrors = [];
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id) {
      const p = pending.get(msg.id);
      if (p) { pending.delete(msg.id); msg.error ? p.reject(new Error(JSON.stringify(msg.error))) : p.resolve(msg.result); }
    } else if (msg.method === 'Runtime.exceptionThrown') {
      pageErrors.push(msg.params.exceptionDetails?.exception?.description || msg.params.exceptionDetails?.text || 'exception');
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      pageErrors.push(msg.params.args.map(a => a.value || a.description || '').join(' '));
    }
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send('Runtime.enable');
  await send('Page.enable');
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/selftest.html?run=${Date.now()}` });

  const t0 = Date.now();
  let title = '';
  while (Date.now() - t0 < timeoutMs) {
    await new Promise(r => setTimeout(r, 600));
    const r = await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true });
    title = (r.result && r.result.value) || '';
    if (/^SELFTEST\s+\d+\/\d+/.test(title)) break;
  }
  const evalRes = await send('Runtime.evaluate', { expression: 'JSON.stringify(window.__SELFTEST__ || [])', returnByValue: true });
  const results = JSON.parse((evalRes.result && evalRes.result.value) || '[]');
  const passed = results.filter(r => r.pass).length, failed = results.filter(r => !r.pass);
  console.log(`\n浏览器 selftest：${passed}/${results.length} PASS（标题 ${title}，用时 ${((Date.now() - t0) / 1000).toFixed(1)}s）`);
  for (const f of failed) console.error('  FAIL: ' + f.name + ' → ' + JSON.stringify(f.detail));
  if (pageErrors.length) console.error('页面异常：\n' + pageErrors.join('\n'));
  const ok = results.length > 0 && passed === results.length && title === `SELFTEST ${passed}/${results.length}` && pageErrors.length === 0;
  if (!ok) process.exitCode = 1;
};

timer = setTimeout(() => { console.error('浏览器回归整体超时'); process.exitCode = 1; cleanup().then(() => process.exit(1)); }, timeoutMs + 30000);

try {
  await main();
} catch (e) {
  console.error('浏览器回归运行失败：' + (e && e.stack || e));
  process.exitCode = 1;
} finally {
  await cleanup();
}
