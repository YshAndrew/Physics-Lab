// M45 讲题引擎回归：@@ 指令解析 / 执行 / 内置脚本 / 与 MCP 讲解口径一致
import assert from 'node:assert/strict';
import AICoach from '../src/ai-coach.js';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

/* 1) 解析：分步 + 动作 + 学生可见文字 */
const raw = [
  '@@step 先看清场景',
  '@@pause',
  '@@focus 滑块',
  '只有重力是"天生"的。',
  '',
  '@@step 重力 G',
  '@@highlight 滑块',
  '@@note 滑块|G=mg，竖直向下',
  'G=mg，方向竖直向下。',
].join('\n');
const p = AICoach.parse(raw);
ok(p.steps.length === 2, `两条 @@step 应切出 2 步（实际 ${p.steps.length}）`);
ok(p.steps[0].actions.map(a => a.type).join(',') === 'pause,focus', '第 1 步动作应为 pause,focus');
ok(p.steps[1].actions.map(a => a.type).join(',') === 'highlight,note', '第 2 步动作应为 highlight,note');
ok(p.steps[1].actions[1].label === '滑块' && p.steps[1].actions[1].text === 'G=mg，竖直向下', 'note 的"标签|文字"必须正确拆分');
ok(!p.plain.includes('@@'), '学生可见文字里绝不能残留 @@ 指令');
ok(p.hasSteps && p.unknown === 0, 'hasSteps=true 且无未知指令');

/* 2) 只解析不显示：无指令文本走"普通消息"分支 */
const plain = AICoach.parse('只有一段解释，没有指令。');
ok(plain.hasSteps === false && plain.plain === '只有一段解释，没有指令。', '纯文字回答不应被当成分步卡');

/* 3) 未知指令被忽略但不吞掉正文 */
const unk = AICoach.parse('@@teleport 月球\n正文仍在');
ok(unk.unknown === 1 && unk.plain === '正文仍在', '未知指令应计数并跳过，正文保留');

/* 4) 数值夹取：@@advance 超上限/非数字都安全 */
const adv = AICoach.parse('@@step A\n@@advance 99999\n@@advance abc');
ok(adv.steps[0].actions[0].ms === 3000, 'advance 上限 3000ms');
ok(adv.steps[0].actions[1].ms === 600, 'advance 非数字回落 600ms');

/* 5) 执行：找不到物体要静默失败（不抛错），其余照常执行 */
const called = [];
const host = {
  focusLabel: l => { called.push('focus:' + l); return l === '滑块'; },
  resetView: () => { called.push('reset'); return true; },
  highlight: l => { called.push('hl:' + l); return true; },
  clearHighlights: () => { called.push('hl-clear'); return true; },
  note: (l, t) => { called.push('note:' + l); return true; },
  clearNotes: () => { called.push('note-clear'); return true; },
  clearAll: () => { called.push('all-clear'); return true; },
  pause: () => { called.push('pause'); return true; },
  play: () => { called.push('play'); return true; },
  advance: ms => { called.push('adv:' + ms); return true; },
};
const res = AICoach.apply([
  { type: 'focus', label: '不存在的物体' },
  { type: 'highlight', label: '滑块' },
  { type: 'advance', ms: 600 },
  { type: 'nope' },
], host);
ok(res[0].ok === false && /未找到/.test(res[0].note), '物体不存在时 ok=false 且给出原因');
ok(res[1].ok && res[2].ok && res[3].ok === false, '其余动作照常执行，未知动作返回 false');
ok(called.includes('hl:滑块') && called.includes('adv:600'), '执行器确实调用了宿主回调');
ok(AICoach.apply(null, host).length === 0, '空动作列表安全返回空数组');

/* 6) 内置脚本：每个场景都必须是"能跑的指令"，标签取自真实预设 */
const IDS = ['ramp', 'freefall', 'pendulum', 'pulley', 'ramp-pulley', 'curve', 'tpl-ramp', 'tpl-projectile', 'demo', 'spring', 'unknown-scene'];
const LABELS = new Set(['滑块', '轻球 1kg', '重球 5kg', '摆球', 'm=2kg', 'm=1kg', 'm₁=1kg', 'm₂=2kg', '曲面球', '抛体', '过山车球', '振子 1kg', 'pivot', 'ground']);
let minSteps = 99, badCmd = 0, badLabel = 0;
for (const id of IDS) {
  const sc = AICoach.script(id);
  minSteps = Math.min(minSteps, sc.steps.length);
  const parsed = AICoach.parse(sc.text);
  ok(parsed.unknown === 0, `脚本 ${id} 不应含未知指令`);
  for (const st of parsed.steps) {
    for (const a of st.actions) {
      if (!['focus', 'reset', 'highlight', 'clearHighlight', 'note', 'clearNote', 'clear', 'pause', 'play', 'advance'].includes(a.type)) badCmd++;
      if ((a.type === 'focus' || a.type === 'highlight' || a.type === 'note') && !LABELS.has(a.label)) badLabel++;
    }
  }
}
ok(minSteps >= 3, `每个场景脚本至少 3 步（最短 ${minSteps}）`);
ok(badCmd === 0, '脚本只使用约定内的指令');
ok(badLabel === 0, '脚本里的物体标签必须来自真实预设（否则高亮/聚焦会静默失效）');

/* 7) 每条讲解都要有画布动作（否则等于又回到"只聊天"） */
const tones = IDS.map(id => AICoach.script(id)).filter(sc => !AICoach.parse(sc.text).steps.some(st => st.actions.length));
ok(tones.length === 0, '每个内置脚本都必须至少一步带画布动作');

/* 8) 指令大小写与空白容错（模型常写成 @@ Focus） */
const messy = AICoach.parse('@@FOCUS   滑块   \n@@ Note 滑块 | 说明文字');
ok(messy.steps[0].actions[0].type === 'focus' && messy.steps[0].actions[0].label === '滑块', '指令名大小写/多余空格容错');
ok(messy.steps[0].actions[1].text === '说明文字', 'note 文字两端空白应清理');

/* 9) 提示词里必须写清协议，避免模型输出被当正文 */
ok(/@@step/.test(AICoach.PROMPT) && /answerKey/.test(AICoach.PROMPT), 'PROMPT 必须声明 step 协议与 answerKey 权威性');

/* 10) 无 DOM 时 createOverlay 明确报错（而不是静默返回半成品） */
let threw = false;
try { AICoach.createOverlay({ document: null }); } catch (e) { threw = /DOM/.test(e.message); }
ok(threw, 'Node 环境调用 createOverlay 必须显式报错');

console.log(`m45: ${n} 项全部通过`);
