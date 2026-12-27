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
import PhysicsEngine from '../src/physics-engine/physics-engine.mjs';

LabCore.bindMatter(Matter);
const { Engine, Composite, Body } = Matter;
const STEP = 1000 / 60;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_DIR = path.resolve(__dirname, '..', 'src');
const BANK_DIR = path.resolve(__dirname, '..', 'data', 'physics-bank');
const BANK_FILE = path.join(BANK_DIR, 'mistakes-physics.json');

const engine = Engine.create();
engine.gravity.y = 1; engine.positionIterations = 10; engine.velocityIterations = 8;
let airDrag = { on: false, k: 0.5, model: 'linear', perMass: true }; // 与页面一致：k 默认按单位质量计（N·s/(m·kg)）
let frictionless = false;

function step(n) {
  for (let i = 0; i < n; i++) {
    PhysicsEngine.stepSimulation(Matter, engine, {
      dt: STEP,
      frictionless,
      airDrag: { on: airDrag.on, k: airDrag.k, perMass: airDrag.perMass !== false, model: airDrag.model },
      snapshot: false,
    });
  }
}
function bodies() { return Composite.allBodies(engine.world); }
function findBody(id) {
  const b = bodies().find(x => String(x.id) === String(id) || x.label === id);
  if (!b) throw new Error('未找到物体: ' + id);
  return b;
}
function setFrictionless(on) {
  frictionless = !!on;
  // 复用引擎统一实现：关闭时恢复原摩擦缓存并 delete _fric，避免再次开关还原成陈旧缓存
  PhysicsEngine.setFrictionless(Matter, engine, frictionless);
}
const scene = () => LabCore.serializeScene(engine, { airDrag, frictionless });
const text = (o) => ({ content: [{ type: 'text', text: typeof o === 'string' ? o : JSON.stringify(o) }] });

/* 题库读取：一律按 server.mjs 自身位置解析，因此从任意 cwd 启动都找得到 data/physics-bank */
function readBankItems() {
  try {
    const data = JSON.parse(fs.readFileSync(BANK_FILE, 'utf8'));
    return Array.isArray(data.items) ? data.items : [];
  } catch (e) {
    process.stderr.write('[physics-lab-mcp] read physics bank failed: ' + e.message + '\n');
    return [];
  }
}
function bankSceneFile(it) {
  if (!it || typeof it.scene !== 'string' || !it.scene.trim()) return null;
  const fp = path.resolve(BANK_DIR, it.scene);
  if (fp !== BANK_DIR && !fp.startsWith(BANK_DIR + path.sep)) return null; // 不越出题库目录
  try { return fs.statSync(fp).isFile() ? fp : null; } catch (e) { return null; }
}
function bankBrief(it) {
  return { id: it.id, title: it.title, topic: it.topic, hasScene: !!bankSceneFile(it) };
}
function bankPayload(it) {
  return { id: it.id, title: it.title, stem: it.stem, answer: it.answer, trap: it.trap, errorType: it.errorType };
}

