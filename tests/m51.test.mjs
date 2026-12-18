// M51：§50.7-1 收口——空格 keyup 不得在输入框里切换播放 + 回归页按物理步数等待（静态门禁；行为见 selftest）
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(root, 'src', f), 'utf8');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ✓', m); };
console.log('M51 空格口径与回归页步数等待');

const html = read('index.html'), selftest = read('selftest.html');
// 输入框里打空格（含拼音输入法空格选词）keydown 在 inInput 处返回，keyup 必须同样不切换
ok(/const held = S\.spaceHeld;[\s\S]{0,200}if \(held && !S\.spacePanned\) togglePlay\(\)/.test(html), '空格 keyup 仅在 keydown 已记录时切换播放');
// rAF 帧率随刷新率变（~103Hz 时 100 帧只走 58 步）：依赖"仿真推进了多久"的等待必须按步数
ok(/function steps\(win, PL, n, until\)/.test(selftest), 'selftest 有按 step 事件计数的 steps() 等待');
ok(!/PL\.play\(\);?\s*await frames\(/.test(selftest), 'selftest 播放后不再按帧数等待');
ok(/'M51 输入框打空格不切换播放、画布空格仍切换'/.test(selftest), 'selftest 覆盖输入框空格与画布空格两种行为');

console.log(`\n${n} 项全部通过`);
