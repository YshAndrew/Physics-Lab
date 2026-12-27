# Physics-Lab 开发者 API（M4 扩展平台）

> 目标四：把本项目当作物理仿真教学项目的**开发平台**。本文档给出扩展接口契约、事件总线、公共 facade 与示例，降低二次开发成本。
> 配套：[DEV_GUIDE.md](../DEV_GUIDE.md)（Matter 坑/攻坚）、[mcp/README.md](../mcp/README.md)（agent 接口）、[examples/](../examples/)。

## 0. 四层复用方式

| 层 | 入口 | 适用 |
|---|---|---|
| 独立物理引擎 | `src/physics-engine/`（`window.PhysicsEngine` / ESM `physics-engine.mjs` / CommonJS `physics-engine.js`） | 独立复用纯物理核心或直接嫁接到其他 2D 平台/跑酷游戏：`createWorld` 世界封装、固定步进、CCD、绳/滑轮、曲面、受力/运动学、序列化、碰撞事件、射线/地面检测；详见 [physics-engine/README.md](../src/physics-engine/README.md) |
| 纯逻辑教学/扩展层 | `src/lab-core.js`（UMD，浏览器 `window.LabCore` / Node `require`） | 在引擎核心之上复用单位/受力/序列化/模板/预设/关系曲线/仿真扫描；Node 自动加载引擎，浏览器先引入 `physics-engine/physics-engine.js` |
| 浏览器 facade | `window.PhysicsLab` | 在页面内/控制台/注入脚本驱动整个实验室（含 UI） |
| MCP stdio | `mcp/server.mjs` | 任意支持 MCP 的 agent 填配置即用（headless，与网页同一套物理） |

四者共享 **场景 schema v2** 与单位标定，步进管线统一走 `PhysicsEngine.stepSimulation`，物理一致。

## 1. 单位与常量（physics-engine / lab-core）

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
`preset:load`、`template:load`、`scene:load`、`scene:export`、`scene:save`、`select`、`step`、`force:change`、`register`、`coach:msg`。
`scene:save`（v3.31.2）：用户手动保存到浏览器成功后发送，payload `{}`，失败或自动保存时不发送。
`coach:msg`（v3.31）：AI 面板/导师面板每条对话消息，payload `{source:'ai-panel'|'agent-lab', role:'user'|'teacher', passive?}`；`passive:true` 表示未打开面板的自动问候。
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
| `applyForce(id, fx, fy)` | 设恒力（N，**Matter 世界坐标：x 右、y 向下为正**），触发 force:change；向上力传负 fy。注意网页 AI 老师 `simulate` 工具的 fy 则是向上为正（内部已换算） |
| `setVelocity(id, vx, vy)` | 设初速（m/s） |
| `step()` / `play()` / `pause()` | 单步/播放/暂停 |
| `openSweep()` / `openReport()` | 打开函数扫描/实验报告弹窗 |
| `SIMULATION_SCANS` | 可仿真实测的关系注册表（其余关系仅解析曲线） |
| `_sweep()` / `_slack()` | 扫描与松弛绳只读诊断（供浏览器回归/插件检查） |
| `setAirDrag(on, k?, model?)` / `setFrictionless(on)` | 理想化开关 |

## 5. 场景 schema v2（序列化契约）

`{ version:2, gravity, bodies:[{id,label,x,y,angle,vx,vy,av,isStatic,friction,frictionStatic,frictionBase?,kind:'circle'|'polygon'|'rect',r?|verts?|w?,h?,…,manualForces,ropeId?,rope?,curveId?,curve?}], constraints:[{label,bodyA,bodyB,pointA,pointB,length,stiffness,damping,k,c,ropeId?,ideal?}], pulleys:[{pulley,a,b,tA,tB}], extra:{timeScale,running,airDrag:{on,k,model,perMass},frictionless,knownLabels,activeTemplate,forceMode} }`。
- **坐标与 ID 口径**：存档内 `x,y` 为 Matter 世界像素（y 向下），`vx,vy` 为 Matter 步速度；`body.id` 是当前引擎实例内的 **Matter 运行时数字 ID，读档/撤销/重建后会变化，不能跨读档当作稳定主键**。跨会话或插件持久引用请用 `label` 并处理重名，或使用 MCP 简化层的模糊 `body` 选择器。持久 `uid` 尚未引入 schema v2。
- `constraints[].bodyA` / `bodyB` 为 `bodies` 下标，**显式 `null` 表示世界固定锚点（此时对应 `point` 即世界坐标）**；外部 JSON 中非 null 下标若指向被丢弃的非法坐标体，该约束会被跳过而不会误接成世界锚。两端均为 `null` 的约束无效。
- **光滑开关存档**：`friction` 保存当前真实生效摩擦（光滑开启时为 0），被屏蔽的原摩擦存在可选 `frictionBase` / `frictionStaticBase`；`extra.frictionless=true` 时读档自动保持光滑并在关闭开关时恢复底摩擦。
- `matchForces(student, truth, angTol?, magTol?)` 返回 `{ ok, missing, extra, wrong, correct }`：`missing` 仅含未匹配真值，`extra` 为多余学生力，`wrong` 为 `{student,truth,label,angleDeg,relError,kind:'magnitude'|'direction'|'both'}`（其对应真值已消耗，不会重复出现在 `missing`）。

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