/* 把页面回传的场景同步到 headless 影子引擎：页面断开后兜底仍与最后画布状态一致 */
function syncHeadless(sc) {
  try {
    Composite.clear(engine.world, false);
    LabCore.deserializeScene(Matter, engine, sc);
    if (sc.extra && sc.extra.airDrag) airDrag = { on: !!sc.extra.airDrag.on, k: sc.extra.airDrag.k != null ? sc.extra.airDrag.k : 0.5, model: sc.extra.airDrag.model === 'quadratic' ? 'quadratic' : 'linear', perMass: sc.extra.airDrag.perMass !== false };
    if (sc.extra && sc.extra.frictionless != null) setFrictionless(!!sc.extra.frictionless);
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
  { name: 'set_air_drag', description: '设置空气阻力(on/k/model/perMass；perMass 默认 true 即 k 按单位质量计，与网页一致)', inputSchema: { type: 'object', properties: { on: { type: 'boolean' }, k: { type: 'number' }, model: { type: 'string' }, perMass: { type: 'boolean' } } } },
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
  /* ================= 简化调用层（推荐 AI 优先使用这一组；旧工具全部保留兼容） ================= */
  { name: 'page', description: '【简化·推荐】浏览器页面状态/打开：不传参=查看页面是否连接/可见/URL；{open:true} 未连接时自动打开页面并等待接管；{dryRun:true} 只返回 URL。', inputSchema: { type: 'object', properties: { open: { type: 'boolean' }, force: { type: 'boolean' }, dryRun: { type: 'boolean' }, waitMs: { type: 'number' } } } },
  { name: 'state', description: '【简化·推荐】读取当前精简状态：物体列表（位置 米，x 向右、y 向上为正；速度/加速度同为 y 向上）、是否暂停、聊天/等待回答、覆盖层计数；{all:true} 含绳链节；{full:true} 返回完整 scene。', inputSchema: { type: 'object', properties: { all: { type: 'boolean' }, full: { type: 'boolean' } } } },
  { name: 'catalog', description: '【简化·推荐】列出可用题库：预设 presets、参数化模板 templates（含参数表）、关系函数 relations、错题题库 bank（id/title/topic/hasScene）。load 的 id 从这里取（带 scene 的 bank 题如 M#104 可直接 load {id:"M#104"}）。', inputSchema: { type: 'object', properties: { what: { type: 'string', enum: ['all', 'presets', 'templates', 'relations', 'bank'] } } } },
  { name: 'load', description: '【简化·推荐】一步加载场景并返回加载后的精简状态（新 id/label + 是否暂停）。自动识别 id 属于预设、模板还是错题题库 bank（来自 catalog；如 M#104），或传 scene（schema v2 / build_scene 生成）。模板附 problem 与 steps；bank 附 bank{id,title,stem,answer,trap,errorType} 与 problem/answer/trap，无 scene 的 bank 题返回 scene:null（不加载场景）。加载后默认暂停，用 advance 推进。', inputSchema: { type: 'object', properties: { id: { type: 'string' }, kind: { type: 'string', enum: ['preset', 'template', 'scene', 'bank'] }, params: { type: 'object' }, scene: { type: 'object' }, returnScene: { type: 'boolean' }, keepOverlays: { type: 'boolean' } } } },
  { name: 'advance', description: '【简化·推荐】推进仿真并返回推进后的精简状态：{ms} 按毫秒播放（speed 0.1~4 可慢放，如 0.5）；{steps} 按 60Hz 步数；{play:true|false} 播放/暂停。三选一。', inputSchema: { type: 'object', properties: { ms: { type: 'number' }, steps: { type: 'number' }, speed: { type: 'number' }, play: { type: 'boolean' } } } },
  { name: 'inspect', description: '【简化·推荐】查询受力与运动学（统一 SI：位置 m、速度 m/s、加速度 m/s²、力 N；x 向右、y 向上为正）。body 可为完整 label、id 或唯一子串（如 "B"、"木板"）；不传 body 返回所有物体运动状态。what: both(默认)/forces/kinematics；附 sumF 合力。', inputSchema: { type: 'object', properties: { body: { type: 'string' }, what: { type: 'string', enum: ['both', 'forces', 'kinematics'] } } } },
  { name: 'apply', description: '【简化·推荐】施加恒力/设初速度/理想化开关（可同时多项）：单个 {body, force:{x,y} N, velocity:{vx,vy} m/s}；多物体批量 ops:[{body, force?{x,y}, velocity?{vx,vy}}]（一次调用可批量，且可与 body/force/velocity/ideal 混用）；ideal:{frictionless?:bool, airDrag?:{on,k?,model?}}。x 向右、y 向上为正。返回 applied（批量时 applied.ops 按顺序列出每个物体）+ 执行后状态。', inputSchema: { type: 'object', properties: { body: { type: 'string' }, force: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } }, velocity: { type: 'object', properties: { vx: { type: 'number' }, vy: { type: 'number' } } }, ops: { type: 'array', items: { type: 'object', properties: { body: { type: 'string' }, force: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } } }, velocity: { type: 'object', properties: { vx: { type: 'number' }, vy: { type: 'number' } } } }, required: ['body'] } }, ideal: { type: 'object', properties: { frictionless: { type: 'boolean' }, airDrag: { type: 'object' } } } } } },
  { name: 'curve', description: '【简化·推荐】取关系函数曲线点列（a–F、v–t 等），id 见 catalog.relations；默认 60 点，坐标保留 3 位小数。', inputSchema: { type: 'object', properties: { id: { type: 'string' }, params: { type: 'object' }, n: { type: 'number' } }, required: ['id'] } },
  { name: 'teach', description: '【简化·推荐·讲题首选】= teach_step 的简化入口（参数相同），但所有物体引用 annotations[].bodyId、highlights[].bodyId、focus.bodyId、action.force.bodyId、action.select 都支持模糊匹配（唯一子串 / 中文 label / id 都可，自动解析成正确 label）。一次调用 = 一个教学节拍：老师消息 + 标注 + 高亮 + 聚焦 + 可选 action(force/run)（action.force: {bodyId,fx,fy}，单位 N，x 右 y 上，已换算成底层坐标） + 可选 ask 阻塞等学生回答。注意：每次会清空上一步的标注/高亮（不传即清空）。快捷字段：runMs/runSpeed 等价 action.run；askQuestion/askOptions 等价 ask。', inputSchema: { type: 'object', properties: { title: { type: 'string' }, text: { type: 'string' }, message: { type: 'string' }, step: { type: 'number' }, total: { type: 'number' }, chat: { type: 'boolean' }, annotations: { type: 'array', items: { type: 'object' } }, highlights: { type: 'array', items: { type: 'object' } }, focus: { type: 'object' }, action: { type: 'object' }, ask: { type: 'object' }, askAt: { type: 'string', enum: ['before', 'after'] }, runMs: { type: 'number' }, runSpeed: { type: 'number' }, askQuestion: { type: 'string' }, askOptions: { type: 'array', items: { type: 'string' } }, explain: { type: 'boolean' } }, required: ['text'] } },
  { name: 'ask', description: '【简化·推荐】在网页聊天面板向学生提问并阻塞等待：{question, options?, allowText?, timeoutMs?, message?}（q / opts 为别名）。返回 {action, text, index}。', inputSchema: { type: 'object', properties: { question: { type: 'string' }, options: { type: 'array', items: { type: 'string' } }, allowText: { type: 'boolean' }, timeoutMs: { type: 'number' }, message: { type: 'string' } }, required: ['question'] } },
  { name: 'build_scene', description: '【简化·推荐】用声明式 JSON 自建场景（适合题库自建：板块、传送带、连接体、斜面等）。坐标单位统一为米，x 向右、y 向上为正（y=高度，地面在 y=0，可省略由尺寸自动落地）。bodies: [{type:"box"|"ball"|"ramp"|"pulley", label?, x?, y?, w/h（box，米）, r（ball 半径，米）, width/height（ramp，米）, side?:"left"(默认，高端在左向右下倾斜)|"right", mass?（kg，默认1）, friction?, static?, angleDeg?, vx?, vy?（m/s）, force?:{x,y}（N，y 向上）}]; ground 默认光滑（ground:{friction:0.2} 可改，ground:false 关闭）；pulleys:[{pulley?, a:"label", b:"label"}]；ropes:[{a:"label", aOffset?:[dx,dy] 米, b?:"label", bOffset?, end?:[x,y], segLen?, density?, stiffness?, damping?}]; knownLabels:[{text,x,y}]。默认建完即加载并暂停（dryRun:true 只生成不加载）。', inputSchema: { type: 'object', properties: { gravity: { type: 'number' }, ground: { type: 'object' }, bodies: { type: 'array', items: { type: 'object' } }, pulleys: { type: 'array', items: { type: 'object' } }, ropes: { type: 'array', items: { type: 'object' } }, knownLabels: { type: 'array', items: { type: 'object' } }, dryRun: { type: 'boolean' } }, required: ['bodies'] } },
];

