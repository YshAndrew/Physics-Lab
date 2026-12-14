// M39 仿真扫描：独立 headless 场景 + 实测点/理论值一致性
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const maxRel = r => Math.max(...r.points.filter(p => Math.abs(p.expected) > 1e-6).map(p => p.relativeError));

ok(Object.keys(LabCore.SIMULATION_SCANS).length >= 9, '九类可测关系已登记');
['n2-aF', 'n2-am', 'ff-vt', 'ff-ht', 'ff-vh', 'ramp-aθ', 'pend-TL', 'proj-Rθ', 'proj-Hθ'].forEach(id => ok(LabCore.SIMULATION_SCANS[id], '含 ' + id));

const aF = LabCore.simulateScan(Matter, 'n2-aF', { m: 2 }, { samples: 5 });
ok(aF.points.length === 5 && aF.errors.length === 0, 'a–F 返回5个有效点');
ok(maxRel(aF) < 1e-8, 'a=F/m 实测一致');
const am = LabCore.simulateScan(Matter, 'n2-am', { F: 10 }, { samples: 5 });
ok(maxRel(am) < 1e-8, 'a–m 实测一致');

const vt = LabCore.simulateScan(Matter, 'ff-vt', {}, { samples: 4 });
ok(maxRel(vt) < 1e-8, '自由落体 v=gt');
const ht = LabCore.simulateScan(Matter, 'ff-ht', {}, { samples: 4 });
ok(maxRel(ht) < 0.015, '自由落体 h 的离散积分误差<1.5%（短时间半隐式欧拉固有误差）');
const vh = LabCore.simulateScan(Matter, 'ff-vh', {}, { samples: 4 });
ok(maxRel(vh) < 0.06, '自由落体 v(h) 插值测量误差<6%');

const ramp = LabCore.simulateScan(Matter, 'ramp-aθ', { mu: 0 }, { samples: 5 });
ok(maxRel(ramp) < 0.01, '无摩擦斜面切向加速度误差<1%');
ok(ramp.points.every(p => p.y >= 0), '斜面测量无负加速度伪点');
assert.throws(() => LabCore.simulateScan(Matter, 'ramp-aθ', { mu: 0.2 }), /静摩擦锁定/); n++;
ok(true, '带摩擦斜面显式拒绝失真实测');

const pend = LabCore.simulateScan(Matter, 'pend-TL', {}, { samples: 4 });
ok(maxRel(pend) < 0.02, '单摆小角周期误差<2%');
const range = LabCore.simulateScan(Matter, 'proj-Rθ', { v0: 10 }, { samples: 5 });
ok(maxRel(range) < 0.06, '斜抛射程误差<6%');
const height = LabCore.simulateScan(Matter, 'proj-Hθ', { v0: 10 }, { samples: 5 });
ok(maxRel(height) < 0.08, '斜抛射高误差<8%');

let progress = 0;
const clamped = LabCore.simulateScan(Matter, 'n2-aF', { m: 2 }, { samples: 2, onProgress: () => progress++ });
ok(clamped.points.length === 3 && progress === 3, '样本下限钳制为3且进度完整');
ok(clamped.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.error)), '所有输出均为有限数');
assert.throws(() => LabCore.simulateScan(Matter, 'nope', {}), /暂不支持/); n++;
ok(true, '未知关系优雅报错');
assert.throws(() => LabCore.simulateScan(Matter, 'n2-aF', {}, { min: 2, max: 2 }), /区间无效/); n++;
ok(true, '无效区间报错');

console.log(`m39: ${n} 项全部通过`);
