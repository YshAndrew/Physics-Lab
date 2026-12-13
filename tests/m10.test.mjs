// M10 课堂交付收尾：滑轮序列化往返 / 注册表清理 / registerRelation 扩展
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
const { PRESETS, serializeScene, deserializeScene, listPulleys, solvePulleys, registerRelation, relationCurve, RELATIONS } = LabCore;
LabCore.bindMatter(Matter);
const G0 = LabCore.G0;
let n = 0;
const ok = (c, m) => { if (!c) throw new Error('断言失败: ' + m); n++; console.log('  ✓', m); };
const mk = () => { const e = Matter.Engine.create(); e.gravity.y = 1; return e; };
const runP = (e, steps) => { for (let i = 0; i < steps; i++) { LabCore.applyCustomForces(Matter, e, { dragOn: false, dragK: 0.002, dragModel: 'linear' }); Matter.Engine.update(e, 1000 / 60); LabCore.enforceRopes(Matter, e); solvePulleys(Matter, e, 1 / 60); LabCore.trackAccel(Matter, e, 1 / 60); } };

// 1) 滑轮耦合序列化往返：存盘→恢复后约束仍在，a 仍=3.27
const e1 = mk();
PRESETS.find(p => p.id === 'pulley').build(Matter, e1);
const data = serializeScene(e1, {});
ok(Array.isArray(data.pulleys) && data.pulleys.length === 1, 'serialize 含 pulleys 索引');
const e2 = mk();
deserializeScene(Matter, e2, data);
ok(listPulleys(e2).length === 1, 'deserialize 重建滑轮耦合');
runP(e2, 20);
const m1 = Matter.Composite.allBodies(e2.world).find(b => b.label === 'm=2kg');
const ideal = (2 - 1) * G0 / 3;
ok(Math.abs(m1.plugin._accel.y - ideal) < 0.2, '恢复后 a 仍=3.27 (实测 ' + m1.plugin._accel.y.toFixed(2) + ')');
// 2) 清空世界后注册表自动清理（无幽灵滑轮）
Matter.Composite.clear(e2.world, false);
solvePulleys(Matter, e2, 1 / 60);
ok(listPulleys(e2).length === 0, '清空后滑轮注册表自动清理');
// 3) registerRelation：注册→可扫描→卸载→重复 id 抛错
const before = RELATIONS.length;
const un = registerRelation({ id: 'test-rel', name: '测试 y=2x', x: { key: 'x', label: 'x', unit: '', min: 0, max: 4 }, y: { label: 'y', unit: '' }, params: [], fn: (p, x) => 2 * x });
ok(RELATIONS.length === before + 1, '注册后关系库+1');
const curve = relationCurve('test-rel', {}, 5);
ok(curve && Math.abs(curve.points[curve.points.length - 1].y - 8) < 1e-6, '自定义关系可扫描 y=2x');
un();
ok(RELATIONS.length === before, '卸载后恢复');
let threw = false;
try { registerRelation({ id: 'ff-vt', name: 'dup', x: { key: 't' }, y: {}, fn: () => 0 }); } catch (e) { threw = true; }
ok(threw, '重复 id 抛错');
console.log(`m10: ${n} 项全部通过`);