const FORWARD_TOOLS = new Set([
  'load_preset', 'load_template', 'get_scene', 'export_scene', 'query_forces', 'get_kinematics',
  'apply_force', 'set_velocity', 'step', 'run', 'set_air_drag', 'set_frictionless', 'relation_curve',
  'get_rope', 'set_rope', 'explain', 'highlight', 'annotate', 'focus', 'set_paused', 'load_scene', 'teach_step', 'ask_user', 'get_state',
]);
const NEW_TOOLS = new Set(['explain', 'highlight', 'annotate', 'focus', 'set_paused', 'teach_step', 'ask_user']);
const SIMPLE_TOOLS = new Set(['page', 'state', 'catalog', 'load', 'advance', 'inspect', 'apply', 'curve', 'teach', 'ask', 'build_scene']);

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
      res.end(JSON.stringify({ ok: true, active: take, server: 'physics-lab', version: '3.31.2-bridge', pending: bridge.queue.length }));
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
  // 步数/时长预算门禁（页面与 headless 同口径）：防模型误传超大步数同步卡死进程
  if (name === 'step' || (name === 'advance' && (a.steps != null || a.n != null))) {
    const raw = name === 'step' ? (a.n != null ? a.n : 60) : a.steps;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 1 || n > 3600) throw new Error('单次推进步数需在 1~3600 之间（最多 60s 仿真），请分批调用');
  }
  if (name === 'run' || (name === 'advance' && a.ms != null)) {
    const raw = name === 'run' ? (a.ms != null ? a.ms : 1000) : a.ms;
    const ms = Number(raw);
    if (!Number.isFinite(ms) || ms < 1 || ms > 60000) throw new Error('单次推进时长需在 1~60000 ms 之间（最多 60s 仿真），请分批调用');
  }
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
  if (SIMPLE_TOOLS.has(name)) return callSimpleTool(name, a);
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
      if (frictionless) setFrictionless(true); // 全局光滑开关跨预设保持，并与新物体摩擦一致
      return text(scene());
    }
    case 'list_templates': return text(LabCore.TEMPLATES.map(t => ({ id: t.id, name: t.name, params: t.params })));
    case 'load_template': {
      const t = LabCore.TEMPLATES.find(x => x.id === a.id);
      if (!t) throw new Error('未知模板: ' + a.id);
      const p = {}; t.params.forEach(x => p[x.key] = a.params && a.params[x.key] != null ? a.params[x.key] : x.def);
      Composite.clear(engine.world, false); t.build(Matter, engine, p); engine.gravity.y = 1;
      if (frictionless) setFrictionless(true);
      return text({ scene: scene(), problem: t.problem(p), steps: t.steps(p) });
    }
    case 'get_scene': case 'export_scene': return text(scene());
    case 'load_scene': {
      if (!a.scene || typeof a.scene !== 'object' || !Array.isArray(a.scene.bodies)) throw new Error('load_scene 需要 scene 对象（schema v2，含 bodies 数组）');
      Composite.clear(engine.world, false);
      LabCore.deserializeScene(Matter, engine, a.scene); // 同时恢复 scene.gravity 与 extra.frictionless
      if (a.scene.extra && a.scene.extra.airDrag) airDrag = { on: !!a.scene.extra.airDrag.on, k: a.scene.extra.airDrag.k != null ? a.scene.extra.airDrag.k : 0.5, model: a.scene.extra.airDrag.model === 'quadratic' ? 'quadratic' : 'linear', perMass: a.scene.extra.airDrag.perMass !== false };
      if (a.scene.extra && a.scene.extra.frictionless != null) setFrictionless(!!a.scene.extra.frictionless);
      return text(scene());
    }
    case 'query_forces': {
      const b = findBody(a.bodyId);
      // dragK 与 stepSimulation 施加口径一致：perMass:true 时 F=-k·m·v，否则 F=-k·v
      const dragK = airDrag.k * (airDrag.perMass === false ? 1 : b.mass);
      return text(LabCore.analyzeForces(engine, b, { g: engine.gravity.y * LabCore.G0, accel: b.plugin && b.plugin._accel, dragOn: airDrag.on, dragK, dragModel: airDrag.model }));
    }
    case 'get_kinematics': return text(LabCore.kinematics(findBody(a.bodyId)));
    case 'apply_force': { const b = findBody(a.bodyId); b.plugin = b.plugin || {}; b.plugin.fx = a.fx || 0; b.plugin.fy = a.fy || 0; return text(scene()); }
    case 'set_velocity': { const b = findBody(a.bodyId); Body.setVelocity(b, { x: (a.vx || 0) / LabCore.VEL_TO_MS, y: (a.vy || 0) / LabCore.VEL_TO_MS }); return text(scene()); }
    case 'step': step(Math.max(1, Math.round(Number(a.n != null ? a.n : 60)))); return text(scene());
    case 'run': step(Math.max(1, Math.round((a.ms != null ? a.ms : 1000) / STEP))); return text(scene());
    case 'set_air_drag': airDrag = { on: !!a.on, k: a.k != null ? a.k : 0.5, model: a.model === 'quadratic' ? 'quadratic' : 'linear', perMass: a.perMass != null ? !!a.perMass : airDrag.perMass !== false }; return text({ airDrag });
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

