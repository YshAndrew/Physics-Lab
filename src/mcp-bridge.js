/* Physics-Lab MCP 桥（页面侧，零依赖）
 * 由 http://127.0.0.1:<port>/ 托管时自动注入 window.__PHYSICS_LAB_BRIDGE__（token/base）。
 * 长轮询接收 MCP 工具命令 → 在页面真实引擎/画布上执行 → 回传结果；
 * 同时提供画布覆盖层：高亮物体、标注气泡、讲解卡片、连接徽标与 AI 操作日志。
 * 桥不可用时静默重试；以 file:// 或 minis:// 直接打开且无注入配置时完全不启动、不显示任何 UI。 */
(function () {
  'use strict';
  var cfg = window.__PHYSICS_LAB_BRIDGE__ || null;
  var qs = {};
  try { qs = Object.fromEntries(new URLSearchParams(location.search)); } catch (e) {}
  var token = (cfg && cfg.token) || qs.token || '';
  if (!cfg && !token) return; // 非桥托管页面：零副作用

  var base = (cfg && cfg.base) || '/bridge';
  // 页面不由 MCP server 托管时（如 npm run dev / 任意静态服务器）：?bridge=http://127.0.0.1:8765&token=...
  if (qs.bridge) {
    var ext = String(qs.bridge).replace(/\/+$/, '');
    base = /\/bridge$/.test(ext) ? ext : ext + '/bridge';
    if (!token) return;
  }
  var connected = false;
  var cid = 'pg-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); // 页面实例 id：多标签页时最新页面接管

  /* ---------------- 样式 ---------------- */
  var style = document.createElement('style');
  style.textContent = [
    '#mcp-badge{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:95;display:flex;align-items:center;gap:6px;padding:4px 12px;border-radius:999px;font:600 12px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;background:rgba(17,28,51,.92);border:1px solid #2b4370;color:#93a4c3;pointer-events:none;box-shadow:0 2px 10px rgba(0,0,0,.25);white-space:nowrap}',
    '#mcp-badge.on{color:#3ddc97;border-color:#2b6e58}',
    '#mcp-badge .dot{width:7px;height:7px;border-radius:50%;background:#4b5d7d}',
    '#mcp-badge.on .dot{background:#3ddc97;box-shadow:0 0 6px #3ddc97}',
    '#mcp-log{position:fixed;top:38px;left:50%;transform:translateX(-50%);z-index:94;display:flex;flex-direction:column;align-items:center;gap:4px;pointer-events:none;max-width:92vw}',
    '.mcp-op{font:500 11.5px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#bcd0ee;background:rgba(15,23,42,.88);border:1px solid #27406b;border-radius:8px;padding:3px 10px;transition:opacity .3s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:92vw}',
    '#mcp-explain{position:fixed;right:14px;bottom:100px;z-index:93;width:min(340px,calc(100vw - 28px));max-height:46vh;overflow:auto;background:rgba(15,24,44,.96);border:1px solid #3c5f9e;border-left:3px solid #4da3ff;border-radius:12px;padding:12px 14px;color:#e6edf7;font:14px/1.65 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.4);display:none}',
    '#mcp-explain .ex-head{display:flex;align-items:center;gap:8px;margin-bottom:6px}',
    '#mcp-explain .ex-title{font-weight:700;font-size:13px;color:#4da3ff;flex:1}',
    '#mcp-explain .ex-step{font-size:11px;color:#06162e;background:#ffb454;border-radius:999px;padding:1px 8px;font-weight:700;white-space:nowrap}',
    '#mcp-explain .ex-close{appearance:none;border:none;background:transparent;color:#93a4c3;font-size:16px;line-height:1;cursor:pointer;padding:0 2px}',
    '#mcp-explain .ex-body p{margin:0 0 6px}',
    '#mcp-explain .ex-body p:last-child{margin-bottom:0}',
    '#mcp-explain .ex-body code{background:#0b1427;border:1px solid #233a63;border-radius:4px;padding:0 4px;font-family:ui-monospace,Menlo,monospace;font-size:12.5px;color:#cfe0ff}',
    '#mcp-explain .ex-body b{color:#ffb454}',
    '#mcp-overlay{position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:40;pointer-events:none;display:none}'
  ].join('\n');
  document.head.appendChild(style);

  var badge = document.createElement('div');
  badge.id = 'mcp-badge';
  badge.innerHTML = '<span class="dot"></span><span class="txt">🤖 MCP 未连接</span>';
  var logBox = document.createElement('div');
  logBox.id = 'mcp-log';
  var explainEl = document.createElement('div');
  explainEl.id = 'mcp-explain';
  var overlay = document.createElement('canvas');
  overlay.id = 'mcp-overlay';
  var overlayCtx = overlay.getContext('2d');
  function mountUI() {
    if (!document.body) return;
    if (!badge.parentNode) { document.body.appendChild(badge); document.body.appendChild(logBox); document.body.appendChild(explainEl); document.body.appendChild(overlay); }
  }
  if (document.body) mountUI(); else document.addEventListener('DOMContentLoaded', mountUI);

  function setConnected(on) {
    if (connected === on) return;
    connected = on;
    badge.classList.toggle('on', on);
    badge.querySelector('.txt').textContent = on ? '🤖 MCP 已连接 · Agent 正在操作画布' : '🤖 MCP 未连接';
  }
  function logOp(name, args) {
    var NAMES = {
      load_preset: '加载预设', load_template: '加载题目', step: '单步推进', run: '播放仿真',
      apply_force: '施加恒力', set_velocity: '设置初速度', set_air_drag: '空气阻力', set_frictionless: '光滑无摩擦',
      set_rope: '调整绳参数', explain: '讲解', highlight: '高亮', annotate: '标注', focus: '镜头聚焦',
      set_paused: '播放/暂停', query_forces: '查询受力', get_kinematics: '查询运动学', get_scene: '读取场景'
    };
    var label = NAMES[name] || name;
    var extra = '';
    if (name === 'load_preset' && args && args.id) extra = ' · ' + args.id;
    else if (name === 'load_template' && args && args.id) extra = ' · ' + args.id;
    else if ((name === 'apply_force' || name === 'set_velocity' || name === 'highlight' || name === 'annotate') && args && args.bodyId) extra = ' · ' + args.bodyId;
    else if (name === 'step' && args && args.n) extra = ' · ' + args.n + ' 步';
    else if (name === 'run' && args && args.ms) extra = ' · ' + args.ms + ' ms';
    else if (name === 'focus' && args && (args.bodyId != null)) extra = ' · ' + args.bodyId;
    var el = document.createElement('div');
    el.className = 'mcp-op';
    el.textContent = 'AI：' + label + extra;
    logBox.appendChild(el);
    while (logBox.children.length > 4) logBox.removeChild(logBox.firstChild);
    setTimeout(function () { el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 320); }, 2400);
  }

  /* ---------------- 世界/物体工具 ---------------- */
  function PL() { return window.PhysicsLab; }
  function LC() { return window.LabCore; }
  function resolveId(id) {
    if (typeof id === 'string' && /^\d+$/.test(id.trim())) return Number(id);
    return id;
  }
  function findBody(idOrLabel) {
    var p = PL(); if (!p) return null;
    var b = p.byId(resolveId(idOrLabel));
    if (b) return b;
    return p.bodies().find(function (x) { return String(x.id) === String(idOrLabel) || x.label === idOrLabel; }) || null;
  }
  function findBodyStrict(idOrLabel) {
    var b = findBody(idOrLabel);
    if (!b) throw new Error('未找到物体: ' + idOrLabel);
    return b;
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function extraOf() { var sc = PL().getScene(); return (sc && sc.extra) || {}; }

  /* ---------------- 覆盖层：高亮 / 标注 ---------------- */
  var highlights = new Map(); // key(字符串 bodyId) → {color,label}
  var annotations = [];       // {bodyId?, text, x?, y?, ox, oy, color}
  var overlayRunning = false;

  function startOverlay() {
    overlay.style.display = 'block';
    if (overlayRunning) return;
    overlayRunning = true;
    requestAnimationFrame(overlayLoop);
  }
  function stopOverlayIfEmpty() {
    if (highlights.size || annotations.length) return;
    overlayRunning = false;
    overlay.style.display = 'none';
    overlayCtx && overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
  }
  function clearOverlays() { highlights.clear(); annotations.length = 0; stopOverlayIfEmpty(); }

  function rrect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function wrapText(ctx, text, maxW) {
    var lines = [];
    String(text).split('\n').forEach(function (para) {
      if (!para) { lines.push(''); return; }
      var cur = '';
      for (var i = 0; i < para.length; i++) {
        var ch = para[i];
        if (ctx.measureText(cur + ch).width > maxW && cur) { lines.push(cur); cur = ch; } else cur += ch;
      }
      if (cur) lines.push(cur);
    });
    return lines;
  }
  function chip(ctx, text, cx, cy, color) {
    ctx.save();
    ctx.font = '600 12px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
    var w = ctx.measureText(text).width + 16, h = 22;
    var x = cx - w / 2, y = cy - h / 2;
    ctx.fillStyle = 'rgba(10,18,35,.92)'; rrect(ctx, x, y, w, h, 11); ctx.fill();
    ctx.strokeStyle = color || '#ffb454'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = color || '#ffb454'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 0.5);
    ctx.restore();
  }
  function overlayLoop() {
    if (!overlayRunning) return;
    var p = PL();
    if (!p) { requestAnimationFrame(overlayLoop); return; }
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = window.innerWidth, h = window.innerHeight;
    if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(h * dpr)) { overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr); }
    var ctx = overlayCtx;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    var now = performance.now() / 1000;

    highlights.forEach(function (hl, key) {
      var b = findBody(key); if (!b) return;
      var p1 = p.worldToScreen(b.bounds.min.x, b.bounds.min.y);
      var p2 = p.worldToScreen(b.bounds.max.x, b.bounds.max.y);
      var pad = 9 + Math.sin(now * 4.5) * 2.5;
      var col = hl.color || '#ffb454';
      ctx.save();
      ctx.strokeStyle = col; ctx.lineWidth = 2.4; ctx.setLineDash([7, 5]); ctx.lineDashOffset = -now * 26;
      rrect(ctx, p1.x - pad, p1.y - pad, (p2.x - p1.x) + pad * 2, (p2.y - p1.y) + pad * 2, 9); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 0.2; ctx.lineWidth = 7;
      rrect(ctx, p1.x - pad, p1.y - pad, (p2.x - p1.x) + pad * 2, (p2.y - p1.y) + pad * 2, 9); ctx.stroke();
      ctx.restore();
      if (hl.label) chip(ctx, hl.label, (p1.x + p2.x) / 2, p1.y - pad - 16, col);
    });

    annotations.forEach(function (a) {
      var ax, ay;
      if (a.bodyId != null) {
        var b = findBody(a.bodyId); if (!b) return;
        var s = p.worldToScreen(b.position.x, b.position.y); ax = s.x; ay = s.y;
      } else {
        var s2 = p.worldToScreen(a.x || 0, a.y || 0); ax = s2.x; ay = s2.y;
      }
      var ox = a.ox != null ? a.ox : 0, oy = a.oy != null ? a.oy : -54;
      var col = a.color || '#4da3ff';
      ctx.save();
      ctx.font = '600 12.5px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
      var lines = wrapText(ctx, a.text, 220);
      var lh = 17, tw = 0;
      lines.forEach(function (ln) { tw = Math.max(tw, ctx.measureText(ln).width); });
      var bw = tw + 20, bh = lines.length * lh + 12;
      var bx = Math.max(6, Math.min(w - bw - 6, ax + ox - bw / 2));
      var by = Math.max(6, Math.min(h - bh - 6, ay + oy - bh / 2));
      // 引线
      ctx.strokeStyle = col; ctx.lineWidth = 1.4; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx + bw / 2, by + bh); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(12,22,43,.94)'; rrect(ctx, bx, by, bw, bh, 8); ctx.fill();
      ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = '#e6edf7'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      lines.forEach(function (ln, i) { ctx.fillText(ln, bx + 10, by + 6 + i * lh); });
      ctx.restore();
    });

    requestAnimationFrame(overlayLoop);
  }

  /* ---------------- 讲解卡片 ---------------- */
  var explainTimer = null;
  function mdLite(text) {
    var frag = document.createDocumentFragment();
    String(text == null ? '' : text).split(/\n{1,}/).forEach(function (para) {
      var p = document.createElement('p');
      var re = /(\*\*[^*]+\*\*|`[^`]+`)/g, last = 0, m;
      while ((m = re.exec(para))) {
        if (m.index > last) p.appendChild(document.createTextNode(para.slice(last, m.index)));
        var tok = m[0];
        if (tok[0] === '*') { var bEl = document.createElement('b'); bEl.textContent = tok.slice(2, -2); p.appendChild(bEl); }
        else { var cEl = document.createElement('code'); cEl.textContent = tok.slice(1, -1); p.appendChild(cEl); }
        last = m.index + tok.length;
      }
      if (last < para.length) p.appendChild(document.createTextNode(para.slice(last)));
      frag.appendChild(p);
    });
    return frag;
  }
  function showExplain(args) {
    explainEl.innerHTML = '';
    var head = document.createElement('div'); head.className = 'ex-head';
    var title = document.createElement('div'); title.className = 'ex-title';
    title.textContent = args.title || 'AI 讲解';
    head.appendChild(title);
    if (args.step != null && args.total != null) {
      var sp = document.createElement('span'); sp.className = 'ex-step';
      sp.textContent = '步骤 ' + args.step + ' / ' + args.total;
      head.appendChild(sp);
    }
    var close = document.createElement('button'); close.className = 'ex-close'; close.type = 'button'; close.textContent = '✕';
    close.addEventListener('click', function () { explainEl.style.display = 'none'; });
    head.appendChild(close);
    var body = document.createElement('div'); body.className = 'ex-body';
    body.appendChild(mdLite(args.text || ''));
    explainEl.appendChild(head);
    explainEl.appendChild(body);
    explainEl.style.display = 'block';
    if (explainTimer) { clearTimeout(explainTimer); explainTimer = null; }
    if (!args.sticky) explainTimer = setTimeout(function () { explainEl.style.display = 'none'; }, 6500);
  }

  /* ---------------- 步进/播放动画 ---------------- */
  async function animateSteps(n) {
    var p = PL();
    p.pause(); // 由桥接管推进节奏，页面自动循环不再自行步进（保证确定性）
    n = Math.max(1, Math.round(n || 1));
    if (n === 1) { p.step(); return; }
    // 按墙钟时间推进（即使后台标签页定时器被降频，也能一次补齐应走的步数）
    var totalMs = Math.min(n * (1000 / 60), 1600);
    var stepMs = totalMs / n;
    var t0 = performance.now(), done = 0;
    await new Promise(function (resolve) {
      function pump() {
        var now = performance.now();
        var target = (now - t0 >= totalMs) ? n : Math.min(n, Math.floor((now - t0) / stepMs) + 1);
        while (done < target) { p.step(); done++; }
        if (done >= n) { resolve(); return; }
        setTimeout(pump, Math.max(0, Math.min(16, stepMs)));
      }
      pump();
    });
  }

  /* ---------------- 工具分发 ---------------- */
  function dismissModals() {
    // Agent 接管画布时，收起首次引导等遮挡画布的弹窗（不改变任何场景状态）
    try {
      var ob = document.getElementById('onboard-modal');
      if (ob && ob.classList.contains('show')) ob.classList.remove('show');
    } catch (e) {}
  }
  async function handleCmd(cmd) {
    var p = PL(), L = LC();
    if (!p || !L) throw new Error('页面尚未就绪（PhysicsLab 未初始化，可能是首次加载中）');
    dismissModals();
    var name = cmd.tool, a = cmd.args || {};
    switch (name) {
      case 'list_presets': return L.PRESETS.map(function (x) { return { id: x.id, name: x.name, desc: x.desc }; });
      case 'list_templates': return L.TEMPLATES.map(function (t) { return { id: t.id, name: t.name, params: t.params }; });
      case 'list_relations': return L.RELATIONS.map(function (r) { return { id: r.id, name: r.name, formula: r.formula, x: r.x, params: r.params }; });
      case 'load_preset': {
        if (!L.PRESETS.some(function (x) { return x.id === a.id; })) throw new Error('未知预设: ' + a.id);
        clearOverlays();
        p.loadPreset(a.id);
        p.setPaused(true); // 桥模式默认暂停，由 step/run 驱动，便于观察与复现
        return p.getScene();
      }
      case 'load_template': {
        var t = L.TEMPLATES.find(function (x) { return x.id === a.id; });
        if (!t) throw new Error('未知模板: ' + a.id);
        var params = {};
        t.params.forEach(function (x) {
          var v = a.params && a.params[x.key] != null ? a.params[x.key] : x.def;
          params[x.key] = L.clamp(L.num(v, x.def), x.min != null ? x.min : -Infinity, x.max != null ? x.max : Infinity);
        });
        clearOverlays();
        p.loadTemplate(a.id, params);
        p.setPaused(true);
        return { scene: p.getScene(), problem: t.problem(params), steps: t.steps(params) };
      }
      case 'get_scene': case 'export_scene': return p.getScene();
      case 'query_forces': {
        var b = findBodyStrict(a.bodyId);
        var ex = extraOf(); var ad = ex.airDrag || { on: false, k: 0.5, model: 'linear' };
        var eng = p.engine();
        return L.analyzeForces(eng, b, { g: eng.gravity.y * L.G0, accel: b.plugin && b.plugin._accel, dragOn: !!ad.on, dragK: ad.k * b.mass, dragModel: ad.model });
      }
      case 'get_kinematics': return L.kinematics(findBodyStrict(a.bodyId));
      case 'apply_force': { var b2 = findBodyStrict(a.bodyId); p.applyForce(b2.id, a.fx || 0, a.fy || 0); return p.getScene(); }
      case 'set_velocity': { var b3 = findBodyStrict(a.bodyId); p.setVelocity(b3.id, a.vx || 0, a.vy || 0); return p.getScene(); }
      case 'step': await animateSteps(a.n || 60); return p.getScene();
      case 'run': await animateSteps(Math.max(1, Math.round((a.ms || 1000) / (1000 / 60)))); return p.getScene();
      case 'set_air_drag': { var r = p.setAirDrag(!!a.on, a.k != null ? a.k : 0.5, a.model === 'quadratic' ? 'quadratic' : 'linear'); return { airDrag: (r && r.airDrag) || p.getScene().extra.airDrag }; }
      case 'set_frictionless': { var f = p.setFrictionless(!!a.on); return { frictionless: f != null ? !!f : !!a.on }; }
      case 'relation_curve': {
        var c = L.relationCurve(a.id, a.params || {}, a.n || 120);
        if (!c) throw new Error('未知关系: ' + a.id);
        return { id: c.rel.id, formula: c.rel.formula, params: c.params, points: c.points };
      }
      case 'get_rope': {
        var info = L.ropeInfo(p.engine(), a.ropeId);
        if (!info) throw new Error('未知绳索: ' + a.ropeId);
        var tn = L.ropeTensions(p.engine(), a.ropeId);
        return Object.assign({}, info, tn ? { tension: { endA: tn.endA, endB: tn.endB, maxT: tn.maxT } } : {});
      }
      case 'set_rope': {
        if (a.stiffness != null || a.damping != null) p.tuneRope(a.ropeId, { stiffness: a.stiffness, damping: a.damping });
        var patch = {};
        ['length', 'segLen', 'density', 'radius', 'mode'].forEach(function (k) { if (a[k] != null) patch[k] = a[k]; });
        if (Object.keys(patch).length) p.setRope(a.ropeId, patch);
        var info2 = L.ropeInfo(p.engine(), a.ropeId);
        if (!info2) throw new Error('未知绳索: ' + a.ropeId);
        return info2;
      }
      case 'explain': {
        showExplain(a);
        return { delivered: true, title: a.title || 'AI 讲解', step: a.step != null ? a.step : null, total: a.total != null ? a.total : null, sticky: !!a.sticky };
      }
      case 'highlight': {
        findBodyStrict(a.bodyId);
        if (a.on === false) highlights.delete(String(a.bodyId));
        else { highlights.set(String(a.bodyId), { color: a.color || '#ffb454', label: a.label || '' }); startOverlay(); }
        stopOverlayIfEmpty();
        return { delivered: true, bodyId: a.bodyId, on: a.on !== false, active: highlights.size };
      }
      case 'annotate': {
        if (a.clear) { annotations.length = 0; stopOverlayIfEmpty(); return { delivered: true, cleared: true, count: 0 }; }
        if (a.bodyId != null) findBodyStrict(a.bodyId);
        annotations.push({ bodyId: a.bodyId != null ? String(a.bodyId) : null, text: a.text || '', x: a.x, y: a.y, ox: a.offsetX, oy: a.offsetY, color: a.color || '#4da3ff' });
        startOverlay();
        return { delivered: true, count: annotations.length };
      }
      case 'focus': {
        if (a.bodyId != null) {
          if (!p.focus(resolveId(a.bodyId), { zoom: a.zoom, follow: !!a.follow, duration: a.duration })) throw new Error('未找到物体: ' + a.bodyId);
          return { delivered: true, bodyId: a.bodyId, zoom: a.zoom != null ? a.zoom : null, follow: !!a.follow };
        }
        if (a.x != null && a.y != null) { p.focusWorld(+a.x, +a.y, { zoom: a.zoom, duration: a.duration }); return { delivered: true, x: +a.x, y: +a.y }; }
        p.focusReset();
        return { delivered: true, reset: true };
      }
      case 'set_paused': { var paused = p.setPaused(!!a.paused); return { delivered: true, paused: paused }; }
      default: throw new Error('未知工具: ' + name);
    }
  }

  /* ---------------- 连接与长轮询 ---------------- */
  function waitReady() {
    return new Promise(function (resolve) {
      (function chk() {
        if (window.PhysicsLab && window.LabCore && window.PhysicsLab.engine && window.PhysicsLab.engine()) return resolve();
        setTimeout(chk, 60);
      })();
    });
  }
  async function postResult(id, ok, result, error) {
    var res = await fetch(base + '/result?token=' + encodeURIComponent(token) + '&cid=' + encodeURIComponent(cid), {
      method: 'POST', headers: { 'content-type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ id: id, ok: ok, result: result, error: error })
    });
    if (!res.ok) throw new Error('result post ' + res.status);
  }
  async function pollLoop() {
    // 首次握手：立即点亮徽标
    try {
      var hr = await fetch(base + '/hello?token=' + encodeURIComponent(token) + '&cid=' + encodeURIComponent(cid), { cache: 'no-store' });
      if (hr.ok) setConnected(true);
      else if (hr.status === 403) { await sleep(2500); return pollLoop(); }
    } catch (e) { setConnected(false); await sleep(1000); return pollLoop(); }

    while (true) {
      try {
        var ctrl = new AbortController();
        var to = setTimeout(function () { ctrl.abort(); }, 14000);
        var r = await fetch(base + '/next?token=' + encodeURIComponent(token) + '&wait=8000&cid=' + encodeURIComponent(cid), { signal: ctrl.signal, cache: 'no-store' });
        clearTimeout(to);
        if (r.status === 409) { setConnected(false); await sleep(2000); continue; } // 另一页面已接管
        setConnected(true);
        if (r.status === 204) continue;
        if (!r.ok) throw new Error('next ' + r.status);
        var cmd = await r.json();
        if (!cmd || !cmd.id) continue;
        logOp(cmd.tool, cmd.args || {});
        var ok = true, result = null, error = null;
        try { await waitReady(); result = await handleCmd(cmd); }
        catch (e) { ok = false; error = String(e && e.message || e); }
        await postResult(cmd.id, ok, result, error);
      } catch (e) {
        setConnected(false);
        await sleep(900);
      }
    }
  }
  mountUI();
  pollLoop();
  // 供自动化/调试检查
  window.__mcpBridge = {
    isConnected: function () { return connected; },
    clearOverlays: clearOverlays,
    state: function () { return { connected: connected, highlights: highlights.size, annotations: annotations.length, explainVisible: explainEl.style.display === 'block' }; }
  };
})();
