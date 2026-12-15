import Matter from 'matter-js';
import LabCore from './src/lab-core.js';
LabCore.bindMatter(Matter);
const { Engine, Composite, Bodies, Body } = Matter;
const e = Engine.create(); e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8;
const g = Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, label: 'ground', friction: 0, frictionStatic: 0, restitution: 0 });
const board = Bodies.rectangle(0, 358, 720, 44, { label: 'A', friction: 0.5, frictionStatic: 0.75, restitution: 0 });
Body.setMass(board, 2); board.plugin = { fx: 10, fy: 0 };
Composite.add(e.world, [g, board]);
for (let i = 0; i < 12; i++) {
  LabCore.applyCustomForces(Matter, e, {});
  Engine.update(e, 1000/60);
  console.log(i, 'force', board.force.x.toExponential(2), 'vx', board.velocity.x.toFixed(3), 'x', board.position.x.toFixed(2), 'y', board.position.y.toFixed(2));
}
