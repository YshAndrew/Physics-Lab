// M50：ID 引用门禁（§48.4）+ coach:msg 事件化（§49.6-3/§50.7-3）+ 土层色单一来源（§50.7-4）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import LabCore from '../src/lab-core.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, 'src', f), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ✓', m); };
console.log('M50 门禁与事件化');

// —— 1. ID 引用门禁：删按钮忘删引用 → setupUI 空引用中断 init → 全场卡死（§48.4 / §50.6 两次踩坑）——
const FILES = ['index.html', 'agent-lab.js', 'mcp-bridge.js', 'quest.js', 'ai-coach.js'];
const src = Object.fromEntries(FILES.map(f => [f, read(f)]));
const ids = new Set([...src['index.html'].matchAll(/\bid=["']([\w-]+)["']/g)].map(m => m[1]));
// 运行时创建的元素：el.id = 'x' 或 innerHTML 模板里的 id="x"
for (const s of Object.values(src)) {
  for (const m of s.matchAll(/\.id\s*=\s*["']([\w-]+)["']/g)) ids.add(m[1]);
  for (const m of s.matchAll(/id=\\?["']([\w-]+)\\?["']/g)) ids.add(m[1]);
}
for (const f of FILES) {
  const refs = [...new Set([...src[f].matchAll(/(?:\$|getElementById)\(\s*["']([\w-]+)["']\s*\)/g)].map(m => m[1]))];
  const miss = refs.filter(r => !ids.has(r));
  ok(miss.length === 0, `${f} 的 ${refs.length} 个 ID 引用都有对应元素${miss.length ? '（缺：' + miss.join(',') + '）' : ''}`);
}

// —— 2. coach:msg 事件：总线白名单 + 收发 ——
ok(LabCore.EVENTS.includes('coach:msg'), 'EVENTS 含 coach:msg');
{
  const got = [];
  const offFn = LabCore.on('coach:msg', e => got.push(e));
  LabCore.emit('coach:msg', { source: 'agent-lab', role: 'teacher', passive: true });
  LabCore.emit('coach:msg', { source: 'ai-panel', role: 'user' });
  offFn();
  LabCore.emit('coach:msg', { source: 'ai-panel', role: 'user' });
  ok(got.length === 2 && got[0].passive === true && got[1].source === 'ai-panel', 'coach:msg 可订阅/退订，payload 原样透传');
}
ok(/P\.emit\("coach:msg"/.test(src['agent-lab.js']) && /passive: opts\.open === false/.test(src['agent-lab.js']), 'agent-lab addMsg 发 coach:msg，open:false 问候记 passive');
ok((src['index.html'].match(/LC\.emit\('coach:msg'/g) || []).length >= 2, 'ai-coach 面板用户提问与分步卡回答都发 coach:msg');
ok(/P\.on\('coach:msg'/.test(src['quest.js']) && !/al-msg|\.ai-ans/.test(src['quest.js']), 'quest AI 关改听事件，不再数消息 DOM');
ok(/st\.done\[i\] \|\| !st\.on \|\| st\.off \|\| guidesOff\(\)/.test(src['quest.js']), 'quest 退出/关闭引导后事件不再推进进度');

// —— 3. 土层色单一来源：小地图读 COLORS.groundFill ——
ok((src['index.html'].match(/hsl\(215,24%,24%\)/g) || []).length === 1, '土层色 hsl 字面量只在 COLORS 定义一处');

console.log(`\n${n} 项全部通过`);
