// 网页内 AI 物理老师 + 互动课 + MCP 复合工具静态契约测试（无 DOM/无子进程依赖）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }
console.log('AI 老师 / 互动课 / MCP 复合工具 静态契约测试');
const html = read('src/index.html');
const agent = read('src/agent-lab.js');
const bridge = read('src/mcp-bridge.js');
const server = read('mcp/server.mjs');

test('页面加载 agent-lab.js 并提供 AI 老师入口', () => {
  assert.ok(/agent-lab\.js\?v=\d+/.test(html), '引入 agent-lab.js（带缓存版本号；M49 起改regex，bump 不再破坏契约）');
  assert.ok(html.includes('id="btn-agent"'));
  assert.ok(html.includes('>AI 老师</span>'));
  assert.ok(/mcp-bridge\.js\?v=\d+/.test(html), '引入 mcp-bridge.js（带缓存版本号）');
});
test('agent-lab.js 语法可编译，暴露完整公共 API', () => {
  new Function(agent);
  ['window.AgentLab =', 'function startConveyorLesson', 'function runConveyorPhase', 'function runForceSweep', 'function ask(opts)', 'function runApiAgent', 'ask_student', 'run_conveyor_phase', 'function localReply'].forEach(s => assert.ok(agent.includes(s), s));
});
test('传送带互动课含真实动态两阶段与力矢量扫描、答案数值', () => {
  ['a₁ = 2.5', '3.20 m', '静摩擦 f=30 N', 't₂=0.2 s', 'Fmin ≈ 113.4 N', 'β≈40.9°', 'runForceSweep'].forEach(s => assert.ok(agent.includes(s), s));
});
test('网页聊天同时支持离线互动课与 API 工具调用循环', () => {
  ['不需要配置任何 Key', 'ask_student', 'load_conveyor_scene', 'TOOL_DEFS', 'tool_choice', '等你回答', 'API Agent 已配置'].forEach(s => assert.ok(agent.includes(s), s));
  assert.ok(agent.indexOf('localReply') >= 0 && agent.indexOf('runApiAgent') >= 0);
});
test('MCP server 暴露 teach_step / ask_user / get_state / open_page 及活动页元数据', () => {
  ['teach_step', 'ask_user', 'get_state', 'open_page', 'bridgeConnected', 'activeClient', 'dropInactiveWaiters', 'alreadyOpen', 'page, clients'].forEach(s => assert.ok(server.includes(s), s));
});
test('页面桥实现 teach_step / ask_user / get_state、可见性握手与 409 处理', () => {
  ['case \'teach_step\'', 'case \'ask_user\'', 'case \'get_state\'', 'pageMeta', 'waitUntilVisible', 'r.status === 409', 'hj.active === false', 'keepOverlays', 'al.ask'].forEach(s => assert.ok(bridge.includes(s), s));
});
test('版本与文档同步更新', () => {
  const pkg = JSON.parse(read('package.json'));
  // 断言三处版本一致（而非硬编码字面量，避免每次 bump 都要改测试）
  const appV = /const APP_VERSION = '([^']+)'/.exec(html)[1];
  const srvV = /serverInfo: \{ name: 'physics-lab', version: '([^']+)'/.exec(server)[1];
  assert.equal(appV, pkg.version, 'APP_VERSION 应与 package.json 一致');
  const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.version, pkg.version, 'package-lock 根版本应同步（npm ci 门禁）');
  assert.equal(lock.packages[''].version, pkg.version, 'package-lock packages[""] 版本应同步');
  assert.equal(srvV, pkg.version, 'MCP serverInfo 应与 package.json 一致');
  assert.ok(html.includes(`'${pkg.version}': {`), 'CHANGELOG 应有当前版本条目');
  assert.ok(html.includes(`lab-core.js?v=${pkg.version}`), 'index.html 的 lab-core ?v= 应与 APP_VERSION 同步');
  assert.ok(html.includes(`sim-scan-worker.js?v=${pkg.version}`), 'Worker 外层 URL 版本应同步');
  const workerSrc = read('src/sim-scan-worker.js');
  assert.ok(workerSrc.includes(`lab-core.js?v=${pkg.version}`), 'Worker importScripts 的 lab-core 版本应同步');
  const engVer = JSON.parse(read('src/physics-engine/package.json')).version;
  assert.ok(html.includes(`physics-engine.js?v=${engVer}`) && workerSrc.includes(`physics-engine.js?v=${engVer}`), '引擎脚本缓存版本应与引擎包版本一致');
  assert.ok(read('mcp/README.md').includes('完整工具清单（40 个'));
});
test('AI 老师支持 TTS 自动朗读与 ASR 语音输入', () => {
  ['agent-tts', 'agent-mic', 'agent-tts-auto', 'agent-tts-rate', 'agent-tts-voice',
   'speechSynthesis', 'SpeechSynthesisUtterance', 'SpeechRecognition', 'webkitSpeechRecognition',
   'function speechText', 'function startVoiceInput', 'function stopVoiceInput', 'function abortVoiceInput',
   'ttsAvailable', 'asrAvailable', 'listening', '语音输入', '自动朗读'].forEach(s => assert.ok(agent.includes(s), s));
  assert.ok(agent.indexOf('speak(text)') >= 0 && agent.indexOf('startVoiceInput') >= 0, '新消息自动朗读 + 麦克风入口');
});
test('教学演示模式与标注避让：隐藏编辑面板、优先避开物体和气泡', () => {
  ['body.agent-open #panel-create', 'body.agent-open #settings-panel', 'body.agent-open #prop-panel',
   'body.agent-open #data-panel', 'body.agent-open #ov-hint', 'bodyObs', 'body: true', 'lastAnnotationLayout',
   'if (ov === 0)', 'teaching ? 18'].forEach(s => assert.ok(agent.includes(s), s));
});
console.log(`\n${passed} 项全部通过`);
