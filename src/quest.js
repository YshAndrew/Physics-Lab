/* M48 游戏式新手任务（quest.js）
 * 与 D6 聚光灯引导共存：D6 教"按钮在哪"，本模块给"闯关任务"——真实操作自动判定完成。
 * 6 关：放物体 → 播放 → 选中看受力 → 加载教学场景 → AI 老师对话 → 保存/导出。
 * 进度/完成/退出均记忆本地；「关闭所有引导」开关与任务卡 × 都能退出；帮助页可重玩。
 * 样式运行时注入 → theme.js 的亮色孪生表自动覆盖，无需改 index.html 的 CSS。
 */
(function (root) {
  'use strict';
  var KEY_DONE = 'physics-lab-quest-done', KEY_OFF = 'physics-lab-quest-off', KEY_PROG = 'physics-lab-quest-progress';
  var QUESTS = [
    { id: 'place', ico: '🧱', name: '放一个物体', tip: '左下选「方块/圆球」，在画布上拖一下（或单击）' },
    { id: 'play', ico: '▶️', name: '让它动起来', tip: '点左下「播放」，或按空格' },
    { id: 'force', ico: '🎯', name: '选中物体看受力', tip: '用「选择」工具点一个会动的物体，右侧属性栏就是它的受力分析' },
    { id: 'preset', ico: '📚', name: '加载一个教学场景', tip: '左上「场景库」挑一个实验，一键加载' },
    { id: 'ai', ico: '🤖', name: '问一次 AI 老师', tip: '右上蓝色按钮打开 AI 物理老师，点「传送带互动课」或直接提问' },
    { id: 'save', ico: '💾', name: '保存或导出实验', tip: '左上「文件」里保存/导出 JSON，下次还能打开' },
  ];
  var st = { on: false, done: [false, false, false, false, false, false], off: false, graduated: false, base: 0, playMs: 0, aiBase: 0, hooks: false };
  var hud, card, listEl, progEl, confetti, confCtx, parts = [], confT = 0;

  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function PL() { return root.PhysicsLab; }
  function contentCount() {
    var P = PL(); if (!P) return 0;
    return P.bodies().filter(function (b) { return b.label !== 'ground' && b.label !== 'wall' && b.label !== 'view_wall'; }).length;
  }
  function guidesOff() { var sw = document.getElementById('sw-guides-off'); return !!sw && sw.getAttribute('aria-checked') === 'true'; }

  function injectStyle() {
    if (document.getElementById('quest-style')) return;
    var s = document.createElement('style'); s.id = 'quest-style';
    s.textContent = [
      '#quest-hud { position: fixed; right: 12px; top: 64px; z-index: 1400; display: none; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; cursor: pointer; font-size: 12px; font-weight: 600; background: hsl(45 80% 20% / .92); border: 1px solid hsl(45 90% 55% / .6); color: hsl(45 95% 75%); box-shadow: 0 4px 16px hsl(0 0% 0% / .35); }',
      '#quest-hud.pulse { animation: quest-pulse .6s ease; }',
      '@keyframes quest-pulse { 0% { transform: scale(1); } 40% { transform: scale(1.12); } 100% { transform: scale(1); } }',
      '#quest-card { position: fixed; right: 12px; top: 100px; z-index: 1400; display: none; width: min(300px, calc(100vw - 24px)); padding: 12px 14px; }',
      '#quest-card h4 { margin: 0 0 8px; font-size: 13px; display: flex; justify-content: space-between; align-items: center; }',
      '#quest-card .q-row { display: flex; gap: 8px; align-items: flex-start; padding: 6px 6px; border-radius: 8px; font-size: 12px; }',
      '#quest-card .q-row.cur { background: hsl(45 80% 50% / .14); border: 1px solid hsl(45 90% 55% / .45); }',
      '#quest-card .q-row.ok { opacity: .62; }',
      '#quest-card .q-ico { flex: none; width: 18px; text-align: center; }',
      '#quest-card .q-tip { color: hsl(215 15% 60%); font-size: 11px; margin-top: 2px; }',
      '#quest-card .q-bar { height: 6px; border-radius: 3px; background: hsl(215 25% 25%); overflow: hidden; margin: 8px 0 4px; }',
      '#quest-card .q-bar i { display: block; height: 100%; background: hsl(45 90% 55%); transition: width .4s ease; }',
      '@media (max-width: 1366px) { #quest-hud { top: 116px; } #quest-card { top: 152px; } }', // 窄屏顶栏更高，HUD/卡片让位
      '#quest-confetti { position: fixed; inset: 0; z-index: 1800; pointer-events: none; display: none; }',
      '#quest-badge { position: fixed; left: 50%; top: 38%; transform: translate(-50%,-50%); z-index: 1801; display: none; padding: 18px 26px; text-align: center; font-size: 15px; }',
      '#quest-badge .big { font-size: 34px; }',
    ].join('\n');
    document.head.appendChild(s);
  }
  function build() {
    injectStyle();
    hud = document.createElement('button'); hud.id = 'quest-hud'; hud.type = 'button';
    hud.setAttribute('aria-label', '新手任务进度'); document.body.appendChild(hud);
    card = document.createElement('div'); card.id = 'quest-card'; card.className = 'panel';
    card.innerHTML = '<h4><span>🗺️ 新手任务</span><span><button id="quest-replay" class="mini-btn" title="清空进度重玩">重玩</button> <button id="quest-exit" class="mini-btn" title="退出任务（可在帮助页重玩）">退出</button> <button id="quest-fold" class="mini-btn" title="收起">—</button></span></h4><div class="q-bar"><i id="q-bar-i" style="width:0%"></i></div><div id="quest-list"></div>';
    document.body.appendChild(card);
    listEl = card.querySelector('#quest-list'); progEl = card.querySelector('#q-bar-i');
    confetti = document.createElement('canvas'); confetti.id = 'quest-confetti'; document.body.appendChild(confetti);
    confCtx = confetti.getContext('2d');
    var badge = document.createElement('div'); badge.id = 'quest-badge'; badge.className = 'panel';
    badge.innerHTML = '<div class="big">🏅</div><b>新手毕业！</b><div style="font-size:12px;margin-top:6px;">六关全过：会放物体、会看受力、会用场景库和 AI 老师。<br>接下来自由探索，或去场景库刷经典实验。</div>';
    document.body.appendChild(badge);
    hud.addEventListener('click', function () { card.style.display = card.style.display === 'block' ? 'none' : 'block'; render(); });
    card.querySelector('#quest-fold').addEventListener('click', function () { card.style.display = 'none'; });
    card.querySelector('#quest-exit').addEventListener('click', function () { stop(true); });
    card.querySelector('#quest-replay').addEventListener('click', function () { reset(); start(true); });
  }
  function render() {
    if (!hud) return; // 未 build（用户曾退出且未重开）时 reset 也会调 render
    var n = st.done.filter(Boolean).length;
    hud.textContent = st.graduated ? '🏅 新手已毕业 · 回顾' : '🎯 任务 ' + n + '/6';
    progEl.style.width = (n / 6 * 100) + '%';
    var cur = st.done.indexOf(false);
    listEl.innerHTML = QUESTS.map(function (q, i) {
      var ok = st.done[i];
      return '<div class="q-row ' + (ok ? 'ok' : (i === cur ? 'cur' : '')) + '"><span class="q-ico">' + (ok ? '✅' : q.ico) + '</span><span><b>' + q.name + '</b>' + (ok ? '' : '<div class="q-tip">' + q.tip + '</div>') + '</span></div>';
    }).join('');
  }
  function mark(i) {
    if (st.done[i]) return;
    st.done[i] = true; ls(KEY_PROG, JSON.stringify(st.done));
    var P = PL(); if (P && P.toast) P.toast('✅ 任务完成：' + QUESTS[i].name, 'success');
    hud.classList.remove('pulse'); void hud.offsetWidth; hud.classList.add('pulse');
    render();
    if (st.done.every(Boolean)) graduate();
  }
  function graduate() {
    st.graduated = true; ls(KEY_DONE, '1'); render();
    var badge = document.getElementById('quest-badge');
    badge.style.display = 'block'; setTimeout(function () { badge.style.display = 'none'; }, 4200);
    confetti.width = innerWidth; confetti.height = innerHeight; confetti.style.display = 'block';
    parts = [];
    var cols = ['hsl(45,90%,55%)', 'hsl(205,80%,55%)', 'hsl(150,60%,45%)', 'hsl(0,75%,55%)', 'hsl(280,70%,60%)'];
    for (var i = 0; i < 140; i++) parts.push({ x: Math.random() * confetti.width, y: -20 - Math.random() * confetti.height * 0.4, vx: (Math.random() - .5) * 2.4, vy: 2 + Math.random() * 3.4, r: 3 + Math.random() * 4, a: Math.random() * 6.28, va: (Math.random() - .5) * .3, c: cols[i % cols.length] });
    confT = performance.now();
    requestAnimationFrame(confLoop);
  }
  function confLoop(t) {
    var dt = Math.min(0.05, (t - confT) / 1000); confT = t;
    confCtx.clearRect(0, 0, confetti.width, confetti.height);
    var alive = false;
    parts.forEach(function (p) {
      p.x += p.vx; p.y += p.vy; p.vy += 3.4 * dt; p.a += p.va;
      if (p.y < confetti.height + 20) alive = true;
      confCtx.save(); confCtx.translate(p.x, p.y); confCtx.rotate(p.a);
      confCtx.fillStyle = p.c; confCtx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6); confCtx.restore();
    });
    if (alive) requestAnimationFrame(confLoop);
    else { confetti.style.display = 'none'; parts = []; }
  }
  function hook() {
    if (st.hooks) return; st.hooks = true;
    var P = PL(); if (!P || !P.on) return;
    P.on('preset:load', function () { mark(3); });
    P.on('template:load', function () { mark(3); });
    P.on('select', function (e) { if (e && e.body && !e.body.isStatic) mark(2); });
    P.on('scene:export', function () { mark(5); });
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('#btn-save')) mark(5);
    }, true);
  }
  function tick() {
    if (!st.on) return;
    var hide = st.off || guidesOff();
    hud.style.display = hide ? 'none' : 'flex';
    if (hide) { card.style.display = 'none'; return; }
    hook();
    if (!st.done[0] && contentCount() > st.base) mark(0);
    var P = PL();
    if (!st.done[1] && P && P._debug().running) { st.playMs += 250; if (st.playMs >= 400) mark(1); } else if (!P || !P._debug().running) st.playMs = 0;
    if (!st.done[2] && P && P._debug().sel >= 1) mark(2);
    if (!st.done[4]) {
      var ap = document.getElementById('ai-panel');
      var aiHit = ap && ap.classList.contains('show') && ap.querySelectorAll('.ai-ans, .ai-step, .ai-msg').length > st.aiBase;
      // M49：「AI 老师」按钮现开 agent-lab 面板（#agent-panel .al-msg），两条入口都算完成对话
      var alHit = document.body.classList.contains('agent-open') && document.querySelectorAll('#agent-panel .al-msg').length > st.alBase;
      if (aiHit || alHit) mark(4);
    }
    render();
  }
  function start(force) {
    if (!PL()) { setTimeout(function () { start(force); }, 400); return; }
    if (st.off && !force) return;
    if (!hud) build();
    st.on = true; st.base = contentCount(); st.playMs = 0;
    var ap = document.getElementById('ai-panel');
    st.aiBase = ap ? ap.querySelectorAll('.ai-ans, .ai-step, .ai-msg').length : 0;
    st.alBase = document.querySelectorAll('#agent-panel .al-msg').length; // M49 导师面板消息基线
    hud.style.display = guidesOff() ? 'none' : 'flex';
    render();
    if (!st.timer) st.timer = setInterval(tick, 250);
  }
  function stop(byUser) {
    st.on = false; st.off = !!byUser; if (byUser) ls(KEY_OFF, '1');
    if (hud) hud.style.display = 'none';
    if (card) card.style.display = 'none';
  }
  function reset() {
    st.done = [false, false, false, false, false, false]; st.graduated = false; st.off = false;
    ls(KEY_PROG, JSON.stringify(st.done)); ls(KEY_OFF, ''); ls(KEY_DONE, '');
    render();
  }
  function init() {
    try {
      var prog = JSON.parse(ls(KEY_PROG) || 'null');
      if (Array.isArray(prog) && prog.length === 6) st.done = prog.map(Boolean);
    } catch (e) {}
    st.graduated = ls(KEY_DONE) === '1';
    st.off = ls(KEY_OFF) === '1';
    if (st.graduated) { st.done = [true, true, true, true, true, true]; }
    if (!st.off && !st.graduated) setTimeout(function () { start(false); }, 1200);
    else if (st.graduated) setTimeout(function () { start(false); }, 1200); // 毕业后保留🏅回顾入口
  }
  root.LabQuest = {
    start: start, stop: stop, reset: reset,
    state: function () { return { on: st.on, off: st.off, done: st.done.slice(), graduated: st.graduated }; },
    init: init,
  };
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof window !== 'undefined' ? window : this);