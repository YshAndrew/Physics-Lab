// 运行真实 quest 模块，手动驱动事件和轮询，不依赖浏览器计时。
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';

const events = new EventEmitter(), clicks = new EventEmitter(), storage = new Map();
const bodies = [{ isStatic: true }];
let tick, hidden = false;
function element() {
  return { style: {}, classList: { add() {}, remove() {} }, setAttribute() {},
    appendChild() {}, querySelector: element, getContext() {}, addEventListener() {} };
}
const document = {
  readyState: 'complete', body: element(), head: element(), createElement: element,
  getElementById: id => id === 'sw-guides-off' ? { getAttribute: () => String(hidden) } : null,
  addEventListener: clicks.on.bind(clicks),
};
const window = { PhysicsLab: { on: events.on.bind(events), bodies: () => bodies,
  _debug: () => ({ running: false, sel: 1 }) } };
vm.runInNewContext(readFileSync(new URL('../src/quest.js', import.meta.url), 'utf8'), {
  document, window, setTimeout() {}, setInterval(fn) { tick = fn; return 1; },
  localStorage: { getItem: k => storage.get(k), setItem: (k, v) => storage.set(k, v) },
});
const q = window.LabQuest, done = i => q.state().done[i];
q.start(true);
events.emit('select', { body: bodies[0] }); tick();
assert.equal(done(2), false, '静态主选体不能通过轮询完成任务');
events.emit('select', { body: { isStatic: false } });
assert.equal(done(2), true, '动态主选体完成任务');

clicks.emit('click', { target: { closest: () => true } }); tick();
assert.equal(done(5), false, '点击但未保存成功不计入');
hidden = true; events.emit('scene:save'); tick();
assert.equal(done(5), false, '关闭引导不推进');
hidden = false; events.emit('scene:save');
assert.equal(done(5), true, '显式保存成功完成任务');

bodies.push({}); events.emit('preset:load'); tick();
assert.equal(done(3), true); assert.equal(done(0), false, '换场景不算手动放置');
bodies.pop(); tick(); bodies.push({}); tick();
assert.equal(done(0), true, '删除后再放置也算');
q.reset(); q.stop(true);
events.emit('scene:export'); assert.equal(done(5), false);
q.start(true);
assert.equal(storage.get('physics-lab-quest-off'), '');
events.emit('scene:export'); assert.equal(done(5), true, '主动重开后导出正常推进');
assert.equal(events.listenerCount('scene:save'), 1);
console.log('quest-fix: 任务行为回归通过');