## 8. 仿真扫描与报告/绳渲染辅助（v3.23）

### `LabCore.SIMULATION_SCANS / simulateScan(Matter, relationId, params?, opts?)`

```js
const result = LabCore.simulateScan(Matter, 'n2-aF', { m: 2 }, {
  samples: 9,                 // 钳制 3–21；缺省用注册表 defaultSamples
  onProgress(done, total) {}, // Worker 据此发进度，Node 可省略
});
// result: { relationId, points:[{x,y,expected,error,relativeError}],
//           errors:[{x,message}], samples, elapsedMs }
```

- 支持 `n2-aF / n2-am / ff-vt / ff-ht / ff-vh / ramp-aθ / pend-TL / proj-Rθ / proj-Hθ`；注册表给出各关系安全测量区间。
- 每个样本创建并清理独立 Engine；内部 `scanStep` 直接调用 `PhysicsEngine.stepSimulation`（与 app/MCP 同一函数），绝不引用主页面场景。
- `ramp-aθ` 当前只接受 `μ=0`。`μ>0` 会明确抛出“静摩擦锁定”错误，不输出伪精确点；根治依赖约束-接触同环。
- 浏览器 UI 由 `src/sim-scan-worker.js` 调用；自定义关系只有解析函数时不必强行加入扫描注册表。

### `ReportHtml`（`src/report-html.js`，UMD）

- `escapeHtml(value)`：转义 `& < > " '`。
- `renderMarkdown(md)`：支持 1–4 级标题、段落、无序/有序列表、GFM 风格简单表格、`**粗体**` 与行内 code；返回语义 HTML。
- `document(md, screenshotDataUrl?, title?)`：生成带移动视口/打印 CSS 的独立 HTML；只接受 PNG/JPEG base64 截图地址，其他协议丢弃。

### `RopeRender`（`src/rope-render.js`，UMD）

- `shouldSlack(active, spanPx, restPx)`：2%/2px 进入、0.5%/0.5px 退出滞回。
- `drapePoints(a, b, restPx, count?)`：返回 `{points,length,sag,coiled}`；普通松弛用二分反算显示弧长，共端点用折线弦长修正的盘绕。
- `pointAt(points, t)`：按弧长比例取显示点与切线角，供链节绘制/命中共用。
- 这些函数**仅返回显示几何**，不得回写 `body.position`、约束长度或场景快照。

## 9. MCP 实时桥与讲解覆盖层（v3.24）

### 架构
- `mcp/server.mjs` 启动时在本机 `127.0.0.1:<port>`（默认 8765，`--port` / `PHYSICS_LAB_BRIDGE_PORT` 可改）起 HTTP 服务：
  - `GET /` 及 `/xxx.js|.css|...` → 静态托管 `src/`；HTML 响应会注入 `window.__PHYSICS_LAB_BRIDGE__ = { token, base: '/bridge' }`。
  - `/bridge/*` 响应带 CORS 头（`access-control-allow-origin: *`，支持 `OPTIONS` 预检），页面不由 server 托管时可带 `?bridge=http://127.0.0.1:8765&token=<token>` 跨源接入；`mcp-bridge.js` 读取 `location.search` 的 `bridge`/`token`。
  - `GET /bridge/hello?token&cid`：页面握手，最新 `cid` 成为活动页面。
  - `GET /bridge/next?token&wait&cid`：长轮询取命令（队列为空最多挂 `wait` ms 返回 204；非活动页面返回 409）。
  - `POST /bridge/result?token&cid`：页面回执 `{id, ok, result, error}`。
- 有活动页面（在途长轮询或 `lastSeen < TTL`）时，除 `list_*` 外的工具调用都转发给页面执行；页面返回的场景会 `deserializeScene` 同步到 server 的 headless 影子引擎。页面断开/超时 → 自动回退 headless 引擎。
- 默认仅绑定 127.0.0.1（`--host` / `PHYSICS_LAB_BRIDGE_HOST` 可改；`--no-bridge` / `PHYSICS_LAB_BRIDGE_DISABLE=1` 关闭桥），所有 `/bridge/*` 需 token；`src/mcp-bridge.js` 仅在发现注入配置（或 `?bridge=&token=`）时启动，`file://`/`minis://` 直接打开时零副作用。
- 桥信息：监听成功后 stderr 打印地址；同时写 `<tmpdir>/physics-lab-bridge.json`（`PHYSICS_LAB_BRIDGE_INFO_FILE` 可改）；MCP 工具 `bridge_info` 返回 `url / connectUrl / externalPageHint / connected / mode / infoFile`。