/* ================= 简化调用层实现（内部编排既有工具，页面/headless 两种模式自动适配） ================= */
function respData(res) {
  if (!res || !res.content || !res.content[0]) throw new Error('内部调用无返回');
  if (res.isError) throw new Error(String(res.content[0].text || '内部错误').replace(/^错误:\s*/, ''));
  const t = res.content[0].text;
  try { return JSON.parse(t); } catch (e) { return t; }
}
function nowMode() { return bridgeConnected() ? 'browser' : 'headless'; }
const HEADLESS_NOTE = '未连接浏览器页面：已在 headless 引擎执行（画布不可见）；调用 page {open:true} 可打开同步页面。';
const r3 = x => (typeof x === 'number' && isFinite(x) ? Math.round(x * 1000) / 1000 : x);
function condenseBodies(st, opts) {
  opts = opts || {};
  return (st && Array.isArray(st.bodies) ? st.bodies : [])
    .filter(b => opts.all || !/^rope_link/.test(String(b.label || '')))
    .map(b => {
      const o = { id: b.id, label: b.label, x: b.x, y: b.y, vx: b.vx, vy: b.vy, speed: b.speed, a: b.a };
      if (b.static) o.static = true;
      return o;
    });
}
function stateFromRaw(st, opts) {
  const out = { ok: true, mode: st.mode || nowMode(), paused: st.paused != null ? !!st.paused : true, bodies: condenseBodies(st, opts) };
  if (st.chat && (st.chat.available !== false)) {
    const chat = { open: !!st.chat.open, awaitingStudent: !!st.chat.awaitingStudent, pendingQuestion: st.chat.pendingQuestion || null };
    // 页面 AgentLab.getState().chat 的语音能力（ttsAvailable/ttsOn/speaking/asrAvailable/listening）原样保留
    if (st.chat.voice && typeof st.chat.voice === 'object') {
      chat.voice = st.chat.voice;
      if (st.chat.voice.ttsOn != null) chat.ttsOn = !!st.chat.voice.ttsOn;
      if (st.chat.voice.listening != null) chat.listening = !!st.chat.voice.listening;
    }
    out.chat = chat;
  }
  if (st.overlays) out.overlays = st.overlays;
  return out;
}
async function fetchState() { return respData(await callTool('get_state', {})); }
function stateList(st) {
  return (st && Array.isArray(st.bodies) ? st.bodies : []).map(b => ({ id: b.id, label: b.label, raw: b }));
}
function resolveSelector(sel, list) {
  if (sel == null) throw new Error('缺少物体引用（可用 label、id 或唯一子串）');
  if (!list.length) throw new Error('当前场景没有可选物体');
  const s = String(sel).trim();
  let hit = null;
  if (/^\d+$/.test(s)) { hit = list.find(b => String(b.id) === s); if (hit) return hit; }
  hit = list.find(b => b.label === s);
  if (hit) return hit;
  const lc = s.toLowerCase();
  hit = list.find(b => String(b.label).toLowerCase() === lc);
  if (hit) return hit;
  const sub = list.filter(b => String(b.label).toLowerCase().includes(lc) && !/^rope_link/.test(String(b.label)));
  if (sub.length === 1) return sub[0];
  if (sub.length > 1) throw new Error('物体引用 "' + s + '" 匹配到多个：' + sub.map(b => b.label + '(#' + b.id + ')').join(' / ') + '；请写更完整的 label');
  throw new Error('未找到物体 "' + s + '"；当前可用：' + list.map(b => b.label + '(#' + b.id + ')').join(' / '));
}

