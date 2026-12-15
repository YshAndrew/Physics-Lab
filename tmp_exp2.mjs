import Matter from 'matter-js';
import LabCore from './src/lab-core.js';
LabCore.bindMatter(Matter);
const { Engine, Composite, Bodies, Body } = Matter;
function mk(withBlock, withBoard, F, v0) {
  const e = Engine.create(); e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8;
  const g = Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, label: 'ground', friction: 0, frictionStatic: 0, restitution: 0 });
  const arr = [g];
  let board, blk;
  if (withBoard) {
    board = Bodies.rectangle(0, 358, 720, 44, { label: 'A', friction: 0.5, frictionStatic: 0.75, restitution: 0 });
    Body.setMass(board, 2); board.plugin = { fx: F, fy: 0 }; arr.push(board);
  }
  if (withBlock) {
    blk = Bodies.rectangle(-320, 310, 46, 46, { label: 'B', friction: 0, frictionStatic: 0, restitution: 0 });
    Body.setMass(blk, 1); Body.setVelocity(blk, { x: v0 / LabCore.VEL_TO_MS, y: 0 }); arr.push(blk);
  }
  Composite.add(e.world, arr);
  return { e, board, blk };
}
const step = (e) => { LabCore.applyCustomForces(Matter, e, {}); Engine.update(e, 1000/60); LabCore.enforceRopes(Matter, e); LabCore.solvePulleys(Matter, e, 1/60); LabCore.trackAccel(Matter, e, 1/60); LabCore.checkRopeBreak(Matter, e); };
function report(name, o, n) {
  const { e, board, blk } = o;
  for (let i = 0; i < 15; i++) step(e);
  const v0A = board ? board.velocity.x * 0.5886 : 0, v0B = blk ? blk.velocity.x * 0.5886 : 0;
  for (let i = 0; i < n; i++) step(e);
  const v1A = board ? board.velocity.x * 0.5886 : 0, v1B = blk ? blk.velocity.x * 0.5886 : 0;
  console.log(name, 'aA=', ((v1A - v0A) / (n / 60)).toFixed(2), 'aB=', ((v1B - v0B) / (n / 60)).toFixed(2),
    board ? `yA=${board.position.y.toFixed(1)} angA=${board.angle.toFixed(3)}` : '', blk ? `yB=${blk.position.y.toFixed(1)} angB=${blk.angle.toFixed(3)} vyB=${(blk.velocity.y * .5886).toFixed(2)}` : '');
}
report('board only F=1', mk(false, true, 1, 0), 30);
report('board only F=10', mk(false, true, 10, 0), 30);
report('block on board rest (mu0)', mk(true, true, 0, 0), 30);
report('block slide (mu0 block) v0=8', mk(true, true, 0, 8), 30);