### 页面侧桥（`src/mcp-bridge.js`）
- 只通过 `window.PhysicsLab` facade + `window.LabCore` 操作页面引擎/画布，不另写物理。
- 桥模式加载场景后调用 `setPaused(true)`：由 MCP 的 `step`/`run` 按约 60 帧/秒（墙钟节奏、后台标签页可补齐）推进，保证确定性与可见性。
- 覆盖层（独立 fixed canvas + DOM，不影响原有 UI）：
  - `explain` → 右下讲解卡片（`**粗体**`、`` `code` ``、步骤进度）；
  - `highlight` → 脉动虚线框 + 标签（按物体 bounds 实时跟随）；
  - `annotate` → 引线气泡（跟随物体或固定世界坐标）；
  - `focus` → 调 facade 镜头平滑动画；
  - 页面顶部状态徽标 `#mcp-badge` 与操作日志 `#mcp-log`；首次引导弹窗在 Agent 接管时自动收起。
- 调试接口：`window.__mcpBridge.state()`（connected/highlights/annotations/explainVisible）、`window.__mcpBridge.clearOverlays()`。

### facade 新增方法（MCP 桥/插件可用）
| 方法 | 说明 |
|---|---|
| `setPaused(paused)` | 设页面播放/暂停，返回是否已暂停 |
| `focus(idOrLabel, { zoom?, follow?, duration? })` | 镜头平滑聚焦到物体（follow=true 锁定跟随并选中） |
| `focusWorld(wx, wy, { zoom?, duration? })` | 镜头聚焦到世界坐标（Matter 世界 px） |
| `focusReset()` | 停止跟随并 `frameScene()` 复位 |
| `toast(msg, kind?)` | 弹页面提示 |
| `setAirDrag(on, k?, model?)` / `setFrictionless(on)` | 现真实作用于页面实体与 UI 开关并返回值 |

### MCP 新增工具（仅页面连接时有效，否则返回 `{delivered:false, mode:"headless", note}`）
`explain {text,title?,step?,total?,sticky?}`、`highlight {bodyId,on?,color?,label?}`、`annotate {bodyId?,x?,y?,text,offsetX?,offsetY?,clear?}`、`focus {bodyId?|x,y,zoom?,follow?,duration?}`、`set_paused {paused}`；另有任何模式都有效的 `bridge_info {}`。


## 10. MCP 简化调用层（v3.29）

给 AI 讲题用的高层工具（`mcp/server.mjs` 内编排既有工具，页面/headless 自动适配；原 29 个工具保留兼容）。

| tool | 说明 |
|---|---|
| `page {open?,force?,dryRun?}` | 页面状态/自动打开（合并 bridge_info + open_page，返回精简字段） |
| `state {all?,full?}` | 精简状态（过滤绳链节；坐标米、y 向上为正） |
| `catalog {what?}` | 预设 / 模板（含参数表）/ 关系函数 / 错题题库 `bank`（id/title/topic/hasScene） |
| `load {id?|scene?, kind?, params?, returnScene?}` | 自动识别 preset/template/bank/scene；返回加载后精简状态；模板附 `problem/steps`；`load {id:"M#104"}` 自动读题库 scene 并返回 `bank{stem,answer,trap,errorType}`/`problem`/`answer`/`trap`（无 scene 的题返回 `scene:null`，不改当前场景） |
| `advance {ms?|steps?|play?, speed?}` | 推进/播放/暂停三选一，返回推进后状态 |
| `inspect {body?, what?}` | body 支持 label/id/唯一子串；返回 kinematics（x 右/y 上，vx/ax 与 state 同号）+forces+sumF |
| `apply {body?, force?, velocity?, ideal?, ops?}` | 恒力(N)/初速度(m/s)/理想化开关；y 向上为正；`ops:[{body,force?,velocity?}]` 可一次批量改多物体（也可与单 body/ideal 混用）；返回状态 |
| `curve {id, params?, n?}` | 关系曲线（默认 60 点，3 位小数） |
| `teach {...teach_step}` | teach_step 简化入口：bodyId 模糊匹配 + `runMs/runSpeed/askQuestion/askOptions` 快捷字段；`action.force:{bodyId,fx,fy}` 单位 N、x 右 y 上（简化层会换算到底层 y 向下） |
| `ask {question, options?, ...}` | ask_user 简化入口（q/opts 别名） |
| `build_scene {bodies, ground?, pulleys?, ropes?, knownLabels?, dryRun?}` | 声明式构建 schema v2 场景（box/ball/ramp/pulley/rope；米、x 右 y 上；默认建完即加载并暂停） |

约定：简化层所有量均为 SI，x 向右、y 向上为正；物体引用容忍 label/id/唯一子串；写操作直接返回动作后的精简状态；页面未连接时显式带 `mode:"headless"` 与 `note`。
