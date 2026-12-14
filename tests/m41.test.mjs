// M41 松弛绳纯渲染几何：弧长、端点、盘绕、滞回与采样
import assert from 'node:assert/strict';
import RopeRender from '../src/rope-render.js';
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, msg + ` (${a} vs ${b})`);

ok(!RopeRender.shouldSlack(false, 100, 100), '张紧直线不进入松弛渲染');
ok(!RopeRender.shouldSlack(false, 99, 100), '1%松弛不足以进入，防抖');
ok(RopeRender.shouldSlack(false, 97, 100), '超过2%阈值进入松弛');
ok(RopeRender.shouldSlack(true, 99, 100), '已进入后1%松弛仍保持');
ok(!RopeRender.shouldSlack(true, 99.7, 100), '小于0.5%阈值退出松弛');

const a = { x: 0, y: 0 }, b = { x: 100, y: 0 };
const horizontal = RopeRender.drapePoints(a, b, 150);
near(horizontal.points[0].x, 0, 1e-9, '起点x固定'); near(horizontal.points[0].y, 0, 1e-9, '起点y固定');
near(horizontal.points.at(-1).x, 100, 1e-9, '终点x固定'); near(horizontal.points.at(-1).y, 0, 1e-9, '终点y固定');
near(horizontal.length, 150, 0.02, '水平垂坠弧长等于自然长');
ok(horizontal.points[Math.floor(horizontal.points.length / 2)].y > 20, '水平绳中点明显向下垂坠');
ok(!horizontal.coiled, '普通垂坠不是盘绕');

const vertical = RopeRender.drapePoints({ x: 0, y: 0 }, { x: 0, y: 80 }, 140);
near(vertical.length, 140, 0.02, '竖直松弛弧长等于自然长');
ok(Math.max(...vertical.points.map(p => Math.abs(p.x))) > 2, '竖直绳带横向偏移，不退化为不可见往返线');
ok(vertical.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.y)), '竖直曲线全部为有限坐标');

const coil = RopeRender.drapePoints({ x: 5, y: 7 }, { x: 5, y: 7 }, 60);
ok(coil.coiled, '共端点进入盘绕分支');
near(coil.length, 60, 1e-8, '盘绕周长等于自然长');
near(coil.points[0].x, 5, 1e-9, '盘绕起点固定'); near(coil.points.at(-1).y, 7, 1e-9, '盘绕终点固定');
ok(Math.max(...coil.points.map(p => p.y)) > 7, '盘绕向重力方向悬挂');

const mid = RopeRender.pointAt(horizontal.points, 0.5);
ok(mid && Math.abs(mid.x - 50) < 1e-6 && mid.y > 20, '按弧长采样得到中点与切角');
const taut = RopeRender.drapePoints(a, b, 100);
ok(taut.points.length === 2 && taut.sag === 0, '自然长等于跨距时保留直线');
assert.throws(() => RopeRender.drapePoints(a, b, 0), /正自然长/); n++;
ok(true, '非法自然长显式报错');
console.log(`m41: ${n} 项全部通过`);
