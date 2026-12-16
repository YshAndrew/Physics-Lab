#!/usr/bin/env node
// Physics-Lab MCP server（stdio, 零外部依赖, 原生 JSON-RPC 2.0）
// 复用 src/lab-core.js + headless matter-js，保证与网页同一套物理/单位/受力。
// 两种模式：
//   1) 浏览器页面已连接（页面通过本地 HTTP 桥长轮询接入）→ 工具调用转发给页面执行，用户在画布上实时看到操作；
//   2) 没有页面连接 → 本进程 headless 引擎兜底（原有行为不变）。
// 任何支持 MCP 的 agent（Claude Desktop/豆包/Cursor）填 mcp.config.example.json 即可驱动实验室。
// 注意：stdout 只输出 JSON-RPC；调试信息一律走 stderr。
import readline from 'node:readline';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';

LabCore.bindMatter(Matter);
const { Engine, Composite, Body } = Matter;
const STEP = 1000 / 60;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, '..', 'src');

const engine = Engine.create();
engine.gravity.y = 1; engine.positionIterations = 10; engine.velocityIterations = 8;
let airDrag = { on: false, k: 0.5, model: 'linear' };
let frictionless = false;

function step(n) {
  for (let i = 0; i < n; i++) {
    LabCore.applyCustomForces(Matter, engine, { dragOn: airDrag.on, dragK: airDrag.k, dragModel: airDrag.model });
    Engine.update(engine, STEP);
    LabCore.enforceRopes(Matter, engine); // 理想绳不可伸长（M31）
    LabCore.solvePulleys(Matter, engine, STEP / 1000);
    LabCore.trackAccel(Matter, engine, STEP / 1000);
    LabCore.checkRopeBreak(Matter, engine);
  }
}
function bodies() { return Composite.allBodies(engine.world); }
function findBody(id) {
  const b = bodies().find(x => String(x.id) === String(id) || x.label === id);
  if (!b) throw new Error('未找到物体: ' + id);
  return b;
}
function setFrictionless(on) {
  frictionless = on;
  bodies().forEach(b => {
    b.plugin = b.plugin || {};
    if (on) { if (!b.plugin._fric) b.plugin._fric = { f: b.friction, fs: b.frictionStatic }; b.friction = 0; b.frictionStatic = 0; }
    else if (b.plugin._fric) { b.friction = b.plugin._fric.f; b.frictionStatic = b.plugin._fric.fs; }
  });
}
const scene = () => LabCore.serializeScene(engine, { airDrag, frictionless });
const text = (o) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o) }] });

/* 把页面回传的场景同步到 headless 影子引擎：页面断开后兜底仍与最后画布状态一致 */
function syncHeadless(sc) {
  try {
    Composite.clear(engine.world, false);
    LabCore.deserializeScene(Matter, engine, sc);
    engine.gravity.y = 1;
    if (sc.extra && sc.extra.airDrag) airDrag = { on: !!sc.extra.airDrag.on, k: sc.extra.airDrag.k != null ? sc.extra.airDrag.k : 0.5, model: sc.extra.airDrag.model === 'quadratic' ? 'quadratic' : 'linear' };
    if (sc.extra && sc.extra.frictionless != null) frictionless = !!sc.extra.frictionless;
  } catch (e) { process.stderr.write('[physics-lab-mcp] syncHeadless failed: ' + e.message + '\n'); }
}

