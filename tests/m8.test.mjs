// M8 绳系统：弹性/精度联动/实体化/绳级参数 回归断言
import assert from 'node:assert/strict';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
const { makeRope, ropeInfo, ropeParts, rebuildRope, setRopeTuning, serializeScene, deserializeScene, PX_PER_M } = LabCore;
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const mk = () => { const e = Matter.Engine.create(); e.gravity.y = 1; return e; };

// 1) 默认虚拟：mask=0 不碰撞；实体：同绳共享负 group 且 mask 全开
const e1 = mk();
const a1 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
Matter.Composite.add(e1.world, a1);
const r1 = makeRope(Matter, e1, a1, { x: 0, y: 0 }, { x: 0, y: 200 }, null);
ok(r1.links.every(l => l.collisionFilter.mask === 0), '虚拟 mask=0');
const r1s = makeRope(Matter, e1, a1, { x: 100, y: 0 }, { x: 100, y: 200 }, null, { mode: 'solid' });
const g0 = r1s.links[0].collisionFilter.group;
ok(g0 < 0 && r1s.links.every(l => l.collisionFilter.group === g0), '实体同绳共享负group');
ok(r1s.links.every(l => l.collisionFilter.mask === 0xFFFFFFFF), '实体与外物碰撞');
// 2) 链节数随长度联动（段长一定）
const e2 = mk();
const a2 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
Matter.Composite.add(e2.world, a2);
const short = makeRope(Matter, e2, a2, { x: 0, y: 0 }, { x: 0, y: 100 }, null, { segLen: 0.1 });
const long = makeRope(Matter, e2, a2, { x: 50, y: 0 }, { x: 50, y: 400 }, null, { segLen: 0.1 });
ok(long.links.length > short.links.length * 3, '长度4倍链节数≈4倍');
// 3) 质量=线密度×段长（不单独暴露）
ok(Math.abs(short.links[0].mass - Math.max(0.001, 0.02 * 0.1)) < 1e-9, 'mass=max(0.005,线密度*段长)');
// 4) 弹性可调且生效：低刚度绳重力下伸长更多
const stretch = stiff => {
  const e = mk();
  const a = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
  Matter.Composite.add(e.world, a);
  const r = makeRope(Matter, e, a, { x: 0, y: 0 }, { x: 0, y: 100 }, null, { stiffness: stiff, density: 1 });
  for (let i = 0; i < 90; i++) Matter.Engine.update(e, 1000 / 60); LabCore.enforceRopes(Matter, e);
  const info = ropeInfo(e, r.ropeId);
  return info.length;
};
const lSoft = stretch(0.1), lStiff = stretch(0.95);
ok(lSoft > lStiff * 1.05, '低刚度伸长更大');
// 5) setRopeTuning 原地改刚度/阻尼
const e5 = mk();
const a5 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
Matter.Composite.add(e5.world, a5);
const r5 = makeRope(Matter, e5, a5, { x: 0, y: 0 }, { x: 0, y: 150 }, null);
setRopeTuning(Matter, e5, r5.ropeId, { stiffness: 0.3, damping: 0.4 });
ok(ropeParts(e5, r5.ropeId).joints.every(j => Math.abs(j.stiffness - 0.3) < 1e-9 && Math.abs(j.damping - 0.4) < 1e-9), 'tuning 生效');
// 6) rebuild 改长度→链节数变、锚接保留
const before = ropeInfo(e5, r5.ropeId).linkCount;
const rb = rebuildRope(Matter, e5, r5.ropeId, { length: 4 });
ok(rb.links.length > before, 'rebuild 长度→链节数增');
const j0 = ropeParts(e5, r5.ropeId).joints[0];
ok(j0.bodyA === a5, '重建保留锚接物体');
// 7) rebuild 改 mode → 碰撞过滤切换
const rb2 = rebuildRope(Matter, e5, r5.ropeId, { mode: 'solid' });
ok(rb2.links.every(l => l.collisionFilter.group < 0 && l.collisionFilter.mask === 0xFFFFFFFF), 'rebuild 实体化');
// 8) 序列化往返保留绳 meta 与同绳 group
const data = serializeScene(e5, {});
const e8 = mk();
deserializeScene(Matter, e8, data);
const links8 = Matter.Composite.allBodies(e8.world).filter(b => b.plugin && b.plugin.ropeId);
ok(links8.length === rb2.links.length, '往返链节数一致');
ok(links8.every(l => l.plugin.rope && l.plugin.rope.mode === 'solid'), '往返保留 mode');
const g8 = links8[0].collisionFilter.group;
ok(g8 < 0 && links8.every(l => l.collisionFilter.group === g8), '往返同绳共享group');
// 9) 段长减小→同长度链节更多（精度）
const e9 = mk();
const a9 = Matter.Bodies.rectangle(0, 0, 40, 40, { isStatic: true });
Matter.Composite.add(e9.world, a9);
const r9 = makeRope(Matter, e9, a9, { x: 0, y: 0 }, { x: 0, y: 200 }, null, { segLen: 0.3 });
const r9f = rebuildRope(Matter, e9, r9.ropeId, { segLen: 0.08 });
ok(r9f.links.length > r9.links.length * 2, '段长减半链节翻倍');
console.log(`m8: ${n} 项全部通过`);