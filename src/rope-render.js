/* Physics-Lab M41：理想松弛绳的纯渲染几何，不参与物理步进或序列化。 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.RopeRender = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  function shouldSlack(active, span, rest) {
    if (!(rest > 0) || !isFinite(span)) return false;
    const slack = rest - span;
    // 进入阈值 2%/2px，退出阈值 0.5%/0.5px，避免临界张紧每帧闪烁。
    return active ? slack > Math.max(0.5, rest * 0.005) : slack > Math.max(2, rest * 0.02);
  }
  function pathLength(points) {
    let len = 0;
    for (let i = 1; i < points.length; i++) len += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    return len;
  }
  function drapePoints(a, b, rest, count, floorY) {
    if (!Number.isFinite(floorY)) return freeDrape(a, b, rest, count);
    // 只在触地时分配多余弧长：接地段铺成缓折，禁止直接截短或修改物理链节。
    const start = { x: a.x, y: Math.min(a.y, floorY) };
    const end = { x: b.x, y: Math.min(b.y, floorY) };
    const geo = freeDrape(start, end, rest, count);
    const depth = geo.points.map(p => Math.max(0, p.y - floorY));
    const maxDepth = depth.reduce((m, d) => Math.max(m, d), 0);
    if (!maxDepth) return geo;
    function fold(amplitude) {
      return geo.points.map((p, i) => {
        if (!i) return start;
        if (i === geo.points.length - 1) return end;
        if (!depth[i]) return p;
        const phase = 4 * Math.PI * i / (geo.points.length - 1);
        const offset = amplitude * depth[i] / maxDepth;
        return { x: p.x + offset * Math.cos(phase), y: floorY - Math.min(8, offset * 0.3) * (1 + Math.sin(phase)) };
      });
    }
    let lo = 0, hi = rest;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (pathLength(fold(mid)) < rest) lo = mid; else hi = mid;
    }
    const points = fold((lo + hi) / 2);
    return { ...geo, points, length: pathLength(points) };
  }
  function freeDrape(a, b, rest, count) {
    if (!a || !b || !(rest > 0) || !isFinite(rest)) throw new Error('drapePoints 需要两个端点和正自然长');
    const N = Math.max(16, Math.round(count || 40));
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d < 1e-7) {
      // 共端点：用向下悬挂的单圈盘绕，周长等于自然长，起终点均固定在 a。
      const r = rest / (2 * N * Math.sin(Math.PI / N)), points = []; // 按折线弦长修正半径，使显示弧长精确等于 rest
      for (let i = 0; i <= N; i++) {
        const ang = -Math.PI / 2 + 2 * Math.PI * i / N;
        points.push({ x: a.x + r * Math.cos(ang), y: a.y + r + r * Math.sin(ang) });
      }
      return { points, length: pathLength(points), sag: r, coiled: true };
    }
    const slack = Math.max(0, rest - d);
    if (slack < 1e-7) return { points: [{ x: a.x, y: a.y }, { x: b.x, y: b.y }], length: d, sag: 0, coiled: false };
    // 接近竖直时加少量水平偏移，避免曲线沿同一直线往返而不可见；方向固定，无随机闪烁。
    const sideSign = Math.abs(dx / d) < 0.25 ? (dy >= 0 ? -1 : 1) : 0;
    function build(sag) {
      const points = [], side = sideSign * sag * 0.22;
      for (let i = 0; i <= N; i++) {
        const t = i / N, q = 4 * t * (1 - t);
        points.push({ x: a.x + dx * t + side * q, y: a.y + dy * t + sag * q });
      }
      return points;
    }
    // 二分反算垂坠量，使显示曲线弧长逼近自然长；只改变像素，不反写物理链节。
    let lo = 0, hi = rest, points = build(0);
    for (let k = 0; k < 22; k++) {
      const mid = (lo + hi) / 2, trial = build(mid);
      if (pathLength(trial) < rest) lo = mid; else hi = mid;
      points = trial;
    }
    const sag = (lo + hi) / 2; points = build(sag);
    return { points, length: pathLength(points), sag, coiled: false };
  }
  function pointAt(points, t) {
    if (!points.length) return null;
    if (points.length === 1) return { x: points[0].x, y: points[0].y, angle: 0 };
    const total = pathLength(points), target = Math.max(0, Math.min(1, t)) * total;
    let acc = 0;
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i], len = Math.hypot(b.x - a.x, b.y - a.y);
      if (acc + len >= target || i === points.length - 1) {
        const f = len ? (target - acc) / len : 0;
        return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, angle: Math.atan2(b.y - a.y, b.x - a.x) };
      }
      acc += len;
    }
    return null;
  }
  return { shouldSlack, drapePoints, pointAt, pathLength };
});
