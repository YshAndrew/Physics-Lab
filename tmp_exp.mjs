import Matter from 'matter-js';
import LabCore from './src/lab-core.js';
LabCore.bindMatter(Matter);
const { Engine, Composite, Bodies, Body } = Matter;
function run(name, opt) {
  const e = Engine.create(); e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8;
  const g = Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, label: 'ground', restitution: 0 }); g.friction = opt.gf; g.frictionStatic = opt.gfs;
  const board = Bodies.rectangle(0, 358, 720, 44, { label: 'A', friction: opt.bf, frictionStatic: opt.bfs, restitution: 0 });
  Body.setMass(board, 2);
  const blk = Bodies.rectangle(-320, 313, 46, 46, { label: 'B', friction: opt.bf, frictionStatic: opt.bfs, restitution: 0 });
  Body.setMass(blk, 1); Body.setVelocity(blk, { x: 8 / LabCore.VEL_TO_MS, y: 0 });
  board.plugin = { fx: opt.F, fy: 0 }; blk.plugin = { fx: 0, fy: 0 };
  Composite.add(e.world, [g, board, blk]);
  const step = () => { LabCore.applyCustomForces(Matter, e, {}); Engine.update(e, 1000/60); LabCore.enforceRopes(Matter, e); LabCore.solvePulleys(Matter, e, 1/60); LabCore.trackAccel(Matter, e, 1/60); LabCore.checkRopeBreak(Matter, e); };
  for (let i = 0; i < 15; i++) step();
  const vA0 = board.velocity.x * LabCore.VEL_TO_MS, vB0 = blk.velocity.x * LabCore.VEL_TO_MS;
  for (let i = 0; i < 30; i++) step();
  const vA1 = board.velocity.x * LabCore.VEL_TO_MS, vB1 = blk.velocity.x * LabCore.VEL_TO_MS;
  console.log(name, 'aA=', ((vA1 - vA0) / 0.5).toFixed(2), 'aB=', ((vB1 - vB0) / 0.5).toFixed(2), 'vA=', vA1.toFixed(2), 'vB=', vB1.toFixed(2), 'yA=', board.position.y.toFixed(1), 'yB=', blk.position.y.toFixed(1), 'vyB=', (blk.velocity.y*LabCore.VEL_TO_MS).toFixed(2));
}
run('base(mu .5/.5 fs .75/.75 g0/0 F1)', { bf: 0.5, bfs: 0.75, gf: 0, gfs: 0, F: 1 });
run('fs=0.5', { bf: 0.5, bfs: 0.5, gf: 0, gfs: 0, F: 1 });
run('fs=0', { bf: 0.5, bfs: 0, gf: 0, gfs: 0, F: 1 });
run('mu .5/.5, fs 0.75, F=0', { bf: 0.5, bfs: 0.75, gf: 0, gfs: 0, F: 0 });
run('mu .2/.2, fs .3', { bf: 0.2, bfs: 0.3, gf: 0, gfs: 0, F: 1 });
run('mu .9/.9 fs 1.5', { bf: 0.9, bfs: 1.5, gf: 0, gfs: 0, F: 1 });
