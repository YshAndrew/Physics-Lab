import Matter from 'matter-js';
import LabCore from './src/lab-core.js';
LabCore.bindMatter(Matter);
const { Engine, Composite, Bodies, Body } = Matter;
const e = Engine.create(); e.gravity.y = 1; e.positionIterations = 10; e.velocityIterations = 8;
const board = Bodies.rectangle(0, 200, 200, 44, { label: 'A', friction: 0.5, frictionStatic: 0.75, restitution: 0 });
Body.setMass(board, 2); board.plugin = { fx: 10, fy: 0 };
Composite.add(e.world, [board]);
console.log('mass', board.mass, 'inv', board.inverseMass, 'inertia', board.inertia);
for (let i = 0; i < 10; i++) {
  LabCore.applyCustomForces(Matter, e, {});
  if (i === 0) console.log('force before update', board.force);
  Engine.update(e, 1000/60);
}
console.log('vel px/step', board.velocity.x, '-> m/s', board.velocity.x * 0.5886, 'x', board.position.x);
// no setMass variant
const e2 = Engine.create(); e2.gravity.y = 1; e2.positionIterations = 10; e2.velocityIterations = 8;
const b2 = Bodies.rectangle(0, 200, 200, 44, { label: 'A', friction: 0.5, restitution: 0, density: 0.001 });
b2.plugin = { fx: 10, fy: 0 };
Composite.add(e2.world, [b2]);
for (let i = 0; i < 10; i++) { LabCore.applyCustomForces(Matter, e2, {}); Engine.update(e2, 1000/60); }
console.log('variant2 mass', b2.mass, 'vel', b2.velocity.x, 'x', b2.position.x);
