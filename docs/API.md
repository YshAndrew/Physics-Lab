# Physics-Lab 开发者 API（M4 扩展平台）

> 目标四：把本项目当作物理仿真教学项目的**开发平台**。本文档给出扩展接口契约、事件总线、公共 facade 与示例，降低二次开发成本。
> 配套：[DEV_GUIDE.md](../DEV_GUIDE.md)（Matter 坑/攻坚）、[mcp/README.md](../mcp/README.md)（agent 接口）、[examples/](../examples/)。

## 0. 三层复用方式

| 层 | 入口 | 适用 |
|---|---|---|
| 纯逻辑核心 | `src/lab-core.js`（UMD，浏览器 `window.LabCore` / Node `require`） | 无 UI 复用物理/单位/受力/序列化/模板；Node 须先 `LabCore.bindMatter(Matter)` |
| 浏览器 facade | `window.PhysicsLab` | 在页面内/控制台/注入脚本驱动整个实验室（含 UI） |
| MCP stdio | `mcp/server.mjs` | 任意支持 MCP 的 agent 填配置即用（headless，与网页同一套物理） |

三者共享 **场景 schema v2** 与单位标定，物理一致。

## 1. 单位与常量（lab-core）

- `G0=9.81`、`PX_PER_M≈101.94`（像素/米）、`VEL_TO_MS≈0.5886`（Matter 速度→m/s）、`IMPULSE_TO_N≈35.316`、`FORCE_TO_MATTER=1/9810`（N→Matter 力）、`SPRING_K_TO_MATTER=1e-6`。
- 画布坐标 y 向下；米制换算 `x_m = x_px / PX_PER_M`。

## 2. 注册扩展（lab-core & facade）

### registerPreset(def) → unregister()
```js
LabCore.registerPreset({
  id: 'my-scene', name: '我的场景', desc: '…',
  build(Matter, engine) {           // 直接向 engine.world 添加 bodies/constraints
    const ground = Matter.Bodies.rectangle(0, 400, 4000, 40, { isStatic: true, label: 'ground' });
    const box = Matter.Bodies.rectangle(0, 0, 50, 50, { label: 'block' });
    Matter.Composite.add(engine.world, [ground, box]);
  },
});
```
- 校验 `{id,name,build}`；id 重复抛错。注册后**场景库弹窗下次打开即出现**。
- 返回卸载函数。

### registerTemplate(def) → unregister()
```js
LabCore.registerTemplate({
  id: 'my-tpl', name: '我的题目',
  params: { m: { label: '质量/kg', min: 0.5, max: 10, step: 0.5, value: 2 } },
  build(Matter, engine, p) { /* 用参数 p 建场景，返回 {known:[{label,text}], focus:body} */ },
  problem(p) { return '题目文本…'; },
  steps(p) { return ['步骤1…', '步骤2…']; },
});
```
- 校验 `{id,name,params,build,problem,steps}`。注册后**题目模板弹窗即出现**。

### registerForceType({id,label})
登记自定义力类型 id（供受力分析/概念卡扩展），返回 id。

## 3. 事件总线（lab-core & facade）

`on(evt, fn) → off`、`off(evt, fn)`、`emit(evt, payload)`。
可用事件 `EVENTS`：
`preset:load`、`template:load`、`scene:load`、`scene:export`、`select`、`step`、`force:change`、`register`。
- 插件回调抛异常**不会拖垮主程序**（内部 try/catch）。
- `step` 每物理步触发（payload `{t}`），高频事件请自行节流。

## 4. 浏览器 facade `window.PhysicsLab`

| 方法 | 说明 |
|---|---|
| `version` / `core` | 版本号 / lab-core 引用 |
| `on/off/emit/EVENTS` | 事件总线 |
| `registerPreset/registerTemplate/registerForceType` | 注册扩展 |
| `loadPreset(id)` / `loadTemplate(id, params?)` | 加载场景/题目 |
| `getScene()/serialize()` | 当前场景 schema v2 |
| `deserialize(data)` | 恢复场景（压撤销栈） |
| `exportScene()` | 导出 JSON 文件 |
| `bodies()` / `byId(idOrLabel)` / `select(idOrBody)` | 物体查询/选中 |
| `applyForce(id, fx, fy)` | 设恒力（N），触发 force:change |
| `setVelocity(id, vx, vy)` | 设初速（m/s） |
| `step()` / `play()` / `pause()` | 单步/播放/暂停 |
| `setAirDrag(on, k?, model?)` / `setFrictionless(on)` | 理想化开关 |

## 5. 场景 schema v2（序列化契约）

`{ version:2, bodies:[{id,label,x,y,angle,vx,vy,av,isStatic,friction,…,manualForces, circle:{r}|polygon:{verts}|rect:{w,h}}], constraints:[…], extra:{timeScale,running,airDrag,frictionless,knownLabels,activeTemplate,forceMode} }`。
- `body.id` 稳定，供 MCP/AI/插件引用。
- 导入做校验（见 M5），非法字段丢弃不崩溃。

## 6. 示例

- [examples/plugin-example.mjs](../examples/plugin-example.mjs)：Node 端注册自定义预设+模板+订阅事件（headless）。
- [examples/plugin-browser.js](../examples/plugin-browser.js)：浏览器 drop-in 插件。从**仓库根**起静态服务后在 `src/index.html` 加 `<script src="../examples/plugin-browser.js">`；或页面加载后粘贴进控制台。注册"连接体"预设并监听 step。
- [scripts/mcp-demo.mjs](../scripts/mcp-demo.mjs)：MCP 演示脚本（spawn server→握手→加载斜面→查受力→步进→打印苏格拉底式问答素材）。

## 7. 开发约定 / 坑（详见 DEV_GUIDE §1）

- 接触法线 `collision.normal` 由 bodyB 指向 bodyA；A 取 +n、B 取 −n。
- `Bodies.fromVertices` 质心对齐会偏移，斜面创建需补偿质心。
- 弹簧 `stiffness=0` 是陷阱，用 `0.0001`+胡克换算。**理想绳例外**：`rope_joint` 的 stiffness=0 + `plugin.ideal=true` 是故意设计（Matter 链式 stiff=1 病态），由 `enforceRopes` 运动学求解器独占；每步 `Engine.update` 后必须调 `enforceRopes`（index/MCP/tests 已接）。
- 引擎默认 `frictionAir=0.01` 暗中阻尼，`applyCustomForces` 每步清零（单一来源）。
- 静态 body `mass=Infinity`，受力/运动学计算需守卫。