async function callSimpleTool(name, a) {
  a = a || {};
  if (name === 'page') {
    const info = bridgeInfo();
    if (a.open || a.force) {
      const r = await openPageTool({ force: !!a.force, dryRun: !!a.dryRun, waitMs: a.waitMs });
      const b = bridgeInfo();
      return text({ ok: true, opened: !!r.opened, alreadyOpen: !!r.alreadyOpen, dryRun: !!a.dryRun, connected: b.connected, mode: b.connected ? 'browser' : 'headless', url: b.url, connectUrl: b.connectUrl, visible: b.page ? !!b.page.visible : null, title: b.page ? b.page.title : null, hint: b.note });
    }
    return text({ ok: true, connected: info.connected, mode: info.connected ? 'browser' : 'headless', url: info.url, connectUrl: info.connectUrl, visible: info.page ? !!info.page.visible : null, title: info.page ? info.page.title : null, hint: info.note });
  }
  if (name === 'state') {
    if (a.full || a.scene) return callTool('get_scene', {});
    const st = await fetchState();
    const out = stateFromRaw(st, { all: !!a.all });
    if (out.mode === 'headless') out.note = HEADLESS_NOTE;
    return text(out);
  }
  if (name === 'catalog') {
    const what = a.what || 'all';
    const out = { ok: true };
    if (what === 'all' || what === 'presets') out.presets = LabCore.PRESETS.map(p => ({ id: p.id, name: p.name, desc: p.desc }));
    if (what === 'all' || what === 'templates') out.templates = LabCore.TEMPLATES.map(t => ({ id: t.id, name: t.name, desc: t.desc, params: (t.params || []).map(x => ({ key: x.key, label: x.label, unit: x.unit, def: x.def, min: x.min, max: x.max })) }));
    if (what === 'all' || what === 'relations') out.relations = LabCore.RELATIONS.map(r => ({ id: r.id, name: r.name, formula: r.formula }));
    if (what === 'all' || what === 'bank') out.bank = readBankItems().map(bankBrief);
    out.tip = 'load {id:"..."} 可直接用上面的 preset/template/bank id（如 M#104）；自建场景用 build_scene';
    return text(out);
  }
  if (name === 'load') {
    let kind = a.kind, id = a.id || null, meta = {}, sc = null;
    if (a.scene && typeof a.scene === 'object') kind = 'scene';
    else if (!kind) {
      if (id && LabCore.PRESETS.some(p => p.id === id)) kind = 'preset';
      else if (id && LabCore.TEMPLATES.some(t => t.id === id)) kind = 'template';
      else if (id && readBankItems().some(it => it.id === id)) kind = 'bank';
    }
    if (kind === 'preset') {
      const def = LabCore.PRESETS.find(p => p.id === id);
      if (!def) throw new Error('未知预设 id: ' + id + '；可用：' + LabCore.PRESETS.map(p => p.id).join(', '));
      sc = respData(await callTool('load_preset', { id }));
      meta.name = def.name;
    } else if (kind === 'template') {
      const def = LabCore.TEMPLATES.find(t => t.id === id);
      if (!def) throw new Error('未知模板 id: ' + id + '；可用：' + LabCore.TEMPLATES.map(t => t.id).join(', '));
      const r = respData(await callTool('load_template', { id, params: a.params || {} }));
      sc = r.scene; meta.name = def.name; meta.problem = r.problem; meta.steps = r.steps;
    } else if (kind === 'scene') {
      if (!a.scene || !Array.isArray(a.scene.bodies)) throw new Error('load {scene} 需要含 bodies 的 schema v2 场景（可用 build_scene 生成）');
      sc = respData(await callTool('load_scene', { scene: a.scene, ...(a.keepOverlays ? { keepOverlays: true } : {}) }));
    } else if (kind === 'bank') {
      const items = readBankItems();
      const it = items.find(x => x.id === id);
      if (!it) throw new Error('未知题库题 id: ' + id + '；可用：' + (items.map(x => x.id).join(', ') || '（题库为空）'));
      meta.bank = bankPayload(it);
      meta.title = it.title; meta.topic = it.topic; meta.problem = it.stem;
      meta.answer = it.answer; meta.trap = it.trap; meta.errorType = it.errorType;
      meta.steps = ['答案：' + it.answer, '易错点：' + it.trap, '错因：' + it.errorType];
      const fp = bankSceneFile(it);
      if (!fp) {
        const out = Object.assign({ ok: true, mode: nowMode(), kind: 'bank', id, loaded: false, scene: null }, meta, { note: '题库题 ' + id + ' 暂无关联可加载场景（scene:null），未加载场景；可用 build_scene 自建场景，或 load {scene} 传入。' });
        return text(out);
      }
      let fileData;
      try { fileData = JSON.parse(fs.readFileSync(fp, 'utf8')); } catch (e) { throw new Error('题库场景文件读取失败（' + path.basename(fp) + '）: ' + e.message); }
      const sd = fileData && fileData.scene ? fileData.scene : fileData;
      if (!sd || !Array.isArray(sd.bodies)) throw new Error('题库场景文件缺少有效 scene（' + path.basename(fp) + '）');
      sc = respData(await callTool('load_scene', { scene: sd, ...(a.keepOverlays ? { keepOverlays: true } : {}) }));
      meta.sceneFile = path.basename(fp); meta.loaded = true;
      if (fileData && typeof fileData.note === 'string') meta.sceneNote = fileData.note;
    } else {
      throw new Error('无法识别要加载的对象：给 id（见 catalog）或 scene 对象；自建场景用 build_scene');
    }
    const st = await fetchState();
    const out = Object.assign({ ok: true, mode: st.mode || nowMode(), kind, id, ...meta, paused: st.paused != null ? !!st.paused : true, bodies: condenseBodies(st) }, a.returnScene && sc ? { scene: sc } : {});
    if (out.mode === 'headless') out.note = HEADLESS_NOTE;
    return text(out);
  }
  if (name === 'advance') {
    let ran = null;
    if (a.play != null) {
      respData(await callTool('set_paused', { paused: !a.play }));
      ran = { play: !!a.play };
    } else if (a.ms != null) {
      const ms = Math.max(1, +a.ms || 1);
      const args = { ms }; if (a.speed != null) args.speed = +a.speed;
      respData(await callTool('run', args));
      ran = { ms, speed: a.speed != null ? +a.speed : 1 };
    } else if (a.steps != null || a.n != null) {
      const n = Math.max(1, Math.round(+(a.steps != null ? a.steps : a.n)));
      const args = { n }; if (a.speed != null) args.speed = +a.speed;
      respData(await callTool('step', args));
      ran = { steps: n, speed: a.speed != null ? +a.speed : 1 };
    } else {
      throw new Error('advance 需要 ms（推进毫秒）、steps（推进步数）或 play（true 播放 / false 暂停）之一');
    }
    const st = await fetchState();
    const out = Object.assign({ ok: true, ran }, stateFromRaw(st));
    if (out.mode === 'headless') out.note = HEADLESS_NOTE;
    return text(out);
  }
  if (name === 'inspect') {
    const st = await fetchState();
    const list = stateList(st);
    if (a.body == null) {
      const out = stateFromRaw(st);
      if (out.mode === 'headless') out.note = HEADLESS_NOTE;
      return text(out);
    }
    const hit = resolveSelector(a.body, list);
    const what = a.what || 'both';
    const out = { ok: true, mode: st.mode || nowMode(), body: { id: hit.id, label: hit.label } };
    if (what === 'both' || what === 'forces' || what === 'kinematics' || what === 'kin') {
      const k = respData(await callTool('get_kinematics', { bodyId: String(hit.id) }));
      // 统一坐标 x 向右、y 向上为正：Matter 的 x 与统一坐标同向（vx/ax 不能再取负），只有 y 分量需要取负；speed/a 是模长不取负。
      out.kinematics = { x: hit.raw.x, y: hit.raw.y, vx: r3(k.vx), vy: r3(-k.vy), speed: r3(k.speed), ax: r3(k.ax), ay: r3(-k.ay), a: r3(k.aMag), ke: r3(k.ke) };
    }
    if (what === 'both' || what === 'forces') {
      const fs = respData(await callTool('query_forces', { bodyId: String(hit.id) }));
      const arr = Array.isArray(fs) ? fs : [];
      let sx = 0, sy = 0;
      out.forces = arr.map(f => {
        const fx = r3(f.fx || 0), fy = r3(-(f.fy || 0)); // 统一 y 向上为正
        sx += fx; sy += fy;
        return { type: f.type, label: f.label, mag: r3(f.mag), fx, fy };
      });
      out.sumF = { fx: r3(sx), fy: r3(sy), mag: r3(Math.hypot(sx, sy)) };
    }
    return text(out);
  }
  if (name === 'apply') {
    const st = await fetchState();
    const list = stateList(st);
    const applied = {};
    if (a.ops != null && !Array.isArray(a.ops)) throw new Error('apply.ops 需为数组：[{body, force?:{x,y}, velocity?:{vx,vy}}]');
    if (Array.isArray(a.ops) && a.ops.length) {
      const done = [];
      for (let i = 0; i < a.ops.length; i++) {
        const op = a.ops[i] || {};
        if (op.body == null) throw new Error('apply.ops[' + i + '] 缺少 body（label / id / 唯一子串）；可用：' + list.map(b => b.label).join(' / '));
        if (op.force == null && op.velocity == null) throw new Error('apply.ops[' + i + '] 需要 force{x,y} 或 velocity{vx,vy} 之一');
        const h = resolveSelector(op.body, list);
        const item = { body: h.label, id: h.id };
        if (op.force != null) {
          const fx = +(op.force.x || 0), fy = +(op.force.y || 0);
          respData(await callTool('apply_force', { bodyId: String(h.id), fx, fy: -fy }));
          item.force = { x: fx, y: fy };
        }
        if (op.velocity != null) {
          const vx = +(op.velocity.vx != null ? op.velocity.vx : (op.velocity.x || 0));
          const vy = +(op.velocity.vy != null ? op.velocity.vy : (op.velocity.y || 0));
          respData(await callTool('set_velocity', { bodyId: String(h.id), vx, vy: -vy }));
          item.velocity = { vx, vy };
        }
        done.push(item);
      }
      applied.ops = done;
      applied.count = done.length;
    }
    const needBody = a.force != null || a.velocity != null;
    let hit = null;
    if (needBody) {
      if (a.body == null) throw new Error('apply 设置 force/velocity 时需要 body（label / id / 唯一子串）；可用：' + list.map(b => b.label).join(' / '));
      hit = resolveSelector(a.body, list);
    }
    if (a.force != null) {
      const fx = +(a.force.x || 0), fy = +(a.force.y || 0);
      respData(await callTool('apply_force', { bodyId: String(hit.id), fx, fy: -fy }));
      applied.force = { body: hit.label, x: fx, y: fy };
    }
    if (a.velocity != null) {
      const vx = +(a.velocity.vx != null ? a.velocity.vx : (a.velocity.x || 0));
      const vy = +(a.velocity.vy != null ? a.velocity.vy : (a.velocity.y || 0));
      respData(await callTool('set_velocity', { bodyId: String(hit.id), vx, vy: -vy }));
      applied.velocity = { body: hit.label, vx, vy };
    }
    if (a.ideal != null) {
      if (a.ideal.frictionless != null) { respData(await callTool('set_frictionless', { on: !!a.ideal.frictionless })); applied.frictionless = !!a.ideal.frictionless; }
      if (a.ideal.airDrag != null) {
        const d = a.ideal.airDrag || {};
        const r = respData(await callTool('set_air_drag', { on: d.on !== false, k: d.k, model: d.model, perMass: d.perMass }));
        applied.airDrag = (r && r.airDrag) || d;
      }
    }
    if (!Object.keys(applied).length) throw new Error('apply 需要 force{x,y}、velocity{vx,vy}、ops:[{body,force?,velocity?}] 或 ideal{frictionless?,airDrag?} 之一');
    const st2 = await fetchState();
    const out = Object.assign({ ok: true, applied }, stateFromRaw(st2));
    if (out.mode === 'headless') out.note = HEADLESS_NOTE;
    return text(out);
  }
  if (name === 'curve') {
    if (!a.id) throw new Error('curve 需要 id（见 catalog relations）');
    const c = respData(await callTool('relation_curve', { id: a.id, params: a.params || {}, n: Math.max(2, Math.min(400, Math.round(a.n || 60))) }));
    if (c && Array.isArray(c.points)) { c.points = c.points.map(p => Array.isArray(p) ? p.map(r3) : ({ x: r3(p.x), y: r3(p.y) })); c.count = c.points.length; }
    return text(c);
  }
  if (name === 'teach') {
    const args2 = Object.assign({}, a);
    if (args2.runMs != null) {
      args2.action = args2.action || {};
      if (!args2.action.run) args2.action.run = {};
      if (args2.action.run.ms == null) args2.action.run.ms = +args2.runMs;
      if (args2.runSpeed != null && args2.action.run.speed == null) args2.action.run.speed = +args2.runSpeed;
    }
    if (args2.askQuestion && !args2.ask) args2.ask = { question: args2.askQuestion, ...(args2.askOptions ? { options: args2.askOptions } : {}) };
    if (args2.message == null && args2.text != null && args2.title) args2.message = '**' + args2.title + '**\n' + args2.text;
    const sels = [];
    if (Array.isArray(args2.annotations)) args2.annotations.forEach(x => { if (x && x.bodyId != null) sels.push(x); });
    if (Array.isArray(args2.highlights)) args2.highlights.forEach(x => { if (x && x.bodyId != null) sels.push(x); });
    if (args2.focus && args2.focus.bodyId != null) sels.push(args2.focus);
    if (args2.action && args2.action.force && args2.action.force.bodyId != null) sels.push(args2.action.force);
    if (sels.length || (args2.action && args2.action.select != null)) {
      const st = await fetchState();
      const list = stateList(st);
      sels.forEach(obj => { obj.bodyId = resolveSelector(obj.bodyId, list).label; });
      if (args2.action && args2.action.select != null) args2.action.select = resolveSelector(args2.action.select, list).label;
    }
    // 简化层统一 y 向上为正；teach_step 底层 action.force 仍按 Matter 世界坐标（y 向下），这里换算。
    if (args2.action && args2.action.force) {
      args2.action = Object.assign({}, args2.action, { force: Object.assign({}, args2.action.force) });
      if (args2.action.force.fy != null) args2.action.force.fy = -(+args2.action.force.fy || 0);
    }
    const r = respData(await callTool('teach_step', args2));
    return text(r);
  }
  if (name === 'ask') {
    const args2 = Object.assign({}, a);
    if (args2.question == null && args2.q != null) args2.question = args2.q;
    if (args2.options == null && args2.opts != null) args2.options = args2.opts;
    if (!args2.question) throw new Error('ask 需要 question（可选 options 字符串数组）');
    const r = respData(await callTool('ask_user', args2));
    return text(r);
  }
  if (name === 'build_scene') {
    const built = buildSceneFromSpec(a);
    const dry = !!a.dryRun;
    let loaded = false, st = null;
    if (!dry) {
      respData(await callTool('load_scene', { scene: built.scene }));
      loaded = true;
      st = await fetchState();
    }
    const out = { ok: true, mode: st ? (st.mode || nowMode()) : nowMode(), loaded, bodies: built.bodies, ...(st ? stateFromRaw(st, {}) : { scene: built.scene }), tip: '单位统一：米 / m·s⁻¹ / N，x 向右、y 向上为正；物体可用 label/id/唯一子串引用。' };
    if (!dry && out.mode === 'headless') out.note = HEADLESS_NOTE;
    return text(out);
  }
  throw new Error('未知简化工具: ' + name);
}

