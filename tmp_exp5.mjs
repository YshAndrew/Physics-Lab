import Matter from 'matter-js';
const { Engine, Composite, Bodies, Body, Events } = Matter;
const e = Engine.create(); e.gravity.y = 1;
const g = Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, label: 'ground', friction: 0, frictionStatic: 0, restitution: 0 });
const board = Bodies.rectangle(0, 358, 720, 44, { label: 'A', friction: 0.5, frictionStatic: 0.75, restitution: 0 });
Body.setMass(board, 2); board.plugin = { fx: 10, fy: 0 };
Composite.add(e.world, [g, board]);
console.log('ground friction', g.friction, 'fs', g.frictionStatic, 'board friction', board.friction);
Events.on(e, 'collisionActive', (ev) => {
  const p = ev.pairs[0];
  console.log('pair friction', p.friction, 'static', p.frictionStatic, 'sep', p.separation, 'contactCount', p.contactCount);
});
for (let i = 0; i < 4; i++) { Body.applyForce(board, board.position, { x: 10 / 9810, y: 0 }); Engine.update(e, 1000/60); }
console.log('vel', board.velocity.x);
