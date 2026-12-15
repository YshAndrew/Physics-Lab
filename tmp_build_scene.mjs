import fs from 'node:fs';
import Matter from 'matter-js';
import LabCore from './src/lab-core.js';
LabCore.bindMatter(Matter);
const { Engine, Composite, Bodies, Body } = Matter;

// 错题 M#104：木板A 2kg、物块B 1kg，AB 间 μ=0.5，A 受 F=1N 向右，B 以 v0=8 m/s 向右滑上 A —— g=9.81（仿真）
const G = 9.81, MA = 2, MB = 1, V0 = 8, F = 1, MU = 0.5;
const f = MU * MB * G;                 // 4.905 N 滑动摩擦（等效施加）
const aA_ideal = (F + f) / MA;         // 2.9525
const aB_ideal = -f / MB;              // -4.905
const tHit = V0 / (aA_ideal - aB_ideal); // ≈1.018 s
const vHit = aA_ideal * tHit;          // ≈3.006 m/s
console.log('ideal:', { f, aA: aA_ideal, aB: aB_ideal, tHit, vHit });

function build() {
  const e = Engine.create();
  e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8;
  const ground = Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, label: 'ground', restitution: 0 });
  ground.friction = 0; ground.frictionStatic = 0;
  const board = Bodies.rectangle(0, 358, 720, 44, { label: '木板A 2kg', restitution: 0 });
  board.friction = 0; board.frictionStatic = 0; Body.setMass(board, MA);
  const blk = Bodies.rectangle(-320, 313.5, 46, 46, { label: '物块B 1kg', restitution: 0 });
  blk.friction = 0; blk.frictionStatic = 0; Body.setMass(blk, MB);
  Body.setVelocity(blk, { x: V0 / LabCore.VEL_TO_MS, y: 0 });
  board.plugin = { fx: F + f, fy: 0 };  // 外力 F + B 给 A 的滑动摩擦（向右）
  blk.plugin = { fx: -f, fy: 0 };       // A 给 B 的滑动摩擦（向左）
  Composite.add(e.world, [ground, board, blk]);
  return { e, board, blk };
}
const step = (e) => {
  LabCore.applyCustomForces(Matter, e, { dragOn: false, dragK: 0.5, dragModel: 'linear' });
  Engine.update(e, 1000 / 60);
  LabCore.enforceRopes(Matter, e);
  LabCore.solvePulleys(Matter, e, 1 / 60);
  LabCore.trackAccel(Matter, e, 1 / 60);
  LabCore.checkRopeBreak(Matter, e);
};

const { e, board, blk } = build();
for (let i = 1; i <= 61; i++) {
  step(e);
  if (i % 12 === 0 || i === 61) {
    const kA = LabCore.kinematics(board), kB = LabCore.kinematics(blk);
    console.log('t=' + (i / 60).toFixed(2), 'vA=' + kA.vx.toFixed(3), 'vB=' + kB.vx.toFixed(3), 'aA=' + kA.aMag.toFixed(3), 'aB=' + kB.aMag.toFixed(3), 'rel=' + ((blk.position.x - board.position.x)).toFixed(1));
  }
}
const kA = LabCore.kinematics(board), kB = LabCore.kinematics(blk);
console.log('at 61 steps: vA=', kA.vx.toFixed(3), 'vB=', kB.vx.toFixed(3));
const relM = ((blk.position.x - (-320)) - (board.position.x - 0)) / LabCore.PX_PER_M;
console.log('relative displacement (m):', relM.toFixed(3));

// 共速后：A+B 一起以 a=F/(mA+mB) 运动：B 需 1/3 N，A 需 2/3 N
board.plugin = { fx: F * MA / (MA + MB), fy: 0 };
blk.plugin = { fx: F * MB / (MA + MB), fy: 0 };
for (let i = 0; i < 18; i++) step(e);
const kA2 = LabCore.kinematics(board), kB2 = LabCore.kinematics(blk);
console.log('after switch 0.3s: vA=', kA2.vx.toFixed(3), 'vB=', kB2.vx.toFixed(3), 'aA=', kA2.aMag.toFixed(3), 'aB=', kB2.aMag.toFixed(3));

const { e: e0 } = build();
const sc = LabCore.serializeScene(e0, { airDrag: { on: false, k: 0.5, model: 'linear' }, frictionless: false, timeScale: 1 });
fs.writeFileSync('/var/minis/workspace/block-board-scene.json', JSON.stringify(sc));
console.log('scene bodies:', sc.bodies.map(b => b.label + ' fx=' + b.fx + ' fric=' + b.friction));
