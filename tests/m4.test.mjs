// M4 扩展平台测试：注册/卸载/事件总线/校验（core 级，headless）
// 运行: npm test
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const Matter = require('matter-js');
const LC = require('../src/lab-core.js');
LC.bindMatter(Matter);

let passed = 0;
function test(name, fn) { fn(); passed++; console.log('  ✓ ' + name); }
console.log('M4 扩展平台测试');

const basePresets = LC.PRESETS.length, baseTpls = LC.TEMPLATES.length;

test('registerPreset 生效且可卸载', () => {
  const un = LC.registerPreset({ id: 't-p', name: '测试预设', build(M, e) { M.Composite.add(e.world, M.Bodies.circle(0, 0, 10)); } });
  assert.ok(LC.PRESETS.some(p => p.id === 't-p'));
  un();
  assert.ok(!LC.PRESETS.some(p => p.id === 't-p'));
  assert.equal(LC.PRESETS.length, basePresets);
});
test('registerPreset 校验缺字段抛错', () => {
  assert.throws(() => LC.registerPreset({ id: 'x' }), /registerPreset/);
});
test('registerPreset id 重复抛错', () => {
  assert.throws(() => LC.registerPreset({ id: 'demo', name: 'dup', build() {} }), /重复/);
});
test('registerTemplate 生效且可卸载', () => {
  const un = LC.registerTemplate({ id: 't-t', name: '测试模板', params: {}, build() { return { known: [] }; }, problem() { return 'p'; }, steps() { return ['s']; } });
  assert.ok(LC.TEMPLATES.some(t => t.id === 't-t'));
  un();
  assert.equal(LC.TEMPLATES.length, baseTpls);
});
test('事件总线 on/emit/off', () => {
  let hits = 0;
  const off = LC.on('register', () => hits++);
  LC.emit('register', { kind: 'preset', id: 'a' });
  LC.emit('register', { kind: 'preset', id: 'b' });
  assert.equal(hits, 2);
  off();
  LC.emit('register', {});
  assert.equal(hits, 2);
});
test('未知事件抛错', () => {
  assert.throws(() => LC.on('nope', () => {}), /未知事件/);
});
test('插件回调异常不拖垮 emit', () => {
  LC.on('select', () => { throw new Error('plugin boom'); });
  let ok = false;
  LC.on('select', () => { ok = true; });
  LC.emit('select', {});
  assert.equal(ok, true);
});
test('registerForceType 登记自定义力', () => {
  const id = LC.registerForceType({ id: 'buoyancy', label: '浮力' });
  assert.equal(id, 'buoyancy');
  assert.ok(LC.FORCE_TYPES.includes('buoyancy'));
});

console.log(`\n${passed} 项全部通过`);