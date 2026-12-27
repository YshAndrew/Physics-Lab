// 自动发现并运行 tests/*.test.mjs，避免 package.json 手抄清单漏跑新测试。
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const filters = process.argv.slice(2).filter(Boolean);
const files = fs.readdirSync(path.join(root, 'tests'))
  .filter(f => f.endsWith('.test.mjs'))
  .filter(f => !filters.length || filters.some(q => f.includes(q)))
  .sort();

if (!files.length) {
  console.error('未找到匹配的 .test.mjs 测试文件');
  process.exit(1);
}

const started = Date.now();
const failed = [];
for (const f of files) {
  const r = spawnSync(process.execPath, [path.join('tests', f)], {
    cwd: root,
    stdio: 'inherit',
    env: process.env,
  });
  if (r.status !== 0) failed.push(f);
}

console.log(`\nNode 测试汇总：${files.length - failed.length}/${files.length} 套件通过，用时 ${((Date.now() - started) / 1000).toFixed(1)}s`);
if (failed.length) {
  console.error('失败套件：' + failed.join(', '));
  process.exit(1);
}
