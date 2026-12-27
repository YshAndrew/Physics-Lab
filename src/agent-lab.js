(function () {
"use strict";
if (typeof window === "undefined" || window.AgentLab) return;
var STEP = 1000 / 60;
var AI_STORE = "physics-lab-ai";
var VOICE_STORE = "physics-lab-voice";
var AL = {
  open: false, pendingAsk: null, epoch: 0, thinking: false, animating: false,
  lessonRunning: false, apiRunning: false, currentLesson: null, lastSummary: null,
  apiMessages: [], apiSummary: "", apiAbort: null, vector: null, quick: [],
  initialised: false
};
var VO = { on: false, rate: 1.05, voiceURI: "", speakingCount: 0, ttsAvailable: false, srAvailable: false };
var recognition = null, asrListening = false, asrPrevInput = "", asrFinalText = "", asrError = "";
var overlay = null, overlayCtx = null, panelEl = null, threadEl = null, inputEl = null;
var quickEl = null, statusEl = null, sendBtn = null, settingsEl = null;
var anns = [], hls = {}, hud = null, trail = [], geoCache = null;
function PL() { return window.PhysicsLab; }
function LC() { return window.LabCore; }
function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
function frameWait() {
  return new Promise(function (resolve) {
    var done = false;
    function fin() { if (done) return; done = true; resolve(); }
    var t = setTimeout(fin, 34);
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(function () { clearTimeout(t); fin(); });
  });
}
function cfg() {
  try { return Object.assign({ base: "https://api.deepseek.com", model: "deepseek-chat", key: "" }, JSON.parse(localStorage.getItem(AI_STORE) || "{}")); }
  catch (e) { return { base: "https://api.deepseek.com", model: "deepseek-chat", key: "" }; }
}
function saveCfg() {
  try { localStorage.setItem(AI_STORE, JSON.stringify({ base: (document.getElementById("agent-base") || {}).value || "", model: (document.getElementById("agent-model") || {}).value || "", key: (document.getElementById("agent-key") || {}).value || "" })); } catch (e) {}
}
function getGeo() {
  if (geoCache) return geoCache;
  var PX = LC().PX_PER_M, th = Math.PI / 6, c = Math.cos(th), s = Math.sin(th);
  var tt = { x: c, y: -s }, nn = { x: -s, y: -c };
  var A = { x: -190, y: 70 };
  var Lpx = 3.84 * PX;
  var B = { x: A.x + Lpx * tt.x, y: A.y + Lpx * tt.y };
  var mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  var halfT = 8, bw = 42, bh = 24, ext = 36, off = halfT + bh / 2;
  var startTheory = { x: A.x + nn.x * off, y: A.y + nn.y * off };
  var shift = 0.0333333333 * PX;
  var startSim = { x: startTheory.x - shift * tt.x, y: startTheory.y - shift * tt.y };
  var P1surf = { x: A.x + 3.2 * PX * tt.x + nn.x * halfT, y: A.y + 3.2 * PX * tt.y + nn.y * halfT };
  var P1block = { x: A.x + 3.2 * PX * tt.x + nn.x * off, y: A.y + 3.2 * PX * tt.y + nn.y * off };
  var Bsurf = { x: B.x + nn.x * halfT, y: B.y + nn.y * halfT };
  var Bblock = { x: B.x + nn.x * off, y: B.y + nn.y * off };
  geoCache = { PX: PX, th: th, tt: tt, nn: nn, A: A, B: B, mid: mid, Lpx: Lpx, halfT: halfT, bw: bw, bh: bh, ext: ext, off: off, beltLen: Lpx + 2 * ext, startTheory: startTheory, startSim: startSim, P1surf: P1surf, P1block: P1block, Bsurf: Bsurf, Bblock: Bblock };
  return geoCache;
}
function makeConveyorScene(stage) {
  var G = getGeo();
  var forceStage = stage === "force";
  var pos = forceStage ? G.startTheory : G.startSim;
  var dens = 10 / (G.bw * G.bh);
  function rect(id, label, x, y, w, h, staticBody, angle, densV) {
    return { id: id, label: label, x: x, y: y, angle: angle || 0, vx: 0, vy: 0, av: 0, isStatic: !!staticBody, isSensor: false, friction: 0, frictionStatic: 0, restitution: 0, density: densV == null ? null : densV, showForces: label === "工件", fx: 0, fy: 0, ropeId: null, rope: null, curveId: null, curve: null, manualForces: null, kind: "rect", w: w, h: h };
  }
  function circle(id, label, x, y, r, sensor) {
    return { id: id, label: label, x: x, y: y, angle: 0, vx: 0, vy: 0, av: 0, isStatic: true, isSensor: !!sensor, friction: 0, frictionStatic: 0, restitution: 0, density: null, showForces: false, fx: 0, fy: 0, ropeId: null, rope: null, curveId: null, curve: null, manualForces: null, kind: "circle", r: r };
  }
  var block = rect(4, "工件", pos.x, pos.y, G.bw, G.bh, forceStage, -G.th, dens);
  return {
    version: 2, gravity: 10,
    bodies: [
      rect(1, "传送带", G.mid.x, G.mid.y, G.beltLen, 2 * G.halfT, true, -G.th, null),
      circle(2, "滚轮A", G.A.x - G.ext * G.tt.x, G.A.y - G.ext * G.tt.y, 22, true),
      circle(3, "滚轮B", G.B.x + G.ext * G.tt.x, G.B.y + G.ext * G.tt.y, 22, true),
      block,
      circle(5, "P1等速点", G.P1surf.x, G.P1surf.y, 6, true),
      circle(6, "B端", G.Bsurf.x, G.Bsurf.y, 6, true)
    ],
    constraints: [], pulleys: [],
    extra: { timeScale: 1, running: false, airDrag: { on: false, k: 0.5, model: "linear" }, frictionless: true, knownLabels: [], activeTemplate: null, forceMode: "sim" }
  };
}
function findBody(id) {
  var p = PL(); if (!p) return null;
  var b = p.byId(id); if (b) return b;
  return p.bodies().find(function (x) { return String(x.id) === String(id) || x.label === id; }) || null;
}
function compactKin(b) {
  var k = LC().kinematics(b);
  return { speed: +k.speed.toFixed(3), vx: +k.vx.toFixed(3), vy: +k.vy.toFixed(3), aMag: +k.aMag.toFixed(3), ax: +k.ax.toFixed(3), ay: +k.ay.toFixed(3) };
}
function alongOf(b) { var G = getGeo(); return ((b.position.x - G.A.x) * G.tt.x + (b.position.y - G.A.y) * G.tt.y) / G.PX; }
function alongOfWorld(x, y) { var G = getGeo(); return ((x - G.A.x) * G.tt.x + (y - G.A.y) * G.tt.y) / G.PX; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function getSpeechSynth() { try { return (typeof window !== "undefined" && window.speechSynthesis) || null; } catch (e) { return null; } }
function isTtsAvailable() { return !!(getSpeechSynth() && typeof window.SpeechSynthesisUtterance === "function"); }
function getSRClass() { try { return window.SpeechRecognition || window.webkitSpeechRecognition || null; } catch (e) { return null; } }
function loadVoiceCfg() {
  try { var v = JSON.parse(localStorage.getItem(VOICE_STORE) || "{}"); VO.on = !!v.on; VO.rate = clamp(+(v.rate || 1.05), 0.75, 1.5); VO.voiceURI = v.voiceURI || ""; } catch (e) {}
  VO.ttsAvailable = isTtsAvailable(); VO.srAvailable = !!getSRClass();
}
function saveVoiceCfg() { try { localStorage.setItem(VOICE_STORE, JSON.stringify({ on: !!VO.on, rate: VO.rate, voiceURI: VO.voiceURI || "" })); } catch (e) {} }
function speechText(s) {
  return String(s == null ? "" : s)
    .replace(/\x60\x60\x60[\s\S]*?\x60\x60\x60/g, " ")
    .replace(/\x60([^\x60]+)\x60/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/^\s*(?:[#•\-*])\s+/gm, "")
    .replace(/_/g, " ")
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, "")
    .replace(/\s+/g, " ").trim();
}
function getVoicesSafe() { var ss = getSpeechSynth(); if (!ss || typeof ss.getVoices !== "function") return []; try { return ss.getVoices() || []; } catch (e) { return []; } }
function pickVoice() {
  var vs = getVoicesSafe(); if (!vs.length) return null;
  if (VO.voiceURI) { var hit = vs.find(function (v) { return (v.voiceURI || v.name) === VO.voiceURI; }); if (hit) return hit; }
  var zh = vs.filter(function (v) { return /^zh([-_]|$)/i.test(String(v.lang || "")); });
  if (!zh.length) zh = vs;
  var pref = /xiaoxiao|xiaoyi|yunxi|yunyang|huihui|yaoyao|tingting|meijia|xiaoshuang|自然|中文|普通话/i;
  return zh.find(function (v) { return pref.test(v.name || "") && v.localService; }) || zh.find(function (v) { return pref.test(v.name || ""); }) || zh.find(function (v) { return v.localService; }) || zh[0] || null;
}
function updateVoiceOptions() {
  var sel = $("agent-tts-voice"); if (!sel) return;
  var vs = getVoicesSafe(), cur = VO.voiceURI || "";
  sel.innerHTML = "";
  var o = document.createElement("option"); o.value = ""; o.textContent = "自动选择中文语音"; sel.appendChild(o);
  vs.forEach(function (v) { var val = v.voiceURI || v.name; if (!val) return; var op = document.createElement("option"); op.value = val; op.textContent = (v.name || "语音") + (v.lang ? " · " + v.lang : ""); sel.appendChild(op); });
  var has = false; for (var i = 0; i < sel.options.length; i++) if (sel.options[i].value === cur) { has = true; break; }
  sel.value = has ? cur : "";
  if (!has) VO.voiceURI = "";
}
function updateVoiceUI() {
  var btn = $("agent-tts"), mic = $("agent-mic"), chk = $("agent-tts-auto"), rate = $("agent-tts-rate");
  if (btn) { btn.textContent = VO.on ? "🔊" : "🔇"; btn.classList.toggle("tts-on", VO.on); btn.classList.toggle("tts-busy", VO.speakingCount > 0); btn.setAttribute("aria-pressed", VO.on ? "true" : "false"); btn.title = VO.ttsAvailable ? (VO.on ? "自动朗读：开（点击关闭）" : "自动朗读：关（点击开启）") : "当前浏览器不支持语音朗读"; btn.disabled = !VO.ttsAvailable; }
  if (chk) { chk.checked = VO.on; chk.disabled = !VO.ttsAvailable; }
  if (rate) { rate.value = String(VO.rate); rate.disabled = !VO.ttsAvailable; }
  if (mic) { mic.classList.toggle("listening", asrListening); mic.textContent = asrListening ? "⏹" : "🎤"; mic.setAttribute("aria-pressed", asrListening ? "true" : "false"); mic.title = asrListening ? "停止语音输入" : (VO.srAvailable ? "语音输入：点一下开始说话" : "当前浏览器不支持语音输入"); }
}
function stopSpeaking() { var ss = getSpeechSynth(); if (ss) { try { ss.cancel(); } catch (e) {} } VO.speakingCount = 0; updateVoiceUI(); }
function speak(text, opts) {
  opts = opts || {};
  if (!isTtsAvailable()) { if (opts.manual) setStatus("当前浏览器不支持语音朗读。"); return false; }
  if (!opts.force && !VO.on) return false;
  var clean = speechText(text); if (!clean) return false;
  var ss = getSpeechSynth(); if (!ss) return false;
  if (opts.interrupt) { try { ss.cancel(); } catch (e) {} VO.speakingCount = 0; }
  try {
    var u = new window.SpeechSynthesisUtterance(clean);
    u.lang = "zh-CN"; u.rate = VO.rate; u.pitch = 1;
    var vv = pickVoice(); if (vv) u.voice = vv;
    VO.speakingCount++;
    u.onend = u.onerror = function () { VO.speakingCount = Math.max(0, VO.speakingCount - 1); updateVoiceUI(); };
    ss.speak(u); updateVoiceUI(); return true;
  } catch (e) { VO.speakingCount = Math.max(0, VO.speakingCount - 1); setStatus("朗读失败：" + e.message); return false; }
}
function setTtsOn(on, opts) {
  on = !!on; opts = opts || {};
  if (on && !isTtsAvailable()) { addMsg("sys", "当前浏览器不支持语音朗读。请使用 Edge / Chrome，或继续用文字。"); return false; }
  VO.on = on; saveVoiceCfg(); updateVoiceUI();
  if (!on) stopSpeaking(); else if (opts.speak) speak("自动朗读已开启。我会把老师接下来要说的话读出来。", { force: true, interrupt: true });
  return true;
}
function toggleTts() {
  if (!VO.ttsAvailable) { addMsg("sys", "当前浏览器不支持语音朗读。请使用 Edge / Chrome，或继续用文字。"); return; }
  var on = !VO.on; setTtsOn(on);
  if (on) { speak("自动朗读已开启。我会把老师接下来要说的话读出来。", { force: true, interrupt: true }); setStatus("🔊 自动朗读已开启"); }
  else setStatus("🔇 自动朗读已关闭");
  setTimeout(function () { if (statusEl && /自动朗读已/.test(statusEl.textContent || "")) setStatus(""); }, 2000);
}
function submitVoiceInput(text) {
  text = String(text || "").trim(); if (!text) return;
  if (inputEl && inputEl.disabled) { inputEl.value = text; setStatus("已转成文字，等老师说完再点发送"); return; }
  handleUserText(text);
}
function startVoiceInput() {
  if (asrListening) { stopVoiceInput(); return; }
  var SR = getSRClass();
  if (!SR) { addMsg("sys", "当前浏览器不支持语音识别。请用 Edge / Chrome 打开本页，或直接打字。"); return; }
  if (!inputEl || inputEl.disabled) return;
  if (!VO.on && isTtsAvailable()) { VO.on = true; saveVoiceCfg(); updateVoiceUI(); }
  stopSpeaking();
  asrPrevInput = inputEl.value || ""; asrFinalText = ""; asrError = "";
  try {
    recognition = new SR();
    recognition.lang = "zh-CN"; recognition.interimResults = true; recognition.continuous = false; recognition.maxAlternatives = 1;
  } catch (e) { recognition = null; addMsg("sys", "无法启动语音识别：" + e.message); return; }
  recognition.onstart = function () { asrListening = true; updateVoiceUI(); setStatus("🎤 正在听… 请直接说出你的回答"); if (inputEl) inputEl.placeholder = "正在听你说话…"; };
  recognition.onresult = function (ev) {
    var interim = "", finalT = "";
    try { for (var i = ev.resultIndex || 0; i < ev.results.length; i++) { var rr = ev.results[i], tr = (rr[0] && rr[0].transcript) || ""; if (rr.isFinal) finalT += tr; else interim += tr; } } catch (e) {}
    if (finalT) asrFinalText += finalT;
    var shown = (asrFinalText + interim).trim();
    if (shown && inputEl) { inputEl.value = (asrPrevInput ? asrPrevInput + " " : "") + shown; try { inputEl.dispatchEvent(new Event("input")); } catch (e) {} }
  };
  recognition.onerror = function (ev) {
    var code = (ev && ev.error) || "unknown";
    var map = { "not-allowed": "麦克风权限被拒绝。请在浏览器地址栏允许麦克风，然后重试，或直接打字。", "service-not-allowed": "浏览器拒绝了语音识别服务。请检查站点权限或直接打字。", "audio-capture": "没有检测到麦克风。请接好麦克风后重试。", "network": "语音识别服务需要联网，当前网络不可用。", "no-speech": "没有听清，再点 🎤 说一次吧。", "language-not-supported": "当前浏览器不支持中文语音识别。" };
    asrError = map[code] || ("语音识别出错：" + code);
  };
  recognition.onend = function () {
    var finalT = asrFinalText.trim(), err = asrError;
    asrListening = false; asrError = ""; recognition = null;
    updateVoiceUI(); refreshComposer(); setStatus("");
    if (finalT) { asrFinalText = ""; asrPrevInput = ""; if (inputEl) { inputEl.value = ""; inputEl.style.height = "auto"; } submitVoiceInput(finalT); }
    else { if (inputEl) inputEl.value = asrPrevInput || ""; if (err) addMsg("sys", err); }
  };
  try { recognition.start(); asrListening = true; updateVoiceUI(); setStatus("🎤 正在打开麦克风…"); }
  catch (e) { asrListening = false; recognition = null; updateVoiceUI(); addMsg("sys", "无法启动语音识别：" + e.message); }
}
function stopVoiceInput() {
  if (!recognition) { asrListening = false; updateVoiceUI(); return; }
  try { recognition.stop(); } catch (e) { try { recognition.abort(); } catch (e2) {} }
  setStatus("正在结束语音输入…");
}
function abortVoiceInput() {
  if (!recognition) { asrListening = false; updateVoiceUI(); return; }
  asrFinalText = ""; asrError = "";
  try { recognition.abort(); } catch (e) {}
  asrListening = false; recognition = null; updateVoiceUI();
  if (inputEl) inputEl.value = asrPrevInput || "";
}
function toggleVoiceInput() { if (asrListening) stopVoiceInput(); else startVoiceInput(); }

function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function wrapLines(ctx, text, maxW) {
  var out = [];
  String(text == null ? "" : text).split("\n").forEach(function (par) {
    var line = "";
    for (var i = 0; i < par.length; i++) {
      var ch = par[i];
      if (line && ctx.measureText(line + ch).width > maxW) { out.push(line); line = ch; } else line += ch;
    }
    out.push(line);
  });
  return out;
}
function overlapArea(a, b) {
  var x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  var y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}
function panelOffsetX() {
  if (!AL.open || !panelEl || window.innerWidth <= 900) return 0;
  var r = panelEl.getBoundingClientRect();
  return -Math.min(200, Math.round(r.width / 2 + 8));
}
function leftExplainRect() {
  var ex = document.getElementById("mcp-explain");
  if (ex && ex.style.display === "block" && !ex.classList.contains("collapsed")) { try { return ex.getBoundingClientRect(); } catch (e) {} }
  return null;
}
function cameraOffsetX() {
  var lr = leftExplainRect(); var left = lr ? Math.min(190, Math.round(lr.right / 2 + 4)) : 0;
  return left + panelOffsetX();
}
function focusWorldSafe(wx, wy, zoom, duration) {
  var p = PL(); if (!p) return false;
  return p.focusWorld(wx, wy, { zoom: zoom, duration: duration == null ? 250 : duration, offsetX: cameraOffsetX() });
}
function focusBodySafe(id, zoom, duration) {
  var p = PL(); if (!p) return false;
  setFollowFalse();
  return p.focus(id, { zoom: zoom, duration: duration == null ? 250 : duration, offsetX: cameraOffsetX() });
}
function setFollowFalse() { var p = PL(); if (p && p._cam) { try { if (typeof p.focusReset === "function") { /* keep camera; follow false handled by focus(id) */ } } catch (e) {} } }
function initOverlay() {
  overlay = document.createElement("canvas"); overlay.id = "agent-overlay";
  overlay.style.cssText = "position:fixed;left:0;top:0;width:100vw;height:100vh;z-index:41;pointer-events:none";
  (document.getElementById("canvas-wrap") || document.body).appendChild(overlay); /* 与主画布同堆叠上下文，避免盖住模态 */
  overlayCtx = overlay.getContext("2d");
  requestAnimationFrame(overlayLoop);
}
function overlayLoop() {
  requestAnimationFrame(overlayLoop);
  if (!overlay || !overlayCtx) return;
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var w = window.innerWidth, h = window.innerHeight;
  if (overlay.width !== Math.round(w * dpr) || overlay.height !== Math.round(h * dpr)) { overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr); overlay.style.width = w + "px"; overlay.style.height = h + "px"; }
  var ctx = overlayCtx; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  var p = PL();
  if (!p || (!anns.length && !Object.keys(hls).length && !hud && trail.length < 2 && !AL.vector)) return;
  var pr = AL.open && panelEl ? panelEl.getBoundingClientRect() : null;
  var teaching = AL.open && w > 900; /* body.agent-open 下隐藏左侧编辑面板，腾出讲解空间 */
  var bottomSheet = !!(pr && w <= 900 && pr.top > h * 0.3);
  var safeLeft = teaching ? 18 : (w > 1100 ? 326 : 8);
  var safeRight = (pr && !bottomSheet) ? Math.min(w - 8, pr.left - 12) : w - 8;
  var safeTop = 86, safeBottom = h - 76;
  if (bottomSheet) safeBottom = Math.min(safeBottom, pr.top - 10); /* 窄屏：面板是底部抽屉，只让出下方，不让出右侧 */
  if (safeRight - safeLeft < 280) { safeLeft = 8; safeRight = pr ? pr.left - 8 : w - 8; }
  var forbid = [];
  if (pr) forbid.push({ x: pr.left - 6, y: pr.top - 6, w: pr.width + 12, h: pr.height + 12 });
  var pp = document.getElementById("prop-panel");
  if (pp && pp.offsetParent !== null && !pp.classList.contains("hidden-panel")) { try { var ppr = pp.getBoundingClientRect(); if (ppr.width > 10) forbid.push({ x: ppr.left - 6, y: ppr.top - 6, w: ppr.width + 12, h: ppr.height + 12 }); } catch (e) {} }
  var lr = leftExplainRect(); if (lr) forbid.push({ x: lr.left - 6, y: lr.top - 6, w: lr.width + 12, h: lr.height + 12 });
  /* 关键：把画布上的真实物体也当作不可遮挡区域，优先把气泡放到物体外。 */
  var bodyObs = [];
  try {
    p.bodies().forEach(function (bb) {
      if (!bb || bb.isSensor) return;
      var lb = String(bb.label || "").toLowerCase();
      if (/^(ground|floor|地面|view_wall|wall|边界)/.test(lb)) return;
      if (!bb.bounds) return;
      var q1 = p.worldToScreen(bb.bounds.min.x, bb.bounds.min.y), q2 = p.worldToScreen(bb.bounds.max.x, bb.bounds.max.y);
      var rx = Math.min(q1.x, q2.x) - 10, ry = Math.min(q1.y, q2.y) - 10, rw = Math.abs(q2.x - q1.x) + 20, rh = Math.abs(q2.y - q1.y) + 20;
      if (rx > safeRight + 80 || rx + rw < safeLeft - 80 || ry > safeBottom + 80 || ry + rh < safeTop - 80) return;
      var ob = { x: rx, y: ry, w: rw, h: rh, body: true }; bodyObs.push(ob); forbid.push(ob);
    });
  } catch (e) {}
  var now = performance.now() / 1000;
  if (trail.length > 1) {
    ctx.save(); ctx.strokeStyle = "rgba(77,180,255,.6)"; ctx.lineWidth = 3; ctx.shadowColor = "#4da3ff"; ctx.shadowBlur = 10; ctx.beginPath();
    trail.forEach(function (pt, i) { var s = p.worldToScreen(pt.x, pt.y); if (i === 0) ctx.moveTo(s.x, s.y); else ctx.lineTo(s.x, s.y); }); ctx.stroke(); ctx.restore();
  }
  Object.keys(hls).forEach(function (key) {
    var b = findBody(key); if (!b) return;
    var s1 = p.worldToScreen(b.bounds.min.x, b.bounds.min.y), s2 = p.worldToScreen(b.bounds.max.x, b.bounds.max.y);
    var hl = hls[key], col = hl.color || "#ffb454", pad = 8 + Math.sin(now * 4.5) * 2;
    ctx.save(); ctx.strokeStyle = col; ctx.lineWidth = 2.2; ctx.setLineDash([7, 5]); ctx.lineDashOffset = -now * 24; rrect(ctx, s1.x - pad, s1.y - pad, s2.x - s1.x + pad * 2, s2.y - s1.y + pad * 2, 8); ctx.stroke();
    ctx.setLineDash([]); ctx.globalAlpha = 0.16; ctx.lineWidth = 6; rrect(ctx, s1.x - pad, s1.y - pad, s2.x - s1.x + pad * 2, s2.y - s1.y + pad * 2, 8); ctx.stroke(); ctx.restore();
    if (hl.label && anns.length === 0) { ctx.save(); ctx.font = "600 12px -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif"; var tw = ctx.measureText(hl.label).width + 18; var lx = clamp((s1.x + s2.x) / 2, 8 + tw / 2, w - 8 - tw / 2); var ly = Math.max(84, s1.y - pad - 15); ctx.fillStyle = col; rrect(ctx, lx - tw / 2, ly - 11, tw, 22, 11); ctx.fill(); ctx.fillStyle = "#06162e"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(hl.label, lx, ly + 0.5); ctx.restore(); }
  });
  if (AL.vector) {
    var vb = findBody(AL.vector.bodyId);
    if (vb) {
      var s0 = p.worldToScreen(vb.position.x, vb.position.y);
      var cam = p._cam ? p._cam() : { zoom: 1 }; var z = cam.zoom || 1;
      var k = (AL.vector.pxPerN || 1.25) * z;
      var ex = s0.x + AL.vector.fx * k, ey = s0.y + AL.vector.fy * k;
      ctx.save(); ctx.strokeStyle = AL.vector.color || "#ff5cf0"; ctx.fillStyle = AL.vector.color || "#ff5cf0"; ctx.lineWidth = 3; ctx.shadowColor = AL.vector.color || "#ff5cf0"; ctx.shadowBlur = 8;
      ctx.beginPath(); ctx.moveTo(s0.x, s0.y); ctx.lineTo(ex, ey); ctx.stroke();
      var ang = Math.atan2(ey - s0.y, ex - s0.x), hl2 = 11; ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(ex - hl2 * Math.cos(ang - 0.42), ey - hl2 * Math.sin(ang - 0.42)); ctx.lineTo(ex - hl2 * Math.cos(ang + 0.42), ey - hl2 * Math.sin(ang + 0.42)); ctx.closePath(); ctx.fill(); ctx.restore();
      if (AL.vector.label) { ctx.save(); ctx.font = "600 12px -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif"; var lw = ctx.measureText(AL.vector.label).width + 12; var lx2 = clamp(ex + 10, 8, w - lw - 8), ly2 = clamp(ey - 10, 84, h - 90); ctx.fillStyle = "rgba(12,22,43,.92)"; rrect(ctx, lx2, ly2 - 11, lw, 22, 7); ctx.fill(); ctx.fillStyle = AL.vector.color || "#ff5cf0"; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(AL.vector.label, lx2 + 6, ly2); ctx.restore(); }
    }
  }
  if (hud) {
    var hw = 340, lh = 18, hh = 18 + (hud.title ? 22 : 0) + (hud.lines || []).length * lh + 12;
    var hx = clamp((safeLeft + safeRight - hw) / 2, safeLeft, safeRight - hw), hy = safeTop + 2;
    if (safeRight - safeLeft < hw) hw = Math.max(200, safeRight - safeLeft);
    var rectH = { x: hx, y: hy, w: hw, h: hh }; forbid.push({ x: hx - 4, y: hy - 4, w: hw + 8, h: hh + 8 });
    ctx.save(); ctx.fillStyle = "rgba(9,20,40,.92)"; ctx.strokeStyle = "rgba(77,180,255,.55)"; ctx.lineWidth = 1.2; rrect(ctx, hx, hy, hw, hh, 10); ctx.fill(); ctx.stroke();
    var ty = hy + 10; ctx.textAlign = "left"; ctx.textBaseline = "top";
    if (hud.title) { ctx.font = "700 12.5px -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif"; ctx.fillStyle = "#7cc4ff"; ctx.fillText(hud.title, hx + 12, ty); ty += 22; }
    ctx.font = "600 12.5px ui-monospace,Consolas,monospace"; ctx.fillStyle = "#e8f0ff";
    (hud.lines || []).forEach(function (ln) { ctx.fillText(ln, hx + 12, ty); ty += lh; });
    ctx.restore();
  }
  var placed = forbid.slice(); var layout = [];
  ctx.save(); ctx.font = "600 12px -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif";
  anns.forEach(function (a) {
    var ax, ay;
    if (a.bodyId != null) { var b = findBody(a.bodyId); if (!b) return; var s = p.worldToScreen(b.position.x, b.position.y); ax = s.x; ay = s.y; }
    else { var s2 = p.worldToScreen(a.x || 0, a.y || 0); ax = s2.x; ay = s2.y; }
    var lines = wrapLines(ctx, a.text, 230), lh = 16, tw = 0;
    lines.forEach(function (ln) { tw = Math.max(tw, ctx.measureText(ln).width); });
    var bw2 = Math.max(48, tw + 18), bh2 = lines.length * lh + 10;
    var bx = ax + (a.offsetX || 0), by = ay + (a.offsetY || 0);
    /* 用多圈候选位置 + 侧栏候选避开物体/提示框/彼此；先保证零重叠，再取离锚点最近的位置。 */
    var cands = [], dists = [30, 52, 78, 108, 142, 182, 228, 284, 350];
    dists.forEach(function (d) {
      cands.push({ x: bx - bw2 / 2, y: by - bh2 / 2 - d });
      cands.push({ x: bx - bw2 / 2, y: by + bh2 / 2 + d });
      cands.push({ x: bx + d, y: by - bh2 / 2 });
      cands.push({ x: bx - bw2 - d, y: by - bh2 / 2 });
      cands.push({ x: bx - bw2 / 2 - d * 0.6, y: by - bh2 / 2 - d * 0.82 });
      cands.push({ x: bx - bw2 / 2 + d * 0.6, y: by - bh2 / 2 - d * 0.82 });
      cands.push({ x: bx - bw2 / 2 - d * 0.6, y: by + bh2 / 2 + d * 0.82 });
      cands.push({ x: bx - bw2 / 2 + d * 0.6, y: by + bh2 / 2 + d * 0.82 });
      cands.push({ x: bx + d, y: by - bh2 / 2 - d * 0.4 });
      cands.push({ x: bx - bw2 - d, y: by - bh2 / 2 - d * 0.4 });
    });
    [0, -66, 66, -132, 132, -198, 198, -264, 264].forEach(function (dy) {
      cands.push({ x: safeLeft + 6, y: by - bh2 / 2 + dy });
      cands.push({ x: safeRight - bw2 - 6, y: by - bh2 / 2 + dy });
    });
    var best = null, bestScore = Infinity, anyBest = null, anyScore = Infinity, area0 = Math.max(1, bw2 * bh2);
    for (var ci = 0; ci < cands.length; ci++) {
      var r = { x: clamp(cands[ci].x, safeLeft, Math.max(safeLeft, safeRight - bw2)), y: clamp(cands[ci].y, safeTop, Math.max(safeTop, safeBottom - bh2)), w: bw2, h: bh2 };
      var ov = 0; for (var pi = 0; pi < placed.length; pi++) ov += overlapArea(r, placed[pi]);
      var sc = (ov / area0) * 100 + Math.hypot(r.x + bw2 / 2 - bx, r.y + bh2 / 2 - by) * 0.06;
      if (ov === 0) { if (sc < bestScore) { best = r; bestScore = sc; } }
      else if (sc < anyScore) { anyBest = r; anyScore = sc; }
    }
    if (!best) best = anyBest;
    if (!best) best = { x: clamp(bx - bw2 / 2, safeLeft, Math.max(safeLeft, safeRight - bw2)), y: clamp(by - bh2 - 30, safeTop, Math.max(safeTop, safeBottom - bh2)), w: bw2, h: bh2 };
    placed.push(best); layout.push({ rect: best, lines: lines, lh: lh, anchor: { x: ax, y: ay }, color: a.color || "#4da3ff" });
  });
  AL.lastAnnotationLayout = layout;
  ctx.restore();
  layout.forEach(function (it) {
    var r = it.rect, ax = it.anchor.x, ay = it.anchor.y;
    var ex = clamp(ax, r.x, r.x + r.w), ey = clamp(ay, r.y, r.y + r.h);
    ctx.save(); ctx.strokeStyle = it.color; ctx.lineWidth = 1.3; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ex, ey); ctx.stroke(); ctx.setLineDash([]);
    ctx.beginPath(); ctx.arc(ax, ay, 2.6, 0, Math.PI * 2); ctx.fillStyle = it.color; ctx.fill();
    ctx.fillStyle = "rgba(10,20,40,.95)"; rrect(ctx, r.x, r.y, r.w, r.h, 8); ctx.fill(); ctx.strokeStyle = it.color; ctx.lineWidth = 1.4; ctx.stroke();
    ctx.fillStyle = "#e6edf7"; ctx.font = "600 12px -apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "top";
    it.lines.forEach(function (ln, i) { ctx.fillText(ln, r.x + 9, r.y + 6 + i * it.lh); }); ctx.restore();
  });
}
var CSS = [
  "#agent-panel{position:fixed;top:74px;right:12px;bottom:14px;width:356px;z-index:96;display:flex;flex-direction:column;background:linear-gradient(180deg,rgba(15,25,46,.985),rgba(10,19,36,.985));border:1px solid #2c4a7a;border-left:3px solid #4da3ff;border-radius:14px;box-shadow:0 16px 44px rgba(0,0,0,.5);color:#e6edf7;font:13px/1.55 -apple-system,BlinkMacSystemFont,sans-serif;overflow:hidden;transform:translateX(calc(100% + 26px));opacity:0;pointer-events:none;transition:transform .24s ease,opacity .18s ease}",
  "body.agent-open #agent-panel{transform:none;opacity:1;pointer-events:auto}",
  "body.agent-open #prop-panel,body.agent-open #data-panel{right:380px !important;max-height:calc(100vh - 190px);overflow:auto}",
  "body.agent-open #mcp-log{right:380px}",
  "body.agent-open #panel-create,body.agent-open #settings-panel,body.agent-open #prop-panel,body.agent-open #data-panel,body.agent-open #minimap,body.agent-open #mobile-bar,body.agent-open #ov-hint,body.agent-open #onboard-modal{display:none !important}",
  "body.agent-open #mcp-log{display:none !important}",
  "body.agent-open #btn-presets,body.agent-open #btn-templates,body.agent-open #btn-quiz,body.agent-open #btn-path,body.agent-open #btn-report,body.agent-open #btn-undo,body.agent-open #btn-redo,body.agent-open #btn-multiselect,body.agent-open #btn-learn,body.agent-open #btn-file,body.agent-open #btn-sys,body.agent-open #btn-settings,body.agent-open #btn-agent{display:none !important}",
  "#agent-panel .al-head{display:flex;align-items:center;gap:8px;padding:10px 10px 9px 12px;border-bottom:1px solid #223a60;background:rgba(20,36,64,.65);flex:0 0 auto}",
  "#agent-panel .al-ava{width:30px;height:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:linear-gradient(135deg,#24528f,#16335d);font-size:17px;flex:0 0 auto}",
  "#agent-panel .al-ht{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.25}",
  "#agent-panel .al-ht b{font-size:13.5px;color:#f0f6ff}",
  "#agent-badge{font-size:10px;color:#7fd4ff}",
  "#agent-badge.api{color:#7cf0b2}",
  "#agent-panel .al-ib{appearance:none;border:1px solid #2f4a78;background:#14233f;color:#cfe0f8;border-radius:8px;width:27px;height:27px;font-size:14px;line-height:1;cursor:pointer;flex:0 0 auto}",
  "#agent-panel .al-ib:hover{background:#1c3359}",
  "#agent-panel .al-ib.tts-on{background:#1d5dab;border-color:#4a92df;color:#fff}",
  "#agent-panel .al-ib.tts-busy{box-shadow:0 0 0 2px rgba(90,209,154,.45)}",
  "#agent-panel .al-ib:disabled,#agent-panel .al-say:disabled{opacity:.35;cursor:default}",
  "#agent-panel .al-say{appearance:none;border:0;background:transparent;color:#7fa8d6;cursor:pointer;font-size:11px;padding:0 2px;margin-left:4px;line-height:1}",
  "#agent-panel .al-say:hover{color:#cfe6ff}",
  "#agent-panel .al-thread{flex:1;min-height:0;overflow-y:auto;padding:12px 12px 6px;display:flex;flex-direction:column;gap:9px;scroll-behavior:smooth}",
  "#agent-panel .al-msg{display:flex;flex-direction:column;max-width:93%;flex:0 0 auto}",
  "#agent-panel .al-msg.teacher{align-self:flex-start;align-items:flex-start}",
  "#agent-panel .al-msg.user{align-self:flex-end;align-items:flex-end}",
  "#agent-panel .al-msg.sys{align-self:center;max-width:97%;align-items:center}",
  "#agent-panel .al-who{font-size:10px;color:#7890b5;margin:0 4px 2px}",
  "#agent-panel .al-bubble{padding:8px 11px;border-radius:12px;word-break:break-word;overflow-wrap:anywhere}",
  "#agent-panel .teacher .al-bubble{background:#15243f;border:1px solid #294671;border-top-left-radius:4px}",
  "#agent-panel .user .al-bubble{background:#1c5da8;border:1px solid #3b83d1;border-top-right-radius:4px;color:#fff}",
  "#agent-panel .sys .al-bubble{background:rgba(255,180,84,.08);border:1px dashed rgba(255,180,84,.35);color:#c6d5ec;font-size:11.5px;padding:5px 9px;border-radius:8px}",
  "#agent-panel .al-bubble p{margin:0 0 5px}",
  "#agent-panel .al-bubble p:last-child{margin-bottom:0}",
  "#agent-panel .al-bubble b{color:#ffbd63}",
  "#agent-panel .al-bubble code{background:#0a1428;border:1px solid #28416e;border-radius:4px;padding:0 4px;font-family:ui-monospace,Consolas,monospace;font-size:12px;color:#cfe6ff}",
  "#agent-panel .user .al-bubble code{background:rgba(0,0,0,.2);border-color:rgba(255,255,255,.25);color:#fff}",
  "#agent-panel .al-typing{display:inline-flex;gap:4px;align-items:center;padding:9px 12px;border-radius:12px;border-top-left-radius:4px;background:#15243f;border:1px solid #294671}",
  "#agent-panel .al-typing i{width:6px;height:6px;border-radius:50%;background:#7fb7ff;display:inline-block;animation:al-blink 1s infinite ease-in-out}",
  "#agent-panel .al-typing i:nth-child(2){animation-delay:.15s}#agent-panel .al-typing i:nth-child(3){animation-delay:.3s}",
  "@keyframes al-blink{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-2px)}}",
  "#agent-panel .al-status{flex:0 0 auto;padding:0 12px;font-size:11px;color:#8fb4e6;min-height:18px;line-height:18px}",
  "#agent-panel .al-quick{flex:0 0 auto;display:flex;flex-wrap:wrap;gap:6px;padding:2px 10px 6px;max-height:110px;overflow-y:auto}",
  "#agent-panel .al-chip{appearance:none;border:1px solid #31518a;background:#142442;color:#d7e6fb;border-radius:999px;padding:5px 10px;font-size:12px;line-height:1.3;cursor:pointer;text-align:left}",
  "#agent-panel .al-chip:hover{background:#1d365f}",
  "#agent-panel .al-chip.primary{background:#1d5dab;border-color:#4a92df;color:#fff;font-weight:600}",
  "#agent-panel .al-chip.stop{border-color:#8c4b4b;color:#ffc2c2;background:#3a1d24}",
  "#agent-panel .al-compose{flex:0 0 auto;display:flex;gap:7px;align-items:flex-end;padding:8px 10px 10px;border-top:1px solid #223a60;background:rgba(12,22,42,.8)}",
  "#agent-panel #agent-input{flex:1;min-height:38px;max-height:106px;resize:none;background:#0b1427;border:1px solid #2d4978;border-radius:10px;color:#edf4ff;padding:8px 10px;font:13px/1.5 inherit;outline:none}",
  "#agent-panel #agent-input:focus{border-color:#4da3ff;box-shadow:0 0 0 2px rgba(77,163,255,.18)}",
  "#agent-panel #agent-input:disabled{opacity:.55}",
  "#agent-panel #agent-send{appearance:none;border:none;border-radius:10px;background:linear-gradient(135deg,#3a8ef0,#2a6dd0);color:#fff;font:700 13px/1 inherit;padding:0 14px;height:38px;cursor:pointer;flex:0 0 auto}",
  "#agent-panel #agent-send:disabled{opacity:.45;cursor:default}",
  "#agent-panel #agent-mic{appearance:none;border:1px solid #31518a;background:#142442;color:#d7e6fb;border-radius:10px;width:38px;height:38px;font-size:16px;cursor:pointer;flex:0 0 auto}",
  "#agent-panel #agent-mic:hover{background:#1d365f}",
  "#agent-panel #agent-mic:disabled{opacity:.4;cursor:default}",
  "#agent-panel #agent-mic.listening{background:#a53b3b;border-color:#ff8080;color:#fff;animation:al-pulse 1s infinite}",
  "@keyframes al-pulse{0%,100%{box-shadow:0 0 0 0 rgba(255,90,90,.45)}50%{box-shadow:0 0 0 5px rgba(255,90,90,0)}}",
  "#agent-panel .al-settings{position:absolute;left:8px;right:8px;top:52px;z-index:6;background:#101d35;border:1px solid #34588e;border-radius:11px;padding:10px 11px;box-shadow:0 12px 30px rgba(0,0,0,.55);display:none}",
  "#agent-panel .al-settings.show{display:block}",
  "#agent-panel .al-srow{display:flex;align-items:center;gap:7px;margin-bottom:6px}",
  "#agent-panel .al-srow label{width:66px;font-size:11px;color:#91a9cc;flex:0 0 auto}",
  "#agent-panel .al-srow input{flex:1;min-width:0;background:#0a1428;border:1px solid #2c4674;border-radius:7px;color:#e6edf7;padding:5px 7px;font-size:12px}",
  "#agent-panel .al-srow input[type=checkbox]{flex:0 0 auto;width:16px;height:16px;padding:0;accent-color:#4da3ff}",
  "#agent-panel .al-srow input[type=range]{accent-color:#4da3ff}",
  "#agent-panel .al-srow select{flex:1;min-width:0;background:#0a1428;border:1px solid #2c4674;border-radius:7px;color:#e6edf7;padding:5px 7px;font-size:12px}",
  "#agent-panel .al-note{font-size:11px;color:#8ea3c4;line-height:1.5;margin:6px 0 0}",
  "#agent-panel .al-sbtns{display:flex;gap:6px;align-items:center;margin-top:7px;flex-wrap:wrap}",
  "#agent-panel .al-sbtn{appearance:none;border:1px solid #36578c;background:#162846;color:#d7e6fb;border-radius:7px;padding:4px 9px;font-size:12px;cursor:pointer}",
  "#agent-panel .al-sbtn.primary{background:#1d5dab;border-color:#4a92df}",
  "#agent-panel .al-sstatus{font-size:11px;color:#8fb4e6}",
  "@media(max-width:900px){#agent-panel{top:auto;left:8px;right:8px;bottom:66px;width:auto;height:min(58vh,540px);transform:translateY(calc(100% + 90px))}body.agent-open #prop-panel,body.agent-open #data-panel{right:10px !important}body.agent-open #mcp-log{right:12px}}",
  "body.agent-open #btn-agent{background:#1d5dab;border-color:#4a92df;color:#fff}",
  "#btn-agent{border-color:#365b91}"
].join("\n");
var HTML = [
  '<aside id="agent-panel" aria-label="AI 物理老师" aria-hidden="true">',
  '  <div class="al-head"><div class="al-ava">🤖</div><div class="al-ht"><b>AI 物理老师</b><span id="agent-badge">离线互动课</span></div><button id="agent-tts" class="al-ib" title="自动朗读：关（点击开启）" aria-label="自动朗读" aria-pressed="false">🔇</button><button id="agent-reset" class="al-ib" title="新对话" aria-label="新对话">↺</button><button id="agent-gear" class="al-ib" title="API 设置" aria-label="API 设置">⚙</button><button id="agent-close" class="al-ib" title="收起" aria-label="收起">×</button></div>',
  '  <div id="agent-thread" class="al-thread" aria-live="polite"></div>',
  '  <div id="agent-status" class="al-status" role="status"></div>',
  '  <div id="agent-quick" class="al-quick"></div>',
  '  <div class="al-compose"><textarea id="agent-input" rows="1" placeholder="和老师说说你的想法…" aria-label="给老师发消息"></textarea><button id="agent-mic" type="button" title="语音输入：点一下开始说话" aria-label="语音输入" aria-pressed="false">🎤</button><button id="agent-send">发送</button></div>',
  '  <div id="agent-settings" class="al-settings">',
  '    <div class="al-srow"><label>Base URL</label><input id="agent-base" type="text" value="https://api.deepseek.com" aria-label="Base URL"></div>',
  '    <div class="al-srow"><label>模型</label><input id="agent-model" type="text" value="deepseek-chat" aria-label="模型"></div>',
  '    <div class="al-srow"><label>API Key</label><input id="agent-key" type="password" placeholder="仅存浏览器本地" aria-label="API Key"></div>',
  '    <div class="al-srow"><label>自动朗读</label><input id="agent-tts-auto" type="checkbox" aria-label="自动朗读老师回复"><span class="al-note" style="margin:0">老师回复自动读出来</span></div>',
  '    <div class="al-srow"><label>语速</label><input id="agent-tts-rate" type="range" min="0.75" max="1.5" step="0.05" value="1.05" aria-label="朗读语速"></div>',
  '    <div class="al-srow"><label>声音</label><select id="agent-tts-voice" aria-label="朗读声音"><option value="">自动选择中文语音</option></select></div>',
  '    <p class="al-note">不填 Key 也能用下方的「传送带互动课」：老师会一边让工件动起来、一边一步步提问。填入 DeepSeek / OpenAI 兼容 Key 后，自由输入的问题会由 API Agent 结合画布工具回答；Key 只存在本机浏览器。\n点 🎤 可以用语音回答，点 🔊 会自动朗读老师回复（使用浏览器语音服务，需要麦克风权限并联网；Edge / Chrome 支持最好）。</p>',
  '    <div class="al-sbtns"><button id="agent-test" class="al-sbtn">连接测试</button><button id="agent-save" class="al-sbtn primary">保存并关闭</button><span id="agent-sstatus" class="al-sstatus"></span></div>',
  '  </div>',
  '</aside>'
].join("\n");
function $(id) { return document.getElementById(id); }
function initUI() {
  var style = document.createElement("style"); style.id = "agent-style"; style.textContent = CSS; document.head.appendChild(style);
  var box = document.createElement("div"); box.innerHTML = HTML; (document.getElementById("canvas-wrap") || document.body).appendChild(box.firstChild); /* 挂入 canvas-wrap：模态(1600)/工具栏(97) 才能盖过本面板(96) */
  panelEl = $("agent-panel"); threadEl = $("agent-thread"); inputEl = $("agent-input");
  quickEl = $("agent-quick"); statusEl = $("agent-status"); sendBtn = $("agent-send"); settingsEl = $("agent-settings");
  loadVoiceCfg(); updateVoiceOptions(); updateVoiceUI();
  try { var ss0 = getSpeechSynth(); if (ss0) { if (typeof ss0.addEventListener === "function") ss0.addEventListener("voiceschanged", updateVoiceOptions); else ss0.onvoiceschanged = updateVoiceOptions; } } catch (e) {}
  initOverlay();
  $("agent-close").addEventListener("click", closePanel);
  $("agent-gear").addEventListener("click", function () { settingsEl.classList.toggle("show"); });
  $("agent-save").addEventListener("click", function () { saveCfg(); updateBadge(); settingsEl.classList.remove("show"); if (AL.pendingAsk && !AL.pendingAsk.allowText) refreshComposer(); setQuick(defaultQuick()); });
  $("agent-test").addEventListener("click", testApi);
  $("agent-reset").addEventListener("click", function () { resetChat(); });
  $("agent-tts").addEventListener("click", toggleTts);
  $("agent-mic").addEventListener("click", toggleVoiceInput);
  var tta = $("agent-tts-auto"); if (tta) tta.addEventListener("change", function () { setTtsOn(this.checked); if (this.checked) speak("自动朗读已开启。", { force: true, interrupt: true }); });
  var ttr = $("agent-tts-rate"); if (ttr) ttr.addEventListener("input", function () { VO.rate = clamp(parseFloat(this.value) || 1.05, 0.75, 1.5); saveVoiceCfg(); });
  var ttv = $("agent-tts-voice"); if (ttv) ttv.addEventListener("change", function () { VO.voiceURI = this.value || ""; saveVoiceCfg(); if (VO.on) speak("好的，就用这个声音。", { force: true, interrupt: true }); });
  ["agent-base", "agent-model", "agent-key"].forEach(function (id) { $(id).addEventListener("change", function () { saveCfg(); updateBadge(); if (!AL.pendingAsk) setQuick(defaultQuick()); }); });
  inputEl.addEventListener("input", function () { inputEl.style.height = "auto"; inputEl.style.height = Math.min(106, inputEl.scrollHeight) + "px"; });
  inputEl.addEventListener("keydown", function (ev) { if (ev.key === "Enter" && !ev.shiftKey) { ev.preventDefault(); submitText(); } });
  sendBtn.addEventListener("click", submitText);
  var c = cfg();
  if ($("agent-base")) $("agent-base").value = c.base || "https://api.deepseek.com";
  if ($("agent-model")) $("agent-model").value = c.model || "deepseek-chat";
  if ($("agent-key")) $("agent-key").value = c.key || "";
  var oldBtn = $("btn-ai");
  if (oldBtn) oldBtn.addEventListener("click", function (ev) { ev.preventDefault(); ev.stopImmediatePropagation(); togglePanel(); }, true);
  var newBtn = $("btn-agent");
  if (newBtn) newBtn.addEventListener("click", function (ev) { ev.preventDefault(); togglePanel(); });
  updateVoiceUI();
  updateBadge();
  addMsg("teacher", greetingText(), { speak: false, open: false }); // M49 首屏不自动开导师面板：默认自由探索、工具齐全，导师显式点击进入
  setQuick(defaultQuick());
  refreshComposer();
  AL.initialised = true;
}
function greetingText() {
  return "你好，我是你的物理老师 👋\n我可以**一边操作画布，一边带你一步步做题**：工件会真的在传送带上动起来，每到关键点我会停下来问你一个问题。\n先点下面的 **「🎬 传送带互动课」** 试试，不需要配置任何 Key。\n想自由追问其他问题？点右上角 **⚙** 填入 DeepSeek / OpenAI 兼容 API Key 即可。\n也可以点 **🎤** 用语音回答，点右上角 **🔊** 让我把讲解读出来。";
}
function usageText() {
  return "**怎么用**\n• 点「🎬 传送带互动课」：我自动搭好动态传送带，分阶段演示加速、共速减速和最小拉力，并逐步提问。\n• 提问时点选项，或直接在输入框里回答；答错我会先给提示，不会直接跳过。\n• 点 **🎤** 可以用语音说话回答，点 **🔊** 可以让我朗读讲解（Edge / Chrome 支持最好，语音需要麦克风权限并联网）。\n• 演示过程中想停下，点「⏹ 停止演示」或输入「停止」。\n• 填入 API Key 后，任何自由问题都会交给 API Agent；它同样可以调用画布工具、逐步提问。";
}
function updateBadge() {
  var b = $("agent-badge"); if (!b) return; var hasKey = !!cfg().key;
  b.textContent = hasKey ? "API Agent 已配置" : "离线互动课";
  b.classList.toggle("api", hasKey);
}
function openPanel() {
  if (!panelEl) return; AL.open = true; document.body.classList.add("agent-open"); panelEl.setAttribute("aria-hidden", "false");
  var b = $("btn-agent"); if (b) b.classList.add("toggled");
  setTimeout(function () { if (threadEl) threadEl.scrollTop = threadEl.scrollHeight; }, 30);
}
function closePanel() {
  if (!panelEl) return; AL.open = false; document.body.classList.remove("agent-open"); panelEl.setAttribute("aria-hidden", "true");
  var b = $("btn-agent"); if (b) b.classList.remove("toggled");
  stopSpeaking(); if (asrListening) abortVoiceInput();
}
function togglePanel() { if (AL.open) closePanel(); else openPanel(); }
function richInto(el, text) {
  String(text == null ? "" : text).split(/\n+/).forEach(function (par) {
    if (!par.trim()) return;
    var p = document.createElement("p"); var re = /(\*\*[^*]+\*\*|`[^`]+`)/g, last = 0, m;
    while ((m = re.exec(par))) {
      if (m.index > last) p.appendChild(document.createTextNode(par.slice(last, m.index)));
      var tok = m[0];
      if (tok.slice(0, 2) === "**") { var b = document.createElement("b"); b.textContent = tok.slice(2, -2); p.appendChild(b); }
      else { var c = document.createElement("code"); c.textContent = tok.slice(1, -1); p.appendChild(c); }
      last = m.index + tok.length;
    }
    if (last < par.length) p.appendChild(document.createTextNode(par.slice(last)));
    el.appendChild(p);
  });
}
function removeTyping() { var t = $("agent-typing"); if (t) t.remove(); }
function showTyping() {
  if (!threadEl) return; removeTyping();
  var row = document.createElement("div"); row.id = "agent-typing"; row.className = "al-msg teacher";
  var who = document.createElement("div"); who.className = "al-who"; who.textContent = "AI 老师";
  var b = document.createElement("div"); b.className = "al-typing"; b.innerHTML = "<i></i><i></i><i></i>";
  row.appendChild(who); row.appendChild(b); threadEl.appendChild(row); threadEl.scrollTop = threadEl.scrollHeight;
}
function addMsg(role, text, opts) {
  opts = opts || {};
  if (!threadEl) return null;
  if (role === "teacher" && opts.open !== false) openPanel();
  removeTyping();
  var row = document.createElement("div"); row.className = "al-msg " + role;
  if (role !== "sys") { var who = document.createElement("div"); who.className = "al-who"; who.textContent = role === "user" ? "你" : "AI 老师"; if (role === "teacher") { var sb = document.createElement("button"); sb.type = "button"; sb.className = "al-say"; sb.textContent = "🔊"; sb.title = "朗读这条"; sb.setAttribute("aria-label", "朗读这条"); sb.disabled = !VO.ttsAvailable; sb.addEventListener("click", function (ev) { ev.preventDefault(); ev.stopPropagation(); if (!VO.on) setTtsOn(true); speak(text, { force: true, interrupt: true }); }); who.appendChild(sb); } row.appendChild(who); }
  var b = document.createElement("div"); b.className = "al-bubble"; richInto(b, text);
  row.appendChild(b); threadEl.appendChild(row); threadEl.scrollTop = threadEl.scrollHeight;
  if (role === "teacher" && opts.speak !== false) speak(text);
  // M50 事件化：quest 等订阅者按事件判定，不再数 .al-msg；open:false 的问候语记为 passive
  if (role !== "sys") { var P = PL(); if (P && P.emit) P.emit("coach:msg", { source: "agent-lab", role: role, passive: opts.open === false }); }
  return row;
}
function say(role, text, opts) { return addMsg(role, text, opts); }
function setQuick(list) {
  AL.quick = Array.isArray(list) ? list : [];
  if (!quickEl) return; quickEl.innerHTML = "";
  AL.quick.forEach(function (q) {
    var btn = document.createElement("button"); btn.type = "button"; btn.className = "al-chip" + (q.primary ? " primary" : "") + (q.stop ? " stop" : ""); btn.textContent = q.label; if (q.disabled) btn.disabled = true;
    btn.addEventListener("click", function () {
      if (q.kind === "option") { chooseOption(q.idx, q.label); return; }
      if (typeof q.run === "function") { q.run(); return; }
      if (typeof q.onClick === "function") q.onClick();
    });
    quickEl.appendChild(btn);
  });
}
function setStatus(text) { if (!statusEl) return; statusEl.textContent = text || ""; }
function refreshComposer() {
  if (!inputEl || !sendBtn) return;
  var enabled = AL.pendingAsk ? AL.pendingAsk.allowText !== false : !(AL.animating || AL.thinking || AL.lessonRunning || AL.apiRunning);
  inputEl.disabled = !enabled; sendBtn.disabled = !enabled;
  var micBtn = $("agent-mic"); if (micBtn) micBtn.disabled = !enabled;
  inputEl.placeholder = AL.pendingAsk ? "输入你的答案，或点上面的选项…" : (cfg().key ? "问老师任何物理问题…" : "回答老师，或点上面的按钮…");
}
function chooseOption(idx, label) {
  if (!AL.pendingAsk) return;
  stopSpeaking();
  addMsg("user", label);
  finishAsk({ action: idx < 0 ? "hint" : "option", index: idx, text: label });
}
function finishAsk(result) {
  if (!AL.pendingAsk) return;
  var p = AL.pendingAsk; AL.pendingAsk = null; if (p.timer) clearTimeout(p.timer);
  setQuick([]); setStatus(""); refreshComposer(); p.resolve(result);
}
function ask(opts) {
  opts = opts || {};
  if (AL.pendingAsk) finishAsk({ action: "cancelled", text: "" });
  openPanel(); addMsg("teacher", opts.question);
  var raw = Array.isArray(opts.options) ? opts.options.slice() : [];
  var chips = [];
  raw.forEach(function (o, i) { var label = typeof o === "string" ? o : ((o && o.label) || String(o)); chips.push({ label: label, primary: i === 0 && opts.noPrimary !== true, kind: "option", idx: i }); });
  if (opts.hintChip) chips.push({ label: "💡 给点提示", kind: "option", idx: -1 });
  setQuick(chips);
  if (VO.on && raw.length) {
    var optSpeech = raw.map(function (o) { return typeof o === "string" ? o : ((o && o.label) || String(o)); }).join("；");
    speak("选项：" + optSpeech);
  }
  return new Promise(function (resolve) {
    var timer = opts.timeoutMs ? setTimeout(function () { if (AL.pendingAsk && AL.pendingAsk.resolve === resolve) finishAsk({ action: "timeout", text: "" }); }, opts.timeoutMs) : null;
    AL.pendingAsk = { resolve: resolve, options: raw, allowText: opts.allowText !== false, timer: timer, question: opts.question, hint: !!opts.hintChip };
    setStatus("等你回答…"); refreshComposer();
  });
}
function cancelAll() {
  AL.epoch++;
  stopSpeaking(); if (asrListening) abortVoiceInput();
  if (AL.pendingAsk) finishAsk({ action: "cancelled", text: "" });
  if (AL.apiAbort) { try { AL.apiAbort.abort(); } catch (e) {} AL.apiAbort = null; }
  AL.animating = false; AL.thinking = false; AL.lessonRunning = false; AL.apiRunning = false; AL.currentLesson = null;
  removeTyping(); setQuick([]); setStatus(""); refreshComposer();
}
function testApi() {
  saveCfg(); var c = cfg(); var st = $("agent-sstatus"); if (!st) return; st.textContent = "测试中…";
  if (!c.key) { st.textContent = "未填 Key（仍可使用离线互动课）"; return; }
  fetch((c.base || "https://api.deepseek.com").replace(/\/$/, "") + "/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + c.key }, body: JSON.stringify({ model: c.model || "deepseek-chat", max_tokens: 1, messages: [{ role: "user", content: "ping" }] }) })
    .then(function (r) { st.textContent = r.ok ? "✓ 连接正常" : "✗ HTTP " + r.status; })
    .catch(function (e) { st.textContent = "✗ " + e.message; });
}
function defaultQuick() {
  var arr = [{ label: "🎬 传送带互动课", primary: true, run: function () { startConveyorLesson(); } }];
  if (cfg().key) arr.push({ label: "💬 自由提问", run: function () { openPanel(); inputEl.focus(); addMsg("sys", "直接输入物理问题。老师会用 API Agent 回答，并可随时调用画布工具。"); } });
  else arr.push({ label: "🔑 配置 API Key", run: function () { openPanel(); settingsEl.classList.add("show"); } });
  arr.push({ label: "📖 怎么用", run: function () { openPanel(); say("teacher", usageText()); } });
  return arr;
}
function submitText() {
  if (!inputEl || inputEl.disabled) return;
  var text = (inputEl.value || "").trim(); if (!text) return;
  inputEl.value = ""; inputEl.style.height = "auto";
  handleUserText(text);
}
function stopChip() { return { label: "⏹ 停止演示", stop: true, run: function () { cancelAll(); say("sys", "已停止演示。点「🎬 传送带互动课」可以重新开始。"); setQuick(defaultQuick()); refreshComposer(); } }; }
function quietAppPanels() {
  try {
    var sp = document.getElementById("settings-panel");
    if (sp) { if (window.innerWidth <= 1366) sp.classList.remove("show"); else sp.style.display = "none"; }
    var oh = document.getElementById("ov-hint"); if (oh) oh.classList.remove("show");
    var ob = document.getElementById("onboard-modal"); if (ob) ob.classList.remove("show");
  } catch (e) {}
}
function addTrailPoint(b) { if (!b) return; trail.push({ x: b.position.x, y: b.position.y }); if (trail.length > 220) trail.shift(); }
function loadConveyorScene(opts) {
  opts = opts || {}; var p = PL(), G = getGeo();
  if (!p) return null;
  anns = []; hls = {}; hud = null; trail = []; AL.vector = null; quietAppPanels();
  p.pause(); p.setFrictionless(true);
  p.deserialize(makeConveyorScene(opts.stage || "lesson"));
  p.pause(); p.setFrictionless(true);
  p.focusWorld(G.mid.x, G.mid.y - 14, { zoom: opts.zoom || 1.06, offsetX: cameraOffsetX(), duration: 0 });
  addAnn({ x: G.A.x + G.nn.x * G.halfT, y: G.A.y + G.nn.y * G.halfT, text: "A（下端）", color: "#5ad19a" });
  addAnn({ x: G.Bsurf.x, y: G.Bsurf.y, text: "B（上端）\nAB = L = 3.84 m", color: "#5ad19a" });
  addAnn({ x: G.mid.x + G.nn.x * 30, y: G.mid.y + G.nn.y * 30, text: "带面顺时针向上\nv=4.0 m/s，θ=30°", color: "#4da3ff" });
  if (forceStageLabel(opts.stage)) { /* force stage uses its own annotations */ }
  return G;
}
function forceStageLabel(stage) { return stage === "force"; }
function addAnn(a) { anns.push({ bodyId: a.bodyId != null ? String(a.bodyId) : null, x: a.x, y: a.y, text: a.text || "", offsetX: a.offsetX, offsetY: a.offsetY, color: a.color || "#4da3ff" }); }
function clearAllOverlays() { anns = []; hls = {}; hud = null; trail = []; AL.vector = null; }
async function animateTicks(n, speed, onTick, epoch) {
  var p = PL(); p.setPaused(true); speed = clamp(+speed || 1, 0.1, 4);
  var t0 = performance.now(), done = 0, msPer = STEP / speed;
  while (done < n) {
    if (epoch != null && epoch !== AL.epoch) return { cancelled: true, done: done };
    var target = Math.min(n, Math.floor((performance.now() - t0) / msPer) + 1);
    while (done < target) { p.step(); done++; if (onTick) onTick(done); }
    if (epoch != null && epoch !== AL.epoch) return { cancelled: true, done: done };
    if (done < n) await frameWait();
  }
  return { cancelled: false, done: n };
}
async function runConveyorPhase(phase, opts) {
  opts = opts || {}; var p = PL(), M = window.Matter;
  if (!p) throw new Error("页面尚未就绪");
  if (opts.epoch != null && opts.epoch !== AL.epoch) return { ok: false, cancelled: true };
  var G = getGeo(); phase = Number(phase);
  AL.animating = true; refreshComposer(); setQuick([stopChip()]);
  try {
    if (phase === 1) {
      if (opts.ensure !== false) loadConveyorScene({ stage: "lesson" });
      G = getGeo(); p.setPaused(true); p.setFrictionless(true);
      var b = p.byId("工件"); if (!b) throw new Error("当前场景里没有「工件」");
      M.Body.setStatic(b, false); M.Body.setPosition(b, { x: G.startSim.x, y: G.startSim.y }); M.Body.setAngle(b, -G.th); p.setVelocity("工件", 0, 0);
      anns = []; hls = {}; AL.vector = null; trail = []; addTrailPoint(b);
      p.applyForce("工件", 75 * G.tt.x, 75 * G.tt.y);
      var speed = clamp(+opts.speed || 1, 0.1, 4);
      var title = "阶段一 · 摩擦力沿带向上";
      hud = { title: title, lines: ["t = 0.00 s", "v = 0.00 m/s", "位移 = 0.00 m / 3.20 m", "a₁ = 2.50 m/s²"] };
      setStatus("正在演示阶段一：工件以 a₁ = 2.5 m/s² 向上加速…");
      var res = await animateTicks(96, speed, function (done) {
        var bb = p.byId("工件"); if (!bb) return; var kk = compactKin(bb); var tt = done / 60; var s = Math.max(0, alongOf(bb)); addTrailPoint(bb);
        hud = { title: title, lines: ["t = " + tt.toFixed(2) + " s", "v = " + kk.speed.toFixed(2) + " m/s", "位移 = " + s.toFixed(2) + " m / 3.20 m", "a₁ = " + kk.aMag.toFixed(2) + " m/s²"] };
      }, opts.epoch);
      if (res.cancelled) { p.applyForce("工件", 0, 0); throw { cancelled: true }; }
      var b1 = p.byId("工件"); var k1 = compactKin(b1); var along1 = alongOf(b1); addTrailPoint(b1);
      p.applyForce("工件", 0, 0);
      M.Body.setStatic(b1, true); M.Body.setPosition(b1, { x: G.P1block.x, y: G.P1block.y }); M.Body.setVelocity(b1, { x: 0, y: 0 }); M.Body.setAngularVelocity(b1, 0);
      anns = [];
      addAnn({ x: G.A.x + G.nn.x * G.halfT, y: G.A.y + G.nn.y * G.halfT, text: "A（下端）", color: "#5ad19a" });
      addAnn({ x: G.P1surf.x, y: G.P1surf.y, text: "P₁ 等速点\nt₁=1.6 s，已走 3.20 m", color: "#5ad19a" });
      addAnn({ bodyId: "工件", text: "阶段一：f=75 N，沿带向上\nmg sinθ=50 N\na₁=2.5 m/s²", color: "#ffb454" });
      AL.currentLesson = Object.assign(AL.currentLesson || { id: "conveyor" }, { stage: "P1" });
      hud = { title: "阶段一完成 · 到达等速点 P₁", lines: ["t₁ = 1.60 s", "v = 4.00 m/s", "位移 = 3.20 m", "还剩 L−x₁ = 0.64 m"] };
      return { ok: true, phase: 1, t1: 1.6, v: +k1.speed.toFixed(2), aMag: +k1.aMag.toFixed(2), along_m: +along1.toFixed(3), point: "P1", remaining_m: 0.64 };
    }
    if (phase === 2) {
      var b2 = p.byId("工件"); var prep = true;
      if (b2 && b2.isStatic && Math.abs(alongOf(b2) - 3.2) < 0.08) prep = false;
      if (opts.ensure === false && b2) prep = false;
      if (prep || !b2) {
        loadConveyorScene({ stage: "lesson" }); G = getGeo(); b2 = p.byId("工件");
        M.Body.setPosition(b2, { x: G.P1block.x, y: G.P1block.y }); M.Body.setAngle(b2, -G.th); M.Body.setStatic(b2, true); M.Body.setVelocity(b2, { x: 0, y: 0 });
        trail = [{ x: G.startSim.x, y: G.startSim.y }, { x: G.P1block.x, y: G.P1block.y }]; anns = [];
        addAnn({ x: G.A.x + G.nn.x * G.halfT, y: G.A.y + G.nn.y * G.halfT, text: "A（下端）", color: "#5ad19a" });
        addAnn({ x: G.P1surf.x, y: G.P1surf.y, text: "P₁ 等速点（已共速 4.0 m/s）", color: "#5ad19a" });
      }
      p.setPaused(true); p.setFrictionless(true);
      M.Body.setStatic(b2, false); M.Body.setPosition(b2, { x: G.P1block.x, y: G.P1block.y }); M.Body.setAngle(b2, -G.th);
      p.setVelocity("工件", 4 * G.tt.x, 4 * G.tt.y);
      p.applyForce("工件", -30 * G.tt.x, -30 * G.tt.y);
      var speed2 = clamp(+opts.speed || 1, 0.1, 4);
      var title2 = "阶段二 · 与带共减速（静摩擦 30 N）";
      hud = { title: title2, lines: ["t = 0.00 s", "v = 4.00 m/s", "距 B = 0.64 m", "a₂ = 8.00 m/s²（沿带向下）"] };
      setStatus("正在演示阶段二：工件与传送带一起减速，静摩擦力 30 N…");
      var res2 = await animateTicks(12, speed2, function (done) {
        var bb = p.byId("工件"); if (!bb) return; var kk = compactKin(bb); var tt = done / 60; var rem = Math.max(0, 3.84 - alongOf(bb)); addTrailPoint(bb);
        hud = { title: title2, lines: ["t = " + tt.toFixed(2) + " s", "v = " + kk.speed.toFixed(2) + " m/s", "距 B = " + rem.toFixed(2) + " m", "a₂ = " + kk.aMag.toFixed(2) + " m/s²（沿带向下）"] };
      }, opts.epoch);
      if (res2.cancelled) { p.applyForce("工件", 0, 0); throw { cancelled: true }; }
      var bE = p.byId("工件"); var kE = compactKin(bE); var alongE = alongOf(bE);
      p.applyForce("工件", 0, 0);
      M.Body.setStatic(bE, true); M.Body.setPosition(bE, { x: G.Bblock.x, y: G.Bblock.y }); M.Body.setAngle(bE, -G.th); M.Body.setVelocity(bE, { x: 0, y: 0 }); M.Body.setAngularVelocity(bE, 0);
      addTrailPoint(bE);
      anns = [];
      addAnn({ x: G.Bsurf.x, y: G.Bsurf.y, text: "B（上端）", color: "#5ad19a" });
      addAnn({ bodyId: "工件", text: "阶段二：静摩擦 f=30 N，沿带向下\n与带一起以 8 m/s² 减速\n到 B：t₂=0.2 s，v_B=2.4 m/s", color: "#ffb454" });
      AL.vector = null; AL.currentLesson = Object.assign(AL.currentLesson || { id: "conveyor" }, { stage: "B" });
      hud = { title: "到达 B 端 · 全程 t = 1.8 s", lines: ["t₁ + t₂ = 1.6 + 0.2 = 1.80 s", "v_B = 2.40 m/s", "全程位移 = 3.84 m"] };
      return { ok: true, phase: 2, t2: 0.2, vB: 2.4, simSpeed: +kE.speed.toFixed(3), along_m: +alongE.toFixed(3), point: "B", totalTime: 1.8 };
    }
    throw new Error("未知阶段: " + phase);
  } catch (e) {
    if (e && e.cancelled) return { ok: false, cancelled: true };
    throw e;
  } finally {
    if (opts.epoch == null || opts.epoch === AL.epoch) { AL.animating = false; setQuick([]); setStatus(""); refreshComposer(); }
  }
}
async function runForceSweep(opts) {
  opts = opts || {}; var p = PL();
  if (!p) throw new Error("页面尚未就绪");
  if (opts.epoch != null && opts.epoch !== AL.epoch) return { ok: false, cancelled: true };
  AL.animating = true; refreshComposer(); setQuick([stopChip()]); setStatus("正在扫描拉力方向：从沿斜面一直扫到接近垂直斜面…");
  try {
    loadConveyorScene({ stage: "force" }); var G = getGeo(); p.setPaused(true);
    var mu = Math.sqrt(3) / 2, betaMin = Math.atan(mu), Fmin = 150 / Math.sqrt(1 + mu * mu);
    function reqF(beta) { return 150 / (Math.cos(beta) + mu * Math.sin(beta)); }
    function applyVec(beta, isMin) {
      var F = reqF(beta), cp = Math.cos(beta), sp = Math.sin(beta);
      var fx = F * (cp * G.tt.x + sp * G.nn.x), fy = F * (cp * G.tt.y + sp * G.nn.y);
      AL.vector = { bodyId: "工件", fx: fx, fy: fy, label: isMin ? "Fmin ≈ 113.4 N" : "F = " + F.toFixed(1) + " N", color: "#ff5cf0" };
      hud = { title: isMin ? "最小值找到！β≈40.9°，Fmin≈113.4 N" : "第(3)问 · 扫描拉力方向（工件保持静止）", lines: ["β = " + (beta * 180 / Math.PI).toFixed(1) + "°（与斜面夹角）", "F = " + F.toFixed(1) + " N" + (isMin ? "  ← 最短" : ""), "Fmin ≈ 113.4 N，在 β ≈ 40.9°", "沿斜面拉需要 150.0 N"] };
    }
    anns = []; hls = {}; trail = [];
    addAnn({ x: G.A.x + G.nn.x * G.halfT, y: G.A.y + G.nn.y * G.halfT, text: "带卡住：工件从静止出发", color: "#5ad19a" });
    addAnn({ x: G.Bsurf.x, y: G.Bsurf.y, text: "B（上端）", color: "#5ad19a" });
    applyVec(0, false);
    var speed = clamp(+opts.speed || 1, 0.1, 4), duration = 2100 / speed, t0 = performance.now();
    while (true) {
      if (opts.epoch != null && opts.epoch !== AL.epoch) throw { cancelled: true };
      var frac = Math.min(1, (performance.now() - t0) / duration), beta;
      if (frac < 0.58) beta = (frac / 0.58) * 85 * Math.PI / 180;
      else if (frac < 0.86) beta = (85 - ((frac - 0.58) / 0.28) * (85 - 40.893)) * Math.PI / 180;
      else beta = betaMin;
      var hold = frac >= 0.86; applyVec(hold ? betaMin : beta, hold);
      if (frac >= 1) break;
      await frameWait();
    }
    var Nmin = 100 * Math.cos(Math.PI / 6) - Fmin * Math.sin(betaMin), fmin = mu * Nmin;
    AL.vector = { bodyId: "工件", fx: Fmin * (Math.cos(betaMin) * G.tt.x + Math.sin(betaMin) * G.nn.x), fy: Fmin * (Math.cos(betaMin) * G.tt.y + Math.sin(betaMin) * G.nn.y), label: "Fmin ≈ 113.4 N  β≈40.9°", color: "#ff5cf0" };
    anns = [];
    addAnn({ x: G.A.x + G.nn.x * G.halfT, y: G.A.y + G.nn.y * G.halfT, text: "A（下端）", color: "#5ad19a" });
    addAnn({ x: G.Bsurf.x, y: G.Bsurf.y, text: "B（上端）", color: "#5ad19a" });
    addAnn({ bodyId: "工件", text: "最小拉力：Fmin=300√7/7≈113.4 N\n与斜面成 β=arctan μ≈40.9° 斜向上\nFcosβ=600/7≈85.7 N；Fsinβ≈74.2 N\nN≈12.4 N，f=μN≈10.7 N", color: "#b18cff" });
    hud = { title: "最小值找到！β≈40.9°，Fmin≈113.4 N", lines: ["Fmin = 300/√7 ≈ 113.4 N", "Fcosβ = 85.7 N，N = 12.4 N", "f = μN ≈ 10.7 N", "合力 = 85.7 − 50 − 10.7 = 25 N"] };
    AL.currentLesson = Object.assign(AL.currentLesson || { id: "conveyor" }, { stage: "forceMin" });
    return { ok: true, Fmin: +Fmin.toFixed(2), betaDeg: +(betaMin * 180 / Math.PI).toFixed(1), Fparallel: 150, N: +Nmin.toFixed(2), friction: +fmin.toFixed(2), netUp: 25 };
  } catch (e) {
    if (e && e.cancelled) return { ok: false, cancelled: true };
    throw e;
  } finally {
    if (opts.epoch == null || opts.epoch === AL.epoch) { AL.animating = false; setQuick([]); setStatus(""); refreshComposer(); }
  }
}
function compactState() {
  var p = PL(); if (!p) return null;
  var out = { paused: p._debug ? !p._debug().running : true, bodies: [] };
  p.bodies().forEach(function (b) {
    if (b.isSensor) return;
    var k = compactKin(b);
    out.bodies.push({ id: b.id, label: b.label, x: +(b.position.x / LC().PX_PER_M).toFixed(2), y: +(-b.position.y / LC().PX_PER_M).toFixed(2), vx: k.vx, vy: -k.vy, speed: k.speed, a: k.aMag, static: !!b.isStatic });
  });
  return out;
}
function localSceneExplanation() {
  var p = PL(), LC0 = LC(); if (!p) return "页面还没准备好。";
  var bodies = p.bodies().filter(function (b) { return !b.isStatic && !b.isSensor && b.label !== "地面" && b.label !== "ground"; });
  if (!bodies.length) bodies = p.bodies().filter(function (b) { return !b.isSensor && b.label !== "地面" && b.label !== "ground"; });
  if (!bodies.length) return "当前画布上没有可分析的物体。点「🎬 传送带互动课」可以加载一个动态场景。";
  var b = bodies[0], k = compactKin(b), g = p.engine().gravity.y * LC0.G0;
  var ad = ((p.getScene && p.getScene().extra) || {}).airDrag || { on: false, k: 0.5, model: "linear" };
  var fs = LC0.analyzeForces(p.engine(), b, { g: g, accel: b.plugin && b.plugin._accel, dragOn: !!ad.on, dragK: (ad.k || 0) * (ad.perMass === false ? 1 : b.mass), dragModel: ad.model || "linear" }).filter(function (f) { return f.mag > 0.3; });
  var lines = ["我先就当前画布做个离线观察：", "物体 **" + b.label + "**：速度 " + k.speed.toFixed(2) + " m/s，加速度 " + k.aMag.toFixed(2) + " m/s²。", "受力：" + (fs.length ? fs.map(function (f) { return f.label + "=" + f.mag.toFixed(1) + " N"; }).join("、") : "暂无") + "。", "更完整的自由问答需要 API Key；点「🎬 传送带互动课」可以直接体验逐步动态讲解。"];
  return lines.join("\n");
}
async function askChoice(spec, epoch) {
  var tries = 0;
  while (true) {
    if (epoch !== AL.epoch) return null;
    var q = tries === 0 ? spec.question : "再想一想：" + spec.question;
    var res = await ask({ question: q, options: spec.options, hintChip: true, allowText: true, timeoutMs: 600000 });
    if (epoch !== AL.epoch || res.action === "cancelled") return null;
    if (res.action === "timeout") return { timeout: true };
    if (res.action === "hint" || (res.action === "text" && /提示|不知道|不会|没思路|想不出|不懂/.test(res.text || ""))) { say("teacher", spec.hint); continue; }
    var ok = false;
    if (res.action === "option" && res.index === spec.correctIndex) ok = true;
    else if (res.action === "text") {
      var raw = String(res.text || "").toLowerCase(), norm = raw.replace(/\s|，|,|。|\.|；|;/g, "");
      if (spec.number != null) { var m = norm.match(/-?\d+(?:\.\d+)?/); if (m && Math.abs(parseFloat(m[0]) - spec.number) < 0.06) ok = true; }
      if (!ok && (spec.accept || []).some(function (k) { return norm.indexOf(String(k).toLowerCase()) >= 0; })) ok = true;
    }
    if (ok) { say("teacher", spec.correctText); return { correct: true }; }
    if (res.action === "text" && /跳过|直接说|告诉我|给答案/.test(res.text || "")) { say("teacher", "这一问的答案是 **" + spec.options[spec.correctIndex] + "**。" + spec.hint); return { revealed: true }; }
    tries++;
    if (tries >= 2) { say("teacher", "没关系，这个点确实容易绕。正确的是 **" + spec.options[spec.correctIndex] + "**。"); say("teacher", spec.hint); return { revealed: true }; }
    say("teacher", "再想一想～ " + spec.hint);
  }
}
async function startConveyorLesson() {
  cancelAll(); var epoch = AL.epoch; openPanel();
  AL.lessonRunning = true; AL.currentLesson = { id: "conveyor", stage: "intro", startedAt: Date.now() }; AL.lastSummary = null;
  refreshComposer(); setQuick([stopChip()]); setStatus("正在搭建传送带场景…");
  say("teacher", "我们来做这道倾斜传送带题。先搭好场景：A 在下端、B 在上端，带面顺时针向上运动；`θ=30°`，`L=3.84 m`，`v=4.0 m/s`，`m=10 kg`，`μ=√3/2`，`g=10 m/s²`。\n工件轻放在 A 端，现在它在画布上真的停在那里。");
  loadConveyorScene({ stage: "lesson" });
  AL.currentLesson.stage = "q1";
  await sleep(280); if (epoch !== AL.epoch) return;
  var r = await askChoice({
    question: "第 1 步：工件刚轻放到 A 端时初速度为 0，而带面在向上运动。工件相对传送带向哪个方向滑？",
    options: ["沿带向下", "沿带向上"], correctIndex: 0, accept: ["向下", "向下滑", "往下"],
    hint: "比较一下此刻的速度：工件 0，带面向上。以带面为参考，工件在往哪边退？",
    correctText: "对！工件相对带向下滑，所以带对工件的滑动摩擦力沿带 **向上**。"
  }, epoch);
  if (epoch !== AL.epoch || !r) return; if (r.timeout) return lessonTimeout();
  say("teacher", "沿斜面分解一下：\n• 摩擦力 `f=μmgcosθ=(√3/2)×10×10×(√3/2)=75 N`，沿带向上；\n• 重力沿斜面向下的分量 `mg sinθ=10×10×0.5=50 N`。\n两者方向相反，所以合力沿带向上。");
  AL.currentLesson.stage = "q2";
  r = await askChoice({
    question: "第 2 步：沿斜面向上为正，工件的加速度是多少？",
    options: ["2.5 m/s²", "12.5 m/s²", "7.5 m/s²"], correctIndex: 0, number: 2.5, accept: ["2.5米每二次方秒"],
    hint: "先用牛顿第二定律：`ma₁=f−mg sinθ=75−50=25 N`，再除以质量 10 kg。",
    correctText: "正确！`a₁=(75−50)/10=2.5 m/s²`，方向沿斜面向上。"
  }, epoch);
  if (epoch !== AL.epoch || !r) return; if (r.timeout) return lessonTimeout();
  say("teacher", "光看公式不够直观，我们让工件真的动起来。它从静止开始以 `2.5 m/s²` 加速，直到与带等速 `4.0 m/s`。注意看画面上方的实时数据 HUD。");
  AL.currentLesson.stage = "phase1";
  var ph1 = await runConveyorPhase(1, { epoch: epoch, ensure: false, speed: 0.8 });
  if (epoch !== AL.epoch) return; if (ph1 && ph1.cancelled) return;
  say("teacher", "看到了吗？1.6 s 时工件到达 **P₁**，速度正好 4.0 m/s。\n计算核对：`t₁=v/a₁=4/2.5=1.6 s`，`x₁=v²/(2a₁)=3.2 m`，离 B 端还剩 `3.84−3.2=0.64 m`。");
  AL.currentLesson.stage = "q3";
  r = await askChoice({
    question: "第 3 步：等速瞬间，传送带突然以 8 m/s² 顺时针减速。工件会立刻相对带向上滑、摩擦力变成 75 N 吗？",
    options: ["会，立即相对带向上滑", "不一定，先试能不能一起减速"], correctIndex: 1, accept: ["不一定", "一起", "共速", "不滑", "不相对", "先试", "不会", "试试", "可能", "一起减速"],
    hint: "假设工件和带一起以 8 m/s² 减速，算算需要多大的摩擦力；再和最大静摩擦力 75 N 比较。",
    correctText: "对，先别急着判滑动！一起减速需要的摩擦力只有 30 N，小于最大静摩擦 75 N，所以它们一起减速、不打滑。"
  }, epoch);
  if (epoch !== AL.epoch || !r) return; if (r.timeout) return lessonTimeout();
  say("teacher", "算给你看：取沿斜面向下为正，假设一起减速：`mg sinθ+f=ma₂`，所以 `f=10×8−50=30 N`，方向沿带向下。`30 N < 75 N`，静摩擦足够，工件与带一起以 8 m/s² 减速。下面继续让画面动起来。");
  AL.currentLesson.stage = "phase2";
  var ph2 = await runConveyorPhase(2, { epoch: epoch, ensure: false, speed: 0.45 });
  if (epoch !== AL.epoch) return; if (ph2 && ph2.cancelled) return;
  say("teacher", "到 B 端了！剩余 0.64 m：`0.64=4t₂−½×8×t₂²`，即 `4t₂²−4t₂+0.64=0`，解得 `t₂=0.2 s` 或 0.8 s。带减速到零只需 0.5 s，所以取 `t₂=0.2 s`。\n总时间 `t=t₁+t₂=1.6+0.2=1.8 s`；到 B 时 `v_B=4−8×0.2=2.4 m/s`。");
  AL.currentLesson.stage = "q4";
  r = await askChoice({
    question: "第 4 步：若传送带因故障卡住，要让静止工件以 a₁=2.5 m/s² 从 A 运动到 B，所需拉力的最小值是多少？先判断方向：拉力沿斜面时最小吗？",
    options: ["沿斜面向上时最小", "不，斜向上更小：与斜面成 β=arctan μ≈40.9°"], correctIndex: 1, accept: ["斜向上", "斜着", "40.9", "不沿", "不一定", "角度", "arctan", "斜拉", "斜上"],
    hint: "设拉力与斜面成 β 角斜向上，它的垂直分量会减小正压力，从而减小摩擦力。写出 F(β) 后求分母的最大值。",
    correctText: "对！斜向上拉时，垂直分量减小了正压力，摩擦力随之减小。"
  }, epoch);
  if (epoch !== AL.epoch || !r) return; if (r.timeout) return lessonTimeout();
  say("teacher", "推导：设拉力与斜面成 β 斜向上，`N=mgcosθ−Fsinβ`，沿斜面 `Fcosβ−mgsinθ−μN=ma₁`。\n代入整理：`F(cosβ+μsinβ)=150 N`。由辅助角公式，`cosβ+μsinβ` 的最大值是 `√(1+μ²)=√7/2`，在 `tanβ=μ` 时取到。\n所以 `β=arctan(√3/2)≈40.9°`，`Fmin=150/(√7/2)=300/√7≈113.4 N`。\n现在看紫色力矢量扫过不同方向——箭头最短的地方就是最小值。");
  AL.currentLesson.stage = "force";
  var sw = await runForceSweep({ epoch: epoch, speed: 0.8 });
  if (epoch !== AL.epoch) return; if (sw && sw.cancelled) return;
  say("teacher", "校核一下这个最小值：`N≈12.4 N>0` 没离开斜面，`f=μN≈10.7 N`；沿斜面分量 `Fcosβ≈85.7 N`，合力 `85.7−50−10.7=25 N=ma₁`，正好。若把拉力沿斜面，则需要 `50+75+25=150 N`，比 113.4 N 大，所以不是最小。");
  var summary = "**答案汇总**\n(1) `a₁=2.5 m/s²`，沿斜面向上；t₁=1.6 s，位移 3.2 m。\n(2) 共速后为静摩擦力 `f=30 N`，方向沿斜面向下；总时间 `t=1.8 s`，v_B=2.4 m/s。\n(3) 最小拉力 `Fmin=300√7/7 N≈113.4 N`，方向与斜面成 `β≈40.9°` 斜向上。";
  AL.lastSummary = summary;
  say("teacher", "互动课完成 🎉 " + summary + "\n还有哪里想再听一遍？可以点「🔁 再做一遍」，或直接问我。");
  AL.lessonRunning = false; AL.currentLesson = { id: "conveyor", stage: "done", done: true };
  refreshComposer(); setStatus("") ;
  setQuick([{ label: "🔁 再做一遍", primary: true, run: function () { startConveyorLesson(); } }, { label: cfg().key ? "💬 还有问题，直接输入" : "🔑 解锁自由提问", run: function () { openPanel(); if (cfg().key) inputEl.focus(); else settingsEl.classList.add("show"); } }, { label: "📖 怎么用", run: function () { say("teacher", usageText()); } }]);
}
function lessonTimeout() { cancelAll(); say("sys", "等了一会儿没收到回答，互动课先暂停了。想继续时再点「🎬 传送带互动课」就好。"); setQuick(defaultQuick()); refreshComposer(); }
/* __PART3B__ */
function stopThinkingChip() { return { label: "⏹ 停止", stop: true, run: function () { cancelAll(); say("sys", "已停止。"); setQuick(defaultQuick()); refreshComposer(); } }; }
function handleUserText(text) {
  var t = text.trim(); if (!t) return;
  stopSpeaking();
  if (/^(停止|停止演示|停|取消|结束|stop)[!！。.\s]*$/i.test(t)) { if (AL.pendingAsk) addMsg("user", t); cancelAll(); addMsg("sys", "已停止演示。"); setQuick(defaultQuick()); refreshComposer(); return; }
  if (/^(重来|重新开始|重播|重置演示)[!！。.\s]*$/i.test(t)) { if (AL.pendingAsk) addMsg("user", t); cancelAll(); startConveyorLesson(); return; }
  if (AL.pendingAsk) { addMsg("user", t); finishAsk({ action: "text", text: t }); return; }
  if (AL.lessonRunning || AL.animating || AL.thinking) { addMsg("sys", "正在演示/思考中，稍等一下；输入「停止」可以结束当前演示。"); return; }
  addMsg("user", t);
  if (cfg().key) runApiAgent(t); else localReply(t);
}
function localReply(text) {
  var t = String(text || "").trim();
  if (/传送带|conveyor|互动课|开始演示|开始上课|带我学|讲课/i.test(t)) { startConveyorLesson(); return; }
  if (/答案|总结|结果/.test(t) && AL.lastSummary) { say("teacher", "这次互动课的答案：\n" + AL.lastSummary); setQuick(defaultQuick()); return; }
  if (/当前场景|讲解|受力|解释|分析/.test(t)) { say("teacher", localSceneExplanation()); setQuick(defaultQuick()); return; }
  if (/怎么用|帮助|help|你好|hi|hello/i.test(t)) { say("teacher", usageText()); setQuick(defaultQuick()); return; }
  if (/继续|下一步|然后呢|接下来/.test(t)) { say("teacher", "互动课会自动一步步推进；如果想从头再看，点下面「🎬 传送带互动课」。遇到提问时直接点选项或打字回答即可。"); setQuick(defaultQuick()); return; }
  say("teacher", "我现在是**离线互动模式**，最擅长带你做「🎬 传送带互动课」：工件会真的动起来，我会在关键处停下来提问。\n如果你想自由追问任意物理问题，点右上角 **⚙** 填入 DeepSeek / OpenAI 兼容 API Key，就能开启 API Agent 自由对话。");
  setQuick(defaultQuick());
}
function resetChat() {
  cancelAll(); AL.apiMessages = []; AL.apiSummary = ""; AL.lastSummary = null; AL.currentLesson = null;
  stopSpeaking(); if (asrListening) abortVoiceInput();
  if (threadEl) threadEl.innerHTML = ""; clearAllOverlays(); removeTyping();
  updateBadge(); addMsg("teacher", greetingText(), { speak: false, open: false });
  setQuick(defaultQuick()); refreshComposer();
}
function canvasBrief() {
  try {
    var st = compactState() || { bodies: [] };
    return JSON.stringify({ running: st.paused ? false : true, bodies: st.bodies.map(function (b) { return { label: b.label, x: b.x, y: b.y, v: b.speed, a: b.a, static: b.static }; }), chatLesson: AL.currentLesson ? { id: AL.currentLesson.id, stage: AL.currentLesson.stage } : null });
  } catch (e) { return ""; }
}
var TOOL_DEFS = [
  { type: "function", function: { name: "load_conveyor_scene", description: "加载动态传送带题场景（工件停在 A 端、暂停、摩擦力等效为沿斜面恒力）。", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "run_conveyor_phase", description: "在画布上动态演示传送带：phase=1 工件以 2.5 m/s² 加速 1.6 s 到 P₁；phase=2 与传送带一起以 8 m/s² 减速 0.2 s 到 B（若未在 P₁ 会自动准备）。画面实时运动并显示数据 HUD。", parameters: { type: "object", properties: { phase: { type: "integer", enum: [1, 2] }, speed: { type: "number", description: "播放倍速 0.1~4，默认 1" } }, required: ["phase"] } } },
  { type: "function", function: { name: "run_force_sweep", description: "重置为带卡住的最小拉力演示：工件静止在 A，紫色力矢量 F 的方向从沿斜面扫到接近垂直斜面，实时显示不同 β 所需的拉力大小，最后停在最小值 β≈40.9°、F≈113.4 N。", parameters: { type: "object", properties: { speed: { type: "number" } } } } },
  { type: "function", function: { name: "show", description: "在画布上显示/替换标注气泡和高亮，并可移动镜头。", parameters: { type: "object", properties: { clear: { type: "boolean" }, replace: { type: "boolean" }, annotations: { type: "array", items: { type: "object", properties: { bodyId: { type: "string" }, x: { type: "number" }, y: { type: "number" }, text: { type: "string" }, color: { type: "string" } }, required: ["text"] } }, highlights: { type: "array", items: { type: "object", properties: { bodyId: { type: "string" }, label: { type: "string" }, color: { type: "string" } }, required: ["bodyId"] } }, focus: { type: "object", properties: { bodyId: { type: "string" }, x: { type: "number" }, y: { type: "number" }, zoom: { type: "number" } } } } } } },
  { type: "function", function: { name: "simulate", description: "对当前场景某物体施加恒力并推进仿真 ms 毫秒（画布可见播放），返回该物体最终运动学与位置。用于非传送带的其它场景。", parameters: { type: "object", properties: { bodyId: { type: "string" }, fx: { type: "number", description: "水平恒力 N，向右为正" }, fy: { type: "number", description: "竖直恒力 N，向上为正（例如想向上拉物体传正数）" }, ms: { type: "number", description: "仿真毫秒数，1~60000" }, speed: { type: "number" }, clearForce: { type: "boolean" } }, required: ["ms"] } } },
  { type: "function", function: { name: "load_preset", description: "加载内置物理教学预设场景（如 ramp、projectile、pendulum、atwood-g 等）。", parameters: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } } },
  { type: "function", function: { name: "load_template", description: "按参数加载题目模板（tpl-ramp、tpl-projectile、tpl-pendulum、tpl-curve）。", parameters: { type: "object", properties: { id: { type: "string" }, params: { type: "object" } }, required: ["id"] } } },
  { type: "function", function: { name: "get_state", description: "读取当前画布物体、速度、加速度与课程状态。", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "ask_student", description: "向学生显示一个问题并等待其回答（支持选项按钮与自由输入）。返回 {action, answer, index}。一次只问一个问题。", parameters: { type: "object", properties: { question: { type: "string" }, options: { type: "array", items: { type: "string" }, description: "2~4 个选项，可省略；学生总可自由输入" }, allowText: { type: "boolean" }, timeoutMs: { type: "number" } }, required: ["question"] } } }
];
var SYSTEM_PROMPT = [
  "你是 Physics-Lab 的物理教学 Agent（高中物理，中文）。你可以实时操作网页画布，并用聊天一步步指导学生。",
  "教学原则：",
  "1. 一次只推进一小步：先问一个短问题或给一个提示，等学生回答后再继续。不要一口气把完整解答和所有答案全部倒出来。",
  "2. 画布是动态教具。学生问传送带题时，优先按这个节奏：调用 load_conveyor_scene → 简短说明并 ask_student 问相对运动方向 → 解释受力后调用 run_conveyor_phase(1) 让工件动起来 → 解释数据并问共速后如何 → 调用 run_conveyor_phase(2) → 问时间并解释 → 问第(3)问思路并调用 run_force_sweep。每次动画后根据工具返回的真实数值讲解。",
  "3. 问题要用 ask_student 工具提出（界面会自动显示问题和选项按钮并等待）；不要在普通文本里提问后自己继续，也不要重复问同一个问题。",
  "4. 学生答错时先给提示，再给一次机会；仍然不会就直接讲解，但语气要鼓励。答对时复述关键物理依据。",
  "5. 每次工具调用后，用 2~4 句短句解释你观察到什么，再进入下一步。公式用纯文本或反引号，不用复杂 LaTeX。",
  "6. 学生只是问一个概念时可以直接回答，不必强行调用工具；需要演示或涉及当前画布时再调用工具。",
  "7. 如果 ask_student 返回 action=timeout，就简短总结并告诉学生可以随时继续；返回 cancelled 时停止。"
].join("\n");
function toolLabel(n) {
  var m = { load_conveyor_scene: "加载传送带场景", run_conveyor_phase: "动态演示传送带", run_force_sweep: "扫描拉力方向", show: "画布标注", simulate: "运行动态仿真", load_preset: "加载场景", load_template: "加载题目模板", get_state: "读取状态", ask_student: "向学生提问" };
  return m[n] || n;
}
function focusFromArgs(f) {
  if (!f) return false; var p = PL();
  if (f.bodyId) return focusBodySafe(f.bodyId, f.zoom, f.duration);
  if (f.x != null && f.y != null) return focusWorldSafe(+f.x, +f.y, f.zoom, f.duration);
  return false;
}
async function executeApiTool(name, args, epoch) {
  args = args || {}; var p = PL(), LC0 = LC();
  if (name === "ask_student") {
    var r = await ask({ question: args.question, options: args.options, allowText: args.allowText !== false, timeoutMs: args.timeoutMs || 180000 });
    return { action: r.action, answer: r.text || "", index: r.index == null ? null : r.index };
  }
  if (name === "load_conveyor_scene") {
    loadConveyorScene({ stage: "lesson" }); AL.currentLesson = { id: "conveyor", stage: "scene" };
    return { ok: true, labels: p.bodies().map(function (b) { return b.label; }), note: "工件在 A 端静止；传送带量：θ=30°, L=3.84 m, v=4.0 m/s, m=10 kg, μ=√3/2, g=10 m/s²" };
  }
  if (name === "run_conveyor_phase") {
    var ph = Number(args.phase) === 2 ? 2 : 1;
    return await runConveyorPhase(ph, { speed: args.speed || 1, epoch: epoch });
  }
  if (name === "run_force_sweep") return await runForceSweep({ speed: args.speed || 1, epoch: epoch });
  if (name === "show") {
    if (args.clear) { anns = []; hls = {}; }
    if (Array.isArray(args.annotations)) { if (args.replace !== false) anns = []; args.annotations.forEach(function (a) { addAnn(a); }); }
    if (Array.isArray(args.highlights)) { if (args.replace !== false) hls = {}; args.highlights.forEach(function (h) { hls[String(h.bodyId)] = { color: h.color || "#ffb454", label: h.label || "" }; }); }
    if (args.focus) focusFromArgs(args.focus);
    return { ok: true, annotations: anns.length, highlights: Object.keys(hls).length };
  }
  if (name === "load_preset") {
    if (!LC0.PRESETS.some(function (x) { return x.id === args.id; })) return { error: "未知预设: " + args.id };
    clearAllOverlays(); p.loadPreset(args.id); p.setPaused(true); return { ok: true, preset: args.id, labels: p.bodies().map(function (b) { return b.label; }) };
  }
  if (name === "load_template") {
    if (!LC0.TEMPLATES.some(function (x) { return x.id === args.id; })) return { error: "未知模板: " + args.id };
    clearAllOverlays(); p.loadTemplate(args.id, args.params || {}); p.setPaused(true); return { ok: true, template: args.id };
  }
  if (name === "get_state") return { chat: publicState(), canvas: compactState() };
  if (name === "simulate") {
    var b = findBody(args.bodyId || ""); if (!b) return { error: "未找到物体: " + args.bodyId };
    p.setPaused(true);
    // facade.applyForce 使用 Matter 世界坐标（y 向下），本工具 schema 的 fy 约定向上为正，故取反转换
    if (args.fx != null || args.fy != null) p.applyForce(b.id, Number(args.fx) || 0, -(Number(args.fy) || 0));
    var msRaw = Number(args.ms) || 1000, n = clamp(Math.round(msRaw / STEP), 1, 3600), speed = clamp(Number(args.speed) || 1, 0.1, 4);
    var wasAnim = AL.animating; AL.animating = true; refreshComposer(); setQuick([stopChip()]); setStatus("正在演示仿真…");
    try {
      var res = await animateTicks(n, speed, function (done) { var kk = compactKin(b); hud = { title: "仿真 · " + (args.label || b.label || "物体"), lines: ["t = " + (done / 60).toFixed(2) + " s", "v = " + kk.speed.toFixed(2) + " m/s", "a = " + kk.aMag.toFixed(2) + " m/s²"] }; }, epoch);
      if (res.cancelled) return { ok: false, cancelled: true };
      if (args.clearForce) p.applyForce(b.id, 0, 0);
      var k = compactKin(b);
      hud = { title: "仿真结果 · " + (args.label || b.label || "物体"), lines: ["t = " + (n / 60).toFixed(2) + " s", "v = " + k.speed.toFixed(2) + " m/s", "a = " + k.aMag.toFixed(2) + " m/s²"] };
      return { ok: true, body: b.label, kinematics: k, positionM: { x: +(b.position.x / LC0.PX_PER_M).toFixed(2), y: +(-b.position.y / LC0.PX_PER_M).toFixed(2) } };
    } finally { if (epoch == null || epoch === AL.epoch) { AL.animating = wasAnim; setQuick([]); setStatus(""); refreshComposer(); } }
  }
  return { error: "未知工具: " + name };
}
// §47.6：按用户轮次裁剪，不拆散 tool_calls 和对应结果；旧轮只保留问答摘录。
function commitApiTurn(turn) {
  var history = AL.apiMessages.concat(turn);
  var starts = [];
  history.forEach(function (m, i) { if (m.role === "user") starts.push(i); });
  if (starts.length > 2) {
    var cut = starts[starts.length - 2];
    function excerpt(m) { return String(m.content || "").replace(/\s+/g, " ").trim().slice(0, 100); }
    var line = "问：" + excerpt(history[0]) + "；答：" + excerpt(history[cut - 1]);
    AL.apiSummary = AL.apiSummary.split("\n").concat(line).filter(Boolean).slice(-4).join("\n");
    history = history.slice(cut);
  }
  AL.apiMessages = history;
}
async function runApiAgent(text) {
  cancelAll(); var epoch = AL.epoch; openPanel();
  AL.apiRunning = true; AL.thinking = true; AL.apiAbort = new AbortController();
  refreshComposer(); setQuick([stopThinkingChip()]); setStatus("老师正在思考…"); showTyping();
  // 当前轮仅在拿到最终回答后提交，取消、异常或超限均不污染下一次请求。
  var c = cfg(), turn = [{ role: "user", content: text }];
  var prior = AL.apiMessages.slice();
  if (AL.apiSummary && prior.length) {
    prior[0] = Object.assign({}, prior[0], { content: "[更早的课堂摘录，仅供参考，场景以当前画布为准]\n" + AL.apiSummary + "\n[提问] " + prior[0].content });
  }
  try {
    for (var iter = 0; iter < 8; iter++) {
      if (epoch !== AL.epoch) return;
      var sys = { role: "system", content: SYSTEM_PROMPT + "\n\n[当前画布] " + canvasBrief() };
      var body = { model: c.model || "deepseek-chat", messages: [sys].concat(prior, turn), tools: TOOL_DEFS, tool_choice: "auto", temperature: 0.4, stream: false };
      var resp = await fetch((c.base || "https://api.deepseek.com").replace(/\/$/, "") + "/chat/completions", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + c.key }, body: JSON.stringify(body), signal: AL.apiAbort.signal });
      if (!resp.ok) { var errText = ""; try { errText = (await resp.text()).slice(0, 160); } catch (e2) {} throw new Error("HTTP " + resp.status + (errText ? " " + errText : "")); }
      var data = await resp.json(); if (epoch !== AL.epoch) return;
      var msg = data.choices && data.choices[0] && data.choices[0].message; if (!msg) throw new Error("空响应");
      removeTyping(); turn.push(msg);
      if (msg.content && String(msg.content).trim()) addMsg("teacher", String(msg.content).trim());
      if (msg.tool_calls && msg.tool_calls.length) {
        for (var ti = 0; ti < msg.tool_calls.length; ti++) {
          if (epoch !== AL.epoch) return;
          var tc = msg.tool_calls[ti], args = {}; try { args = JSON.parse(tc.function.arguments || "{}"); } catch (e3) {}
          setStatus("正在操作画布：" + toolLabel(tc.function.name) + "…");
          var result = await executeApiTool(tc.function.name, args, epoch);
          if (epoch !== AL.epoch) return;
          turn.push({ role: "tool", tool_call_id: tc.id, content: JSON.stringify(result) });
        }
        setStatus("老师正在思考…"); setQuick([stopThinkingChip()]); showTyping();
        continue;
      }
      if (epoch === AL.epoch) commitApiTurn(turn);
      return;
    }
    addMsg("sys", "本轮工具调用已达上限，请缩小问题范围后重试。");
  } catch (e) {
    if (epoch !== AL.epoch) return;
    removeTyping(); addMsg("sys", "API 调用失败：" + ((e && e.message) || e) + "。先用本地模式回应。");
    localReply(text);
  } finally {
    if (epoch === AL.epoch) { removeTyping(); AL.apiRunning = false; AL.thinking = false; AL.apiAbort = null; setStatus(""); setQuick(defaultQuick()); refreshComposer(); }
  }
}
function overlayAnnotate(a) {
  a = a || {}; if (a.clear) { anns = []; return { delivered: true, cleared: true, count: 0 }; }
  if (a.replace) anns = [];
  addAnn(a); return { delivered: true, count: anns.length };
}
function overlayHighlight(h) {
  h = h || {}; if (!h.bodyId) throw new Error("缺少 bodyId"); if (!findBody(h.bodyId)) throw new Error("未找到物体: " + h.bodyId);
  if (h.on === false) delete hls[String(h.bodyId)]; else hls[String(h.bodyId)] = { color: h.color || "#ffb454", label: h.label || "" };
  return { delivered: true, bodyId: h.bodyId, on: h.on !== false, active: Object.keys(hls).length };
}
function overlayFocus(f) { f = f || {}; var ok = focusFromArgs(f); return { delivered: true, ok: ok, ...(f.bodyId ? { bodyId: f.bodyId } : {}), ...(f.x != null ? { x: f.x, y: f.y } : {}), ...(f.zoom != null ? { zoom: f.zoom } : {}) }; }
function publicState() {
  var st = compactState() || { bodies: [], paused: true };
  return { open: AL.open, busy: !!(AL.thinking || AL.animating), lessonRunning: AL.lessonRunning, lesson: AL.currentLesson, awaitingStudent: !!AL.pendingAsk, pendingQuestion: AL.pendingAsk ? AL.pendingAsk.question : null, quick: AL.quick.map(function (q) { return q.label; }), apiConfigured: !!cfg().key, model: cfg().model || "deepseek-chat", bodies: st.bodies, paused: st.paused, overlay: { annotations: anns.length, highlights: Object.keys(hls).length, hud: !!hud, vector: !!AL.vector }, voice: { ttsAvailable: VO.ttsAvailable, ttsOn: VO.on, speaking: VO.speakingCount > 0, asrAvailable: VO.srAvailable, listening: asrListening }, viewport: { w: window.innerWidth, h: window.innerHeight } };
}
function stopAllPublic() { cancelAll(); setQuick(defaultQuick()); refreshComposer(); }
window.AgentLab = {
  open: openPanel, close: closePanel, toggle: togglePanel, isOpen: function () { return AL.open; },
  say: function (role, text, opts) { return say(role || "teacher", text, opts); },
  ask: ask, cancelAsk: function () { if (AL.pendingAsk) finishAsk({ action: "cancelled", text: "" }); },
  loadConveyorScene: loadConveyorScene, runConveyorPhase: runConveyorPhase, runForceSweep: runForceSweep, simulate: function (args) { return executeApiTool("simulate", args, AL.epoch); },
  startLesson: startConveyorLesson, stop: stopAllPublic, resetChat: resetChat,
  annotate: overlayAnnotate, highlight: overlayHighlight, focus: overlayFocus, clearOverlays: function () { clearAllOverlays(); return true; }, clearAnnotations: function () { anns = []; return true; }, clearHighlights: function () { hls = {}; return true; }, setHud: function (h) { hud = h || null; return true; },
  cameraOffsetX: cameraOffsetX, getState: publicState, greeting: greetingText,
  speak: function (text, opts) { return speak(text, Object.assign({ force: true }, opts || {})); }, toggleTts: toggleTts, setTtsOn: setTtsOn,
  startVoiceInput: startVoiceInput, stopVoiceInput: stopVoiceInput, toggleVoiceInput: toggleVoiceInput,
  _voice: VO,
  _internal: { state: AL, geo: getGeo, makeScene: makeConveyorScene, askChoice: askChoice, executeTool: executeApiTool }
};
function initAll() {
  if (AL.initialised) return;
  if (!window.PhysicsLab || !window.LabCore) { setTimeout(initAll, 80); return; }
  initUI();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(initAll, 0); });
else setTimeout(initAll, 0);
})();
