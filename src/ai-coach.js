/*!
 * ai-coach.js — M45 AI 讲题引擎（指令协议 / 分步脚本 / 讲解覆盖层）
 * 零依赖，浏览器与 Node 共用：Node 只用到解析与脚本（不创建 DOM）。
 *   指令协议：AI 在回答里独占一行写 @@xxx，页面解析后立即执行且不显示给用户。
 *   覆盖层：高亮脉动环 + 引线气泡，独立 canvas，不碰物理与主画布。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AICoach = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------------- 指令协议 ---------------- */
  var PROMPT = [
    '# 画布指令（讲题时用：每条独占一行，系统执行后不会显示给学生）',
    '@@step 本步小标题        开一个新步骤',
    '@@focus 物体标签         镜头聚焦该物体（@@reset 复位视野）',
    '@@highlight 物体标签     给该物体加脉动高亮（@@clear 取消全部高亮）',
    '@@note 物体标签|一句话    在物体旁挂气泡（@@clearnote 清空气泡）',
    '@@pause / @@play         暂停或继续播放',
    '@@advance 600            让仿真前进 600 毫秒（0~3000）',
    '规则：物体标签必须来自 context.bodies 里的 label 原文；每步最多一条同类指令；',
    '      所有数值只能取自 context.answerKey 或 context 里的实测数据，不要自行重算或编造。'
  ].join('\n');

  var RE_DIRECTIVE = /^@@\s*([a-zA-Z]+)\s*([\s\S]*)$/;

  function num(v, lo, hi, dflt) {
    var n = parseFloat(v);
    if (!isFinite(n)) n = dflt;
    return Math.max(lo, Math.min(hi, n));
  }

  function splitOnce(s) {
    var i = String(s).indexOf('|');
    if (i < 0) return [String(s).trim(), ''];
    return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
  }

  /* 单行指令 → {type, ...}；未知返回 null */
  function parseCommand(word, rest) {
    var w = String(word || '').toLowerCase(), s = String(rest || '').trim();
    switch (w) {
      case 'step': return { type: 'step', title: s };
      case 'focus':
        if (!s || s === '-' || /^(reset|复位)$/i.test(s)) return { type: 'reset' };
        return { type: 'focus', label: s };
      case 'reset': return { type: 'reset' };
      case 'highlight':
        if (!s || s === '-' || /^(off|clear|none)$/i.test(s)) return { type: 'clearHighlight' };
        return { type: 'highlight', label: s };
      case 'clear': return { type: 'clear' };
      case 'note': {
        var p = splitOnce(s);
        if (!p[0]) return null;
        return { type: 'note', label: p[0], text: p[1] };
      }
      case 'clearnote': case 'note_clear': return { type: 'clearNote' };
      case 'pause': case 'paused': return { type: 'pause' };
      case 'play': case 'resume': return { type: 'play' };
      case 'advance': case 'wait': return { type: 'advance', ms: Math.round(num(s, 0, 3000, 600)) };
      default: return null;
    }
  }

  /**
   * 解析一段带指令的讲解文本。
   * @returns {{steps:Array<{title:string,text:string,actions:Array}>, plain:string, hasSteps:boolean, unknown:number}}
   */
  function parse(text) {
    var lines = String(text == null ? '' : text).replace(/\r/g, '').split('\n');
    var steps = [], cur = null, unknown = 0, plainLines = [];
    function ensure() {
      if (!cur) { cur = { title: '', text: '', actions: [] }; steps.push(cur); }
      return cur;
    }
    for (var i = 0; i < lines.length; i++) {
      var raw = lines[i].replace(/\s+$/, '');
      var m = RE_DIRECTIVE.exec(raw.replace(/^\s+/, ''));
      if (m) {
        var cmd = parseCommand(m[1], m[2]);
        if (!cmd) { unknown++; continue; }
        if (cmd.type === 'step') {
          if (cur && !cur.text && !cur.title && !cur.actions.length) cur.title = cmd.title;
          else { cur = { title: cmd.title || '', text: '', actions: [] }; steps.push(cur); }
          continue;
        }
        ensure().actions.push(cmd);
        // 指令行不进入 plain（学生看不到），但保留一个空行避免文字被粘连
        plainLines.push('');
        continue;
      }
      if (!raw.trim()) {
        if (cur && cur.text && !/\n\n$/.test(cur.text)) cur.text += '\n';
        plainLines.push('');
        continue;
      }
      var body = ensure();
      body.text += (body.text && !/\n$/.test(body.text) ? '\n' : '') + raw.trim();
      plainLines.push(raw.trim());
    }
    // 收尾：去掉纯空步骤（模型偶尔多写 @@step）
    steps = steps.filter(function (s) { return s.text || s.actions.length; });
    if (!steps.length) steps = [{ title: '', text: '', actions: [] }];
    var plain = plainLines.join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
    var hasSteps = steps.length > 1 || steps.some(function (s) { return s.actions.length > 0; });
    return { steps: steps, plain: plain, hasSteps: hasSteps, unknown: unknown };
  }

  /* 只留学生能看的文字（流式渲染时用，避免指令漏出来） */
  function strip(text) {
    return parse(text).plain;
  }

  /**
   * 执行一组指令。host 里没有对应方法或物体找不到时跳过（ok:false），绝不抛错。
   * @returns {Array<{type:string, ok:boolean, note?:string}>}
   */
  function apply(actions, host) {
    host = host || {};
    var out = [];
    for (var i = 0; i < (actions || []).length; i++) {
      var a = actions[i];
      if (!a || !a.type) continue;
      var ok = false, note = '';
      try {
        switch (a.type) {
          case 'focus': ok = call(host, 'focusLabel', [a.label]); if (!ok) note = '未找到 ' + a.label; break;
          case 'reset': ok = call(host, 'resetView', []); break;
          case 'highlight': ok = call(host, 'highlight', [a.label]); if (!ok) note = '未找到 ' + a.label; break;
          case 'clearHighlight': ok = call(host, 'clearHighlights', []); break;
          case 'note': ok = call(host, 'note', [a.label, a.text]); if (!ok) note = '未找到 ' + a.label; break;
          case 'clearNote': ok = call(host, 'clearNotes', []); break;
          case 'clear': ok = call(host, 'clearAll', []); break;
          case 'pause': ok = call(host, 'pause', []); break;
          case 'play': ok = call(host, 'play', []); break;
          case 'advance': ok = call(host, 'advance', [a.ms]); break;
          default: ok = false; note = '未知指令';
        }
      } catch (e) { ok = false; note = e && e.message ? e.message : '执行失败'; }
      out.push({ type: a.type, ok: ok, note: note });
    }
    return out;
  }
  function call(host, name, args) {
    if (typeof host[name] !== 'function') return false;
    return host[name].apply(host, args) !== false;
  }

  /* ---------------- 无 Key 时的脚本化讲解（同样是 @@ 指令，走同一渲染管线） ---------------- */
  function S(title, body, cmds) { return { title: title, text: body, cmds: cmds || [] }; }
  var SCRIPTS = {
    ramp: function () {
      return [
        S('先看清场景', '30° 斜面上一块滑块。先把一切暂停，只做受力分析——这是这类题唯一的起点。', ['@@pause', '@@focus 滑块', '@@reset']),
        S('重力 G', '只有重力是「天生」的：G=mg，方向竖直向下，与斜面无关。', ['@@highlight 滑块', '@@note 滑块|G=mg，竖直向下']),
        S('支持力 N', '斜面对滑块的支持力垂直斜面指向外侧。沿垂直斜面方向没有加速度，所以 N=mg·cosθ。', ['@@note 滑块|N=mg·cosθ（垂直斜面）']),
        S('摩擦力 f', '沿斜面方向：下滑分量 mg·sinθ 与静摩擦 f 对抗。f 不会超过 f_max=μN。', ['@@note 滑块|f 沿斜面，f≤μN']),
        S('判断是否滑动', '比较 mg·sinθ 与 μN：前者大就滑动，a=g(sinθ−μcosθ)；否则静止，a=0。打开「关系图线」扫 θ，能看到这条临界线。', ['@@play', '@@advance 800', '@@clear'])
      ];
    },
    freefall: function () {
      return [
        S('同时释放两球', '1kg 与 5kg，同一高度同时释放。先猜：谁先落地？', ['@@pause', '@@focus 轻球 1kg']),
        S('加速度相同', '忽略空气阻力时只有重力：a=G/m=g，与质量无关——这是自由落体的核心结论。', ['@@highlight 轻球 1kg', '@@highlight 重球 5kg', '@@note 轻球 1kg|a=g']),
        S('看运动量', '播放后两球的 v、a 曲线重合；若不同时落地，说明有阻力或初速不同。', ['@@play', '@@advance 900']),
        S('反例实验', '打开「空气阻力」，重球反而先落地——因为阻力与质量之比不同。这就是为什么真实世界会骗人。', ['@@clear'])
      ];
    },
    pendulum: function () {
      return [
        S('摆起来看', '摆球被绳约束在圆弧上运动。先播放，观察它往复的周期。', ['@@pause', '@@focus 摆球', '@@reset']),
        S('最低点受力', '最低点速度最大，向心加速度向上：T−mg=mv²/L，所以 T=mg+mv²/L>mg。', ['@@highlight 摆球', '@@note 摆球|T=mg+mv²/L']),
        S('周期与什么有关', '小角近似 T≈2π√(L/g)：只和摆长、g 有关，与质量、摆角无关。改摆长再看周期。', ['@@note 摆球|T≈2π√(L/g)']),
        S('自己验证', '用「关系图线」扫摆长 L，看 T 是否按 √L 变——这就是函数关系在实验里的样子。', ['@@play', '@@advance 1200', '@@clear'])
      ];
    },
    pulley: function () {
      return [
        S('定滑轮只改方向', '2kg 与 1kg 挂在同一根理想绳两端，两侧张力相等，滑轮只改变力的方向。', ['@@pause', '@@focus m=2kg']),
        S('整体法求 a', '把两物当整体：合外力 (m₁−m₂)g，总质量 m₁+m₂，故 a=(m₁−m₂)g/(m₁+m₂)。', ['@@highlight m=2kg', '@@highlight m=1kg']),
        S('隔离法求 T', '对轻的一侧：T−m₂g=m₂a，得 T=2m₁m₂g/(m₁+m₂)。两法互相校验。', ['@@note m=1kg|T=2m₁m₂g/(m₁+m₂)']),
        S('播放对照', '播放后读两侧速度：大小相等、方向相反，加速度同为 3.27 m/s²。', ['@@play', '@@advance 700', '@@clear'])
      ];
    },
    'ramp-pulley': function () {
      return [
        S('连接体怎么起手', '斜面上的块与悬挂块用绳跨过定滑轮相连：先判断谁拉谁。', ['@@pause', '@@reset']),
        S('沿绳方向整体法', '沿绳方向合外力 = m₂g − m₁g·sinθ（光滑斜面），总质量 m₁+m₂，a 即可求出。', ['@@highlight m₁=1kg']),
        S('张力隔离求', '对悬挂块：m₂g−T=m₂a。别对整体求 T，整体内部力会抵消。', ['@@note m₂=2kg|m₂g−T=m₂a']),
        S('跑一遍验证', '播放后看两物加速度是否同值、绳是否始终绷直。', ['@@play', '@@advance 800', '@@clear'])
      ];
    },
    curve: function () {
      return [
        S('能量怎么换', '小球在圆弧槽里往复：最高点动能最小、势能最大；最低点反过来。', ['@@pause', '@@focus 曲面球']),
        S('最低点速度', '光滑时机械能守恒：mgh=½mv²，v=√(2gh)，h 是下降高度。', ['@@highlight 曲面球']),
        S('支持力更大', '最低点 N−mg=mv²/r，所以 N=mg+mv²/r>mg——不是"重力加支持力"，是合力提供向心。', ['@@note 曲面球|N=mg+mv²/r']),
        S('有摩擦会怎样', '把 μ 调大再播放：每次回摆高度都会变低，机械能转成内能。', ['@@play', '@@advance 1000', '@@clear'])
      ];
    },
    'tpl-ramp': function () {
      return [
        S('读题：已知什么', '题目给了 m、θ、μ。要求 N、f，并判断是否下滑。先暂停，只看图。', ['@@pause', '@@focus 滑块']),
        S('建坐标：沿斜面/垂直斜面', '沿斜面方向分解重力，比在水平竖直里分解省事得多。', ['@@highlight 滑块']),
        S('两个方程', '垂直斜面：N=mg·cosθ；沿斜面：比较 mg·sinθ 与 μN。', ['@@note 滑块|N=mg·cosθ']),
        S('结论与临界', 'mg·sinθ>μN 才下滑，此时 a=g(sinθ−μcosθ)。滑块的临界角满足 tanθ=μ。', ['@@play', '@@advance 700', '@@clear']),
        S('换个参数再算', '回到题目模板把 μ 调大，讲解里的数会跟着变——自己先算再对照。', [])
      ];
    },
    'tpl-projectile': function () {
      return [
        S('平抛拆两轴', '水平匀速、竖直自由落体，两轴用同一个 t 联系。', ['@@pause', '@@focus 抛体']),
        S('先求时间', '竖直方向 h=½gt² → t=√(2h/g)，与 v₀ 无关。', ['@@highlight 抛体']),
        S('再求射程', '水平方向 x=v₀t。想打更远，加 v₀ 比加高度更有效（x∝v₀，x∝√h）。', ['@@note 抛体|x=v₀·√(2h/g)']),
        S('落地速度', 'v=√(v₀²+2gh)，方向由 tanα=gt/v₀ 决定。', ['@@play', '@@advance 800', '@@clear'])
      ];
    },
    default: function () {
      return [
        S('先看画面', '把场景暂停，先认清有哪些物体、哪些是固定的、哪些在动。', ['@@pause', '@@reset']),
        S('再找受力', '选一个物体，看属性面板里的自由体图：箭头方向就是合力来源。', []),
        S('最后连到运动', '合力决定加速度（ΣF=ma），加速度决定速度怎么变——三步串起来就是一整套解法。', ['@@play', '@@advance 600', '@@clear'])
      ];
    }
  };
  var ALIAS = {
    demo: 'default', spring: 'default', collision: 'default', newton2: 'default',
    coaster: 'curve', 'tpl-pendulum': 'pendulum', 'tpl-curve': 'curve', projectile: 'freefall'
  };

  /** 取某个场景的无 Key 讲解脚本（返回可直接拼接成文本的 @@ 指令行） */
  function script(id) {
    var key = SCRIPTS[id] ? id : (ALIAS[id] || 'default');
    var steps = (SCRIPTS[key] || SCRIPTS.default)();
    return { id: key, steps: steps, text: scriptText(steps) };
  }
  function scriptText(steps) {
    var out = [];
    for (var i = 0; i < steps.length; i++) {
      out.push('@@step ' + steps[i].title);
      for (var j = 0; j < (steps[i].cmds || []).length; j++) out.push(steps[i].cmds[j]);
      if (steps[i].text) out.push(steps[i].text);
      out.push('');
    }
    return out.join('\n').trim();
  }

  /* ---------------- 覆盖层（高亮脉动环 + 引线气泡） ---------------- */
  function createOverlay(opts) {
    opts = opts || {};
    var doc = opts.document || (typeof document !== 'undefined' ? document : null);
    if (!doc) throw new Error('createOverlay 需要 DOM');
    var resolve = opts.resolveLabel;
    var w2s = opts.worldToScreen;
    var PAD = 8;
    var canvas = doc.createElement('canvas');
    canvas.id = 'ai-coach-overlay';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:41;pointer-events:none;display:none';
    doc.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var highlights = [];   // {label, color}
    var notes = [];        // {label, text, color}
    var running = false, frames = 0, raf = 0, lastW = 0, lastH = 0;

    // 只在视口尺寸变化时重设画布（每帧重建会闪且费 CPU）
    function size() {
      var dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      var w = (typeof window !== 'undefined' ? window.innerWidth : 0) || 0;
      var h = (typeof window !== 'undefined' ? window.innerHeight : 0) || 0;
      if (w === lastW && h === lastH) return { w: w, h: h };
      lastW = w; lastH = h;
      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      return { w: w, h: h };
    }
    function bodyScreen(label) {
      var b = resolve ? resolve(label) : null;
      if (!b || !w2s) return null;
      var p = w2s(b.position.x, b.position.y);
      var r = radiusPx(b, p);
      return { x: p.x, y: p.y, r: r };
    }
    function radiusPx(b, p) {
      var rr = b.circleRadius || 0;
      if (!rr && b.bounds) rr = Math.max(b.bounds.max.x - b.bounds.min.x, b.bounds.max.y - b.bounds.min.y) / 2;
      var q = w2s(b.position.x + rr, b.position.y);
      var r = Math.abs(q.x - p.x);
      return Math.max(10, Math.min(r || 16, 200));
    }
    // 逐字折行（中文没有空格可断，按字符宽度累计；避免正则 lookbehind 在旧 Safari 上报错）
    function wrap(text, maxW) {
      var chars = Array.from(String(text)), lines = [], line = '';
      for (var i = 0; i < chars.length; i++) {
        var t = line + chars[i];
        if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = chars[i]; }
        else line = t;
      }
      if (line) lines.push(line);
      if (lines.length > 5) { lines = lines.slice(0, 5); lines[4] = lines[4].replace(/.{1}$/, '…'); }
      return lines;
    }
    function draw(t) {
      if (!running) return;
      frames++;
      var s = size();
      ctx.clearRect(0, 0, s.w, s.h);
      // 安全区：讲解面板/属性面板占掉的区域不摆气泡
      var sr = null;
      try { sr = opts.safeRect ? opts.safeRect(s) : null; } catch (e) { sr = null; }
      if (!sr) sr = { x0: PAD, y0: PAD + 44, x1: s.w - PAD, y1: s.h - PAD - 56 };
      sr.x0 = Math.max(PAD, sr.x0); sr.x1 = Math.min(s.w - PAD, sr.x1);
      sr.y0 = Math.max(PAD + 44, sr.y0); sr.y1 = Math.min(s.h - PAD - 56, sr.y1);
      if (sr.x1 - sr.x0 < 120) sr.x0 = Math.min(sr.x0, s.w - PAD - 120);
      if (sr.y1 - sr.y0 < 80) sr.y0 = Math.min(sr.y0, s.h - PAD - 80);
      var placed = [];
      // 高亮环
      for (var i = 0; i < highlights.length; i++) {
        var hs = bodyScreen(highlights[i].label);
        if (!hs) continue;
        var pulse = 0.5 + 0.5 * Math.sin(t / 260 + i);
        ctx.save();
        ctx.strokeStyle = highlights[i].color;
        ctx.globalAlpha = 0.85;
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.arc(hs.x, hs.y, hs.r + 8 + pulse * 5, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 0.32;
        ctx.lineWidth = 6;
        ctx.beginPath(); ctx.arc(hs.x, hs.y, hs.r + 13 + pulse * 6, 0, Math.PI * 2); ctx.stroke();
        ctx.restore();
      }
      // 气泡 + 引线
      for (var j = 0; j < notes.length; j++) {
        var ns = bodyScreen(notes[j].label);
        if (!ns) continue;
        ctx.font = '12px -apple-system,BlinkMacSystemFont,"PingFang SC",sans-serif';
        var maxW = Math.min(190, s.w - 2 * PAD - 16);
        var lines = wrap(notes[j].text || '', maxW);
        var wMax = 0;
        for (var k = 0; k < lines.length; k++) wMax = Math.max(wMax, ctx.measureText(lines[k]).width);
        var bw = Math.min(maxW, wMax) + 16, bh = lines.length * 17 + 12;
        var bx = ns.x + ns.r + 18, by = ns.y - bh / 2;
        if (bx + bw > sr.x1) { bx = ns.x - ns.r - 18 - bw; }
        bx = Math.max(sr.x0, Math.min(bx, sr.x1 - bw));
        by = Math.max(sr.y0, Math.min(by, sr.y1 - bh));
        // 与已放置气泡错开
        for (var g = 0; g < 40 && placed.some(function (r) { return !(bx > r.x + r.w || bx + bw < r.x || by > r.y + r.h || by + bh < r.y); }); g++) {
          by += bh + 6;
          if (by + bh > sr.y1) { by = sr.y0; bx = Math.max(sr.x0, bx - 20); }
        }
        placed.push({ x: bx, y: by, w: bw, h: bh });
        // 引线
        var ax = bx > ns.x ? bx : bx + bw, ay = by + bh / 2;
        ctx.save();
        ctx.strokeStyle = notes[j].color; ctx.globalAlpha = 0.75; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ns.x + (bx > ns.x ? ns.r + 6 : -ns.r - 6), ns.y); ctx.stroke();
        ctx.globalAlpha = 1;
        rrect(ctx, bx, by, bw, bh, 7);
        ctx.fillStyle = 'rgba(10,18,34,.94)'; ctx.fill();
        ctx.strokeStyle = notes[j].color; ctx.stroke();
        ctx.fillStyle = '#e8f0fb';
        for (var q = 0; q < lines.length; q++) ctx.fillText(lines[q], bx + 8, by + 17 + q * 17);
        ctx.restore();
      }
      raf = requestAnimationFrame(draw);
    }
    function rrect(c, x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      c.beginPath();
      c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r);
      c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r);
      c.arcTo(x, y, x + w, y, r); c.closePath();
    }
    function sync() {
      var any = highlights.length || notes.length;
      canvas.style.display = any ? 'block' : 'none';
      if (any && !running) { running = true; raf = requestAnimationFrame(draw); }
      if (!any && running) { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; try { ctx.clearRect(0, 0, canvas.width, canvas.height); } catch (e) {} }
    }
    return {
      highlight: function (label, color) {
        if (!label) return false;
        highlights = highlights.filter(function (h) { return h.label !== label; });
        highlights.push({ label: String(label), color: color || '#ffb454' });
        sync(); return !!bodyScreen(label);
      },
      clearHighlights: function () { highlights = []; sync(); return true; },
      note: function (label, text, color) {
        if (!label || !text) return false;
        notes = notes.filter(function (n) { return !(n.label === label && n.text === text); });
        notes.push({ label: String(label), text: String(text), color: color || '#4da3ff' });
        if (notes.length > 4) notes = notes.slice(-4);
        sync(); return !!bodyScreen(label);
      },
      clearNotes: function () { notes = []; sync(); return true; },
      clear: function () { highlights = []; notes = []; sync(); return true; },
      _debug: function () {
        return {
          highlights: highlights.map(function (h) { var s = bodyScreen(h.label); return { label: h.label, x: s ? Math.round(s.x) : null, y: s ? Math.round(s.y) : null }; }),
          notes: notes.map(function (n) { return n.label + ':' + n.text; }),
          running: running, frames: frames
        };
      }
    };
  }

  return {
    PROMPT: PROMPT,
    parse: parse,
    strip: strip,
    apply: apply,
    script: script,
    createOverlay: createOverlay
  };
});