/* 声明式场景构建（坐标：米，x 向右、y 向上为正；地面在 y=0）→ schema v2 场景 */
function buildSceneFromSpec(spec) {
  spec = spec || {};
  if (!Array.isArray(spec.bodies) || !spec.bodies.length) throw new Error('build_scene 需要非空 bodies 数组');
  const PX = LabCore.PX_PER_M;
  const e = Engine.create();
  e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8;
  const g0 = spec.gravity != null ? +spec.gravity : 9.81;
  e.gravity.y = g0 / LabCore.G0;
  const X = m => (+m) * PX;
  const Y = m => -(+m) * PX;
  const labels = new Set(['ground']);
  const uniq = base => { let l = base, k = 1; while (labels.has(l)) l = base + '_' + (++k); labels.add(l); return l; };
  if (spec.ground !== false) {
    const G = spec.ground || {};
    const gb = Matter.Bodies.rectangle(0, 20, 4000, 40, { isStatic: true, label: 'ground', restitution: 0 });
    gb.friction = G.friction != null ? +G.friction : 0;
    gb.frictionStatic = G.frictionStatic != null ? +G.frictionStatic : gb.friction;
    Composite.add(e.world, gb);
  }
  const byLabel = new Map();
  const created = [];
  spec.bodies.forEach((sp, idx) => {
    if (!sp || typeof sp !== 'object') throw new Error('bodies[' + idx + '] 需为对象');
    const type = sp.type || (sp.r != null && sp.w == null && sp.width == null ? 'ball' : (sp.width != null || sp.height != null ? 'ramp' : 'box'));
    const fric = sp.friction != null ? +sp.friction : 0.3;
    const fstat = sp.frictionStatic != null ? +sp.frictionStatic : fric * 1.5;
    const rest = sp.restitution != null ? +sp.restitution : 0;
    const angle = sp.angleDeg != null ? (+sp.angleDeg) * Math.PI / 180 : (sp.angle != null ? +sp.angle : 0);
    let b, mass = 0;
    if (type === 'box') {
      const w = +(sp.w != null ? sp.w : sp.width), h = +(sp.h != null ? sp.h : sp.height);
      if (!(w > 0 && h > 0)) throw new Error('bodies[' + idx + '] box 需要 w,h（米）');
      const x = sp.x != null ? +sp.x : 0, y = sp.y != null ? +sp.y : h / 2;
      const label = uniq(sp.label || ('box' + (idx + 1)));
      b = Matter.Bodies.rectangle(X(x), Y(y), w * PX, h * PX, { isStatic: !!sp.static, restitution: rest, label, angle });
      b.friction = fric; b.frictionStatic = fstat;
      if (sp.mass != null) Body.setMass(b, +sp.mass);
      mass = +b.mass.toFixed(3);
      created.push({ b, type, mass });
    } else if (type === 'ball') {
      const r = +(sp.r != null ? sp.r : sp.radius);
      if (!(r > 0)) throw new Error('bodies[' + idx + '] ball 需要 r（米）');
      const x = sp.x != null ? +sp.x : 0, y = sp.y != null ? +sp.y : r;
      const label = uniq(sp.label || ('ball' + (idx + 1)));
      b = Matter.Bodies.circle(X(x), Y(y), r * PX, { isStatic: !!sp.static, restitution: rest, label });
      b.friction = fric; b.frictionStatic = fstat;
      if (sp.mass != null) Body.setMass(b, +sp.mass);
      mass = +b.mass.toFixed(3);
      created.push({ b, type, mass });
    } else if (type === 'ramp') {
      const w = +(sp.w != null ? sp.w : sp.width), h = +(sp.h != null ? sp.h : sp.height);
      if (!(w > 0 && h > 0)) throw new Error('bodies[' + idx + '] ramp 需要 width,height（米）');
      const x = sp.x != null ? +sp.x : 0, y = sp.y != null ? +sp.y : h / 2;
      const label = uniq(sp.label || ('ramp' + (idx + 1)));
      const left = sp.side !== 'right'; // 默认高端在左（向右下倾斜）
      b = LabCore.createRampBody(Matter, X(x), Y(y), w * PX, h * PX, left, { label, friction: fric, frictionStatic: fstat, restitution: rest });
      b.friction = fric; b.frictionStatic = fstat; // setStatic 会把 friction 写成 1，必须回写
      created.push({ b, type, mass: 0 });
    } else if (type === 'pulley') {
      const r = +(sp.r != null ? sp.r : 0.18) * PX;
      const x = sp.x != null ? +sp.x : 0, y = sp.y != null ? +sp.y : 1;
      const label = uniq(sp.label || ('pulley' + (idx + 1)));
      b = Matter.Bodies.circle(X(x), Y(y), r, { isStatic: true, label, friction: 0.02 });
      b.friction = 0.02;
      created.push({ b, type, mass: 0 });
    } else {
      throw new Error('bodies[' + idx + '] 未知 type: ' + type + '（支持 box / ball / ramp / pulley）');
    }
    byLabel.set(b.label, b);
  });
  Composite.add(e.world, created.map(c => c.b));
  // 初速度 / 恒力（spec: vx,vy m/s y 向上；force {x,y} N y 向上）
  spec.bodies.forEach((sp, idx) => {
    const b = created[idx].b;
    b.plugin = b.plugin || {};
    if (sp.vx != null || sp.vy != null) {
      const vx = +(sp.vx || 0), vy = +(sp.vy || 0);
      Body.setVelocity(b, { x: vx / LabCore.VEL_TO_MS, y: -vy / LabCore.VEL_TO_MS });
    }
    const f = sp.force || sp.forceN;
    if (f) { b.plugin.fx = +(f.x != null ? f.x : (f.fx || 0)); b.plugin.fy = -(+(f.y != null ? f.y : (f.fy || 0))); }
    if (b.plugin.fx == null) b.plugin.fx = 0;
    if (b.plugin.fy == null) b.plugin.fy = 0;
  });
  // 滑轮
  (spec.pulleys || []).forEach((p, i) => {
    const pb = (p.pulley && byLabel.get(p.pulley)) || (p.label && byLabel.get(p.label)) || (created.find(c => c.type === 'pulley') || {}).b;
    if (!pb) throw new Error('pulleys[' + i + '] 找不到滑轮：先在 bodies 里建 type:"pulley"（并用 pulley/label 指定，只有一个时自动取）');
    const ba = byLabel.get(p.a), bb = byLabel.get(p.b);
    if (!ba || !bb) throw new Error('pulleys[' + i + '] a/b 需为 bodies 里的 label；当前可用：' + Array.from(byLabel.keys()).join(', '));
    LabCore.makePulley(Matter, e, pb, ba, bb, {});
  });
  // 绳
  (spec.ropes || []).forEach((rp, i) => {
    const ba = byLabel.get(rp.a);
    if (!ba) throw new Error('ropes[' + i + '] 找不到物体 a=' + rp.a + '；当前可用：' + Array.from(byLabel.keys()).join(', '));
    const bb = rp.b != null ? byLabel.get(rp.b) : null;
    if (rp.b != null && !bb) throw new Error('ropes[' + i + '] 找不到物体 b=' + rp.b);
    const conv = o => ({ x: (o && o[0] != null ? +o[0] : 0) * PX, y: (o && o[1] != null ? -(+o[1]) : 0) * PX });
    const oa = conv(rp.aOffset), ob = conv(rp.bOffset);
    const start = { x: ba.position.x + oa.x, y: ba.position.y + oa.y };
    let end;
    if (bb) end = { x: bb.position.x + ob.x, y: bb.position.y + ob.y };
    else if (rp.end) end = { x: X(rp.end[0]), y: Y(rp.end[1]) };
    else throw new Error('ropes[' + i + '] 需要 b 或 end:[x,y]（米）');
    const opts = {};
    ['segLen', 'density', 'stiffness', 'damping', 'radius'].forEach(k => { if (rp[k] != null) opts[k] = +rp[k]; });
    if (rp.mode) opts.mode = rp.mode;
    LabCore.makeRope(Matter, e, ba, start, end, bb, opts);
  });
  const known = Array.isArray(spec.knownLabels) ? spec.knownLabels.map(k => ({ text: String(k.text || ''), x: X(k.x != null ? k.x : 0), y: Y(k.y != null ? k.y : 0) })) : [];
  const sd = LabCore.serializeScene(e, { airDrag: { on: false, k: 0.5, model: 'linear', perMass: true }, frictionless: false, timeScale: 1, knownLabels: known, activeTemplate: null, forceMode: 'sim' });
  return { scene: sd, bodies: created.map(c => ({ label: c.b.label, type: c.type, mass: c.mass, x: Math.round(c.b.position.x / PX * 100) / 100, y: Math.round(-c.b.position.y / PX * 100) / 100 })) };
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
      respond(id, { protocolVersion: (params && params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'physics-lab', version: '3.32.0' } });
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
