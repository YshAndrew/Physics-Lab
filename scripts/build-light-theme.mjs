#!/usr/bin/env node
/**
 * build-light-theme.mjs — C 亮色主题的 CSS 生成器
 *
 * 读 index.html 的 <style>，用 src/theme.js 里同一套转换规则生成后置样式表
 * src/theme-light.css（同选择器 + html[data-theme="light"] 前缀，后加载 → 覆盖生效）。
 *
 * 为什么生成而不是手改：
 *   - index.html 里有 150+ 处硬编码深色，手改必漏；
 *   - 协作者正在改同一文件的 UI，逐条改会大面积冲突。生成器可随时重跑，
 *     他新增的深色规则再跑一次就自动纳入。
 *
 * 只重写颜色类声明，绝不复制布局声明（否则会覆盖协作者的排版改动）。
 * 运行时注入的样式（agent-lab / mcp-bridge）由 theme.js 自动生成"亮色孪生表"，不需要本脚本。
 *
 * 用法：node scripts/build-light-theme.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Theme = require(path.join(ROOT, 'src', 'theme.js'));
const SRC = path.join(ROOT, 'src', 'index.html');
const OUT = path.join(ROOT, 'src', 'theme-light.css');

const html = fs.readFileSync(SRC, 'utf8');
const styleMatch = /<style>([\s\S]*?)<\/style>/.exec(html);
if (!styleMatch) { console.error('未找到 <style> 块'); process.exit(1); }
const css = styleMatch[1];

const generated = Theme.transformCss(css);

const header = `/*!
 * theme-light.css — 由 scripts/build-light-theme.mjs 生成，请勿手改。
 * 重新生成：node scripts/build-light-theme.mjs
 *
 * 亮色（米白）主题：与 src/theme.js 的画布映射同一套亮度取反规则。
 * 只覆盖颜色类声明，不含任何布局/尺寸，避免与 UI 改版冲突。
 * 由 <html data-theme="light"> 激活（theme.js 默认置为 light）。
 */
html[data-theme="light"] {
  --bg: hsl(40 30% 97%);
  --surface: hsl(40 25% 99%);
  --surface2: hsl(40 20% 95%);
  --border: hsl(40 12% 82%);
  --text: hsl(215 25% 14%);
  --muted: hsl(215 12% 42%);
  --primary: hsl(205 85% 40%);
  --primary-soft: hsl(205 85% 40% / 0.12);
  --accent: hsl(190 70% 32%);
  --success: hsl(150 55% 32%);
  --danger: hsl(0 65% 45%);
  --warning: hsl(35 85% 38%);
}
`;

/* 人工兜底：几处纯白/纯黑硬编码在浅色下会"看不见"，单独压深 */
/* 内联 style 里的深色（摇杆/FBD 画布等）：样式表要 !important 才压得住内联 */
function inlineOverrides(src) {
  const out = [];
  const tagRe = /<([a-z][a-z0-9]*)\b([^>]*)>/gi;
  let m;
  while ((m = tagRe.exec(src))) {
    const attrs = m[2];
    const idm = /\bid="([^"]+)"/.exec(attrs);
    const stm = /\bstyle="([^"]*)"/.exec(attrs);
    if (!idm || !stm) continue;
    const decls = stm[1].split(';').map(d => d.trim()).filter(Boolean).filter(d => {
      const i = d.indexOf(':');
      if (i < 0) return false;
      return /hsla?\(|rgba?\(|#[0-9a-f]{3,8}\b/i.test(d.slice(i + 1));
    });
    if (!decls.length) continue;
    const mapped = decls.map(d => {
      const i = d.indexOf(':');
      const prop = d.slice(0, i).trim();
      return `  ${prop}: ${Theme.mapCss(d.slice(i + 1).trim(), prop)} !important;`;
    });
    out.push(`html[data-theme="light"] #${idm[1]} {\n${mapped.join('\n')}\n}`);
  }
  return out.join('\n');
}
const inlineCss = inlineOverrides(html);

const manual = `
/* --- 人工兜底：浅色下的可读性 --- */
html[data-theme="light"] #prop-fbd { background: hsl(40 20% 96%) !important; }
html[data-theme="light"] .value-mono { color: hsl(215 30% 22%); }
html[data-theme="light"] #canvas-wrap { background: hsl(40 30% 97%); }
html[data-theme="light"] .toast { box-shadow: 0 6px 20px hsl(215 30% 40% / 0.18); }
html[data-theme="light"] .panel,
html[data-theme="light"] .modal-overlay .panel { box-shadow: 0 10px 34px hsl(215 30% 40% / 0.16); }
html[data-theme="light"] input[type="range"] { accent-color: hsl(205 85% 40%); }
html[data-theme="light"] ::selection { background: hsl(205 85% 40% / 0.22); }
`;

fs.writeFileSync(OUT, header + '\n' + generated + '\n/* --- 内联样式覆盖（需 !important） --- */\n' + inlineCss + '\n' + manual, 'utf8');
const rules = (generated.match(/\{/g) || []).length;
console.log(`theme-light.css 已生成：${rules} 条规则，${(fs.statSync(OUT).size / 1024).toFixed(1)} KB`);
