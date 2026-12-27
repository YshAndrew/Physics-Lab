/* Physics-Lab MCP 桥（页面侧，零依赖）
 * 由 http://127.0.0.1:<port>/ 托管时自动注入 window.__PHYSICS_LAB_BRIDGE__（token/base）。
 * 长轮询接收 MCP 工具命令 → 在页面真实引擎/画布上执行 → 回传结果。
 * 覆盖层：连接徽标、操作摘要、左侧讲解面板（可交互：步骤切换/继续按钮/折叠）、
 *        碰撞避让的高亮与标注气泡（自动避开讲解面板/属性面板/其他标注，不遮挡画面主体）。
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
    '#mcp-log{position:fixed;right:12px;top:66px;z-index:94;display:flex;flex-direction:column;align-items:flex-end;gap:4px;pointer-events:none;max-width:46vw}',
    '.mcp-op{font:500 11px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;color:#bcd0ee;background:rgba(15,23,42,.86);border:1px solid #27406b;border-radius:7px;padding:2px 8px;transition:opacity .3s;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46vw}',
    /* 左侧讲解面板：窄列 + 可折叠，配合镜头右移让出主体 */
    '#mcp-explain{position:fixed;left:10px;top:96px;z-index:93;width:min(300px,calc(100vw - 20px));max-height:calc(100vh - 200px);overflow:auto;background:rgba(15,24,44,.95);border:1px solid #3c5f9e;border-left:3px solid #4da3ff;border-radius:11px;padding:9px 11px;color:#e6edf7;font:13px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.38);display:none}',
    '#mcp-explain.collapsed{padding-bottom:6px}',
    '#mcp-explain.collapsed .ex-body,#mcp-explain.collapsed .ex-actions{display:none}',
    '#mcp-explain .ex-head{display:flex;align-items:center;gap:5px;margin-bottom:5px}',
    '#mcp-explain .ex-title{font-weight:700;font-size:12.5px;color:#4da3ff;flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
    '#mcp-explain .ex-step{font-size:10.5px;color:#06162e;background:#ffb454;border-radius:999px;padding:1px 7px;font-weight:700;white-space:nowrap}',
    '#mcp-explain .ex-nav{display:flex;gap:3px;align-items:center}',
    '#mcp-explain button.ex-btn{appearance:none;border:1px solid #2f4a78;background:#16233f;color:#cfe0f8;border-radius:7px;padding:1px 6px;font-size:11px;line-height:1.5;cursor:pointer;-webkit-tap-highlight-color:transparent}',
    '#mcp-explain button.ex-btn:disabled{opacity:.35}',
    '#mcp-explain .ex-body p{margin:0 0 5px}',
    '#mcp-explain .ex-body p:last-child{margin-bottom:0}',
    '#mcp-explain .ex-body code{background:#0b1427;border:1px solid #233a63;border-radius:4px;padding:0 4px;font-family:ui-monospace,Menlo,monospace;font-size:12px;color:#cfe0ff}',
    '#mcp-explain .ex-body b{color:#ffb454}',
    '#mcp-explain .ex-actions{margin-top:7px}',
    '#mcp-explain button.ex-continue{appearance:none;display:block;width:100%;border:none;border-radius:8px;background:#4da3ff;color:#06162e;font:700 13px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif;padding:7px 10px;cursor:pointer;-webkit-tap-highlight-color:transparent}',
    '#mcp-explain .ex-wait-hint{font-size:10.5px;color:#8ea3c4;margin-top:4px;text-align:center}',
    '#mcp-explain .ex-ask{display:flex;gap:4px;margin-top:6px}',
    '#mcp-explain .ex-ask input{flex:1;min-width:0;background:#0b1427;border:1px solid #27406b;border-radius:7px;color:#dfe9f8;font:12px/1.4 inherit;padding:4px 7px}',
    '#mcp-explain .ex-ask button{flex:none}',
    '@media (max-width:700px){#mcp-explain{left:6px;right:6px;width:auto;top:auto;bottom:calc(54px + env(safe-area-inset-bottom,0px));max-height:44vh;border-left:1px solid #3c5f9e;border-top:3px solid #4da3ff}}',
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
  var collapsed = false;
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
      load_preset: '加载预设', load_template: '加载题目', load_scene: '加载场景', step: '单步推进', run: '播放仿真',
      apply_force: '施加恒力', set_velocity: '设置初速度', set_air_drag: '空气阻力', set_frictionless: '光滑无摩擦',
      set_rope: '调整绳参数', explain: '讲解', highlight: '高亮', annotate: '标注', focus: '镜头聚焦',
      set_paused: '播放/暂停', query_forces: '查询受力', get_kinematics: '查询运动学', get_scene: '读取场景',
      teach_step: '教学一步', ask_user: '向学生提问', get_state: '读取状态'
    };
    var label = NAMES[name] || name;
    var extra = '';
    if ((name === 'load_preset' || name === 'load_template') && args && args.id) extra = ' · ' + args.id;
    else if ((name === 'apply_force' || name === 'set_velocity' || name === 'highlight' || name === 'annotate') && args && args.bodyId) extra = ' · ' + args.bodyId;
    else if (name === 'step' && args && args.n) extra = ' · ' + args.n + ' 步';
    else if (name === 'run' && args && args.ms) extra = ' · ' + args.ms + ' ms';
    else if (name === 'focus' && args && (args.bodyId != null)) extra = ' · ' + args.bodyId;
    var el = document.createElement('div');
    el.className = 'mcp-op';
    el.textContent = 'AI：' + label + extra;
    logBox.appendChild(el);
    while (logBox.children.length > 2) logBox.removeChild(logBox.firstChild);
    setTimeout(function () { el.style.opacity = '0'; setTimeout(function () { el.remove(); }, 300); }, 1800);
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

  /* ---------------- 讲解面板（交互式） ---------------- */
  var explainHistory = [];   // [{title,text,step,total}]
  var explainIndex = -1;
  var pendingWait = null;    // {resolve, timer}
  var explainTimer = null;

  function mdLite(text) {
    var frag = document.createDocumentFragment();
    String(text == null ? '' : text).split(/\n+/).forEach(function (para) {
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

  function renderExplain(waiting) {
    var e = explainHistory[explainIndex];
    explainEl.innerHTML = '';
    if (!e) { explainEl.style.display = 'none'; return; }
    explainEl.style.display = 'block';
    explainEl.classList.toggle('collapsed', collapsed);
    var head = document.createElement('div'); head.className = 'ex-head';
    var title = document.createElement('div'); title.className = 'ex-title';
    title.textContent = e.title || 'AI 讲解';
    head.appendChild(title);
    if (e.step != null && e.total != null) {
      var sp = document.createElement('span'); sp.className = 'ex-step';
      sp.textContent = e.step + '/' + e.total;
      head.appendChild(sp);
    }
    var nav = document.createElement('div'); nav.className = 'ex-nav';
    var prev = document.createElement('button'); prev.className = 'ex-btn'; prev.type = 'button'; prev.textContent = '‹';
    prev.title = '上一步'; prev.disabled = explainIndex <= 0;
    prev.addEventListener('click', function () { if (explainIndex > 0) { explainIndex--; renderExplain(!!pendingWait); } });
    var next = document.createElement('button'); next.className = 'ex-btn'; next.type = 'button'; next.textContent = '›';
    next.title = '下一步'; next.disabled = explainIndex >= explainHistory.length - 1;
    next.addEventListener('click', function () { if (explainIndex < explainHistory.length - 1) { explainIndex++; renderExplain(!!pendingWait); } });
    var col = document.createElement('button'); col.className = 'ex-btn'; col.type = 'button'; col.textContent = collapsed ? '▸' : '▾';
    col.title = collapsed ? '展开讲解' : '收起讲解';
    col.addEventListener('click', function () { collapsed = !collapsed; renderExplain(!!pendingWait); });
    var close = document.createElement('button'); close.className = 'ex-btn'; close.type = 'button'; close.textContent = '✕';
    close.title = '关闭'; close.addEventListener('click', function () { explainEl.style.display = 'none'; if (pendingWait) resolveWait('dismissed'); });
    nav.appendChild(prev); nav.appendChild(next); nav.appendChild(col); nav.appendChild(close);
    head.appendChild(nav);
    explainEl.appendChild(head);

    var body = document.createElement('div'); body.className = 'ex-body';
    body.appendChild(mdLite(e.text || ''));
    explainEl.appendChild(body);

    if (waiting && pendingWait) {
      var actions = document.createElement('div'); actions.className = 'ex-actions';
      var btn = document.createElement('button'); btn.className = 'ex-continue'; btn.type = 'button'; btn.textContent = '继续 ▶';
      btn.addEventListener('click', function () { resolveWait('continue'); });
      actions.appendChild(btn);
      var ask = document.createElement('div'); ask.className = 'ex-ask';
      var inp = document.createElement('input'); inp.type = 'text'; inp.placeholder = '举手提问（发给 AI）';
      inp.setAttribute('aria-label', '举手提问');
      var askBtn = document.createElement('button'); askBtn.className = 'ex-btn'; askBtn.type = 'button'; askBtn.textContent = '提问';
      var askNow = function () {
        var v = String(inp.value || '').trim();
        if (!v) { inp.focus(); return; }
        resolveWait('question', v);
      };
      askBtn.addEventListener('click', askNow);
      inp.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); ev.stopPropagation(); askNow(); }
      });
      ask.appendChild(inp); ask.appendChild(askBtn);
      explainEl.appendChild(ask);
      var hint = document.createElement('div'); hint.className = 'ex-wait-hint';
      hint.textContent = '看完点「继续」或按 Enter 进下一步；有疑问直接提问，Agent 会先回答';
      actions.appendChild(hint);
      explainEl.appendChild(actions);
    }
  }

  function resolveWait(action, question) {
    if (!pendingWait) return;
    var p = pendingWait; pendingWait = null;
    clearTimeout(p.timer);
    renderExplain(false);
    p.resolve(question ? { action: action, question: question } : { action: action });
  }
  document.addEventListener('keydown', function (ev) {
    if (!pendingWait) return;
    var t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return; // 学生正在输入提问
    if (ev.key === 'Enter') { ev.preventDefault(); resolveWait('continue'); }
  }, true);

  function waitForUserContinue(timeoutMs) {
    return new Promise(function (resolve) {
      if (pendingWait) resolveWait('dismissed');
      var ms = Math.max(1000, Math.min(600000, timeoutMs || 120000));
      pendingWait = {
        resolve: resolve,
        timer: setTimeout(function () { if (pendingWait) { pendingWait = null; renderExplain(false); resolve({ action: 'timeout' }); } }, ms)
      };
      renderExplain(true);
    });
  }

  function showExplain(args) {
    var entry = { title: args.title || 'AI 讲解', text: args.text || '', step: args.step, total: args.total };
    if (entry.step != null) {
      var i = -1;
      for (var k = 0; k < explainHistory.length; k++) if (explainHistory[k].step === entry.step) { i = k; break; }
      if (i >= 0) { explainHistory[i] = entry; explainIndex = i; }
      else { explainHistory.push(entry); explainHistory.sort(function (a, b) { return (a.step || 0) - (b.step || 0); }); explainIndex = explainHistory.indexOf(entry); }
    } else {
      explainHistory.push(entry); explainIndex = explainHistory.length - 1;
    }
    collapsed = false;
    renderExplain(false);
    if (explainTimer) { clearTimeout(explainTimer); explainTimer = null; }
    if (!args.sticky && !args.wait) explainTimer = setTimeout(function () { if (!pendingWait) explainEl.style.display = 'none'; }, 6500);
  }
  function resetExplain() {
    if (pendingWait) resolveWait('dismissed');
    explainHistory.length = 0; explainIndex = -1;
    explainEl.style.display = 'none';
  }

  /* ---------------- 覆盖层：高亮 / 标注（碰撞避让） ---------------- */
  var highlights = new Map(); // key → {color,label}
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
    try { overlayCtx.clearRect(0, 0, overlay.width, overlay.height); } catch (e) {}
  }
  function clearOverlays() { highlights.clear(); annotations.length = 0; stopOverlayIfEmpty(); }

  function rrect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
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
    ctx.font = '600 11.5px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
    var w = ctx.measureText(text).width + 14, h = 20;
    var x = cx - w / 2, y = cy - h / 2;
    ctx.fillStyle = 'rgba(10,18,35,.92)'; rrect(ctx, x, y, w, h, 10); ctx.fill();
    ctx.strokeStyle = color || '#ffb454'; ctx.lineWidth = 1.2; ctx.stroke();
    ctx.fillStyle = color || '#ffb454'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, cx, cy + 0.5);
    ctx.restore();
  }
  function rectsIntersect(a, b, m) {
    m = m || 0;
    return a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;
  }
  function overlapArea(a, b) {
    var ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    var oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    return ox > 0 && oy > 0 ? ox * oy : 0;
  }
  function forbiddenRects() {
    var out = [];
    function add(el) {
      if (!el) return;
      var cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0') return;
      var r = el.getBoundingClientRect();
      if (r.width > 1 && r.height > 1) out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    }
    add(explainEl); add(badge); add(document.getElementById('prop-panel')); add(document.getElementById('data-panel'));
    add(document.getElementById('agent-panel'));
    return out;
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

    /* 高亮：脉动框 + 标签（标签限制在安全区并避开讲解面板） */
    var forbid = forbiddenRects();
    highlights.forEach(function (hl, key) {
      var b = findBody(key); if (!b) return;
      var p1 = p.worldToScreen(b.bounds.min.x, b.bounds.min.y);
      var p2 = p.worldToScreen(b.bounds.max.x, b.bounds.max.y);
      var pad = 8 + Math.sin(now * 4.5) * 2;
      var col = hl.color || '#ffb454';
      ctx.save();
      ctx.strokeStyle = col; ctx.lineWidth = 2.2; ctx.setLineDash([7, 5]); ctx.lineDashOffset = -now * 24;
      rrect(ctx, p1.x - pad, p1.y - pad, (p2.x - p1.x) + pad * 2, (p2.y - p1.y) + pad * 2, 8); ctx.stroke();
      ctx.setLineDash([]); ctx.globalAlpha = 0.16; ctx.lineWidth = 6;
      rrect(ctx, p1.x - pad, p1.y - pad, (p2.x - p1.x) + pad * 2, (p2.y - p1.y) + pad * 2, 8); ctx.stroke();
      ctx.restore();
      if (hl.label) {
        ctx.save();
        ctx.font = '600 11.5px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
        var lw = ctx.measureText(hl.label).width + 14;
        ctx.restore();
        var lx = Math.max(6 + lw / 2, Math.min(w - 6 - lw / 2, (p1.x + p2.x) / 2));
        var ly = Math.max(80, p1.y - pad - 15);
        chip(ctx, hl.label, lx, ly, col);
      }
    });

    /*
     * 标注气泡布局：安全区（避开顶栏/底栏/讲解面板/属性面板/其他气泡）
     * 候选位依次尝试：上、下、右、左 + 逐级错位，选重叠面积最小且合法的一个。
     */
    var safe = { x: 8, y: 76, w: w - 16, h: h - 76 - 78 };
    var apEl = document.getElementById('agent-panel');
    if (apEl && document.body.classList.contains('agent-open')) {
      var apRect = apEl.getBoundingClientRect();
      if (apRect.left > w * 0.45) safe.w = Math.max(220, apRect.left - 16);
    }
    var placed = forbid.map(function (r) { return { x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 }; });
    var layout = [];
    ctx.save();
    ctx.font = '600 11.5px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
    annotations.forEach(function (a) {
      var ax, ay;
      if (a.bodyId != null) {
        var b = findBody(a.bodyId); if (!b) return;
        var s = p.worldToScreen(b.position.x, b.position.y); ax = s.x; ay = s.y;
      } else {
        var s2 = p.worldToScreen(a.x || 0, a.y || 0); ax = s2.x; ay = s2.y;
      }
      var lines = wrapText(ctx, a.text, 178);
      var lh = 16, tw = 0;
      lines.forEach(function (ln) { tw = Math.max(tw, ctx.measureText(ln).width); });
      var bw = tw + 18, bh = lines.length * lh + 10;
      var gap = 28;
      var cands = [];
      var baseY = ay + (a.oy != null ? a.oy : 0), baseX = ax + (a.ox != null ? a.ox : 0);
      var first = [
        { x: baseX - bw / 2, y: baseY - bh / 2 - gap },            // 上方
        { x: baseX - bw / 2, y: baseY - bh / 2 + gap },            // 下方
        { x: baseX + gap, y: baseY - bh / 2 },                      // 右
        { x: baseX - bw - gap, y: baseY - bh / 2 }                  // 左
      ];
      first.forEach(function (c) { cands.push(c); });
      var stepY = bh + 10;
      for (var s = 1; s <= 4; s++) {
        cands.push({ x: first[0].x, y: first[0].y - s * stepY });
        cands.push({ x: first[1].x, y: first[1].y + s * stepY });
        cands.push({ x: first[2].x, y: first[2].y + (s % 2 ? s : -s) * stepY });
        cands.push({ x: first[3].x, y: first[3].y + (s % 2 ? s : -s) * stepY });
      }
      var best = null, bestScore = Infinity;
      for (var ci = 0; ci < cands.length; ci++) {
        var r = { x: cands[ci].x, y: cands[ci].y, w: bw, h: bh };
        // 夹到安全区
        r.x = Math.max(safe.x, Math.min(safe.x + safe.w - bw, r.x));
        r.y = Math.max(safe.y, Math.min(safe.y + safe.h - bh, r.y));
        var ov = 0;
        for (var pi = 0; pi < placed.length; pi++) ov += overlapArea(r, placed[pi]);
        // 也避免盖住锚点附近的物体中心（小惩罚）
        var score = ov * 10 + Math.abs(r.x + bw / 2 - baseX) * 0.2 + Math.abs(r.y + bh / 2 - baseY) * 0.2;
        if (ov === 0) { best = r; break; }
        if (score < bestScore) { bestScore = score; best = r; }
      }
      placed.push(best);
      layout.push({ rect: best, lines: lines, lh: lh, anchor: { x: ax, y: ay }, color: a.color || '#4da3ff' });
    });
    ctx.restore();

    layout.forEach(function (it) {
      var r = it.rect, ax = it.anchor.x, ay = it.anchor.y;
      // 引线：从锚点指向气泡最近边缘点
      var ex = Math.max(r.x, Math.min(r.x + r.w, ax));
      var ey = Math.max(r.y, Math.min(r.y + r.h, ay));
      ctx.save();
      ctx.strokeStyle = it.color; ctx.lineWidth = 1.3; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.arc(ax, ay, 2.6, 0, Math.PI * 2); ctx.fillStyle = it.color; ctx.fill();
      // 气泡
      ctx.fillStyle = 'rgba(12,22,43,.95)'; rrect(ctx, r.x, r.y, r.w, r.h, 8); ctx.fill();
      ctx.strokeStyle = it.color; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = '#e6edf7'; ctx.font = '600 11.5px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      it.lines.forEach(function (ln, i) { ctx.fillText(ln, r.x + 9, r.y + 6 + i * it.lh); });
      ctx.restore();
    });

    requestAnimationFrame(overlayLoop);
  }

  /* ---------------- 步进/播放动画 ---------------- */
  async function animateSteps(n, speed) {
    var p = PL();
    p.pause(); // 由桥接管推进节奏，页面自动循环不再自行步进（保证确定性）
    n = Math.max(1, Math.round(n || 1));
    speed = Math.max(0.1, Math.min(4, +speed || 1));
    if (n === 1) { p.step(); return; }
    // 按墙钟时间推进（即使后台标签页定时器被降频，也能一次补齐应走的步数）
    var totalMs = Math.min(Math.max(n * (1000 / 60) / speed, 60), 12000);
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
    try {
      var ob = document.getElementById('onboard-modal');
      if (ob && ob.classList.contains('show')) ob.classList.remove('show');
    } catch (e) {}
  }
  // 让位：宽屏把主体右移（面板在左），窄屏把主体上移（面板在底部抽屉）
  function explainOffset() {
    try {
      if (explainEl.style.display === 'block' && !collapsed) {
        var r = explainEl.getBoundingClientRect();
        if (window.innerWidth <= 700) return { x: 0, y: -Math.round(r.height / 2) };
        return { x: Math.min(190, Math.round(r.right / 2 + 4)), y: 0 };
      }
    } catch (e) {}
    return { x: 0, y: 0 };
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
        clearOverlays(); resetExplain();
        var beforeExP = (p.getScene() && p.getScene().extra) || {};
        p.loadPreset(a.id);
        // MCP 环境开关跨预设持续生效（与 headless 一致）
        if (beforeExP.frictionless != null) p.setFrictionless(!!beforeExP.frictionless);
        if (beforeExP.airDrag && beforeExP.airDrag.on) p.setAirDrag(true, beforeExP.airDrag.k, beforeExP.airDrag.model, beforeExP.airDrag.perMass);
        p.setPaused(true);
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
        clearOverlays(); resetExplain();
        var beforeExT = (p.getScene() && p.getScene().extra) || {};
        p.loadTemplate(a.id, params);
        if (beforeExT.frictionless != null) p.setFrictionless(!!beforeExT.frictionless);
        if (beforeExT.airDrag && beforeExT.airDrag.on) p.setAirDrag(true, beforeExT.airDrag.k, beforeExT.airDrag.model, beforeExT.airDrag.perMass);
        p.setPaused(true);
        return { scene: p.getScene(), problem: t.problem(params), steps: t.steps(params) };
      }
      case 'get_scene': case 'export_scene': return p.getScene();
      case 'load_scene': {
        if (!a.scene || typeof a.scene !== 'object' || !Array.isArray(a.scene.bodies)) throw new Error('load_scene 需要 scene 对象（schema v2，含 bodies 数组）');
        if (!a.keepOverlays) { clearOverlays(); resetExplain(); }
        p.deserialize(a.scene);
        p.setPaused(true);
        return p.getScene();
      }
      case 'query_forces': {
        var b = findBodyStrict(a.bodyId);
        var ex = extraOf(); var ad = ex.airDrag || { on: false, k: 0.5, model: 'linear' };
        var eng = p.engine();
        return L.analyzeForces(eng, b, { g: eng.gravity.y * L.G0, accel: b.plugin && b.plugin._accel, dragOn: !!ad.on, dragK: ad.k * (ad.perMass === false ? 1 : b.mass), dragModel: ad.model });
      }
      case 'get_kinematics': return L.kinematics(findBodyStrict(a.bodyId));
      case 'apply_force': { var b2 = findBodyStrict(a.bodyId); p.applyForce(b2.id, a.fx || 0, a.fy || 0); return p.getScene(); }
      case 'set_velocity': { var b3 = findBodyStrict(a.bodyId); p.setVelocity(b3.id, a.vx || 0, a.vy || 0); return p.getScene(); }
      case 'step': await animateSteps(a.n || 60, a.speed); return p.getScene();
      case 'run': await animateSteps(Math.max(1, Math.round((a.ms || 1000) / (1000 / 60))), a.speed); return p.getScene();
      case 'set_air_drag': { var r = p.setAirDrag(!!a.on, a.k != null ? a.k : 0.5, a.model === 'quadratic' ? 'quadratic' : 'linear', a.perMass); return { airDrag: (r && r.airDrag) || p.getScene().extra.airDrag }; }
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
        var wait = null;
        if (a.wait) wait = await waitForUserContinue(a.waitTimeoutMs || 120000);
        var extra = {};
        if (a.wait && wait) {
          extra.action = wait.action;
          if (wait.question) extra.question = wait.question; // 学生举手提问：Agent 先回答再继续
        }
        return { delivered: true, title: a.title || 'AI 讲解', step: a.step != null ? a.step : null, total: a.total != null ? a.total : null, sticky: !!a.sticky, ...extra };
      }
      case 'highlight': {
        findBodyStrict(a.bodyId);
        if (a.on === false) highlights.delete(String(a.bodyId));
        else { highlights.set(String(a.bodyId), { color: a.color || '#ffb454', label: a.label || '' }); startOverlay(); }
        stopOverlayIfEmpty();
        return { delivered: true, bodyId: a.bodyId, on: a.on !== false, active: highlights.size };
      }
      case 'teach_step': {
        var al = window.AgentLab;
        if (!al) throw new Error('页面缺少 AgentLab 聊天组件，请刷新页面');
        var p2 = PL();
        try { p2.setPaused(true); } catch (e) {} // 讲解/提问期间冻结仿真，避免物块飞走
        annotations.length = 0; highlights.clear();
        if (Array.isArray(a.annotations)) { al.clearAnnotations(); a.annotations.forEach(function (x) { al.annotate({ bodyId: x.bodyId != null ? x.bodyId : undefined, x: x.x, y: x.y, text: x.text, color: x.color, offsetX: x.offsetX, offsetY: x.offsetY }); }); }
        if (Array.isArray(a.highlights)) { al.clearHighlights(); a.highlights.forEach(function (h) { al.highlight(h); }); }
        else if (a.clearHighlights) al.clearHighlights();
        if (a.focus) al.focus(a.focus);
        var msg = a.message != null ? a.message : ((a.title ? '**' + a.title + '**' : '') + (a.text ? (a.title ? '\n' : '') + a.text : ''));
        if (a.chat !== false && msg) { al.open(); al.say('teacher', msg, { open: true }); }
        if (a.explain && (a.text || a.title)) showExplain({ title: a.title || 'AI 讲解', text: a.text || msg, step: a.step, total: a.total, sticky: true });
        async function doAsk2() {
          if (!a.ask || !a.ask.question) return null;
          var r = await al.ask({ question: a.ask.question, options: a.ask.options, allowText: a.ask.allowText !== false, hintChip: !!a.ask.hintChip, timeoutMs: a.ask.timeoutMs || 180000 });
          return { action: r.action, text: r.text || '', index: r.index == null ? null : r.index };
        }
        async function doAction2() {
          var act = a.action; if (!act) return null;
          var info = {};
          if (act.force) { p2.applyForce(act.force.bodyId, Number(act.force.fx) || 0, Number(act.force.fy) || 0); info.force = act.force; }
          if (act.select) p2.select(act.select);
          if (act.run) {
            var n = act.run.n != null ? Math.max(1, Math.round(+act.run.n)) : Math.max(1, Math.round((+act.run.ms || 1000) / (1000 / 60)));
            var sp = Math.max(0.1, Math.min(4, +act.run.speed || 1));
            await animateSteps(n, sp);
            info.ran = { n: n, ms: Math.round(n * 1000 / 60), speed: sp };
            if (act.clearForce && act.force) p2.applyForce(act.force.bodyId, 0, 0);
          }
          return info;
        }
        var ans2 = null, actionInfo = null;
        if (a.askAt === 'before' && a.ask) { ans2 = await doAsk2(); actionInfo = await doAction2(); }
        else { actionInfo = await doAction2(); if (a.ask) ans2 = await doAsk2(); }
        var als = al.getState();
        return { delivered: true, mode: 'browser', step: a.step != null ? a.step : null, total: a.total != null ? a.total : null, chat: a.chat !== false && !!msg, answer: ans2, action: actionInfo, overlay: als.overlay };
      }
      case 'ask_user': {
        var al2 = window.AgentLab;
        if (!al2) throw new Error('页面缺少 AgentLab 聊天组件，请刷新页面');
        try { PL().setPaused(true); } catch (e) {}
        if (a.message) { al2.open(); al2.say('teacher', a.message, { open: true }); }
        var ans3 = await al2.ask({ question: a.question, options: a.options, allowText: a.allowText !== false, timeoutMs: a.timeoutMs || 180000 });
        return { delivered: true, mode: 'browser', action: ans3.action, text: ans3.text || '', index: ans3.index == null ? null : ans3.index };
      }
      case 'get_state': {
        var p3 = PL(), L3 = LC(), al3 = window.AgentLab;
        var dbg = p3._debug ? p3._debug() : {};
        var bs = p3.bodies().filter(function (b) { return b.label !== 'ground' && b.label !== 'view_wall' && !b.isSensor; }).map(function (b) {
          var k = L3.kinematics(b);
          return { id: b.id, label: b.label, x: +(b.position.x / L3.PX_PER_M).toFixed(2), y: +(-b.position.y / L3.PX_PER_M).toFixed(2), vx: +k.vx.toFixed(2), vy: +(-k.vy).toFixed(2), speed: +k.speed.toFixed(2), a: +k.aMag.toFixed(2), static: !!b.isStatic };
        });
        return { ok: true, mode: 'browser', paused: !dbg.running, bodies: bs, page: { visible: document.visibilityState === 'visible', focused: document.hasFocus(), title: document.title }, chat: al3 ? al3.getState() : { available: false }, overlays: { annotations: annotations.length, highlights: highlights.size, explainVisible: explainEl.style.display === 'block', waiting: !!pendingWait } };
      }
      case 'annotate': {
        if (a.clear) { annotations.length = 0; stopOverlayIfEmpty(); return { delivered: true, cleared: true, count: 0 }; }
        if (a.bodyId != null) findBodyStrict(a.bodyId);
        if (a.replace) annotations.length = 0;
        annotations.push({ bodyId: a.bodyId != null ? String(a.bodyId) : null, text: a.text || '', x: a.x, y: a.y, ox: a.offsetX, oy: a.offsetY, color: a.color || '#4da3ff' });
        startOverlay();
        return { delivered: true, count: annotations.length };
      }
      case 'focus': {
        var off = explainOffset();
        // 聊天面板（agent-lab）打开时，x 让位取聊天面板+左侧讲解栏的合成偏移；y 仍沿用讲解面板的窄屏让位
        if (window.AgentLab && window.AgentLab.isOpen && window.AgentLab.isOpen()) off = { x: window.AgentLab.cameraOffsetX(), y: off.y };
        if (a.bodyId != null) {
          if (!p.focus(resolveId(a.bodyId), { zoom: a.zoom, follow: !!a.follow, duration: a.duration, offsetX: off.x, offsetY: off.y })) throw new Error('未找到物体: ' + a.bodyId);
          return { delivered: true, bodyId: a.bodyId, zoom: a.zoom != null ? a.zoom : null, follow: !!a.follow };
        }
        if (a.x != null && a.y != null) { p.focusWorld(+a.x, +a.y, { zoom: a.zoom, duration: a.duration, offsetX: off.x, offsetY: off.y }); return { delivered: true, x: +a.x, y: +a.y }; }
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
      var started = Date.now();
      (function chk() {
        var baseOk = window.PhysicsLab && window.LabCore && window.PhysicsLab.engine && window.PhysicsLab.engine();
        var hasAgentScript = !!document.querySelector('script[src*="agent-lab.js"]');
        var agentOk = !hasAgentScript || (window.AgentLab && window.AgentLab._internal && window.AgentLab._internal.state.initialised);
        if (baseOk && agentOk) return resolve();
        if (Date.now() - started > 5000) return resolve();
        setTimeout(chk, 60);
      })();
    });
  }
  function pageMeta() {
    return '&vis=' + (document.visibilityState === 'visible' ? '1' : '0') + '&focus=' + (document.hasFocus() ? '1' : '0') + '&title=' + encodeURIComponent(document.title) + '&href=' + encodeURIComponent(location.href);
  }
  function waitUntilVisible() {
    return new Promise(function (resolve) {
      if (document.visibilityState === 'visible') return resolve();
      function onVis() { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', onVis); resolve(); } }
      document.addEventListener('visibilitychange', onVis);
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
    await waitReady();
    while (true) {
      /* 后台标签页不抢桥：等页面可见后再 hello；可见页面总是接管 */
      while (document.visibilityState !== 'visible') await waitUntilVisible();
      try {
        var hr = await fetch(base + '/hello?token=' + encodeURIComponent(token) + '&cid=' + encodeURIComponent(cid) + pageMeta(), { cache: 'no-store' });
        if (hr.status === 403) { await sleep(2500); continue; }
        var hj = null; try { hj = await hr.json(); } catch (e) {}
        if (!hr.ok) { setConnected(false); await sleep(1000); continue; }
        if (hj && hj.active === false) { setConnected(false); await waitUntilVisible(); continue; }
        setConnected(true);
      } catch (e) { setConnected(false); await sleep(1000); continue; }
      while (true) {
        try {
          var ctrl = new AbortController();
          var to = setTimeout(function () { ctrl.abort(); }, 14000);
          var r = await fetch(base + '/next?token=' + encodeURIComponent(token) + '&wait=8000&cid=' + encodeURIComponent(cid) + pageMeta(), { signal: ctrl.signal, cache: 'no-store' });
          clearTimeout(to);
          if (r.status === 409) { setConnected(false); break; }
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
          break;
        }
      }
      await sleep(300);
    }
  }
  pollLoop();
  window.__mcpBridge = {
    isConnected: function () { return connected; },
    clearOverlays: clearOverlays,
    state: function () {
      return {
        connected: connected, highlights: highlights.size, annotations: annotations.length,
        explainVisible: explainEl.style.display === 'block', waiting: !!pendingWait,
        explainIndex: explainIndex, explainCount: explainHistory.length, collapsed: collapsed
      };
    }
  };
})();
