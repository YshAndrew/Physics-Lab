// 物理题库数据校验：JSON 结构、题目字段完整、场景可反序列化
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'data', 'physics-bank');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; console.log('  ✓', m); };
console.log('物理题库校验');
const bank = JSON.parse(fs.readFileSync(path.join(dir, 'mistakes-physics.json'), 'utf8'));
ok(bank.subject === '物理' && Array.isArray(bank.items) && bank.items.length === bank.count && bank.count >= 7, '题库 JSON 合法，共 ' + bank.count + ' 题');
ok(bank.items.every(it => it.id && it.title && it.stem && it.answer && it.trap && it.errorType), '每题都有 id/title/stem/answer/trap/errorType');
ok(bank.items.some(it => it.id === 'M#104' && it.scene === 'M104-scene.json'), 'M#104 关联了可加载场景');
const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
ok(html.includes('物理题库') && html.includes('window.__BANK__'), '题库页面内联数据（file:// 可打开）');
const m104 = JSON.parse(fs.readFileSync(path.join(dir, 'M104-scene.json'), 'utf8'));
const sc = m104.scene;
const e = Matter.Engine.create();
LabCore.deserializeScene(Matter, e, sc);
const labels = Matter.Composite.allBodies(e.world).map(b => b.label);
ok(labels.includes('木板A 2kg') && labels.includes('物块B 1kg'), 'M104 场景反序列化含 木板A / 物块B');
// —— M104 按题库条件校准：g=10（原 9.81），A 等效 F+f=6 N（原 5.905），B 等效 −f=−5 N（原 −4.905）——
ok(sc.gravity === 10 && Math.abs(e.gravity.y * LabCore.G0 - 10) < 1e-9, 'M104 场景重力 g=10（反序列化后生效）');
const bodyA = sc.bodies.find(b => b.label === '木板A 2kg'), bodyB = sc.bodies.find(b => b.label === '物块B 1kg');
ok(bodyA && bodyA.fx === 6 && bodyB && bodyB.fx === -5, 'M104 等效恒力 A=+6 N、B=−5 N');
ok(Math.abs(bodyB.vx * LabCore.VEL_TO_MS - 8) < 1e-6, 'M104 初速仍为 8 m/s（未改初速）');
ok(m104.note.includes('g=10') && m104.note.includes('6 N') && m104.note.includes('-5 N') && m104.note.includes('3.93') && m104.note.includes('4.0'), 'M104 note 写明 g=10 / 6N / −5N / 60Hz 3.93m / 解析 4.0m');
// 题库条件：aA=(F+f)/mA=3 m/s²，aB=−f/mB=−5 m/s²；t=1s 共速 v=3，痕迹（相对位移）解析 4.0 m。
{
  const wb = Matter.Composite.allBodies(e.world);
  const aBody = wb.find(b => b.label === '木板A 2kg'), bBody = wb.find(b => b.label === '物块B 1kg');
  const xa0 = aBody.position.x, xb0 = bBody.position.x;
  for (let i = 0; i < 60; i++) {
    LabCore.applyCustomForces(Matter, e, { dragOn: false });
    Matter.Engine.update(e, 1000 / 60);
    LabCore.enforceRopes(Matter, e);
    LabCore.solvePulleys(Matter, e, 1 / 60);
    LabCore.trackAccel(Matter, e, 1 / 60);
    LabCore.checkRopeBreak(Matter, e);
  }
  const ka = LabCore.kinematics(aBody), kb = LabCore.kinematics(bBody);
  ok(Math.abs(ka.vx - 3) < 0.05 && Math.abs(kb.vx - 3) < 0.05, `M104 60 步共速 v≈3 m/s：A=${ka.vx.toFixed(2)}, B=${kb.vx.toFixed(2)}`);
  ok(Math.abs(ka.ax - 3) < 0.2 && Math.abs(kb.ax + 5) < 0.2, `M104 加速度 aA=3、aB=−5：${ka.ax.toFixed(2)} / ${kb.ax.toFixed(2)}`);
  const rel = ((bBody.position.x - xb0) - (aBody.position.x - xa0)) / LabCore.PX_PER_M;
  ok(Math.abs(rel - 4) < 0.1, `M104 相对位移 ≈4.0 m（60Hz 半隐式积分 ${rel.toFixed(2)} m）`);
}
console.log(`\n${n} 项全部通过`);
