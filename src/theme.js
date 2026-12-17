/*!
 * theme.js — C 亮色主题（运行时画布配色层）
 *
 * 为什么用"运行时映射"而不是把 300 处 hsl 字面量逐个改掉：
 *   1) 画布配色散落在 render/drawBodies/drawXY/sweepDraw/renderMinimap/drawFBD… 上百处，
 *      逐个改既容易漏，也会和正在改 UI 的协作者大面积冲突；
 *   2) 这里只在**颜色真正写进上下文的那一刻**做一次转换，任何新增绘制代码自动生效，
 *      包括 ai-coach / mcp-bridge / agent-lab 各自新建的覆盖层画布。
 *
 * 转换规则：HSL 亮度取反（L → 100−L），色相/透明度保留。
 *   深色主题里 L=8% 的底 → 92% 的浅底；L=95% 的字 → 5% 的深字；
 *   L=60% 的箭头 → 40% 的深色箭头（白底上对比度足够）。
 * 少数关键色（画布底色/背景光晕）走人工调过的纸感米白，见 PAPER。
 *
 * 不改任何物理量、不改几何、不改布局；纯显示层。
 */
(function (root) {
  'use strict';

  var KEY = 'physics-lab-theme';
  var mode = 'light';                 // 默认亮色（用户要求）
  var installed = false;
  var listeners = [];

  /* 人工调过的关键色：米白纸底 + 极淡暖光晕，避免"死白"刺眼 */
  var PAPER = {
    'hsl(215,40%,8%)': 'hsl(40,30%,97%)',
    'hsla(215,60%,15%,0.4)': 'hsla(40,45%,88%,0.35)',
    'hsla(215,40%,8%,0)': 'hsla(40,30%,97%,0)',
    // 方格纸：浅色底上网格要比深色底更实一点，否则整张画布"发飘"
    'hsla(215,30%,40%,0.12)': 'hsla(215,25%,52%,0.18)',
    'hsla(215,40%,55%,0.2)': 'hsla(215,30%,42%,0.28)',
    // 静态体（平台/斜面/地面）：给一点冷灰蓝，读起来才像"实体"而不是一张白纸
    'hsla(215,25%,20%,0.9)': 'hsla(215,18%,86%,0.95)'
  };

  var HSL_RE = /^hsla?\(\s*([\d.]+)(?:deg)?\s*[, ]\s*([\d.]+)%\s*[, ]\s*([\d.]+)%\s*(?:[,/]\s*([\d.]+%?))?\s*\)$/i;


  /* 任意 CSS 颜色 → {h,s,l,a}；无法解析返回 null（渐变对象/关键字原样放行） */
  function toHsl(v) {
    var str = String(v).trim(), m;
    if ((m = HSL_RE.exec(str))) return { h: +m[1], s: +m[2], l: +m[3], a: m[4] == null ? null : m[4] };
    if ((m = /^#([0-9a-f]{3,8})$/i.exec(str))) {
      var x = m[1];
      if (x.length === 3 || x.length === 4) x = x.split('').map(function (c) { return c + c; }).join('');
      if (x.length !== 6 && x.length !== 8) return null;
      var r = parseInt(x.slice(0, 2), 16) / 255, g = parseInt(x.slice(2, 4), 16) / 255, b = parseInt(x.slice(4, 6), 16) / 255;
      var a2 = x.length === 8 ? (parseInt(x.slice(6, 8), 16) / 255).toFixed(3) : null;
      return rgbToHsl(r, g, b, a2);
    }
    if ((m = /^rgba?\(([^)]+)\)$/i.exec(str))) {
      var parts = m[1].split(/[,\s/]+/).filter(Boolean);
      if (parts.length < 3) return null;
      return rgbToHsl(parseFloat(parts[0]) / 255, parseFloat(parts[1]) / 255, parseFloat(parts[2]) / 255, parts[3] == null ? null : parts[3]);
    }
    return null;
  }
  function rgbToHsl(r, g, b, a) {
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
    var l = (mx + mn) / 2, h = 0, s = 0;
    if (d > 1e-6) {
      s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      if (mx === r) h = ((g - b) / d + (g < b ? 6 : 0));
      else if (mx === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h *= 60;
    }
    return { h: h, s: s * 100, l: l * 100, a: a };
  }
  /* 统一的"深色主题 → 亮色主题"映射：亮度取反；深色面走暖米纸；阴影保持暗但更淡 */
  function mapHsl(c, prop) {
    if (/shadow/i.test(prop || '')) {
      var al = c.a == null ? 0.18 : (String(c.a).slice(-1) === '%' ? parseFloat(c.a) / 100 : parseFloat(c.a));
      return 'hsl(215 25% 35% / ' + (Math.min(al, 0.5) * 0.45).toFixed(3) + ')';
    }
    if (c.l <= 25 && c.s <= 60) {
      var pl = 100 - c.l * 0.4, ps = Math.min(c.s, 26) * 0.9;
      return fmt(40, ps, pl, c.a);
    }
    var nl = 100 - c.l, ns = c.s;
    if (nl > 88) ns *= 0.55; else if (nl < 20) ns = Math.min(ns, 65);
    return fmt(c.h, ns, nl, c.a);
  }
  function fmt(h, s, l, a) {
    return a == null ? 'hsl(' + h.toFixed(1) + ' ' + s.toFixed(1) + '% ' + l.toFixed(1) + '%)'
                     : 'hsl(' + h.toFixed(1) + ' ' + s.toFixed(1) + '% ' + l.toFixed(1) + '% / ' + a + ')';
  }

  function mapColor(v) {
    if (mode !== 'light' || typeof v !== 'string') return v;
    var key = v.replace(/\s+/g, '');
    for (var k in PAPER) { if (k.replace(/\s+/g, '') === key) return PAPER[k]; }
    var c = toHsl(v);
    return c ? mapHsl(c) : v;   // 渐变/图案对象、颜色关键字原样放行
  }

  /* ---------------- CSS 转换：给"运行时注入的样式表"也上亮色 ----------------
   * agent-lab.js / mcp-bridge.js 会各自 append 一个 <style>，里面全是深色字面量。
   * 不改它们的源码：给每个注入样式生成一份"亮色孪生表"追加在其后（同选择器、后加载 → 覆盖），
   * 并用 html[data-theme="light"] 前缀限定，暗色模式下孪生表自动失效。 */
  var COLOR_PROP = /^(color|background|background-color|background-image|border|border-top|border-bottom|border-left|border-right|border-color|border-top-color|border-bottom-color|border-left-color|border-right-color|outline|outline-color|box-shadow|text-shadow|fill|stroke|accent-color|caret-color|scrollbar-color|text-decoration-color|column-rule)$/;
  var HAS_COLOR = /hsla?\(|rgba?\(|#[0-9a-f]{3,8}\b/i;

  var ANY_COLOR = /hsla?\([^)]*\)|rgba?\([^)]*\)|#[0-9a-f]{3,8}\b/gi;
  function mapCssColor(text, prop) {
    return String(text).replace(ANY_COLOR, function (whole) {
      var c = toHsl(whole);
      return c ? mapHsl(c, prop) : whole;
    });
  }

  function parseBlocks(text) {
    var out = [], i = 0;
    while (i < text.length) {
      var open = text.indexOf('{', i);
      if (open < 0) break;
      var head = text.slice(i, open).trim();
      var depth = 1, j = open + 1;
      while (j < text.length && depth > 0) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      var body = text.slice(open + 1, j - 1);
      if (/^@(media|supports|layer|container)/i.test(head)) out.push({ head: head, children: parseBlocks(body) });
      else if (head) out.push({ head: head, body: body });
      i = j;
    }
    return out;
  }

  function emitBlocks(blocks, indent) {
    indent = indent || '';
    var lines = [];
    blocks.forEach(function (b) {
      if (b.children) {
        var inner = emitBlocks(b.children, indent + '  ');
        if (inner.trim()) lines.push(indent + b.head + ' {\n' + inner + indent + '}');
        return;
      }
      var decls = b.body.split(';').map(function (d) { return d.trim(); }).filter(Boolean).filter(function (d) {
        var idx = d.indexOf(':'); if (idx < 0) return false;
        var prop = d.slice(0, idx).trim().toLowerCase(), val = d.slice(idx + 1);
        return HAS_COLOR.test(val) && (COLOR_PROP.test(prop) || prop.indexOf('--') === 0);
      });
      if (!decls.length) return;
      var mapped = decls.map(function (d) {
        var idx = d.indexOf(':'), prop = d.slice(0, idx).trim();
        return indent + '  ' + prop + ': ' + mapCssColor(d.slice(idx + 1).trim(), prop) + ';';
      });
      lines.push(indent + scopeSel(b.head) + ' {\n' + mapped.join('\n') + '\n' + indent + '}');
    });
    return lines.join('\n') + (lines.length ? '\n' : '');
  }

  function scopeSel(sel) {
    var s = sel.trim();
    if (/^(from|to|\d+%)$/.test(s)) return s;                 // keyframes 关键帧不加前缀
    if (s.indexOf(':root') === 0) return 'html[data-theme="light"]' + s.slice(5);
    if (s.indexOf('html') === 0) return 'html[data-theme="light"]' + s.slice(4);
    return 'html[data-theme="light"] ' + s;
  }

  function transformCss(text) {
    return emitBlocks(parseBlocks(String(text || '').replace(/\/\*[\s\S]*?\*\//g, '')));
  }

  var twins = new WeakMap();
  function twinStyle(el) {
    if (!el || el.dataset.themeTwin != null) return;
    var src = el.textContent || '';
    if (!src.trim()) return;
    var prev = twins.get(el);
    if (prev && prev.src === src) return;
    var out = transformCss(src);
    var node = prev && prev.node;
    if (!node) {
      node = document.createElement('style');
      node.dataset.themeTwin = '1';
      el.parentNode.insertBefore(node, el.nextSibling);
    }
    node.textContent = out;
    twins.set(el, { src: src, node: node });
  }
  function twinAll() {
    if (typeof document === 'undefined') return;
    Array.prototype.forEach.call(document.querySelectorAll('style'), twinStyle);
  }
  function watchStyles() {
    if (typeof MutationObserver === 'undefined' || !document.head) return;
    new MutationObserver(function (muts) {
      var need = false;
      muts.forEach(function (m) {
        if (m.type === 'childList') {
          Array.prototype.forEach.call(m.addedNodes, function (n) {
            if (n.nodeType === 1 && n.tagName === 'STYLE' && n.dataset.themeTwin == null) { twinStyle(n); }
          });
        } else need = true;
      });
      if (need) twinAll();
    }).observe(document.head, { childList: true, subtree: true, characterData: true });
  }

  /* 拦截所有 2D 上下文的颜色写入：一处挂钩，覆盖全部画布（含后续新建的） */
  function install() {
    if (installed || typeof HTMLCanvasElement === 'undefined') return;
    installed = true;
    var C2D = CanvasRenderingContext2D.prototype;
    ['fillStyle', 'strokeStyle', 'shadowColor'].forEach(function (prop) {
      var d = Object.getOwnPropertyDescriptor(C2D, prop);
      if (!d || !d.set) return;
      Object.defineProperty(C2D, prop, {
        configurable: true,
        enumerable: d.enumerable,
        get: function () { return d.get.call(this); },
        set: function (v) { d.set.call(this, mapColor(v)); }
      });
    });
    // 渐变色标同样要映射（背景光晕、图线渐变填充）
    if (typeof CanvasGradient !== 'undefined') {
      var add = CanvasGradient.prototype.addColorStop;
      CanvasGradient.prototype.addColorStop = function (off, color) { return add.call(this, off, mapColor(color)); };
    }
  }

  function applyDom() {
    if (typeof document === 'undefined') return;
    document.documentElement.dataset.theme = mode;
    document.documentElement.style.colorScheme = mode === 'light' ? 'light' : 'dark';
    var mc = document.querySelector('meta[name="theme-color"]');
    if (mc) mc.setAttribute('content', mode === 'light' ? '#f7f3ec' : '#0a1220');
  }
  /* M49 首帧前定模式：孪生表选择器带 html[data-theme="light"] 前缀，
     若等 DOMContentLoaded 才落 data-theme，首帧必闪暗色（用户实测的"先旧配色后变白"） */
  function pickMode() {
    var saved = null, q = null;
    try { saved = localStorage.getItem(KEY); } catch (e) { /* ignore */ }
    try { q = new URLSearchParams(location.search).get('theme'); } catch (e) { /* ignore */ }
    return (q === 'dark' || q === 'light') ? q : (saved === 'dark' ? 'dark' : 'light');
  }

  function set(next, opts) {
    mode = next === 'dark' ? 'dark' : 'light';
    install();
    applyDom();
    twinAll();
    try { if (!(opts && opts.noStore)) localStorage.setItem(KEY, mode); } catch (e) { /* 隐私模式忽略 */ }
    listeners.forEach(function (fn) { try { fn(mode); } catch (e) { /* 单个回调失败不影响其余 */ } });
    // 画布里缓存的渐变对象是"按旧主题生成的"，必须让宿主重建：
    // 宿主的 resize() 会清 bgGrad，这里借它失效，避免改 index.html 的渲染代码。
    try { root.dispatchEvent(new Event('resize')); } catch (e) { /* 非浏览器环境忽略 */ }
    return mode;
  }

  function init() {
    // 优先级：URL 参数（分享/演示可强制）> 本地保存 > 默认亮色
    var q = null;
    try { q = new URLSearchParams(location.search).get('theme'); } catch (e) { /* ignore */ }
    set(pickMode(), { noStore: q === 'dark' || q === 'light' });
  }

  var api = {
    get mode() { return mode; },
    set: set,
    toggle: function () { return set(mode === 'light' ? 'dark' : 'light'); },
    map: mapColor,
    transformCss: transformCss,
    mapCss: mapCssColor,
    onchange: function (fn) { if (typeof fn === 'function') listeners.push(fn); },
    install: install,
    init: init
  };

  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.LabTheme = api;

  // 尽早安装：必须赶在第一帧渲染之前，否则首帧仍是深色
  if (typeof document !== 'undefined') {
    mode = pickMode(); // M49 解析期即落 data-theme，首帧就是目标主题
    install();
    applyDom();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { init(); watchStyles(); });
    else { init(); watchStyles(); }
  }
})(typeof self !== 'undefined' ? self : this);
