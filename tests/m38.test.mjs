// M38 画布双模式纯函数：无限地面下 pan 钳制 / 受限视野屏幕墙规格 / 屏幕墙不入序列化
import assert from 'node:assert';
import Matter from '../src/vendor/matter.min.js';
import LC from '../src/lab-core.js';
LC.bindMatter(Matter);
let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };

// 1) 下 pan 钳制：cam.y 过低（视角钻到地面以下）被抬回 minY = H - margin - groundY*zoom
const c1 = LC.clampInfiniteCam({ x: 5, y: -1000 }, 1, 400, 1280, 800, 160);
ok(c1.y === 240, '下 pan 钳制到 minY=240');
ok(c1.x === 5, '钳制不动 x（左右无限）');
// 2) 上 pan 无限：cam.y 高于 minY 原样保留
const c2 = LC.clampInfiniteCam({ x: 5, y: 5000 }, 1, 400, 1280, 800, 160);
ok(c2.y === 5000, '上 pan 无限不钳制');
// 3) zoom 参与换算：zoom=2 时 minY = 800-160-800 = -160
const c3 = LC.clampInfiniteCam({ x: 0, y: -500 }, 2, 400, 1280, 800, 160);
ok(c3.y === -160, 'zoom=2 钳制 minY=-160');
// 4) margin 默认 160
const c4 = LC.clampInfiniteCam({ x: 0, y: -1000 }, 1, 400, 1280, 800);
ok(c4.y === 240, 'margin 缺省 160');

// 5) 屏幕墙规格：内表面贴屏幕边
const rect = { x0: 0, y0: 0, x1: 100, y1: 80 };
const sp = LC.screenWallSpecs(rect, 10);
ok(sp.length === 4, '四边墙');
ok(sp[0].y + sp[0].h / 2 === 0, '顶墙内表面=y0');
ok(sp[1].y - sp[1].h / 2 === 80, '底墙内表面=y1');
ok(sp[2].x + sp[2].w / 2 === 0 && sp[3].x - sp[3].w / 2 === 100, '左右墙内表面贴边');
ok(sp[0].w === 120 && sp[2].h === 80, '顶底加宽防角漏/左右高等于视口');

// 6) 屏幕墙不入序列化（恢复场景不叠墙）
const e = Matter.Engine.create();
const ball = Matter.Bodies.circle(0, 0, 20, { label: '球' });
const vw = Matter.Bodies.rectangle(0, -500, 4000, 60, { isStatic: true, label: 'view_wall' });
Matter.Composite.add(e.world, [ball, vw]);
const data = LC.serializeScene(e, {});
ok(data.bodies.length === 1 && data.bodies[0].label === '球', 'view_wall 被序列化过滤');

// 7) 解析边界：高速球也钳回+反射（Matter static 墙会穿模，故解析法）
const e2 = Matter.Engine.create();
const fb = Matter.Bodies.circle(0, 0, 22, { label: '飞球' });
Matter.Composite.add(e2.world, fb);
Matter.Body.setPosition(fb, { x: 5000, y: 0 });
Matter.Body.setVelocity(fb, { x: 42.5, y: 0 });
const rect2 = { x0: -960, y0: -500, x1: 960, y1: 500 };
const hits = LC.boxedBounds(Matter, e2, rect2, 0.6);
ok(hits === 1, '越界命中计数 1');
ok(fb.position.x + 21.78 <= 960 + 0.01 && fb.position.x > 900, '高速球钳回边界内');
ok(fb.velocity.x === -42.5 * 0.6, '反射 vx=-v*rest');
// 8) 顶边反射 vy 取正
Matter.Body.setPosition(fb, { x: 0, y: -5000 });
Matter.Body.setVelocity(fb, { x: 0, y: -30 });
LC.boxedBounds(Matter, e2, rect2, 0.6);
ok(fb.velocity.y === 18 && fb.position.y - 21.78 >= -500 - 0.01, '顶边钳回+vy 反射');
// 9) static 不受边界影响
const st = Matter.Bodies.rectangle(5000, 5000, 100, 100, { isStatic: true, label: '远静态' });
Matter.Composite.add(e2.world, st);
LC.boxedBounds(Matter, e2, rect2, 0.6);
ok(st.position.x === 5000, 'static 不被钳制');

console.log(`m38: ${n} 项全部通过`);