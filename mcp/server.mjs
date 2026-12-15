#!/usr/bin/env node
// Physics-Lab MCP server（stdio, 零外部依赖, 原生 JSON-RPC 2.0）
// 复用 src/lab-core.js + headless matter-js，保证与网页同一套物理/单位/受力。
// 任何支持 MCP 的 agent（Claude Desktop/豆包/Cursor）填 mcp.config.example.json 即可驱动实验室。
// 注意：stdout 只输出 JSON-RPC；调试信息一律走 stderr。
import readline from 'node:readline';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';

LabCore.bindMatter(Matter);
const { Engine, Composite, Body } = Matter;
const STEP = 1000 / 60;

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
  { name: 'step', description: '推进 n 个物理步(60Hz)', inputSchema: { type: 'object', properties: { n: { type: 'number' } } } },
  { name: 'run', description: '推进 ms 毫秒仿真', inputSchema: { type: 'object', properties: { ms: { type: 'number' } } } },
  { name: 'set_air_drag', description: '设置空气阻力(on/k/model)', inputSchema: { type: 'object', properties: { on: { type: 'boolean' }, k: { type: 'number' }, model: { type: 'string' } } } },
  { name: 'set_frictionless', description: '光滑无摩擦开关', inputSchema: { type: 'object', properties: { on: { type: 'boolean' } }, required: ['on'] } },
  { name: 'list_relations', description: '列出高中力学关系函数库(a–F、v–t、F–Δx、T–L等)，供"一个量变另一个量怎么变"出图', inputSchema: { type: 'object', properties: {} } },
  { name: 'relation_curve', description: '计算关系函数曲线点列(函数图线数据)', inputSchema: { type: 'object', properties: { id: { type: 'string' }, params: { type: 'object' }, n: { type: 'number' } }, required: ['id'] } },
  { name: 'get_rope', description: '查询绳索参数(链节数/总长/段长/弹性/线密度/粗细/碰撞模式)', inputSchema: { type: 'object', properties: { ropeId: { type: 'string' } }, required: ['ropeId'] } },
  { name: 'set_rope', description: '改绳参数: length/segLen/density/radius/mode(virtual|solid) 触发重建, stiffness/damping 原地调', inputSchema: { type: 'object', properties: { ropeId: { type: 'string' }, length: { type: 'number' }, segLen: { type: 'number' }, density: { type: 'number' }, radius: { type: 'number' }, mode: { type: 'string' }, stiffness: { type: 'number' }, damping: { type: 'number' } }, required: ['ropeId'] } },
];

function callTool(name, a) {
  a = a || {};
  switch (name) {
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
      respond(id, { protocolVersion: (params && params.protocolVersion) || '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'physics-lab', version: '3.23.1' } });
    } else if (method === 'notifications/initialized' || method === 'initialized') { /* no response */ }
    else if (method === 'ping') respond(id, {});
    else if (method === 'tools/list') respond(id, { tools: TOOLS });
    else if (method === 'tools/call') {
      try { respond(id, callTool(params.name, params.arguments)); }
      catch (e) { respond(id, { content: [{ type: 'text', text: '错误: ' + e.message }], isError: true }); }
    }
    else if (id != null) respondErr(id, -32601, 'Method not found: ' + method);
  } catch (e) { if (id != null) respondErr(id, -32603, e.message); }
});
process.stderr.write('[physics-lab-mcp] ready (stdio)\n');