const TOOLS = [
  { name: 'list_presets', description: '列出所有教学场景预设(id/name/desc)', inputSchema: { type: 'object', properties: {} } },
  { name: 'load_preset', description: '加载预设并返回场景', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'list_templates', description: '列出参数化题目模板(id/name/params)', inputSchema: { type: 'object', properties: {} } },
  { name: 'load_template', description: '按参数加载题目模板, 返回场景+题目+分步讲解', inputSchema: { type: 'object', properties: { id: { type: 'string' }, params: { type: 'object' } }, required: ['id'] } },
  { name: 'get_scene', description: '返回当前场景序列化(schema v2)', inputSchema: { type: 'object', properties: {} } },
  { name: 'export_scene', description: '同 get_scene, 用于导出分享', inputSchema: { type: 'object', properties: {} } },
  { name: 'query_forces', description: '查询某物体真实受力(牛顿)', inputSchema: { type: 'object', properties: { bodyId: { type: 'string' } }, required: ['bodyId'] } },
  { name: 'get_kinematics', description: '查询某物体运动学(SI)', inputSchema: { type: 'object', properties: { bodyId: { type: 'string' } }, required: ['bodyId'] } },
  { name: 'apply_force', description: '给物体设外加恒力(N)', inputSchema: { type: 'object', properties: { bodyId: { type: 'string' }, fx: { type: 'number' }, fy: { type: 'number' } }, required: ['bodyId'] } },
  { name: 'set_velocity', description: '设物体速度(m/s)', inputSchema: { type: 'object', properties: { bodyId: { type: 'string' }, vx: { type: 'number' }, vy: { type: 'number' } }, required: ['bodyId'] } },
  { name: 'step', description: '推进 n 个物理步(60Hz)；页面连接时逐帧可见播放', inputSchema: { type: 'object', properties: { n: { type: 'number' }, speed: { type: 'number', description: '页面播放倍速(0.1~4，默认1；0.5=半速)' } } } },
  { name: 'run', description: '推进 ms 毫秒仿真；页面连接时按真实时长可见播放', inputSchema: { type: 'object', properties: { ms: { type: 'number' }, speed: { type: 'number', description: '页面播放倍速(0.1~4，默认1；0.5=半速)' } } } },
  { name: 'set_air_drag', description: '设置空气阻力(on/k/model)', inputSchema: { type: 'object', properties: { on: { type: 'boolean' }, k: { type: 'number' }, model: { type: 'string' } } } },
  { name: 'set_frictionless', description: '光滑无摩擦开关', inputSchema: { type: 'object', properties: { on: { type: 'boolean' } }, required: ['on'] } },
  { name: 'list_relations', description: '列出高中力学关系函数库(a–F、v–t、F–Δx、T–L等)，供"一个量变另一个量怎么变"出图', inputSchema: { type: 'object', properties: {} } },
  { name: 'relation_curve', description: '计算关系函数曲线点列(函数图线数据)', inputSchema: { type: 'object', properties: { id: { type: 'string' }, params: { type: 'object' }, n: { type: 'number' } }, required: ['id'] } },
  { name: 'get_rope', description: '查询绳索参数(链节数/总长/段长/弹性/线密度/粗细/碰撞模式)', inputSchema: { type: 'object', properties: { ropeId: { type: 'string' } }, required: ['ropeId'] } },
  { name: 'set_rope', description: '改绳参数: length/segLen/density/radius/mode(virtual|solid) 触发重建, stiffness/damping 原地调', inputSchema: { type: 'object', properties: { ropeId: { type: 'string' }, length: { type: 'number' }, segLen: { type: 'number' }, density: { type: 'number' }, radius: { type: 'number' }, mode: { type: 'string' }, stiffness: { type: 'number' }, damping: { type: 'number' } }, required: ['ropeId'] } },
  /* ---- 讲解类工具（仅浏览器页面连接时生效） ---- */
  { name: 'explain', description: '显示讲解面板（宽屏在左侧窄栏、窄屏在底部抽屉，含标题/正文/步骤进度/上一步下一步/折叠）。wait:true 时阻塞直到用户点「继续 ▶」或按 Enter，返回 action:"continue"；用户也可在面板里「举手提问」，此时返回 action:"question" + question 字段（先回答，再继续讲），超时 action:"timeout"、关闭 "dismissed"', inputSchema: { type: 'object', properties: { text: { type: 'string' }, title: { type: 'string' }, step: { type: 'number' }, total: { type: 'number' }, sticky: { type: 'boolean' }, wait: { type: 'boolean', description: 'true=等待用户点击「继续」后才返回' }, waitTimeoutMs: { type: 'number', description: '等待超时(默认120000ms)' } }, required: ['text'] } },
  { name: 'highlight', description: '高亮页面上的物体（脉动描边+可选标签）', inputSchema: { type: 'object', properties: { bodyId: { type: 'string' }, on: { type: 'boolean' }, color: { type: 'string' }, label: { type: 'string' } }, required: ['bodyId'] } },
  { name: 'annotate', description: '在物体旁挂标注气泡（自动避让讲解面板/其他标注/面板，不叠字）；clear:true 清空，replace:true 先清空再添加', inputSchema: { type: 'object', properties: { bodyId: { type: 'string' }, text: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, offsetX: { type: 'number' }, offsetY: { type: 'number' }, color: { type: 'string' }, clear: { type: 'boolean' }, replace: { type: 'boolean' } } } },
  { name: 'focus', description: '页面镜头平滑聚焦到物体或世界坐标(x,y,zoom)，自动给左侧讲解面板让位；不传参数复位视野', inputSchema: { type: 'object', properties: { bodyId: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, zoom: { type: 'number' }, follow: { type: 'boolean' }, duration: { type: 'number' } } } },
  { name: 'set_paused', description: '控制页面仿真播放/暂停（paused:true 暂停，false 继续播放）', inputSchema: { type: 'object', properties: { paused: { type: 'boolean' } }, required: ['paused'] } },
  { name: 'load_scene', description: '加载自定义场景（schema v2，与 get_scene 返回格式相同），用于题库自建场景；keepOverlays:true 可保留已有标注/讲解/聊天，不必重建', inputSchema: { type: 'object', properties: { scene: { type: 'object' }, keepOverlays: { type: 'boolean' } }, required: ['scene'] } },
  { name: 'teach_step', description: '【首选教学复合工具】一次调用完成一个教学节拍：聊天消息 + 画布标注/高亮/聚焦 + 可选动态动作（设恒力并播放仿真）+ 可选提问并等待学生回答。把原来 6~8 次 annotate/highlight/focus/apply_force/run/explain 调用合并成 1 次。带 ask 时会阻塞，学生在网页聊天面板点选项或输入后返回 {answer}。', inputSchema: { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string' }, message: { type: 'string', description: '发到网页聊天面板的老师消息（支持 **粗体**/`公式`）；缺省用 title+text' }, step: { type: 'number' }, total: { type: 'number' }, chat: { type: 'boolean', description: '是否发聊天消息，默认 true' }, annotations: { type: 'array', items: { type: 'object', properties: { bodyId: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, text: { type: 'string' }, color: { type: 'string' }, offsetX: { type: 'number' }, offsetY: { type: 'number' } }, required: ['text'] } }, highlights: { type: 'array', items: { type: 'object', properties: { bodyId: { type: 'string' }, color: { type: 'string' }, label: { type: 'string' } }, required: ['bodyId'] } }, focus: { type: 'object', properties: { bodyId: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, zoom: { type: 'number' }, duration: { type: 'number' } } }, action: { type: 'object', description: '可选动态动作，在提问前/后执行', properties: { force: { type: 'object', properties: { bodyId: { type: 'string' }, fx: { type: 'number' }, fy: { type: 'number' } }, required: ['bodyId'] }, clearForce: { type: 'boolean' }, select: { type: 'string' }, run: { type: 'object', properties: { ms: { type: 'number' }, n: { type: 'number' }, speed: { type: 'number' } } } } }, ask: { type: 'object', properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, allowText: { type: 'boolean' }, hintChip: { type: 'boolean' }, timeoutMs: { type: 'number' } }, required: ['question'] }, askAt: { type: 'string', enum: ['before', 'after'], description: '有 action 和 ask 时：先问再动(before) 或先动再问(after，默认)' }, explain: { type: 'boolean', description: '是否同时显示左侧讲解卡（默认 false；聊天面板已显示消息）' } }, required: ['text'] } },
  { name: 'ask_user', description: '【向学生提问】在网页聊天面板显示问题/选项并等待学生回答（或超时）。学生可点选项或自由输入。返回 {action, text, index}。适合只需提问、不需要改动画布的时候。', inputSchema: { type: 'object', properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, allowText: { type: 'boolean' }, timeoutMs: { type: 'number' }, message: { type: 'string', description: '提问前先显示的补充消息（可选）' } }, required: ['question'] } },
  { name: 'get_state', description: '【精简状态】一次返回当前画布主要物体（位置/速度/加速度）、运行/暂停、聊天面板是否打开、当前互动课/等待学生回答状态。比 get_scene 小得多，先调它再决定下一步。', inputSchema: { type: 'object', properties: {} } },
  { name: 'open_page', description: '确保用户能看到画布：若当前无可见页面连接，就用系统默认浏览器打开 connectUrl 并等待页面接管；返回连接状态和页面标题/可见性。', inputSchema: { type: 'object', properties: { force: { type: 'boolean', description: '已连接时也重新打开浏览器' }, waitMs: { type: 'number', description: '等待页面接管的最长毫秒数，默认 5000' }, dryRun: { type: 'boolean', description: '只返回将要打开的 URL，不真正打开（测试用）' } } } },
  { name: 'bridge_info', description: '查询浏览器实时桥状态：页面 URL / 当前活动页面（可见性/是否聚焦/标题/最后心跳）/ 等待学生状态 / 外部静态页面接入方式', inputSchema: { type: 'object', properties: {} } },
];

const FORWARD_TOOLS = new Set([
  'load_preset', 'load_template', 'get_scene', 'export_scene', 'query_forces', 'get_kinematics',
  'apply_force', 'set_velocity', 'step', 'run', 'set_air_drag', 'set_frictionless', 'relation_curve',
  'get_rope', 'set_rope', 'explain', 'highlight', 'annotate', 'focus', 'set_paused', 'load_scene', 'teach_step', 'ask_user', 'get_state',
]);
const NEW_TOOLS = new Set(['explain', 'highlight', 'annotate', 'focus', 'set_paused', 'teach_step', 'ask_user']);

/* ---------------- 本地 HTTP 桥（零依赖：node:http + 长轮询） ---------------- */
const argv = process.argv.slice(2);
function argVal(flag) { const i = argv.indexOf(flag); return i >= 0 ? argv[i + 1] : null; }
if (argv.includes('--help') || argv.includes('-h')) {
  process.stderr.write([
    'Physics-Lab MCP server (stdio, JSON-RPC 2.0)',
    '',
    'Usage: node mcp/server.mjs [options]',
    '',
    'Options:',
    '  --port <n>   Browser bridge port (default 8765, env PHYSICS_LAB_BRIDGE_PORT; 0 = random; auto +1 if busy)',
    '  --host <h>   Bridge bind address (default 127.0.0.1, env PHYSICS_LAB_BRIDGE_HOST; use 0.0.0.0 to expose on LAN)',
    '  --no-bridge  Disable the local HTTP bridge (headless-only mode)',
    '  --help       Show this help',
    '',
    'Env: PHYSICS_LAB_BRIDGE_PORT / _HOST / _TOKEN / _TTL_MS / _INFO_FILE',
    '',
    'Once running, open the printed URL (or call the bridge_info tool) in a browser to see',
    'agent operations live on the canvas. Without a connected page, tools run headless.',
  ].join('\n') + '\n');
  process.exit(0);
}
const NO_BRIDGE = argv.includes('--no-bridge') || process.env.PHYSICS_LAB_BRIDGE_DISABLE === '1';
let basePort = Number(argVal('--port') != null ? argVal('--port') : (process.env.PHYSICS_LAB_BRIDGE_PORT || 8765));
if (!Number.isFinite(basePort) || basePort < 0) basePort = 8765;
const BRIDGE_HOST = argVal('--host') || process.env.PHYSICS_LAB_BRIDGE_HOST || '127.0.0.1';
const INFO_FILE = process.env.PHYSICS_LAB_BRIDGE_INFO_FILE || path.join(os.tmpdir(), 'physics-lab-bridge.json');
function persistedToken() {
  // 复用上次的 token：server 重启后已打开的页面无需刷新即可自动重连
  try {
    const j = JSON.parse(fs.readFileSync(INFO_FILE, 'utf8'));
    if (j && typeof j.token === 'string' && /^[0-9a-f]{8,}$/.test(j.token)) return j.token;
  } catch (e) {}
  return '';
}
const BRIDGE_TOKEN = process.env.PHYSICS_LAB_BRIDGE_TOKEN || persistedToken() || crypto.randomBytes(12).toString('hex');
const CLIENT_TTL = Number(process.env.PHYSICS_LAB_BRIDGE_TTL_MS || 8000);
function publicHost() { return (BRIDGE_HOST === '0.0.0.0' || BRIDGE_HOST === '::') ? '127.0.0.1' : BRIDGE_HOST; }
const bridge = { port: null, server: null, queue: [], pending: new Map(), waiters: [], lastSeen: 0, seq: 0, clients: new Map(), activeCid: '', active: null };

function clientFresh(c) { return !!c && (Date.now() - c.lastSeen) < CLIENT_TTL; }
function activeClient() { return bridge.activeCid ? (bridge.clients.get(bridge.activeCid) || null) : (bridge.clients.get('') || null); }
function bridgeConnected() {
  const waiting = bridge.waiters.some(w => !w.done && (!bridge.activeCid || !w.cid || w.cid === bridge.activeCid));
  if (waiting) return true;
  const ac = activeClient();
  if (ac) return clientFresh(ac);
  return false;
}
function touchClient(cid, meta) {
  cid = cid || '';
  if (bridge.activeCid && cid !== bridge.activeCid) return null;
  const now = Date.now();
  const cur = bridge.clients.get(cid) || { cid, firstSeen: now, visible: true, focused: false, title: '', href: '' };
  cur.lastSeen = now;
  if (meta) {
    if (meta.vis != null) cur.visible = meta.vis !== '0';
    if (meta.focus != null) cur.focused = meta.focus === '1';
    if (meta.title != null) cur.title = String(meta.title).slice(0, 120);
    if (meta.href != null) cur.href = String(meta.href).slice(0, 300);
  }
  bridge.clients.set(cid, cur);
  bridge.active = cur; bridge.lastSeen = now;
  return cur;
}
function dropInactiveWaiters(keepCid) {
  for (const w of bridge.waiters.slice()) {
    if (w.done) continue;
    const wc = w.cid || '';
    if (wc !== (keepCid || '')) {
      w.done = true; clearTimeout(w.timer);
      const i = bridge.waiters.indexOf(w); if (i >= 0) bridge.waiters.splice(i, 1);
      try { w.res.writeHead(409, { 'content-type': 'application/json', 'cache-control': 'no-store' }); w.res.end(JSON.stringify({ error: 'superseded' })); } catch (e) {}
    }
  }
}

function deliverToWaiter(cmd) {
  for (let i = 0; i < bridge.waiters.length; i++) {
    const w = bridge.waiters[i];
    if (w.done || (bridge.activeCid && w.cid && w.cid !== bridge.activeCid)) continue;
    bridge.waiters.splice(i, 1);
    w.done = true; clearTimeout(w.timer);
    bridge.lastSeen = Date.now();
    try {
      w.res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      w.res.end(JSON.stringify(cmd));
    } catch (e) { /* client gone */ }
    return true;
  }
  return false;
}
function enqueueCommand(tool, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const id = 'cmd-' + (++bridge.seq);
    const cmd = { id, tool, args: args || {} };
    const timer = setTimeout(() => {
      if (!bridge.pending.has(id)) return;
      bridge.pending.delete(id);
      const qi = bridge.queue.findIndex(c => c.id === id);
      if (qi >= 0) bridge.queue.splice(qi, 1);
      reject(new Error('页面响应超时'));
    }, timeoutMs || 12000);
    bridge.pending.set(id, {
      resolve: v => { clearTimeout(timer); bridge.pending.delete(id); resolve(v); },
      reject: e => { clearTimeout(timer); bridge.pending.delete(id); reject(e); },
    });
    if (!deliverToWaiter(cmd)) bridge.queue.push(cmd);
  });
}
function authOk(req, urlObj) {
  const tk = urlObj.searchParams.get('token') || req.headers['x-bridge-token'] || '';
  return tk === BRIDGE_TOKEN;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.map': 'application/json' };

function handleHttp(req, res) {
  let urlObj;
  try { urlObj = new URL(req.url, 'http://127.0.0.1'); } catch (e) { res.writeHead(400); res.end(); return; }
  const pn = urlObj.pathname;

  if (pn.startsWith('/bridge/')) {
    // CORS：允许任意静态托管的页面（如 localhost:3000 / 局域网 / GitHub Pages 本地调试）跨源连接本地桥
    res.setHeader('access-control-allow-origin', '*');
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type, x-bridge-token');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (!authOk(req, urlObj)) { res.writeHead(403, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'forbidden' })); return; }
    if (pn === '/bridge/hello') {
      const cid = urlObj.searchParams.get('cid') || '';
      const meta = { vis: urlObj.searchParams.get('vis'), focus: urlObj.searchParams.get('focus'), title: urlObj.searchParams.get('title'), href: urlObj.searchParams.get('href') };
      const visible = meta.vis !== '0';
      let take = false;
      if (!cid) take = true; // 旧测试/无 cid 页面：兼容
      else if (!bridge.activeCid || cid === bridge.activeCid) take = true;
      else if (visible) take = true; // 可见的新页面接管；后台标签页不抢
      else { const cur = activeClient(); if (!cur || !clientFresh(cur) || cur.visible === false) take = true; }
      if (take) {
        const prev = bridge.activeCid;
        bridge.activeCid = cid;
        touchClient(cid, meta);
        if (prev !== cid) dropInactiveWaiters(cid); // 旧页面立即收到 409 并转为被动，避免误判连接
      } else {
        const cur = bridge.clients.get(cid) || { cid, firstSeen: Date.now(), visible: false, focused: false, title: '', href: '' };
        cur.lastSeen = Date.now(); cur.visible = false; if (meta.title != null) cur.title = String(meta.title).slice(0, 120); if (meta.href != null) cur.href = String(meta.href).slice(0, 300);
        bridge.clients.set(cid, cur);
      }
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ ok: true, active: take, server: 'physics-lab', version: '3.25.0-bridge', pending: bridge.queue.length }));
      return;
    }
    if (pn === '/bridge/next' && req.method === 'GET') {
      const cid = urlObj.searchParams.get('cid') || '';
      if (bridge.activeCid && cid !== bridge.activeCid) {
        res.writeHead(409, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: 'superseded', active: true }));
        return;
      }
      if (!touchClient(cid, { vis: urlObj.searchParams.get('vis'), focus: urlObj.searchParams.get('focus'), title: urlObj.searchParams.get('title'), href: urlObj.searchParams.get('href') })) {
        res.writeHead(409, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: 'superseded', active: true }));
        return;
      }
      if (bridge.queue.length) {
        const cmd = bridge.queue.shift();
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        res.end(JSON.stringify(cmd));
        return;
      }
      const waitMs = Math.max(0, Math.min(25000, Number(urlObj.searchParams.get('wait') || 8000)));
      const w = { res, done: false, timer: null, cid };
      w.timer = setTimeout(() => {
        w.done = true;
        const i = bridge.waiters.indexOf(w); if (i >= 0) bridge.waiters.splice(i, 1);
        bridge.lastSeen = Date.now();
        try { res.writeHead(204, { 'cache-control': 'no-store' }); res.end(); } catch (e) {}
      }, waitMs);
      bridge.waiters.push(w);
      req.on('close', () => {
        if (!w.done) { w.done = true; clearTimeout(w.timer); const i = bridge.waiters.indexOf(w); if (i >= 0) bridge.waiters.splice(i, 1); }
      });
      return;
    }
    if (pn === '/bridge/result' && req.method === 'POST') {
      const rcid = urlObj.searchParams.get('cid');
      if (!rcid || !bridge.activeCid || rcid === bridge.activeCid) bridge.lastSeen = Date.now();
      let body = '';
      req.on('data', d => { body += d; if (body.length > 5e6) req.destroy(); });
      req.on('end', () => {
        try {
          const msg = JSON.parse(body || '{}');
          const pend = bridge.pending.get(msg.id);
          if (pend) {
            if (msg.ok === false) pend.reject(new Error(msg.error || '页面执行失败'));
            else pend.resolve(msg.result);
          }
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: true }));
        } catch (e) {
          res.writeHead(400, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ ok: false, error: 'bad json' }));
        }
      });
      return;
    }
    res.writeHead(404, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: 'not found' })); return;
  }

  /* 静态托管 src/（同源页面） */
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
  let rel = pn === '/' ? 'index.html' : decodeURIComponent(pn).replace(/^\/+/, '');
  const fp = path.resolve(SRC_DIR, rel);
  if (!fp.startsWith(SRC_DIR + path.sep) && fp !== SRC_DIR) { res.writeHead(403); res.end(); return; }
  fs.readFile(fp, (err, buf) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); res.end('Not found'); return; }
    const ext = path.extname(fp).toLowerCase();
    if (ext === '.html') {
      let html = buf.toString('utf8');
      const inject = '<script>window.__PHYSICS_LAB_BRIDGE__=' + JSON.stringify({ token: BRIDGE_TOKEN, base: '/bridge' }) + ';</script>';
      html = html.includes('</head>') ? html.replace('</head>', inject + '</head>') : (inject + html);
      res.writeHead(200, { 'content-type': MIME['.html'], 'cache-control': 'no-store' });
      res.end(html);
      return;
    }
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(buf);
  });
}

