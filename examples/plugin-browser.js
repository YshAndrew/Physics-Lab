// 浏览器 drop-in 插件示例。
// 用法 A：从【仓库根目录】起静态服务（python3 -m http.server），打开 /src/index.html，
//         在其 </body> 前加 <script src="../examples/plugin-browser.js"></script>。
//         （若只把 src/ 当服务根，../examples 会 404，请改用用法 B。）
// 用法 B：页面加载后直接把本文件内容粘贴进控制台。
// 依赖：window.PhysicsLab（M4 facade）。
(function () {
  const PL = window.PhysicsLab;
  if (!PL) { console.warn('[plugin] 未检测到 window.PhysicsLab，请在页面加载后运行'); return; }

  // 注册一个"连接体"预设：绳连两物块
  PL.registerPreset({
    id: 'plugin-connected', name: '插件·连接体', desc: '绳连两物块，观察张力传递（插件注册）',
    build(M, engine) {
      const ground = M.Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, label: 'ground' });
      const a = M.Bodies.rectangle(-100, 0, 50, 50, { label: 'A' });
      const b = M.Bodies.rectangle(100, 0, 50, 50, { label: 'B' });
      const rope = M.Constraint.create({ bodyA: a, bodyB: b, length: 200, stiffness: 0.9, label: 'rope' });
      M.Composite.add(engine.world, [ground, a, b, rope]);
    },
  });

  // 订阅 step：每 60 步打印一次选中物体速度（节流示例）
  let n = 0;
  PL.on('step', () => {
    if (++n % 60 !== 0) return;
    const sel = PL.bodies().find(b => b.label === 'A');
    if (sel) console.log('[plugin] t≈' + (n / 60).toFixed(0) + 's A.v=', (sel.velocity.x * PL.core.VEL_TO_MS).toFixed(2), 'm/s');
  });

  PL.on('preset:load', e => console.log('[plugin] 加载预设', e.id));

  // M10/M11 扩展：贡献一条关系曲线 + 一个绳材质（立即进函数图线下拉/绳面板材质下拉）
  PL.registerRelation({
    id: 'plugin-rel', name: '插件 y=√x', formula: 'y = √x',
    x: { key: 'x', label: 'x', unit: '', min: 0, max: 9 },
    y: { label: 'y', unit: '' }, params: [], fn: (p, x) => Math.sqrt(x),
  });
  PL.registerRopePreset({ id: 'plugin-rope', name: '插件弹力绳', patch: { stiffness: 0.3, density: 0.25 } });
  console.log('[plugin] 已注册 plugin-connected / plugin-rel / plugin-rope，打开场景库·函数图线·绳面板可见');
})();