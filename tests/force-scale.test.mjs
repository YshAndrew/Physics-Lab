// B 受力比例平滑：冲击尖峰不再让整屏箭头抽搐；手动档即时；刷新率无关
import assert from 'node:assert/strict';
import LabCore from '../src/lab-core.js';

let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const S = LabCore.createForceScale({ budget: 140 });

/* 1) 稳态：24.5N 恒定 → 收敛到 140/24.5 */
for (let i = 0; i < 120; i++) S.update(24.5, 1 / 60, null);
const steady = S.value;
ok(Math.abs(steady - 140 / 24.5) < 0.05, `稳态应≈${(140 / 24.5).toFixed(2)}，实际 ${steady.toFixed(3)}`);

/* 2) 单帧冲击尖峰（球落地 600N，仅 1 帧）：比例不得塌陷 */
const before = S.value;
S.update(600, 1 / 60, null);
const afterSpike = S.value;
ok(afterSpike > before * 0.85, `单帧 600N 尖峰后比例不得塌陷（${before.toFixed(2)} → ${afterSpike.toFixed(2)}）`);
// 尖峰过去后应基本回到原值（包络缓慢回落，不是来回跳）
for (let i = 0; i < 30; i++) S.update(24.5, 1 / 60, null);
ok(Math.abs(S.value - steady) / steady < 0.25, `尖峰后 0.5s 内应基本回到稳态（${S.value.toFixed(2)} vs ${steady.toFixed(2)}）`);

/* 3) 逐帧变化率上限：任何一帧的比例跳变都不超过 ~12%（对数缓动 τ=0.22s @60Hz） */
const T = LabCore.createForceScale({ budget: 140 });
for (let i = 0; i < 90; i++) T.update(20, 1 / 60, null);
let maxJump = 0, prev = T.value;
const seq = [20, 20, 800, 20, 20, 900, 25, 20, 20, 700, 20, 20, 20, 20];
for (const m of seq) { T.update(m, 1 / 60, null); maxJump = Math.max(maxJump, Math.abs(T.value / prev - 1)); prev = T.value; }
ok(maxJump < 0.12, `弹跳序列逐帧比例跳变应 <12%（实测 ${(maxJump * 100).toFixed(1)}%）`);

/* 4) 对照：旧算法（瞬时 140/maxMag）在同一序列下会跳多少 —— 证明修复有效 */
let oldPrev = 140 / 20, oldJump = 0;
for (const m of seq) { const v = LabCore.clamp(140 / m, 0.5, 40); oldJump = Math.max(oldJump, Math.abs(v / oldPrev - 1)); oldPrev = v; }
ok(oldJump > 0.8 && oldJump > maxJump * 5, `旧算法跳变 ${(oldJump * 100).toFixed(0)}% 应远大于新算法 ${(maxJump * 100).toFixed(1)}%`);

/* 5) 持续大力：应平滑降到新稳态，而不是瞬跳 */
const P = LabCore.createForceScale({ budget: 140 });
for (let i = 0; i < 90; i++) P.update(20, 1 / 60, null);
const p0 = P.value;
P.update(200, 1 / 60, null);
ok(P.value > p0 * 0.85, '持续大力第一帧也只小幅变化');
for (let i = 0; i < 120; i++) P.update(200, 1 / 60, null);
ok(Math.abs(P.value - 140 / 200) < 0.02, `2s 后应收敛到新稳态 0.70（实际 ${P.value.toFixed(3)}）`);

/* 6) 手动档完全 bypass：立刻生效，不受包络影响 */
const H = LabCore.createForceScale({ budget: 140 });
for (let i = 0; i < 60; i++) H.update(50, 1 / 60, null);
ok(H.update(9999, 1 / 60, 7.5) === 7.5, '手动档必须即时返回设定值');
ok(H.update(0, 1 / 60, 3.2) === 3.2, '手动档不受当前力影响');
ok(H.update(10, 1 / 60, 999) === 40, '手动档仍受上限钳制');

/* 7) 刷新率无关：30Hz 与 120Hz 跑同样时长，结果接近 */
function runAt(hz, seconds) {
  const s = LabCore.createForceScale({ budget: 140 });
  const frames = Math.round(hz * seconds);
  for (let i = 0; i < frames; i++) s.update(i === 10 ? 700 : 25, 1 / hz, null);
  return s.value;
}
const v30 = runAt(30, 1.5), v120 = runAt(120, 1.5);
ok(Math.abs(v30 - v120) / v120 < 0.05, `30Hz(${v30.toFixed(3)}) 与 120Hz(${v120.toFixed(3)}) 同时长结果应一致`);

/* 8) 长帧/后台标签页：dt 被钳制，不会一步拽到底 */
const L = LabCore.createForceScale({ budget: 140 });
for (let i = 0; i < 60; i++) L.update(20, 1 / 60, null);
const l0 = L.value;
L.update(2000, 5, null); // 5s 长帧
ok(L.value > l0 * 0.5, `长帧后不得瞬间塌到下限（${l0.toFixed(2)} → ${L.value.toFixed(2)}）`);

/* 9) 死区：微小波动不产生末位抖动 */
const D = LabCore.createForceScale({ budget: 140 });
for (let i = 0; i < 120; i++) D.update(30, 1 / 60, null);
const d0 = D.value;
let moved = 0;
for (let i = 0; i < 60; i++) { D.update(30 + (i % 2 ? 0.15 : -0.15), 1 / 60, null); if (D.value !== d0) moved++; }
ok(moved === 0, `±0.5% 的力波动不应让比例读数抖动（变化 ${moved} 次）`);

/* 10) reset：换场景后不继承旧峰值 */
const R = LabCore.createForceScale({ budget: 140 });
for (let i = 0; i < 60; i++) R.update(3000, 1 / 60, null);
ok(R.value < 1, '大力场景比例应很小');
R.reset();
R.update(10, 1 / 60, null);
ok(Math.abs(R.value - 14) < 0.01, `reset 后应立刻按新场景适配（${R.value.toFixed(2)}）`);

/* 11) 零力/异常输入安全 */
const Z = LabCore.createForceScale({ budget: 140 });
ok(Number.isFinite(Z.update(0, 1 / 60, null)), '零力不产生 NaN');
ok(Number.isFinite(Z.update(NaN, NaN, null)), 'NaN 输入不污染比例');
ok(Z.value >= 0.5 && Z.value <= 40, '始终在钳制区间内');

console.log(`b-scale: ${n} 项全部通过`);