function startBridge() {
  let port = basePort, tries = 0;
  const tryListen = () => {
    const srv = http.createServer(handleHttp);
    srv.on('error', err => {
      if (err && err.code === 'EADDRINUSE' && basePort !== 0 && tries < 20) { tries++; port = basePort + tries; setTimeout(tryListen, 30); }
      else process.stderr.write('[physics-lab-mcp] bridge error: ' + (err && err.message) + '\n');
    });
    srv.listen(port, BRIDGE_HOST, () => {
      bridge.port = srv.address().port; bridge.server = srv;
      const url = 'http://' + publicHost() + ':' + bridge.port + '/';
      process.stderr.write('[physics-lab-mcp] bridge ' + url + '?token=' + BRIDGE_TOKEN + '\n');
      try {
        fs.writeFileSync(INFO_FILE, JSON.stringify({ url, token: BRIDGE_TOKEN, port: bridge.port, host: BRIDGE_HOST, pid: process.pid, startedAt: new Date().toISOString() }, null, 2));
      } catch (e) { /* info file is best-effort */ }
    });
  };
  tryListen();
}
if (NO_BRIDGE) process.stderr.write('[physics-lab-mcp] bridge disabled (--no-bridge / headless only)\n');
else startBridge();

function bridgeInfo() {
  const port = bridge.port || basePort;
  const origin = 'http://' + publicHost() + ':' + port;
  const connected = bridgeConnected();
  const ac = activeClient();
  const page = ac ? { cid: ac.cid, visible: ac.visible !== false, focused: !!ac.focused, title: ac.title || '', href: ac.href || '', lastSeenAgoMs: Math.max(0, Date.now() - ac.lastSeen), fresh: clientFresh(ac) } : null;
  return {
    ok: true,
    url: origin + '/',
    connectUrl: origin + '/?token=' + BRIDGE_TOKEN,
    externalPageHint: '页面不由此 server 托管时（如 npm run dev / 任意静态服务器）：在页面 URL 后加 ?bridge=' + encodeURIComponent(origin) + '&token=' + BRIDGE_TOKEN,
    port, host: BRIDGE_HOST, connected,
    mode: connected ? 'browser' : 'headless',
    page, clients: bridge.clients.size, queue: bridge.queue.length, pending: bridge.pending.size,
    infoFile: bridge.server ? INFO_FILE : null,
    note: connected ? (page ? '浏览器页面已连接（' + (page.title || 'Physics Lab') + '，' + (page.visible ? '可见' : '后台') + '）：工具调用会转发到页面画布实时执行。' : '浏览器页面已连接：工具调用会转发到页面画布实时执行。') : '尚未检测到页面连接：当前走 headless 兜底。请用浏览器打开 url（或调用 open_page 自动打开），页面顶部出现「MCP 已连接」即可。',
  };
}
function waitBridge(ms) {
  return new Promise(resolve => {
    const t0 = Date.now();
    (function chk() {
      if (bridgeConnected()) return resolve(true);
      if (Date.now() - t0 >= ms) return resolve(bridgeConnected());
      setTimeout(chk, 120);
    })();
  });
}
function launchBrowser(url) {
  let cmd, args, opts = { detached: true, stdio: 'ignore', windowsHide: true };
  if (process.platform === 'win32') { cmd = 'cmd'; args = ['/c', 'start', '', url]; }
  else if (process.platform === 'darwin') { cmd = 'open'; args = [url]; }
  else { cmd = 'xdg-open'; args = [url]; }
  const child = spawn(cmd, args, opts);
  child.on('error', e => process.stderr.write('[physics-lab-mcp] open_page failed: ' + e.message + '\n'));
  child.unref();
}
async function openPageTool(a) {
  const info = bridgeInfo();
  if (info.connected && !a.force) return Object.assign({ alreadyOpen: true, opened: false }, info);
  if (a.dryRun) return Object.assign({ opened: false, dryRun: true }, info);
  try { launchBrowser(info.connectUrl); } catch (e) { return Object.assign({ opened: false, error: e.message }, bridgeInfo()); }
  const waitMs = Math.min(15000, Math.max(500, Number(a.waitMs) || 5000));
  const got = await waitBridge(waitMs);
  return Object.assign({ opened: true, activeAfterOpen: got }, bridgeInfo());
}

/* ---------------- 工具实现 ---------------- */
async function callTool(name, a) {
  a = a || {};
  /* 有页面连接：把调用转发到页面真实引擎执行（讲解类工具仅页面模式有效） */
  if (FORWARD_TOOLS.has(name) && bridgeConnected()) {
    try {
      // 会等待用户交互或播放动画的工具给足超时：explain(wait)、ask_user、teach_step(ask/run)
      let waitMs = 0;
      if (name === 'explain' && a.wait) waitMs = Math.min(600000, Math.max(1000, Number(a.waitTimeoutMs) || 120000));
      else if (name === 'ask_user') waitMs = Math.min(600000, Math.max(1000, Number(a.timeoutMs) || 180000)) + (a.message ? 1000 : 0);
      else if (name === 'teach_step') {
        if (a.ask) waitMs += Math.min(600000, Math.max(1000, Number(a.ask.timeoutMs) || 180000));
        if (a.action && a.action.run) { const r = a.action.run; waitMs += Math.min(180000, Math.max(0, Number(r.ms) || (Number(r.n) ? Number(r.n) * 1000 / 60 : 0)) + 2500); }
      }
      const r = await enqueueCommand(name, a, waitMs ? waitMs + 10000 : 12000);
      if (r && typeof r === 'object' && r.version === 2 && Array.isArray(r.bodies)) syncHeadless(r);
      else if (r && r.scene && r.scene.version === 2) syncHeadless(r.scene);
      return text(r);
    } catch (e) {
      process.stderr.write('[physics-lab-mcp] forward ' + name + ' failed: ' + e.message + ' → fallback headless\n');
    }
  }
  if (name === 'bridge_info') return text(bridgeInfo());
  if (name === 'open_page') return text(await openPageTool(a));
  if (NEW_TOOLS.has(name)) {
    const port = bridge.port || basePort;
    return text({ delivered: false, mode: 'headless', tool: name, note: NO_BRIDGE ? '桥已禁用（--no-bridge）：讲解类操作仅在有浏览器页面时显示。' : '未检测到浏览器页面连接（讲解类操作不会显示）。请在浏览器打开 http://' + publicHost() + ':' + port + '/ 后重试，或先调用 bridge_info 查看接入方式。' });
  }
  switch (name) {
    case 'get_state': {
      const bs = bodies().filter(b => b.label !== 'ground' && b.label !== 'view_wall' && !b.isSensor).map(b => {
        const k = LabCore.kinematics(b);
        return { id: b.id, label: b.label, x: +(b.position.x / LabCore.PX_PER_M).toFixed(2), y: +(-b.position.y / LabCore.PX_PER_M).toFixed(2), vx: +k.vx.toFixed(2), vy: +(-k.vy).toFixed(2), speed: +k.speed.toFixed(2), a: +k.aMag.toFixed(2), static: !!b.isStatic };
      });
      return text({ ok: true, mode: 'headless', chat: { available: false, reason: '浏览器页面未连接；teach_step / ask_user / 页面聊天面板仅在页面连接时可用（可调用 open_page）' }, bodies: bs, overlays: { annotations: 0, highlights: 0 }, airDrag, frictionless });
    }
    case 'list_presets': return text(LabCore.PRESETS.map(p => ({ id: p.id, name: p.name, desc: p.desc })));
    case 'load_preset': {
      const p = LabCore.PRESETS.find(x => x.id === a.id);
      if (!p) throw new Error('未知预设: ' + a.id);
      Composite.clear(engine.world, false); p.build(Matter, engine); engine.gravity.y = 1;
      return text(scene());
    }
    case 'list_templates': return text(LabCore.TEMPLATES.map(t => ({ id: t.id, name: t.name, params: t.params })));
    case 'load_template': {
      const t = LabCore.TEMPLATES.find(x => x.id === a.id);
      if (!t) throw new Error('未知模板: ' + a.id);
      const p = {}; t.params.forEach(x => p[x.key] = a.params && a.params[x.key] != null ? a.params[x.key] : x.def);
      Composite.clear(engine.world, false); t.build(Matter, engine, p); engine.gravity.y = 1;
      return text({ scene: scene(), problem: t.problem(p), steps: t.steps(p) });
    }
    case 'get_scene': case 'export_scene': return text(scene());
    case 'load_scene': {
      if (!a.scene || typeof a.scene !== 'object' || !Array.isArray(a.scene.bodies)) throw new Error('load_scene 需要 scene 对象（schema v2，含 bodies 数组）');
      Composite.clear(engine.world, false);
      LabCore.deserializeScene(Matter, engine, a.scene);
      engine.gravity.y = 1;
      if (a.scene.extra && a.scene.extra.airDrag) airDrag = { on: !!a.scene.extra.airDrag.on, k: a.scene.extra.airDrag.k != null ? a.scene.extra.airDrag.k : 0.5, model: a.scene.extra.airDrag.model === 'quadratic' ? 'quadratic' : 'linear' };
      if (a.scene.extra && a.scene.extra.frictionless != null) frictionless = !!a.scene.extra.frictionless;
      return text(scene());
    }
    case 'query_forces': {
      const b = findBody(a.bodyId);
      return text(LabCore.analyzeForces(engine, b, { g: engine.gravity.y * LabCore.G0, accel: b.plugin && b.plugin._accel, dragOn: airDrag.on, dragK: airDrag.k * b.mass, dragModel: airDrag.model }));
    }
    case 'get_kinematics': return text(LabCore.kinematics(findBody(a.bodyId)));
    case 'apply_force': { const b = findBody(a.bodyId); b.plugin = b.plugin || {}; b.plugin.fx = a.fx || 0; b.plugin.fy = a.fy || 0; return text(scene()); }
    case 'set_velocity': { const b = findBody(a.bodyId); Body.setVelocity(b, { x: (a.vx || 0) / LabCore.VEL_TO_MS, y: (a.vy || 0) / LabCore.VEL_TO_MS }); return text(scene()); }
    case 'step': step(Math.max(1, a.n || 60)); return text(scene());
    case 'run': step(Math.max(1, Math.round((a.ms || 1000) / STEP))); return text(scene());
    case 'set_air_drag': airDrag = { on: !!a.on, k: a.k != null ? a.k : 0.5, model: a.model === 'quadratic' ? 'quadratic' : 'linear' }; return text({ airDrag });
    case 'set_frictionless': setFrictionless(!!a.on); return text({ frictionless });
    case 'list_relations': return text(LabCore.RELATIONS.map(r => ({ id: r.id, name: r.name, formula: r.formula, x: r.x, params: r.params })));
    case 'relation_curve': {
      const c = LabCore.relationCurve(a.id, a.params || {}, a.n || 120);
      if (!c) throw new Error('未知关系: ' + a.id);
      return text({ id: c.rel.id, formula: c.rel.formula, params: c.params, points: c.points });
    }
    case 'get_rope': {
      const info = LabCore.ropeInfo(engine, a.ropeId);
      if (!info) throw new Error('未知绳索: ' + a.ropeId);
      const tn = LabCore.ropeTensions(engine, a.ropeId);
      return text(Object.assign({}, info, tn ? { tension: { endA: tn.endA, endB: tn.endB, maxT: tn.maxT } } : {}));
    }
    case 'set_rope': {
      const { ropeId, stiffness, damping, ...patch } = a;
      if (stiffness != null || damping != null) LabCore.setRopeTuning(Matter, engine, ropeId, { stiffness, damping });
      if (Object.keys(patch).length) LabCore.rebuildRope(Matter, engine, ropeId, patch);
      const info = LabCore.ropeInfo(engine, ropeId);
      if (!info) throw new Error('未知绳索: ' + ropeId);
      return text(info);
    }
    default: throw new Error('未知工具: ' + name);
  }
}

function respond(id, result) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n'); }
function respondErr(id, code, message) { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n'); }

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', line => {
  line = line.trim(); if (!line) return;
  let msg; try { msg = JSON.parse(line); } catch (e) { return; }
  const { id, method, params } = msg;
  try {
    if (method === 'initialize') {
      respond(id, { protocolVersion: (params && params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'physics-lab', version: '3.25.0' } });
    } else if (method === 'notifications/initialized' || method === 'initialized') { /* no response */ }
    else if (method === 'ping') respond(id, {});
    else if (method === 'tools/list') respond(id, { tools: TOOLS });
    else if (method === 'tools/call') {
      Promise.resolve()
        .then(() => callTool(params.name, params.arguments))
        .then(res => respond(id, res))
        .catch(e => respond(id, { content: [{ type: 'text', text: '错误: ' + e.message }], isError: true }));
    }
    else if (id != null) respondErr(id, -32601, 'Method not found: ' + method);
  } catch (e) { if (id != null) respondErr(id, -32603, e.message); }
});
process.stderr.write('[physics-lab-mcp] ready (stdio)\n');
