# Physics-Lab 开发指导

> **当前维护模式（v3.32.0 起）**：**一人维护、MCP 优先（B → A，先做 AI Agent 可驱动物理平台，再服务课堂教学）**。不再受 `file://` 双击与零构建永久约束；物理目标要求覆盖摩擦连接体、大跨弧与重绳的定量化。外部引擎使用者自行接入，下文 §1–§53 中的 U/D/T/GPT Plus 三人分工仅为历史记录。
> 配套：`src/physics-engine/`（独立物理核心）、`src/lab-core.js`（教学/扩展层）、`tests/*.test.mjs`（自动发现，当前 **39 套件**，`npm test`）+ `src/selftest.html`（浏览器 **58 断言**，`npm run test:browser`）。最新交接见 **§54**。
> 难度标记：🔴 高（需攻坚/有坑） 🟡 中 🟢 低（常规）。
> 当前基线：**v3.32.0**（引擎包 1.0.1）。改 `lab-core.js` 必须同步 bump `index.html` 与 `sim-scan-worker.js` 的 `?v=` 及 `APP_VERSION`（已有测试门禁）。
> **步进管线唯一来源**：`PhysicsEngine.stepSimulation`（页面 `stepPhysics`、MCP `step`、`PhysicsWorld`、扫描 `simulateScan` 共用）。CI 在 PR 与推送均跑 Node + 浏览器 selftest，PR 不部署。
> **仍未定量化（目标很高但 v3.32.0 未宣称完成）**：一般含摩擦连接体的约束-接触同环求解、动滑轮省力动力学、重绳质量分布/capstan/缠绕、大跨度三点弧与曲面精确能量守恒。v3.32.0 修的是实现 bug 与理想轻绳/实体链基本稳定性。

## 0. 共享底层契约（先读，所有模块都依赖）

`src/physics-engine/physics-engine.js`（UMD：浏览器 `window.PhysicsEngine` / Node `require`）+ `physics-engine.mjs`（ESM 包装）是独立物理引擎，**浏览器与 Node 共用同一份**，物理一致性靠它保证。`src/lab-core.js`（UMD）在其上保留教学预设/模板/关系曲线/仿真扫描/事件总线，并透传全部引擎核心 API；Node 自动加载引擎，浏览器需先引入 `physics-engine/physics-engine.js`（再引入 `lab-core.js`）。Node 用前先 `bindMatter(Matter)` / `LabCore.bindMatter(Matter)`。

导出 API：
- 常数：`G0=9.81`、`PX_PER_M≈101.94`（1m 的像素）、`VEL_TO_MS≈0.5886`、`IMPULSE_TO_N≈35.316`、`FORCE_TO_MATTER=1/9810`、`SPRING_K_TO_MATTER=1e-6`、`SCHEMA_VERSION=2`。
- 绳/约束：`makeRope / rebuildRope / setRopeTuning / cutRope / ropeInfo / ropeTensions / enforceRopes(Matter,engine,iter?,opts?) / projectDrag / projectVelocity / makePulley / solvePulleys`（语义与坑见 §37；**任何步进循环必须接 enforceRopes+solvePulleys**）。 物理步进顺序见 §53（含高速防穿透）。
- `serializeScene(engine, extra)` → `{version:2, bodies, constraints, extra}`；`deserializeScene(Matter, engine, data)`。
- `analyzeForces(engine, body, {g, accel, dragOn, dragK, dragModel})` → 力数组 `[{type,label,fx,fy,px,py,mag}]`（真实牛顿）。type: gravity/normal/friction/tension/spring/airResistance/applied。
- `applyCustomForces(Matter, engine, {dragOn, dragPerMass, dragK, dragModel})`：每步施加恒力(plugin.fx/fy)、胡克弹簧、空气阻力。**必须在 Engine.update 前调用**。
- `kinematics(body)` → `{vx,vy,speed,ax,ay,aMag,ke,px,py}`（SI）。`trackAccel(Matter,engine,dt)` 每步更新加速度。
- `createRampBody(Matter,cx,cy,w,h,descendRight)`、`makeRope(...)`、`cloneBody(...)`、`anchorWorld(...)`、`contactForces(...)`、`UndoStack`、`PRESETS`（id: demo/freefall/ramp/projectile/pendulum/spring/collision/newton2）。
- **M2 新增**：`TEMPLATES`（tpl-ramp/tpl-projectile/tpl-pendulum，各含 `params/build(M,engine,p)→{known,focus}/problem(p)/steps(p)`）、`decomposeAlong(fx,fy,ux,uy)`、`balanceOf(forces,tol)`、`matchForces(student,truth,angTol,magTol)`。
- **序列化**：`body.plugin.manualForces=[{label,fx,fy}]`（牛顿）已纳入 serialize/deserialize；`extra` 含 `knownLabels/activeTemplate/forceMode`。
- **摩擦Air**：`applyCustomForces` 每步清零所有非静态 body 的 `frictionAir`（网页/Node/MCP 单一来源），空气阻力唯一由 `dragOn` 控制。
- 工具：`clamp`、`num`、`polygonCentroid`、`localVertices`。

单位换算（务必用常数，别手算）：
- 速度 m/s = `body.velocity.x * VEL_TO_MS`；力 N = 接触冲量 × `IMPULSE_TO_N`；施加力引擎量 = `F(N) * FORCE_TO_MATTER`。
- 弹簧 `F引擎 = k(N/m) * Δx(px) * SPRING_K_TO_MATTER`。

## 1. 🔴 已验证的 Matter.js 坑（攻坚前必读，都是实测踩过的）

1. **碰撞法线方向**：`pair.collision.normal` 由 bodyB 指向 bodyA（指向支撑面内部）。支持力：A 取 `+n`、B 取 `−n`。两分支都取反会画进地面（本项目紧急 bug 根因）。
2. **fromVertices 质心对齐**：`Bodies.fromVertices` 把顶点面积质心对齐到创建点，直角三角形偏移 `(w/6, h/6)`。创建斜面要预先补偿质心，否则实体与预览错位。用 `createRampBody` 已处理。
3. **stiffness=0 陷阱**：`Constraint.create({stiffness:0})` 实际得 1（内部 `||` 短路）。真实弹簧用 `stiffness:0.0001` + 自定义胡克力（见 applyCustomForces）。
4. **plugin 被丢弃**：`Constraint.create` 不保留 `plugin` 选项，必须创建后 `c.plugin = {...}` 赋值。
5. **约束锚点要旋转**：渲染/计算世界锚点 = `position + rotate(pointA, body.angle − constraint.angleA)`，用 `anchorWorld`。
6. **接触冲量约定**：`F_onB = n·ΣnormalImpulse + t·ΣtangentImpulse`（仅计 `contact.vertex` 存在的接触），`F_onA` 取反；×35.316 得牛顿。静摩擦天然包含，无需额外判定。
7. **静态物体 mass=Infinity**：动能/动量会 NaN，UI 必须守卫（已做）。
8. 🔴 **引擎内置 frictionAir 暗中阻尼**：Matter  body 默认 `frictionAir=0.01`，即使自定义阻力关闭，自由落体 a 仍随速度衰减（实测 9.33→5.37→1.62）。必须每步清零 `frictionAir`，让空气阻力唯一由开关控制（已修复，见 stepPhysics）。

## 2. 🔴 MCP server（集成进项目，填配置即用）—— D 主责

目标：项目内 `mcp/` 目录提供一个 stdio MCP server，**复用 lab-core + headless Matter** 维护一个仿真实例，任何支持 MCP 的 agent（Claude Desktop/豆包/Cursor）填配置即可驱动实验室。

技术选型：Node + `@modelcontextprotocol/sdk`（`McpServer` + `StdioServerTransport`）。headless 仿真不需要 DOM，直接 `import Matter from 'matter-js'` + `import LabCore from '../src/lab-core.js'`。

工具清单（建议）：
- `list_presets` / `load_preset(id)` / `get_scene`（serializeScene）/ `export_scene`
- `query_forces(bodyId)`（analyzeForces）/ `get_kinematics(bodyId)`
- `apply_force(bodyId, fx, fy)` / `set_velocity(bodyId, vx, vy)`（写 plugin / setVelocity）
- `step(n)` / `run(ms)`（循环 applyCustomForces→Engine.update→trackAccel）
- `set_air_drag(on,k,model)` / `set_frictionless(on)`
- `screenshot`（可选，headless 渲染成本高，🔴 可后置）

骨架（`mcp/server.mjs`）：
```js
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import Matter from 'matter-js';
import LabCore from '../src/lab-core.js';
LabCore.bindMatter(Matter);
const engine = Matter.Engine.create(); engine.gravity.y = 1;
const server = new McpServer({ name: 'physics-lab', version: '2.0.0' });
server.tool('load_preset', { id: z.string() }, async ({ id }) => {
  const p = LabCore.PRESETS.find(x => x.id === id);
  Matter.Composite.clear(engine.world, false); p.build(Matter, engine);
  return { content: [{ type: 'text', text: JSON.stringify(LabCore.serializeScene(engine)) }] };
});
server.tool('step', { n: z.number().default(60) }, async ({ n }) => {
  for (let i=0;i<n;i++){ LabCore.applyCustomForces(Matter,engine,{dragOn:false}); Matter.Engine.update(engine,1000/60); LabCore.trackAccel(Matter,engine,1/60);}
  return { content: [{ type: 'text', text: JSON.stringify(LabCore.serializeScene(engine)) }] };
});
// ... 其余 tool 同理
await server.connect(new StdioServerTransport());
```

填配置即用（`mcp.config.example.json`，拷进客户端 `mcpServers`）：
```json
{ "mcpServers": { "physics-lab": { "command": "node", "args": ["/绝对路径/physics-lab/mcp/server.mjs"] } } }
```

难点与验收：
- 🔴 stdio 协议：stdout 只能输出 JSON-RPC，**任何 console.log 会污染协议**，调试用 stderr。
- 🔴 headless 与网页一致：必须复用 lab-core 与同一套单位/受力，禁止另写物理。
- 🟡 跨平台路径：配置示例用绝对路径；README 说明相对路径写法。
- 验收：用 `npx @modelcontextprotocol/inspector node mcp/server.mjs` 能列出工具并调用 `load_preset`+`step`+`query_forces` 返回正确牛顿值（如斜面 N=mg·cosθ）。

## 3. 🔴 DeepSeek 直连（浏览器，OpenAI 兼容）—— D 主责

- 端点：`POST {baseURL}/chat/completions`，默认 `baseURL=https://api.deepseek.com`，`model=deepseek-chat`（或 `deepseek-reasoner`）。Header `Authorization: Bearer <key>`。
- 🔴 **CORS 风险**：DeepSeek 官方 API 可能不允许浏览器跨域直连。对策：baseURL 可配（用户可填兼容代理/中转）；提供"连接测试"按钮；失败时降级到本地规则式提示（🟡 兜底）。**先做连通性探测再投入 UI**。
- key 仅存 localStorage，绝不上传；设置面板明示。baseURL/model 可配。
- 🟡 流式：SSE 解析 `data: {...}` 增量 `choices[0].delta.content`，`[DONE]` 结束；用 fetch + ReadableStream。
- 上下文注入（🟡）：把 `serializeScene` 精简 + 选中物体 `kinematics`/`analyzeForces` + 当前预设/任务单拼成 system/user prompt。控制 token（场景只传必要字段）。
- 🔴 苏格拉底导师 prompt：引导提问而非直接给答案；分级提示（提示→思路→解答）三档按钮；结合当前场景数据追问（如"斜面角度增大，N 怎么变？为什么？"）。
- 验收：填 key 后能就当前场景多轮对话；断网/无 key 时本地兜底提示可用；key 不出现在任何网络请求以外的地方。

## 4. 🟡 自学面板 UI —— D（U 可协助样式）

对话流（流式渲染）+ 任务单（每预设"观察什么/为什么/试一试"）+ 概念卡（点力箭头弹概念公式）+ 分级提示按钮 + 自测题（预置+AI 生成）与即时反馈。复用现有设计系统 CSS 变量与 panel 样式。

## 5. 🔴 静力学手动受力图（已进 MVP）—— U 已完成渲染/交互/基础批改，D 攻通用求解

需求：物体静止也能画标准受力图（教学受力图模式），与引擎自动受力（仿真受力模式）**双模式切换**，避免混淆。
- ✅ U 已做：双模式 select（仿真受力/教学作图）；作图模式自动暂停；在选中物体上拖拽画力（白色箭头），存 `body.plugin.manualForces`（已序列化）；列表改名(G/N/f/T/F弹/F)/删除；`matchForces` 基础批改（方向20°/大小20%容差）+ `balanceOf` ΣF 平衡提示；作图不驱动仿真。
- 🟡 D 增强批改：容差可调、按力类型语义匹配（G 必须竖直向下等）、给出纠正建议文本（供 AI 导师复用）。
- 🔴 D 通用正交分解/平衡求解：见 §11.1（沿任意接触面方向分解 + 求未知力）。
- 验收：静止共点力平衡题能画出 N/G/F 且 ΣF=0 提示平衡；正交分解分量值正确（斜面 N=mg·cosθ、下滑分量 mg·sinθ）。

## 6. 🔴 滑轮/连接体参数化模板 —— D 攻坚

Matter **无原生滑轮**。近似方案：定滑轮用静态圆 + 绳约束绕过（多段 rope 约束或单约束改向），连接体用绳/杆约束串联。难点是绳不可伸长+改向+质量传递的稳定性。建议先做"水平/竖直连接体（绳直连）"🟡，滑轮改向 🔴 作为 stretch。验收：两物块连接体 a 相同、绳张力合理；滑轮版至少定性正确。

## 7. 🟡 参数化题目模板（斜面/抛体/单摆）—— ✅ U 已完成基础版

✅ U 已做：`LC.TEMPLATES` 三模板（斜面 m/θ/μ、平抛 v₀/h、单摆 L/m/θ₀），`build` 返回已知量标注+聚焦物体；弹窗填参数实时重算 `problem/steps`；加载即生成场景+画布标注 m/θ/μ/v₀/h/L。θ→`createRampBody`；v₀→`setVelocity(v/VEL_TO_MS)`。
🟡 D 扩展：连接体/滑轮模板（§6）、共点力平衡模板、`registerTemplate` 平台接口（§11.4）。

## 8. 🟢 已由 U 完成（D 不必重复）

空气阻力可控（开关默认关+系数+线性/二次模型；**每步清零引擎内置 `frictionAir`，阻力唯一由开关控制**——否则自由落体 a 会随速度衰减，已修复并加回归）、镜头跟随+面板常驻、能量条(Eₖ/Eₚ/总能量)、平衡状态提示、光滑无摩擦开关、37 项测试、CI 门禁。
**M1 UI/UX**：首次引导、场景库独立弹窗、设置可关闭+齿轮开关、撤销重做外置、物体尺寸/位置/角度可调、绳杆弹簧长度可调（约束可点选）、低倍速渲染插值、移动端适配、修复撤销跳回上一场景。
**M2 教学核心**：参数化题目模板(3)+已知量标注+题目文本+分步讲解(手写)、教学作图(拖拽画力/改名/删除/基础批改/ΣF平衡)、正交分解(水平/竖直虚线分量)、课堂投影模式。`lab-core` 新增 TEMPLATES/decomposeAlong/balanceOf/matchForces + manualForces 序列化。

## 9. 🟡 平台扩展接口骨架（本期轻量）

预留 `PhysicsLab.register({bodies,forces,presets,panels})` + 事件总线 + 场景 schema 版本化（已 v2）。补 API 文档与一个示例插件。不展开完整实现。

## 10. 联调 / 验收 / 时间盒

- 测试：`npm ci && npm test`（37 断言：物理回归7+核心22+M2 8）。新增物理逻辑必须补断言。
- MCP 联调：`npx @modelcontextprotocol/inspector node mcp/server.mjs`。
- Demo 闭环：老师搬斜面题→受力图+正交分解→学生自学 AI 苏格拉底提问→镜头跟随抛体→能量条看转化。
- 时间盒（对应排期）：D1 脚手架+连通性探测；D2 MCP 核心 tools+直连封装；D3 prompt+任务单+配置示例；D4 自学面板+端到端；D5 兜底+隐私+文档；D6 平台骨架+MCP 演示脚本；D7 彩排冻结。
- 求助：物理/单位/受力一律走 lab-core，别另写；遇到 Matter 行为异常先查第 1 节坑列表。

## 11. 🔴 M2 攻坚清单（D 主责，U 已铺好接口）

> U 已完成 M2 的渲染/交互/基础版（见 §5/§7/§8）。下列为留给 D 的攻坚点，按优先级排序。所有物理/单位走 lab-core，新增逻辑必须补 `tests/m2.test.mjs` 断言。

### 11.1 🔴 通用正交分解 + 平衡求解器（最高优先）
- 现状：U 的 `decomposeAlong(fx,fy,ux,uy)` 只做单力沿给定单位向量分解；UI 正交分解仅全局水平/竖直。
- 目标：`LabCore.decomposeFrame(forces, ux, uy)` 把整个力系分解到"沿斜面/垂直斜面"或任意正交基，返回每力分量+合力分量；`LabCore.solveEquilibrium(knownForces, unknowns)` 在 ΣF=0 约束下求未知力（如已知平衡求 μ_min、求绳张力 T、求外加 F）。
- 坑：斜面方向单位向量要从接触面法线取（`collision.normal` 方向约定见 §1.1），别用屏幕坐标硬猜；未知力方向已知/未知两种情形都要处理（未知方向需两个分量未知数）。
- 验收：斜面静止题输入 m/θ 求 N 与 f，输出 N=mg·cosθ、f=mg·sinθ；连接体求 T 与 a 正确；补断言。

### 11.2 🔴 分步讲解自动生成器
- 现状：U 手写 3 模板 `steps(p)`（数值随参数重算），仅覆盖固定题型。
- 目标：`LabCore.generateSteps(scene, focusBody)` 从任意场景/受力自动生成苏格拉底式分步脚本（受力列举→选正交基→列方程→求解→结论），供教师"分步讲解"与 AI 导师共用；与 §3 的分级提示（提示→思路→解答）对接。
- 坑：控制 token/篇幅；方程用 SI 牛顿；静/动摩擦分支要判 μ 与 tanθ。
- 验收：斜面/平抛/单摆自动生成步骤与 U 手写版数值一致；新题型（连接体）也能生成合理步骤。

### 11.3 🟡 手动受力图智能批改增强
- 现状：U `matchForces` 按方向20°/大小20%容差匹配，反馈"缺少/多余/ΣF"。
- 目标：容差可调；按力类型语义约束（G 必须竖直向下、N 必须垂直接触面）；输出纠正建议文本（"N 应垂直斜面向外，大小 mg·cosθ=…"）供 AI 导师与自学面板复用。
- 验收：故意画错方向/大小的受力图能给出具体纠正建议；补断言。

### 11.4 🟡 题目模板扩展接口（平台骨架）
- 目标：`PhysicsLab.registerTemplate({id,name,params,build,problem,steps})` 让外部开发者加题；与 §9 的 register/事件总线统一；模板纳入序列化 `activeTemplate` 以便分享还原。
- 验收：示例插件注册一个"共点力平衡"模板并能在题目弹窗加载。

### 11.5 🔴 滑轮/连接体（stretch，见 §6）
- 定滑轮改向+绳不可伸长+质量传递稳定性；先做绳直连连接体 🟡，滑轮 🔴 后置。

## 12. 🔴 M3 攻坚清单（D 主责，U 已铺好直连+MCP+自学面板）

> U 已完成：`mcp/server.mjs`（零依赖 stdio JSON-RPC，复用 lab-core，14 tools，`mcp/mcp.config.example.json` 填配置即用，`tests/mcp.test.mjs` 端到端5断言）；浏览器 DeepSeek 直连（OpenAI 兼容、baseURL/model/key 可配、key 仅 localStorage、连接测试、SSE 流式、分级提示提示/思路/解答、无 key/断网/跨域自动本地规则兜底）；自学面板（任务单 observe/why/try + 对话）。序列化已含 `body.id` 供 MCP/AI 引用物体。

### 12.1 🔴 CORS / 中转代理（直连最大风险）
- DeepSeek 官方 API 可能不允许浏览器跨域。U 已做：baseURL 可配 + 连接测试 + 失败兜底。D 需：探测官方 CORS 现状；若受限，提供可选轻量中转（Cloudflare Worker / Node 代理）示例与部署说明，或引导用户填兼容中转 baseURL。**key 绝不经过第三方日志**。
- 验收：学校网络/跨域受限场景下仍能通过中转或兜底完成一次苏格拉底对话。

### 12.2 🔴 流式健壮性 + token 预算
- U 已做基础 SSE 解析。D 需：断流/超时/abort 重试与取消按钮；上下文裁剪（场景只传必要字段、限制 bodies 数）控制 token；多轮历史窗口管理；错误分类（401/429/网络/CORS）给用户可读提示。
- 验收：长对话不超 token、可中途取消、429 有退避。

### 12.3 🔴 苏格拉底 prompt 调优 + 分级一致性
- U 已给 AI_SYS 骨架与三档按钮。D 需：调 prompt 使"提示档不泄露答案、思路档给方法、解答档才给全解"；结合场景数据追问（"θ 增大 N 怎么变？"）；与 §11.2 自动分步讲解共用一套脚本生成。
- 验收：三档输出严格分级；追问能引用当前场景真实数值。

### 12.4 🟡 MCP 增强
- U 已做 14 tools + 配置示例 + 端到端测试。D 需：`screenshot`（headless 渲染成本高 🔴 可后置）、`resources` 暴露场景/预设、prompt 模板（苏格拉底）、与直连共享会话状态（可选）。
- 验收：inspector 能列 tools/resources 并调用；截图 tool 返回 PNG（若做）。

### 12.5 🟡 隐私 / 未成年人护栏
- key 仅本地、不上传、无账号、不收集数据（U 已做）。D 需：明示隐私说明 UI、提示分级避免直接给答案的护栏复核、断网完全可用复核。

## 13. 🟢 M4 开发者平台（U 已落地骨架+契约，D 可深化）

> U 已完成：lab-core `registerPreset/registerTemplate/registerForceType`（校验+id 去重+返回卸载函数）、事件总线 `on/off/emit`（8 事件、插件异常隔离）、浏览器 facade `window.PhysicsLab`（加载/序列化/施力/初速/步进/理想化/查询）；场景库/模板弹窗打开时重建→注册即生效；`docs/API.md` 契约、`examples/plugin-example.mjs`+`examples/plugin-browser.js`、`scripts/mcp-demo.mjs`、`tests/m4.test.mjs` 8 断言。

### 13.1 🟡 自定义物体/约束渲染钩子
- 现状：注册预设/模板可加任意 Matter body/constraint，但**渲染**走通用 drawBodies（圆/多边形/矩形+绳杆弹簧）。D 需：`registerRenderer(type, fn)` 钩子让插件画自定义外观（如滑轮轮槽、小车），与插值变换兼容。
- 验收：插件注册的自定义外观在跟随/插值/投影模式下均正确。

### 13.2 🟡 自定义力类型接入受力分析
- 现状：`registerForceType` 仅登记 id/label；`analyzeForces` 仍只算内置 7 类。D 需：力计算器注册表 `registerForceCalculator(id, fn(body,ctx)=>{type,mag,dir})`，并入 analyzeForces/概念卡/序列化。
- 验收：浮力/电场力等自定义力出现在箭头+数据+概念卡。

### 13.3 🟢 插件打包 / 加载器
- 现状：drop-in script 或控制台粘贴。D 需：可选 `plugins/` 目录+manifest 自动加载、沙箱（iframe/worker）隔离第三方插件、版本兼容检查（schema v2）。
- 验收：第三方插件包放目录即加载，崩溃不影响主程序。

### 13.4 🟢 API 文档站 / TS 类型
- 现状：docs/API.md 手写。D 需：JSDoc→d.ts 生成、文档站（可选）、更多示例（连接体/滑轮/圆周）。

## 14. 🟢 M5 自学辅助+健壮性（U 已落地，D 可深化）

> U 已完成：概念卡（点击受力箭头，7 力概念/公式/误区；命中优先于静态 body、不抢非静态 body 选中）；自测题（8 场景×2 题即时反馈，全对标记路径）；学习路径（8 步顺序+localStorage 进度）；实验报告（.md/.html 含截图）；deserialize 校验（丢 NaN/Infinity、钳制 ±1e6、过滤非法顶点）；渲染视口裁剪；模态焦点陷阱+通用 data-close+Esc。tests/m5.test.mjs 4 断言。

### 14.1 🟡 AI 生成自测题 / 报告小结
- 现状：自测题预置、报告纯数据。D 需：接 M3 直连让 AI 按当前场景生成新题（带标准答案+解析，校验选项合法性）；报告加 AI 小结段落（可选、断网省略）。
- 验收：生成题答案唯一且解析正确；报告小结不编造数据。

### 14.2 🟡 概念卡扩展 / 自定义力概念
- 现状：CONCEPTS 内置 7 力。D 需：与 §13.2 力计算器注册表联动，registerForceType 时附带概念/公式/误区；概念卡支持链接到对应预设演示。

### 14.3 🟢 学习路径进度同步 / 错题本
- 现状：localStorage 全对标记。D 需：错题本（记录错題+重练）、进度导出/导入、与 AI 导师共享"已掌握/薄弱"画像。

### 14.4 🟢 性能 / 可访问性深化
- 现状：视口裁剪+焦点陷阱。D 需：大场景（>200 body）空间哈希 broadphase 复用、trail 上限、DPR 上限；屏幕阅读器朗读受力/数据（aria-live 节流）、全键盘操作审计。

## 15. 📦 交接与冻结（M6，v3.0.0 黑客松发布）

### 15.1 当前状态（已推送 main）
- M1 理想化/能量/跟随/回正/引导/UI/插值/移动端；M2 模板/作图/分解/投影；M3 AI直连+MCP+任务单；M4 注册/事件/facade/API文档/示例；M5 概念卡/自测/路径/报告/校验/裁剪/焦点陷阱。
- 测试 54 断言：physics-regression 7 + core 22 + m2 8 + m4 8 + m5 4 + mcp 5。CI `deploy.yml` test 门禁+Pages。
- 文档：README / CHANGELOG / docs/{OPTIMIZATION,HACKATHON_PLAN,API,DEMO_SCRIPT,USER_TEST}.md / mcp/README.md / 本 DEV_GUIDE。

### 15.2 如何跑 / 部署
- 本地：`cd src && python3 -m http.server 8765` → http://localhost:8765/index.html（无构建）。
- 测试：`npm test`。MCP 自检：`node tests/mcp.test.mjs`；演示：`node scripts/mcp-demo.mjs`；Node 插件示例：`node examples/plugin-example.mjs`。
- 部署：push main 触发 Pages（workflow scope 已授权）。远程 `YshAndrew/Physics-Lab`。
- 浏览器缓存：改 lab-core 后 bump `?v=`（当前 3.23.0）并同步 `APP_VERSION`，或硬 reload。

### 15.3 已知限制 / 未决（交给 D/T）
- 🔴 DeepSeek 浏览器直连 CORS 未实测；受限靠可配 baseURL 中转或本地兜底（§12.1）。
- 🔴 自定义力/渲染钩子、插件沙箱、AI 生成题/报告小结、滑轮连接体 未做（§13/§14/§11.5）。
- 演示主线题目=斜面滑块（DEMO_SCRIPT），彩排前可换连接体。
- 移动端靠 CSS 审查+真机试用（CDP 设备模拟不可用）。

### 15.4 三人分工续作
- **U（主力）**：按 USER_TEST 反馈排优先级修 UI/操作；冻结阻塞 bug。
- **D（GPT Plus）**：§12/§13/§14 标🔴项攻坚（CORS中转/流式健壮/prompt分级/力计算器/渲染钩子/AI生成题）。
- **T（测试）**：组织师生两轮试用（USER_TEST 任务卡+SUS）；每轮 npm test+浏览器/断网/移动端冒烟；维护迭代清单。

### 15.5 冻结检查单（D7）
- [ ] npm test 54 全绿；CI 绿。
- [ ] DEMO_SCRIPT 主线+备用各彩排 2 遍；断网/移动端/低倍速冒烟。
- [ ] 录备用演示视频；README 在线链接可达。
- [ ] 代码冻结 tag v3.0.0；提交部署。

## 16. 🟢 v3.1 受力可视化/多选（U 已落地，D 可深化）
- 已落地：受力箭头等比缩放（auto 按可见最大力适配 px/N∈[0.5,40]，manual 滑杆）；画布左下受力比例尺（参考 N 长度+当前 px/N）；属性面板受力分析（逐力 N+方向°+ΣF 平衡，多选逐个+合计，100ms 节流）；多选（Shift 点选/框选、顶栏多选开关移动端、组拖拽/删除/复制，S.selection 数组+S.selected 主物体向后兼容）。
- 🟡 D 深化：per-body 自动缩放选项（同物体小力相对大力仍短）；受力图导出 SVG/PNG（教学讲义）；多选对齐/分布/成组约束；框选加 Add/Subtract 修饰键。
- 坑：组拖拽时所有非静态成员 setStatic(true) 保存惯性，释放统一恢复+同抛掷速度；applyDrag 用主物体 delta 平移全组。

## 17. 按钮布局 rationale（v3.2.0，移动端适配+每按钮定位）
原则：① 高频操作进拇指热区（移动底栏）/桌面左上主操作区；② 同类聚合（播放历史一组、视图一组、学习一组）；③ 低频收纳（popover/设置/底栏更多）；④ 投影模式隐藏一切编辑入口；⑤ 画布内 HUD（比例尺/小地图）避让底栏与安全区。
实测根因：比例尺原硬编码 `y=H-70`，含 safe-area 机型底栏更高→整条被盖。现 `computeBottomInset()` 实测底栏高+safe-area，resize 与 10Hz 刷新缓存。

| 按钮 | 桌面位置 | 移动位置 | 理由 |
|---|---|---|---|
| 播放/暂停 | 左上·主操作首位 | 底栏首位 | 最高频；拇指可达 |
| 单步 | 左上·播放旁 | 底栏·播放旁 | 与播放同组 |
| 重置 | 左上·播放组 | 底栏·播放组 | 同组；误触代价低(可撤销) |
| 撤销/重做 | 左上·历史组(外置显眼) | 底栏·历史组 | 高频纠错；不藏设置 |
| 场景库/题目模板 | 左上·内容组 | 左上(图标) | 入口级低频但需显眼 |
| 学习(自测/路径/报告) | 左上·popover 触发 | 左上·popover | 三低频收纳，顶栏减载 |
| 多选 | 左上·选择组 | 底栏·选择组 | 选择修饰键，移动无 Shift 需常驻 |
| 选择/8创建/删除 | 左侧面板 | 底栏工具排 | 创建是移动主要操作 |
| 属性 | 左侧面板/选中自动 | 底栏·右 | 选中上下文 |
| 设置 | 右上·齿轮 | 底栏·右(顶栏齿轮去重) | 低频；移动拇指可达 |
| 缩放±/回正/网格/受力/分解/投影 | 右上·视图组 | 右上(图标) | 视图类聚合；回正居中易找 |
| AI 导师 | 右上 | 右上 | 辅助入口 |
| 帮助 | 右上·末位 | 右上·末位 | 求助靠边不抢主操作 |
| 比例尺/米尺 | 画布左下(避让面板) | 画布左下·底栏上方 | HUD 不遮操作 |
| 小地图 | 右下 | 右下·底栏上方 | 与比例尺对角平衡 |

### 17.1 移动端无遮挡实证（v3.2.1）
审计法：同源 iframe 设目标宽高→主世界注入脚本用 elementFromPoint/矩形相交判定→含 safe-area 34px 模拟。覆盖 320x568…428x926 与横屏 844x390/667x375。规则：<=480px 视图组第二行+隐藏 zoom-val+徽标 top116；<=520px 高隐藏 data-panel；选中/开设置时 syncMobileHud 隐藏小地图与数据面板。复跑：改布局后必须重跑该审计（tests 之外的人工/脚本门禁）。

### 17.1 v3.26 界面收敛（D1–D6）与堆叠上下文规则
- **收纳映射**：文件组 `#btn-file→#file-pop`(保存/导出/导入/截图/清空)；更多组 `#btn-more→#more-pop`(画布模式/回正/分解/投影/图线/帮助)；系统设置 `#btn-sys→#sys-modal`(刷新Hz/FPS/物体数/受力比例/显示开关)；物理设置仅重力/时间流速/力过滤/阻力/光滑/受力模式。移动底栏 `#m-btn-create→#m-create-pop`、`#m-btn-more→#m-more-pop`(代理 .click() 主按钮)。所有搬迁控件**保留原 ID** 以复用既有事件绑定。
- **堆叠上下文（踩坑必读）**：`#canvas-wrap{position:fixed}` 自成上下文(≈z0)。凡需盖过画布内 UI 的全局层，要么挂进 `canvas-wrap` 共享上下文，要么 z-index 高于它。当前约定（同在 canvas-wrap 内）：画布/标注 41 < AI 侧栏 `agent-panel` 96 < 顶栏`.abs-tr`/底栏`#mobile-bar` 97 < 模态 `.modal-overlay` 1600 < 帮助 1500(注意低于模态) < 引导 `tour-overlay` 1700 < toast 2000。**新增悬浮层切勿直接挂 body 再用 90~100 的 z-index**——会盖住 canvas-wrap 内所有模态。`agent-lab.js` 的面板/标注已改挂 `canvas-wrap`。
- **引导挖孔点击**：`#tour-overlay` 容器必须 `pointer-events:none`，仅 `.tour-shade`/`#tour-card` 设 `auto`，否则全屏容器挡住挖孔内真实按钮。click 步监听目标按钮真实 click 推进；`leave` 钩子负责收起上一步打开的面板。
- **验收门禁**：`verify_ui.py`（Playwright）三档 1440×900/829×870/390×844 截图 + `scrollWidth` 横溢 + 顶栏左右矩形相交 + 控制台报错检测；改布局后必跑。


## 18. M7 关系图线（v3.3.0，教师反馈"两个量的关系直接出函数图线"）
已交付：lab-core `QUANTITIES`(17 量目录,竖直向上为正) + `RELATIONS`(16 条关系函数) + `relationCurve(id,params,n)` + `sampleQuantity`；应用层实时 X-Y 面板(G/底栏图线,1500 点环缓冲,跟随选中物体,暂停记录/清空) + 函数图弹窗(滑块改常量时上一条曲线浅色虚线 ghost 对比)；MCP 新增 `list_relations`/`relation_curve`；facade 新增 `getPlot/openPlot/openSweep/QUANTITIES/RELATIONS/relationCurve`；tests/m7 26 断言。
布局：桌面底部居中 440px；移动底栏上方(bottom=78+safe)，开图线时小地图/数据/属性让位(syncMobileHud)，比例尺偏移计入图线高(computeBottomInset)；横屏矮屏 canvas 90px+隐藏对象行。canvas 高度一律 CSS 控制(内联 height 会压过媒体查询——已踩坑)。
### 18.1 给 D 的攻坚点
- 🔴 **仿真扫描图**：用 headless Matter 批量跑 N 组参数(μ/θ/v0/m)，把"测得量"(射程/落地速度/周期)对参数描点，与解析曲线叠画对照——验证解析公式与仿真一致，是探究课杀手功能。注意复用 lab-core 且每跑完重置 engine，控制总步数防卡顿(建议 Web Worker)。
- 🔴 **多曲线/多物体叠画**：同一 X 下叠 2+ 物体或 2+ 参数组曲线+图例；环缓冲改按系列分组。
- 🟡 **图线导出**：PNG/SVG 导出进实验报告(buildReport 已含 canvas 截图，可加图线页)。
- 🟡 **坐标轴交互**：框选缩放/双击复位/对数轴；当前 drawXY 为自动量程，改量程时保持 ghost 可比。
- 🟢 **关系库扩充**：registerRelation(def) 注册接口(照 registerPreset 模式校验+去重+卸载)，让插件贡献关系曲线。

## 19. M8 绳系统重构（v3.4.0）
根因与修法：① 旧 makeRope 刚度写死 0.6 且 con-k 只写 plugin.k 不落地 → 现 stiffness/damping 进 Constraint 并由 setRopeTuning 原地调；② 旧链节数=min(16, len/16.8px) 与长度弱耦合且改长度只缩放 joint.length → 现 rebuildRope 按 segLen 重布链节并保留锚接(pointA/pointB 局部坐标)；③ 旧 isSensor:true 全虚拟 → 现 mode solid 用同绳负 group 解决"链节互撞"老问题（Matter 规则：同负 group 永不互撞，与 group 0 外物按 mask 碰撞）；④ 链节尺寸/质量曾进通用属性面板 → 现 rope-sel 类隐藏尺寸/质量行，绳级参数面板 order:-1 置顶。
序列化：bodies[].rope 存 meta；deserialize 用 ropeGid Map 保证同绳共享 group。
### 19.1 给 D 的攻坚点
- 🔴 **滑轮组约束**：✅ v3.5 已交付理想滑轮（见 §20）；剩余：动滑轮省力 2 倍、绳质量效应、capstan 摩擦滑轮。
- 🔴 **绳-物缠绕稳定性**：实体绳高速绕柱时链节穿透/抖动；提高 positionIterations、链节半径与段长比约束(segLen≥2.2r)、CCD 或子步。
- 🟡 **绳张力可视化**：✅ v3.5 已交付色带+端点读数（见 §20）；剩余：断裂模型联动。
- 🟡 **断裂模型**：张力超阈值删 joint 成两段绳（题目：绳断后运动）。
- 🟢 **registerRopePreset**：绳默认参数预设(棉绳/橡皮绳/钢丝)一键切换。

## 20. M9 绳张力可视化 + 理想滑轮（v3.5.0）
已交付：
- **张力色带**：`drawConstraints` 内每绳调一次 `LC.ropeTensions`（joint 索引 Map 缓存），色 `hsl(200−200·ratio)`、线宽 `lw·(1.6+2.4·ratio)`，ratio=T/30 钳制；设置「张力色带」开关 `S.showTension`；绳面板 `#rope-tension` + 属性面板绳分支填 endA/endB/max 读数。
- **ropeTensions 语义**：joint 张力 ≈ 下游链 Σ m(g−a) 沿 joint 方向投影（静/准静态精确、动态近似、忽略接触项）；下游链**含末端悬挂物**（terminal concat，曾漏）；`ropeInfo.length` 为实测跨距(anchorWorld 距离和)而非 rest 和，才能显示伸长。
- **理想滑轮**：`makePulley(Matter,engine,pulley,a,b)` 注册到模块级 `_pulleys` Map(engine→list)；`solvePulleys(Matter,engine,dtSec)` 每步做①速度投影 `vA.y+vB.y=0`（等张力冲量 λ=−(vA+vB)/(1/mA+1/mB)，Δv=λ/m）②位置投影 `yA+yB=sum0` **等分**修正(−c/2 each)③张力读数 `T=mA·(g−aA.y)`。`listPulleys` 返回 {id,pulley,a,b,T}。
- **调用顺序（关键）**：`Engine.update → solvePulleys → trackAccel`。若 trackAccel 在 solve 之前，测到的是未约束加速度（a 偏大、T 算错甚至为 0）。app stepPhysics / MCP step / tests 三处都已对齐。
- **pulley 预设**：轮 circle(0,−160,r30) static；m1=2kg(−60,−60)、m2=1kg(60,−60)；ground 2400。实测 a=±3.27、T=13.08 与理论精确一致。`drawPulleys` 画 质量块顶→轮切点(±r)→顶弧→另一块顶，统一张力色 + 「T=…N(两侧相等)」标注。
- facade `pulleys()/makePulley(pulId,aId,bId)`；tests/m9 9 断言（合计 103）。

### 20.1 踩坑记录（务必读）
- **碰撞搭绳做阿特伍德是死路**：3 种几何全败（绳穿轮体卡死 a=0 / 绳不够长搭不住两块同落 / 短弧滑脱）。理想约束才是教学正解，不要再回碰撞近似。
- **位置投影必须等分(−c/2)**，不能质量加权：质量加权会改变微分模（两侧相对运动），导致 m1 反而上升、T 算成 24N。质量加权只用于速度冲量（等张力）。
- **测试 run 必须调 applyCustomForces(dragOn:false)**：Matter 默认 frictionAir=0.01 暗中阻尼，会让 a 从 3.27 衰减到 2.7；app/MCP 每步清零但裸测试不会。静挂绳准静态需 ~400 步（带空气阻尼）；无阻尼振荡不收敛，故 test1/2 用带阻尼 run、滑轮用 runP。
- **滑轮行程有限**：轻侧上升约 50px 即接触滑轮（~33 步），断言窗口取 20 步；演示时提醒学生行程受限或把轮抬高。

### 20.2 给 D 的攻坚点
- 🔴 **动滑轮省力 2 倍**：扩展 solvePulleys 支持动滑轮（轮随物体移动），约束改为 2·y轮 = yA+yB 形式，张力读数 T=W/2；预设「动滑轮提重物」对照定滑轮。
- 🔴 **绳质量效应**：理想滑轮目前绳无质量；重绳时两侧张力不等（T 差=绳重），用 ropeTensions 的链节模型与理想约束混合，给出「轻绳近似」误差提示。
- 🟡 **capstan 摩擦滑轮**：绳绕轮包角 θ 时 T₂=T₁·e^{μθ}（欧拉公式），做成可滑/不打滑切换，教学「为什么系船桩绕几圈就拉不住」。
- 🟡 **滑轮序列化**：✅ v3.6 已交付（serialize 存 pulleys 索引、deserialize 重建、solvePulleys 自动清理离世物体）。
- 🟢 **滑轮预设扩充**：滑轮组(多轮)、斜面+滑轮组合、阿特伍德测 g 实验（已知 m 测 a 反推 g）。

## 21. M10 课堂交付收尾（v3.6.0）
已交付：
- **滑轮耦合序列化**：`serializeScene` 增 `pulleys:[{pulley,a,b}]`（body 索引，与 constraints 同约定）；`deserializeScene` 先 `_pulleys.delete(engine)` 再按索引 `makePulley` 重建（sum0 用恢复后位置重算）。`solvePulleys` 每步用 `Composite.allBodies` 集合 prune 离世物体 → 清空/换预设不留幽灵滑轮。撤销/重做/自动保存/导出导入共用此路径，全部受益。
- **图线 PNG 导出**：实时图线 `#plot-png`、函数图线 `#sweep-png` → `canvas.toBlob` + 既有 `download()`；课件/作业直接插图。
- **registerRelation(def)**：照 registerPreset 模式（校验 {id,name,x,y,fn}、去重、emit('register')、返回卸载函数）；插件贡献的关系自动进函数图线下拉与 MCP `list_relations/relation_curve`。
- 文档同步：DEMO_SCRIPT v3.5/v3.6 加演段、USER_TEST T8/S6 任务卡、HACKATHON_PLAN §7 执行状态、OPTIMIZATION K 段。
- tests/m10 8 断言（合计 111）。

### 21.1 给 D 的攻坚点
- 🔴 **仿真扫描图**（承 §18.1）：headless 批量跑参数→测得量描点 vs 解析曲线；Web Worker 防卡顿。
- 🟡 **序列化索引漂移**：deserialize 会过滤 NaN body，导致 constraints/pulleys 的索引与 serialize 时不一致（既有约定）。建议 serialize 改为对"过滤后集合"建索引，或存 body id + label 双键回退。
- 🟡 **图线导出增强**：SVG 导出（矢量进课件）、导出含公式/参数/ghost 图例的完整页（而非裸 canvas）。
- 🟢 **registerRelation 示例**：examples/plugin-example.mjs 增一条自定义关系注册演示。

## 22. M11 连接体经典 + 绳进阶（v3.7.0）
已交付：
- **广义滑轮约束**：`makePulley(Matter,engine,pulley,a,b,opts)` 支持 `opts.tA/tB` 固定单位切向；未指定则用「轮心→物体」动态方向。`solvePulleys` 沿切向做速度投影 uA+uB=0（等张力冲量）+ 位置沿切向等分修正；T=ma(a·t−g·t.y)。序列化 pulleys 带 tA/tB。
- **斜面+滑轮预设 ramp-pulley**：tA=(−cosθ,−sinθ) 沿斜面向上、tB=(0,−1) 竖直；实测 a=4.85≈4.905、T=9.97≈9.81。
- **绳材质 ROPE_PRESETS + registerRopePreset**：棉绳/橡皮绳/钢丝；面板「材质」下拉 → ropeRebuild(patch)。
- **断裂 checkRopeBreak**：meta.break>0 且 maxT>阈值 → 删最大张力 joint，阈值清零；app/MCP 每步调用；阈值存 plugin.rope.break 随序列化往返。
- tests/m11 12 断言（合计 123）。

### 22.1 踩坑记录
- **切向不能用「轮心→物体」**：阿特伍德两侧绳应竖直（轮缘切点），用轮心方向会引入水平分量使 a 偏小（实测 2.92 vs 3.27）。竖直场景显式传 tA=tB=(0,−1)，斜面场景传沿斜面单位向量。
- **接触瞬态**：斜面块刚体接触需 ~25 步稳定，瞬时 _accel 抖动大；断言用速度斜率（v(t2)−v(t1)）/(t2−t1) 而非单步 accel。
- **行程窗口**：悬挂块下落会触地/触轮，断言窗口取落地前（斜面滑轮 25→40 步；阿特伍德 20 步内）。
- **断裂阈值清零**：断后若不清零会逐节连断刷屏；一次断裂置 break=0。

### 22.2 给 D 的攻坚点
- 🔴 **动滑轮**：轮随物体移动，约束 2·s轮=sA+sB，T=W/2；需动态切向+轮运动学，预设「动滑轮提重物」。
- 🟡 **绳质量效应**：重绳两侧张力不等（差=绳重），理想约束与链节模型混合并给「轻绳近似」误差提示。
- 🟡 **capstan 摩擦**：T₂=T₁e^{μθ}，可滑/不打滑切换。
- 🟡 **断裂后两段独立**：✅ v3.8 下游链归新 ropeId（自然断裂在顶端→整绳下落；中段剪断需 cutRope API，留 D）。
- 🟢 **连接体预设扩充**：✅ 阿特伍德测 g 已交付；剩余双斜面滑轮、斜面+摩擦+滑轮（判断滑动方向）。

## 23. M12 鲁棒 + 自学闭环（v3.8.0）
已交付：
- **索引对齐**：serializeScene 先按 `Number.isFinite(position)` 过滤 bodies 再建 idx，与 deserialize 同口径 → constraints/pulleys 索引不漂移。
- **断裂独立成绳**：checkRopeBreak 断 joints[mi] 后，links.slice(mi) 与 joints.slice(mi+1) 归新 ropeId（`_ropeSeq++`），实体绳另分配负 group（`_ropeGroupSeq++`）；上游阈值清零。自然断裂发生在张力最大的顶端 joint → 整条下游链归新绳、旧绳无链节（符合物理，断言按此语义）。
- **测 g 预设 atwood-g**：m₁=3/m₂=1，a=4.905，反推 g=9.81（实测精确）。
- **示例**：plugin-example.mjs / plugin-browser.js 增 registerRelation(y=3x²/√x) + registerRopePreset(麻绳/弹力绳) 演示与卸载。
- tests/m12 9 断言（合计 132）。

### 23.1 给 D 的攻坚点
- 🟡 **cutRope API + 面板「剪断」按钮**：✅ v3.9 已交付（splitRopeAt/cutRope + 面板按钮）。
- 🟡 **断裂后受力面板**：新绳自动进绳面板下拉/选中；旧绳无链节时面板应提示"已断"。
- 🟢 **测 g 实验报告**：atwood-g 预设报告自动附 g 反推计算与误差。
- 🟢 **摩擦斜面滑轮预设**：μ≠0 判断滑动方向——理想投影与静摩擦冲突（§24.1），需用实体绳搭滑轮或约束-接触同环求解。

## 24. M13 探究闭环（v3.9.0）
已交付：
- **splitRopeAt(Matter,engine,ropeId,mi,clearBreak)**：删 joints[mi]，links.slice(mi)/joints.slice(mi+1) 归新 ropeId（实体绳另分配负 group）；`cutRope` 封装供面板/facade；checkRopeBreak 复用。
- **面板「剪断成两段」**：#btn-cut-rope 在中点 joint 剪断 → 两段各自独立，选中上游链节；facade `cutRope(id,idx)`。
- **平衡预设 ramp-pulley-eq**：光滑斜面 m₁=2/m₂=1，m₂g=m₁g sinθ → a=0、T=m₂g=9.81。
- **张力自由侧读数**：solvePulleys 的 T 改由 b 侧反推 `mb*(aB·tB − g·tB.y)`，平衡/摩擦场景正确（a 侧含摩擦会低估）。
- tests/m13 8 断言（合计 140）。

### 24.1 重要限制：理想投影 vs 静摩擦（给 D 的 🔴）
理想滑轮的速度投影在 Engine.update 之后单独做，会与接触摩擦**重复计入重力分量**：静摩擦已在 update 内抵消斜面块重力分量，投影再施加绳张力冲量 →  surplus 驱动蠕滑（实测 μ=0.4 平衡场景匀速 0.12m/s 不静止）。静摩擦锁定阈值（|uA+uB|<0.3 跳过投影）只能缓解不能根治。
正解方向：① 把滑轮约束并入 Matter 约束求解环（Constraint 绕过切点 + 迭代），与接触同环收敛；② 或用实体绳（makeRope solid）搭滑轮，碰撞摩擦天然正确（静态场景稳，动态阿特伍德脆，见 §20.1）。含摩擦连接体教学暂用实体绳。
另：无摩擦中性平衡 a=0 但初速会保留（牛顿第一律），预设落放间隙要小（offset=半高+0.5）避免初始瞬态。

### 24.2 给 D 的攻坚点
- 🔴 **约束-接触同环求解**：理想滑轮并入迭代求解器，根治静摩擦蠕滑；回归断言 μ≠0 平衡场景 v→0。
- 🟡 **剪断位置可选**：面板让用户点选链节指定剪断处（当前固定中点）。
- 🟡 **断裂/剪断后受力面板**：两段各自受力列表；旧绳提示"已断"。
- 🟢 **平衡条件探究**：改 m₂ 滑块观察 a 从 0 起跳，配合函数图线 a–m₂。

## 25. M14 自学闭环扩展（v3.10.0）
已交付：QUIZZES 增 pulley/ramp-pulley/ramp-pulley-eq/atwood-g 各 2 题；PATH_ORDER 扩至 12 节点（名称自动取 PRESETS.name）；buildReport 增「滑轮/连接体」段（listPulleys 的 T）+ atwood-g 的 g 反推（a(m₁+m₂)/(m₁−m₂)）。
注意：QUIZZES/PATH_ORDER/buildReport 在应用层 index.html（非 lab-core），Node 测试不覆盖，改动后需浏览器实证（报告预览文本/路径节点数）。
### 25.1 给 D 的攻坚点
- 🟡 **自测题库扩充**：连接体/滑轮更多变式（摩擦判断、动滑轮），支持 registerQuiz 插件贡献。
- 🟡 **报告导出增强**：g 反推误差百分比、多次测量平均；图线页进报告。
- 🟢 **学习路径徽章**：完成连接体章节给"连接体小达人"徽章，激励自学。

## 26. M15 交互改造八项（v3.11.0）
已交付（全部应用层 index.html，浏览器实证）：
1. **面板吸附+常驻**：`S.panelSnap` + `setPanelSnap/updatePanelSnap/syncSnapBtn`；标题栏磁铁按钮 `#btn-snap` 切换吸附选中物体；把面板拖到物体上松手自动吸附（`setupPanelDrag` end 里 `screenToWorld`+`bodyAt` 命中判定）；loop 每帧 `updatePanelSnap()` 让面板跟物体走（钳制视口内）。`deselectBody` 不再隐藏面板（点空白/点别的物体面板常驻），仅 `#btn-close-prop`/Esc 隐藏并清吸附。
2. **静态精简**：`updatePropertyPanel` 对 `b.isStatic` 隐藏 `#prop-mass-wrap/#prop-vel-rows/#prop-force-rows`（质量/初速度/摇杆/恒力），只留位置/角度/尺寸/摩擦/弹性/开关。
3. **暂停快捷键**：`.` 与 `Pause` 键 → `togglePlay()`（空格短按原有）。
4. **初速度 2D 摇杆**：`#vel-joy`+`#vel-joy-knob`，pointer 拖拽映射 ±30 m/s 直接 `Body.setVelocity`；`joy._sync()` 在面板刷新时回读速度摆 knob（拖拽中不回读防打架）。
5. **恒力拖动条**：`#prop-fx-range/#prop-fy-range` 接入 `bindProp`（±500 N），与数字输入双向同步。
6. **刷新频率可调**：`S.uiHz`(1–60, 默认10) + 设置滑杆 `#ui-hz`；loop UI 节流改 `1000/S.uiHz`。
7. **小地图修复+缩放**：`renderMinimap` 开头按 `clientWidth` 自愈 canvas 尺寸（修"隐藏时 resize 拿 0 → 空白"）；`S.mmZoom`(0.4–6) 乘进 scale；`#mm-in/#mm-out` 按钮 + wheel 缩放；点击跳转映射沿用 `_mmInfo` 保持正确。
8. **去掉受力概念卡**：删除 `CONCEPTS/forceHitAt/openConcept` + `#concept-modal` + 触发分支 + 帮助文案；受力明细改在属性面板（多选对比）。

### 26.1 给 D 的攻坚点
- 🟡 **吸附面板智能避障**：面板跟随物体时若遮物体/出屏，自动换边（左/右/上/下）或缩为迷你条；多物体吸附排队。
- 🟡 **摇杆手感**：加死区/吸附刻度（0/±5/±10）、松手回中选项、长按微调；移动端摇杆与画布双指平移手势冲突隔离。
- 🟢 **小地图增强**：视口框拖拽平移、双击回正、物体颜色按类型/选中态、比例尺标注。
- 🟢 **刷新Hz 自适应**：低性能设备自动降 Hz（fps<30 时减半），设置里给"自动"档。

### 26.2 移动端适配要点（M16, v3.11.1）
- 小地图缩放钮尺寸走 CSS（`#mm-zoom button` 20px / ≤480px 16px），**不要写内联 width/height**（内联会覆盖媒体查询）。
- 属性面板 `.pbody` max-height 56vh(桌面)/44vh(移动)/34vh(矮屏) + overflow-y:auto，摇杆/恒力滑条在折叠线下需滚动可达；390×844 实证面板 bottom=774 < 底栏 top≈780 无遮挡。
- 摇杆 pointer 事件 `touch-action:none` + pointerdown stopPropagation，触摸拖拽设速度已实证；与画布双指平移不冲突（摇杆在面板内，不在 canvas-wrap）。
- 移动端面板打开时小地图按 `syncMobileHud` 隐藏（避免 clutter），属设计取舍；若用户要求常显，改该函数并复核底栏/比例尺遮挡。
- 🟢 已知小瑕疵：toast 堆叠在移动端会短暂盖住弹窗按钮区（pointer-events 不拦截点击，数秒自消）；如需彻底解决把 toast 容器移到顶栏下方或底栏上方。
- 预设卡片**无 data-preset 属性**，自动化测试按 `.pc-name` 文本匹配点击；监听为 click。

## 27. M17 扫描图多曲线叠画（v3.12.0）
已交付：`S.sweep.history[]`（{pts,label,color}，上限 4，重复 label 去重）；`#sweep-pin` 保留当前、`#sweep-clear` 清空、`#sweep-legend` chips 单条移除；`sweepDraw` 组装 series=history+ghost+当前，`drawXY` 新增 `opts.legend` 在 canvas 右上画图例框（导出 PNG 自带）；切换关系清空 history；openSweep 保留 history 仅清 ghost。
配色 `SWEEP_COLORS` 4 色循环；label 由 `sweepParamLabel` 生成（key=value 串）。
### 27.1 给 D 的攻坚点
- 🟡 **仿真扫描图**：不止解析关系曲线，把"改参数→跑仿真→测稳态量"自动批量扫描成散点/曲线（如 a–θ 实测点叠加理论线），验证仿真与公式一致；需后台快速步进+稳态判定。
- 🟡 **叠画曲线导出 CSV**：每条曲线参数+采样点打包，供学生作业/报告引用。
- 🟢 **图例交互**：点图例条目高亮/隐藏对应曲线；双击 chip 重命名。

## 28. M18 叠画 CSV + 高亮（v3.13.0）
已交付：`sweepCSV()` 宽表导出（x + 当前 + history 各列，BOM 头）；`S.sweep.hl`（null | history idx | 'cur'）+ `sweepFade()` 变淡非高亮曲线；chips 含"当前"chip、点击切换高亮；`download()` anchor 挂载 DOM 后 click。
### 28.1 验证坑（重要，给 D/T）
- **bu.js 运行在隔离世界**：页面主世界的 `window.LabCore/S/函数` 读不到，对 `URL.createObjectURL`/`HTMLElement.prototype.click` 的拦截**不影响主世界**。验证导出类功能须用 **inline `<script>` 注入主世界** + 把结果写进隐藏 `<pre>` 再回读（本轮 CSV 实证即此法）。
- 合成 `PointerEvent` 选不中物体时优先用 `bu.click_xy`（真实事件）；预设卡片按 `.pc-name` 文本匹配（无 data-preset）。
- 高亮是**切换**语义：连续两次点同一 chip 会取消，断言前先确认初始 hl 状态。
### 28.2 给 D 的攻坚点
- 🟡 **仿真扫描图**（承 §27.1）：批量改参数跑仿真测稳态量，散点叠理论线。
- 🟢 **CSV 进报告**：buildReport 附叠画曲线表与参数，作业可直接引用。

## 29. M20 报告附叠画表（v3.14.0）
已交付：`buildReport()` 在 `S.sweep.history.length` 非空时插入「函数关系叠画」段（关系名/公式/5 点采样 md 表：当前+history 各列），与 `sweepCSV` 同源 `LC.relationCurve`。.html 报告为 `<pre>` 包裹 md，表格以对齐文本呈现（可接受）。
注意：报告段依赖应用层 `S.sweep`，Node 测试不覆盖；改动后浏览器实证 `#report-preview` 文本。
### 29.1 给 D 的攻坚点
- 🟡 **仿真扫描图**（承 §27.1/§28.2）：需参数化场景构建器 + 稳态判定，是剩余最高价值教学功能。
- 🟢 **报告表格 html 真渲染**：downloadReportHtml 引入轻量 md→html（表格/标题），课件更美观。

## 30. M21 自由体图 + 受力止抖 + 理想化默认（v3.15.0，U 已修）
背景：tester 截图反馈"给了初速度物体就飞/弹簧搞高了/受力零点几反复跳"；用户要求属性栏显示物体形状+其上受力箭头（物体固定、箭头动）。**这些 bug 归 U 修，不进 D 清单**（用户明确："我说攻坚任务给d，不是弹簧给d"）。
已落地：
- `drawFBD()`（index.html，`#prop-fbd`）：localVertices/circle 缩放到 46/ext 居中，仅随 `b.angle` 自转；箭头从形心出发 `pxN=44/maxMag`，FORCE_META 配色，标签 `mag.toFixed(1)`；ΣF 白虚线；loop UI tick 在 `updateForceAnalysis` 后调用。
- `dispForces(b)`：逐力 EMA(α0.35，同类型多接触按序号分键)→0.3N/15° 冻结窗→近静(speed<0.03 且 |a|<0.1)时按两物心连线稳定法线/切向→残差归入末个支持力使 ΣF=0。**顺序不可颠倒**：冻结必须在平衡修正之前，否则冻结回退会破坏 ΣF=0。
- `lab-core.trackAccel`：自适应 EMA（`d>1` 直跟否则 α0.3），保留 `_accelRaw`；保证自由落体早期 a=g（回归断言）。
- 默认 restitution：ground/ball/box → 0；弹簧预设 pointA y=105 与连接点同高。
坑：接触法线方向随微穿透翻转是"箭头方向抽搐"根因，近静 snap 到物心连线才稳；EMA 固定 α 会让自由落体起步 a 偏小（回归会抓）。
### 30.1 给 D 的攻坚点（清单不变，仅既定项）
- 🔴 约束-接触同环求解（根治静摩擦蠕滑，§24.1）
- 🔴 动滑轮省力 2 倍（§27.1 相关）
- 🟡 仿真扫描图：参数化场景构建器+稳态判定（§27.1/§28.2/§29.1）
- 🟡 绳质量/capstan/缠绕稳定性
- 🟢 报告 html 真渲染表格
（弹簧/初速度/抽搐/FBD 均已由 U 交付，D 无需接手。）

## 31. M22 移动端 FBD 首屏 + 综合演示静力学（v3.15.1，U 已修）
- 面板 HTML：FBD 画布+受力分析+力列表整体移到「类型」行后（`#prop-body-rows` 内），移动端首屏可见；桌面同样受力优先。
- 综合演示几何坑：`createRampBody(cx,cy,w,h,isLeft)` 的坡面世界范围是 `[cx-w/2, cx+w/2]`、表面线 `y=(cy-h/2)+tanθ·(x-(cx-w/2))`；旧 demo 滑块 x=100 在坡外，永远"斜面空"。放块须沿外法线 `(sinθ,-cosθ)` 偏移半高+0.5px 间隙并 `angle=θ`。
- 蠕滑压制组合：μ=1.2/frictionStatic=1.5 + 间隙0.5px + `engine.enableSleeping=true`（仅 demo）。浏览器每步清零 frictionAir（理想无暗中阻尼）会比 Node 默认多 ~30px settling，属预期。
- 球滚出地面边缘会无限下落（"物体飞走找不到"根因之一）：demo 球改 x=-600 地面正上方。地面宽 ±1200px，放物体勿超界。
- 主页面启动会**恢复 localStorage 存档**：验证预设改动须点场景库重新加载或用 facade `loadPreset`，否则看到的是旧存档。
### 31.1 给 D 的攻坚点（不变）
🔴 约束-接触同环求解（根治蠕滑，§24.1）；🔴 动滑轮省力2倍；🟡 仿真扫描图；🟡 绳质量/capstan；🟢 报告 html 真渲染。

## 32. M23 AI 教学上下文 + 一键三键（v3.16.0，U 已交付）
- aiContext()：在原有 preset/template/bodies/selected/airDrag 基础上加 constraints（serializeScene 的约束摘要）与 manual（选中物体 plugin.manualForces 的 label/mag/dirDeg）。
- AI_QUICK_Q + aiQuickKind() + aiQuickFallback()：三键问题文本以固定前缀识别（讲解当前场景 / 出一道同考点 / 检查我画的手动受力图），直连走正常流式；无 Key/失败走本地兜底。题库 bank 按 S.lastPreset 选考点，未命中回退 ramp。
- 纠错复用 LC.matchForces(student, truth)（truth 过滤 mag>0.5），与「检查受力图」按钮同源，保证口径一致。
- 坑：python heredoc 里三引号开闭必须同种，且正文不要再出现同种三引号（混用/内嵌会 SyntaxError 静默不写文件）；改完务必 node --check 内联脚本并核对 git status。
### 32.1 给 D 的攻坚点（不变）
🔴 约束-接触同环求解；🔴 动滑轮省力2倍；🟡 仿真扫描图；🟡 绳质量/capstan；🟢 报告 html 真渲染。

## 33. M26 默认交互/情境引导/退出所有引导（v3.17.0，U 已交付）
- S.throwRelease 默认 true；初始化 syncSwitch('sw-throw', S.throwRelease)（设置开关初始 aria 必须与 S 同步，新增开关同理）。
- 预设 meta.follow=物体标签；loadPreset 在 frameScene() 后 selectBody+setFollow(true)。新增需要跟随的预设只加 meta 即可。
- checkOutOfView() 在 UI tick：visibleWorld()（pad120）判动态物体出界，持续 1.2s 触发 #ov-hint（30s 冷却 S._ovCool）；按钮：跟随=selectBody+setFollow、回正=resetView、不再提示=setGuidesOff(true)。
- setGuidesOff(on)：S.guidesOff + syncSwitch + localStorage 'physics-lab-guides-off'；开启即隐藏 ov-hint 与 onboard；首次引导条件 !onboarded && !S.guidesOff。
- 坑：自由落体回正后球仍落在视野内（地面 y=400 < 视野下界），不会触发提示——验证出视野提示要用 newton2（滑块持续加速右行出界）。
### 33.1 给 D 的攻坚点（不变）
🔴 约束-接触同环求解；🔴 动滑轮省力2倍；🟡 仿真扫描图；🟡 绳 capstan；🟢 报告 html 真渲染。

## 34. M27 曲面系统（v3.18.0，U 已交付）

**结论**：凹形 compound 在无 poly-decomp 时不可靠（Matter 凹多边形分解缺失会漏球/法线错），故曲面=**静态分段组**：每 6° 一段静态矩形沿切向摆放、相邻重叠 12% 防漏球；valley 圆心 cy−r、段半径 r+thick/2、angle=−t；hill 圆心 cy+r、段半径 r−thick/2、angle=+t；n=max(8, round(spanDeg/6))。

**锚点**（lab-core.js）：曲面块在「接触力（真实牛顿）」注释前（createCurve/buildCurveSegs/curveParts/setCurve/deleteCurve/CURVE_DEFAULTS）；serialize base 的 curveId/curve 在 ropeId/rope 后；preset 'curve' 在 pendulum 前。index.html：#prop-curve-rows 在 #prop-rope-rows 前（CSS order:-1 置顶）；curve 绑定在 bindProp('rope-length'…) 前；updatePropertyPanel 的 curve 显隐在 rid 块前；removeBody 顶部按 curveId 整组删；创建分支在 ramp 后；case 'y'。

**踩坑（必读）**：
1. **Node 测试必须 `LC.bindMatter(Matter)`**：Matter_allBodies 依赖 _MatterRef，未 bind 时 curveParts=0（m27 首跑即此因）。浏览器 index 与 mcp/server.mjs 启动已 bind。
2. **updatePropertyPanel 内 setR 是后段 const（TDZ）**：曲面条目回填必须直接 `.value=` 赋值，调用 setR 会抛 "setR is not a function" 并打断整个 UI loop（桌面实证踩过）。
3. **iframe 审计**：bu.js 隔离世界读 iframe `contentWindow.PhysicsLab` 恒 undefined（应用其实正常运行）；要么纯 contentDocument + 真实点击，要么向 iframe document 注入 inline <script>（跑在 iframe 主世界）回读隐藏 <pre>。
4. 改预设计数要同步 m9/m11/m12/m13 四处断言（12→13），漏一处即红。

**验证**：npm test 148 断言；桌面预设 follow=true、面板跨度重建 23→30、槽底 N=32.9N>mg；移动 390 宽曲面条目在面板内无溢出、工具钮在 overflow-x:auto 底栏可横滑到达。

**留 D（🟡）**：曲面目前仅圆弧（valley/hill）。若要做任意曲线（抛物线槽/摆线最速降线），沿用分段组思路：把 buildCurveSegs 换成按弧长采样的切向段生成器 + 面板函数选择；注意段数上限与重建成本（>60 段时撤销快照体积）。最速降线预设可配合 M7 扫描图做"时间–形状"探究。

## 35. M28 曲面教学闭环/整组拖拽/静态 μ 根因（v3.18.1，U 已交付）

**🔴 根因（必读）**：`Matter.Body.setStatic(b,true)` 会把 `b.friction` 强制置 1（frictionStatic 保留）。因此**所有静态体 options.friction 失效**，接触 μ 退化为动态侧单方（Pair 取 min）。曲面分段在 buildCurveSegs 创建后用 `staticMu(b, μ, μ*1.5)` 回写；deserializeScene 对 isStatic 体回写序列化值。**不要**顺手给 ground/ramp/pulley 加回写：M22 静力学演示与 m11 连接体断言依赖旧有效值（ramp 回写曾使 m11 a 4.90→0.77，二分证实），改它们必须同步重标定预设与测试。

**整组拖拽**：startDrag 把 base 选择按 curveId 展开为全组；members 记 meta/metaStart；applyDrag 平移后逐段写 `meta.cx/cy = metaStart + d`（meta 每段独立拷贝，必须逐段写）。合成 PointerEvent 验证须**跨 rAF 帧**分发 down/move/up（同任务内 up 会使 applyDrag 无帧可跑），并 shim setPointerCapture（合成 pointerId 非 active 会抛 NotFoundError）。

**segDeg 与数值耗散**：buildCurveSegs n=round(span/segDeg)；60Hz 下分段顺序冲量造成 ~47% 能量耗散（与 segDeg 几乎无关，dt=120→0.83）。预设 segDeg=3、描述标"定性"；m28 断言回摆≥50%。**留 D（🟡）**：子步积分（120Hz 双步）或连续碰撞/单 compound 凸分解，使能量守恒定量成立；注意 VEL_TO_MS 按 60Hz 步长标定，改子步须同步换算与所有读数。

**教学闭环锚点**：QUIZZES.curve（3 题）/PATH_ORDER 第 7 位 'curve'/AI bank curve/buildReport「## 曲面」+向心校验（N−mg≈mv²/r）/facade worldToScreen（screen=world*zoom+cam，canvas 相对+rect）。

**验证**：152 断言；桌面 μ0.8 重建/自测 3 题/报告含向心校验/整组拖拽 cx+173.5 弧不散；移动 390 μ 行在面板内。

## 36. M29 曲面题目模板/凸弧过山车/自测映射（v3.19.0，U 已交付）

**模板**：tpl-curve（params m/r/μ；build 用 createCurve segDeg=3 + 球 friction=1 使 μ 全效 + setMass；known 三条标注 m/r/μ；steps 给 h=r(1−cos70°)、v=√(2gh)、N=mg(3−2cos70°)）。**注意**：模板卡片 click 只 selectTemplate，加载须点 #btn-template-load（自动化别只点卡片）。

**预设 coaster**：hill r=2m span160 segDeg3 μ0.02；球初速 3.2/VEL_TO_MS px/step（**换算只除 VEL_TO_MS，别乘 dt 因子**，踩过）；3.2<√(gr)=4.43 贴弧滚落，摇杆加大即脱离——拱顶 N=mg−mv²/r 与脱离条件 v=√(gr) 的活演示。

**自测映射**：openQuiz 增 TPL_QUIZ={tpl-ramp:ramp, tpl-projectile:projectile, tpl-pendulum:pendulum, tpl-curve:curve}；此前模板自测一律回退 demo（2 题），现按考点出题。

**计数同步**：PRESETS 14 → m9/m11/m12/m13 断言与文案、帮助/引导"14 个教学实验"、PATH_ORDER 插 coaster、AI bank coaster、QUIZZES.coaster 2 题。

**验证**：156 断言；桌面模板加载已知量标注渲染/过山车拱顶滚落跟随/FBD N=11.8N；移动 390 模板弹窗无溢出 4 卡。

## 37. M31 绳理想化/自然长分离/约束投影（v3.20.0，U 已交付；D 攻坚见末）

**用户诉求（教师+测试反馈）**：①每个链节都画受力箭头→画面杂乱；②钢丝/棉绳仍像橡皮能拉很长弹来弹去；③题目默认应是理想轻质无摩擦不可拉伸细绳；④劲度/质量可调；⑤绳长滑条要显示自然长、拉伸长单独显示（否则滑条自己左右动没法调）；⑥固定在杆上/张紧绳上的物块拖拽和摇杆初速不应再跟手穿模。

**🔴 已验证死路（别重走）**：
1. Matter 链式约束 `stiffness=1`：轻链节(0.003kg)+重端块(6kg)病态，实测伸长 107%；`constraintIterations` 4/8/16/32 → 110/80/57/25% 不收敛。
2. 质量加权 XPBD 位置投影 6/20/60 迭代 → 118/140/190%（与 Matter 求解器互斗）；改质量加权为端点全权仍不收敛（重端块每 pass 仅移 0.05%）。
3. `Matter.Constraint.create({stiffness:0})` **回落 1**（内部 `||` 陷阱）→ 必须创建后直赋 `j.stiffness=0`；plugin  likewise 创建后赋值。
4. 投影/截断用**质心**而非**锚点**：端点 pointB 有偏移时截断位置错（张力末节=0、拖拽截断余量 99.5px 等怪象皆由此）。一律 `anchorWorld(body, c.bodyB===body?c.pointB:c.pointA)`。

**✅ 成功方案 = 运动学理想绳求解器 `enforceRopes(Matter, engine, iterations?, opts?)`**：stiffness≥0.9 的 rope_joint 标记 `plugin.ideal` 且 stiffness 直赋 0（Matter 不再施力）；每步 `Engine.update` 后 2 pass：链节视为无质量运动学载体，沿当前弯折方向精确放样到自然段长（保留滑轮搭绕形状），`Body.setVelocity(位移差)` 防积分漂走；端点锚点超自然长全权截断（绳只能拉）；根端动态体反向截断；端点径向分离速度清理。**index stepPhysics / mcp server / 全部 tests 循环都必须接**（漏接=绳无约束自由落体）。

**默认与材质**：`ROPE_DEFAULTS={stiffness:1, damping:0.1, density:0.02}`（理想轻质）；链节质量 `max(0.001, density*segLen)`（下限曾 0.005 使 20 节轻绳=0.1kg 破坏 m9 张力均匀断言）；cotton/steel 预设 stiffness=1 不可拉伸，rubber stiffness=0.5 明显弹性。链节 `plugin.showForces=false`（deserialize 同默认），整绳张力带保留。

**自然长/拉伸长分离**：`ropeInfo` 返回 `restLength=meta.length`（重建参数，恒定）与 `length=实测跨距`（polyline）。面板滑条/数值框绑 restLength；新增 `#rope-current` 只读行显示 length 并标「张紧」。**滑条 getter 千万别绑 length**（会随仿真每帧抖）。

**约束投影**：`projectDrag/projectVelocity(Matter, engine, body, target|v)`——杆(label 'rod')圆周投影/径向速度全去；张紧绳(rope_joint+ideal 或 stiff≥0.9)锚点超自然长截断/只去 outward 速度；弹簧与松弛方向自由。**拖拽期间 startDrag 会 setStatic(true)**：applyDrag 判定须用 `member.wasStatic` 而非 `b.isStatic`（否则投影被跳过，实测 dragDy=433 穿模）。暂停拖拽后调 `enforceRopes(...,2,{compressSlack:true})` 让链节随端点贴合（松弛压缩仅拖拽上下文；live 保持自然弯折）。

** 顺手修复的崩溃**：drawPulleys 用 `interpBody(a).bounds.min.y`——插值对象只有 position/angle **没有 bounds** → 滑轮预设每帧 TypeError 中断渲染循环（仿真停摆）。改真实体 `a.bounds.min.y`。凡 interpBody 返回值只可读 position/angle。

**验证**：177 断言（m31 21 条）；浏览器实证 stretch 0.00%、链节箭头全关、滑条 40 步恒定、拖拽 dragDy=0、张紧摇杆 vy=0、松弛向上拖 −173.5 自由且摇杆保留 50.46、暂停松弛读数 0.75 不标张紧；移动 390 绳面板行 143–371 在面板 130–390 内无溢出。

**留 D 攻坚**：
- 🟡 **松弛绳自然垂坠/盘绕渲染**：当前理想绳松弛时链节保持旧弯折（live）或压缩直线（拖拽随动），物理上松弛绳应垂坠/盘绕。思路：松弛态恢复链节动力学（joint stiffness 小值+阻尼）或 Catmull-Rom 垂坠曲线渲染层（不改物理）；注意与 enforceRopes 的接管边界（taut/slack 切换滞回防抖）。
- 🟡 **绳质量分布定量化**：理想求解器视链节无质量，张力读数用下游 Σm(g−a) 反推（静/准静态精确）；重绳（线密度大）加速态张力沿绳梯度需分布质量积分，现有读数会偏。验收口径：重绳阿特伍德与解析解误差 <5%。
- 🟡 **capstan/缠绕摩擦**（延续 §24.1）：实体绳搭滑轮绕物体时绕角摩擦 e^{μθ} 未建模；solid 模式链节碰撞已可搭绕，缺绕角统计与张力比修正。

## 38. M30 移动全模态矩阵/小地图恢复/取景居中（v3.20.1，U 已交付）

**矩阵结论（390×844 iframe 实测）**：9 模态（preset/template/quiz/path/report/sweep/ai/help/onboard）+ settings-panel 全部 fit、无横溢；quiz/path/report/sweep 的关闭钮走 `data-close` 属性（**不是 id*=close**，自动化别只查 id）；属性面板动态/静态/绳/曲面四态与 plot-panel 均 fit。比例尺是 canvas 绘制（无 DOM id），小地图 id=minimap。

**🔴 小地图永久消失根因**：`syncMobileHud` 以 `S.selection.length>0` 判 selOpen；btn-close-prop 旧实现只 hidden-panel 不清选择 → 移动端小地图/数据面板一直让位。修复：关闭面板即 `deselectBody()`。data-panel 无选择时隐藏是**正常**（.show 类控制），别误修。

**取景居中**：frameScene 的 zoom fit 全体 bbox，但**居中 bbox 排除 ground/wall**（地面横贯 ±1200、弹簧背景墙偏高，都会把中心拉偏——测试反馈"不在正中间"）。保留斜面/托盘/滑轮等教具参与居中，否则曲面托盘会偏出视口。实证：弹簧块=可用区中心 (1060,457)、曲面托盘 891–1229 全在视口。

**弹簧线圈**：drawConstraints 内 amp 6→4（测试反馈"弹簧搞高了"）；coils=len/15 不变。

**验证**：177 断言；移动矩阵全 fit；小地图 none→block；三预设居中数值实证。

## 39. M33 静态内禀/画布变换手柄/面板止抖/iPad HUD（v3.21.0，U 已交付）

**静态内禀**：删除 #prop-static 开关、右键 toggle-static、handler/listener/sync 五处；静态由创建类型决定（ground/ramp/platform/wall/pivot/curve 分段），序列化保留 isStatic。**不要**再加"把动态体变静态"的 UI——用户误点斜面变动态会 fall，属反馈明确禁止项；静力学演示走手动受力图模式。

**🔴 变换手柄两个坑**：
1. `Matter.Body.scale(b, sx, sy)` 按**世界轴**缩放顶点：旋转体(angle≠0)会得到各向异性的本地尺寸（实测目标 1.6 → 2.11/1.56）。正确做法=按本地目标宽高走 `resizeBody(b,{w,h},{silent:true})` 重建（保留 angle/position/约束/插件）；silent 跳过 pushHistory/updatePropertyPanel 防每帧压历史。
2. resizeBody **换体对象**：S.selected 已更新，但外部持有的旧引用（自动化探针/插件缓存）立即失效——测量必须重新按 label/id 取体（曾误判"手柄没生效"）。facade `_debug()` 透出 handles/gizmo 供诊断。

**手柄几何**：gizmoHandles 用 LC.localVertices 的半宽半高 + body.angle 旋转得四角与顶部旋转柄（30/zoom px 偏移）；命中半径 14 screen px；pointerdown 优先于 bodyAt；applyGizmo 把指针换到本地系取 |lx|*2/|ly|*2 为目标宽高（圆取 hypot 为半径）；旋转=setAngle(startAngle+Δ指针角)。pointerup 落一次历史。

**面板止抖**：FBD+受力列表整块(#prop-force-block)移到 #prop-body-rows 末尾，max-height:230px;overflow-y:auto。力列表增减只在该块内滚动，上方初速/恒力/摇杆位置恒定。**别**把受力块放回顶部。

**iPad HUD**：syncMobileHud 增 tablet=(768,1366]：选中时小地图 left:10/right:auto 且**不隐藏**（手机仍让位）；set/plot 打开时仍隐藏。drawForceScaleBar 在 S._mmLeft 时 y 再减 minimap.offsetHeight+12 让位。实证 1024×768：小地图 10–120×630–704、比例尺在其上、属性面板 754–1014 不叠。

**验证**：177 断言；缩放比 1.60/1.60、旋转 +0.50rad、角度框同步 56.7°；摇杆 top 跨落地不变；390 面板 fit。

## 40. M34 浏览器回归 harness（v3.21.1，U 已交付）

`src/selftest.html` = 零依赖可重复验收页：经 http 打开（`cd src && python3 -m http.server 8765` → /selftest.html），同源 iframe 逐视口加载 index.html，主世界脚本直接调 `iframe.contentWindow.PhysicsLab` 并派发 PointerEvent（**不受 bu.js 隔离世界限制**——harness 是真实页面脚本）。11 断言覆盖 S15/S16 + NaN 体检；结果进表格、`#selftest-json`、`window.__SELFTEST__`、document.title。

**两个几何/取值坑（改 harness 必读）**：
1. 绳张紧用例锚点必须在球**上方**（`ball.y-250`）：锚在地面时球落向锚点=松弛，projectDrag 不钳制是**正确物理**，曾误判 FAIL。
2. `#rope-length` 滑条只在选中绳节时绑值；不选中读空串，`''===''` 假绿。断言须 `slider0!=='' && slider0===slider1`。
3. 缩放/旋转测量必须**按 label 重取体**（resizeBody 换对象，§39 坑 2）；harness 内 `blk()` 每次重取。

**扩展约定**：新验收项追加 record(name,pass,detail)；iframe 用完 remove；帧等待用 `frames(win,n)` 跨 rAF（合成 PointerEvent 须同帧 shim capture）。CI 可选：headless 打开本页读 title 计数（当前无 puppeteer 依赖，保持零依赖）。

## 41. 交接审计与冻结清单（v3.21.2，任务可能到此结束）

**审计结论（2026-12-13）**：工作区干净、origin/main=本地；42+ 文件全在仓库；本轮修复的陈旧口径=README 徽章 54→177 断言/标题"3.5"→核心特性/140→177/14→18 tools、mcp/README 8→14 预设+补 4 工具行、DEV_GUIDE 头部 140→177+§0 补绳 API、USER_TEST 概念卡残留改面板受力分析、README 结构树补 selftest/m26–m31/docs 全清单、**交接去链接化**：README 交接节改为纯文本仓库原文清单，不依赖任何外部链接。

**三角色入口**：U=README+§0/§39/§40；D=🔴🟡 清单（§24.1/30.1/31.1/32.1/33.1/35/37，死路同章）；T=USER_TEST S1–S16+selftest.html+npm test。
**三层门禁**：Node 177 → 浏览器 11 → 手工真机；deploy.yml 门禁后 Pages。
**外部阻塞**：教师静力学意见 / DeepSeek Key（CORS 未实测，兜底+MCP 旁路）/ D 🔴 排期。任一到位按对应章节承接，勿改冻结口径。
**原文即仓库**：交接四文档原文=DEV_GUIDE.md / docs/HACKATHON_PLAN.md / docs/ACCEPTANCE.md / docs/PITCH_QA.md，直接读文件，不走链接；云盘镜像（若存在）仅可选副本，不与仓库同步义务绑定。

## 42. M38 画布双模式（v3.22.0，U 已交付）

**模式**：`S.viewMode` = infinite（默认）/ boxed，localStorage 记忆；顶栏 #btn-viewmode 切换；facade `setViewMode/viewMode/_cam/_gizmo`。
**无限地面**：loop 每帧 `followGroundInfinite()` 把 ground 的 x 滑到相机中心（static setPosition 不 impart 速度，静置物体不被拖走）= 左右无限；`clampCamMode()` 用 `LC.clampInfiniteCam(cam,zoom,groundY,W,H,160)` 钳 cam.y 下界（地面线屏幕 y ≥ H-160）。**钳制只挂在用户相机移动处**：pan 分支/pinch/zoomAt/跟随之后；**绝不每帧绝对钳制**——曾每帧钳制把 demo 初始相机拽走，导致手柄探针算好的屏幕目标落空误命中（缩放比 3.8/8.6 假回归）。预设/loadPreset/frameScene/resetView 不受钳制。
**受限视野**：入场 `setFollow(false)+frameScene()+rebuildViewWalls()`（后者只算 `S.boxedRect` 世界矩形，**不建 static 墙**）；loop 相机/视口 key 变化时重算矩形；render 画蓝色屏幕边界框；`stepPhysics` 在 solvePulleys 后调 `LC.boxedBounds(M,engine,rect,0.6)` 解析钳制+反射；applyDrag 也钳成员位置。pan/pinch/zoomAt 在 boxed 直接 return（锁定）。
**🔴 已验证死路（勿重踩）**：
1. Matter static 屏幕墙：42.5px/step 高速球直接穿过（tunneling）；17px/step 碰墙法向反推（vx 不反反增）；rest 0.6 不生效。解析钳制唯一可靠。
2. `body.bounds` 含**速度膨胀**（Engine.update/setPosition 后 bounds 扩 velocity）：做几何半宽会高速提前反弹/钳偏；**用 `body.vertices` 的 min/max** 求半宽。
3. 序列化必须过滤边界体（若将来恢复 static 墙方案）；当前解析方案无边界体，serializeScene 的 view_wall 过滤保留作防御。
**验证**：m38 16 断言（钳制/反射/static 不受影响/序列化过滤）；selftest 13/13（受限 25m/s 碰边 flipped+inside、无限下 pan groundScreenY=limit）；桌面实证 837→833=limit、右 pan 地面跟随差 0、上 pan +700 自由、boxed pan/zoom 锁、切回无限边界清除。

## 43. M39 仿真扫描图（v3.23.0，本轮已交付）

**入口/架构**：函数图线弹窗 `#sweep-sim-run`；`LabCore.SIMULATION_SCANS` 只登记有明确测量口径的 9 类关系。`simulateScan(Matter,id,params,opts)` 每点全新 Engine/Composite，结束后清理，输出 `points/errors/elapsedMs`。Worker `src/sim-scan-worker.js` 只收结构化参数，importScripts 本地 Matter+lab-core，主页面通过进度/结果/错误消息更新 UI。

**必须保持的步进顺序**：`applyCustomForces → Matter.Engine.update → enforceRopes → solvePulleys → trackAccel → checkRopeBreak`。不要直接 `Engine.run`，不要复用主场景 engine/成员/间隔。扫描仅画散点，不调用 applyScene，不修改 `S.plot.buf`。

**已覆盖**：`n2-aF / n2-am / ff-vt / ff-ht / ff-vh / ramp-aθ / pend-TL / proj-Rθ / proj-Hθ`。散点与解析线同轴，图例注明实测点数；状态行给平均绝对误差/最大相对误差/耗时；`#sweep-sim-csv` 导出长表 `x,measured,theoretical,absolute_error,relative_error`。

**测量坑（已踩，勿回退）**：
1. 斜面切向量是 `(cosθ,sinθ)`；误用 `(sinθ,cosθ)` 会把正确运动测成错误加速度。长独立斜面 900px、无地面、跳过 12 步接触瞬态，μ=0 实测误差<1%。
2. 带摩擦斜面 μ>0 触发既有静摩擦锁定，负加速度/停滑均不可信；当前直接抛错，不输出伪精确点。根治仍依赖 §24.1 约束-接触同环。
3. 单摆有效扫描区间 L=0.5–2m；L=0.2m 时 bob 直径/短杆约束使小角周期失真，故不纳入注册域。
4. 抛体有效角 15–85°；低角射程对单步离散敏感。自由落体 h(t) 的半隐式欧拉短时固有误差约 1%，m39 以 1.5% 上限验收，速度仍要求近零误差。

**回归**：m39 29 断言；selftest 新增 Worker 9 点、场景坐标不变、390px 弹窗 fit。改关系/参数会 terminate 旧 Worker 并使旧实测失效，避免叠错参数。

## 44. M40 实验报告语义 HTML（v3.23.0，本轮已交付）

`src/report-html.js` 是浏览器/Node UMD 零依赖渲染器。`ReportHtml.renderMarkdown` 支持 h1–h4、段落、ul/ol、简单 Markdown 表格、粗体/行内 code；`document()` 输出独立 HTML（viewport/打印 CSS/响应式 table-wrap）。**所有文本先 escapeHtml**，只接受 PNG/JPEG base64 截图 data URL，避免自定义 label 注入 HTML。

`buildReport()` 仍是 Markdown 唯一数据源，`.md` 导出不变；预览与下载共用渲染器，不再 `<pre>` 套全文。存在扫描结果时附实测/理论/绝对误差/相对误差表。`docs/API.md` 有公共函数契约。

**回归**：m40 14 断言覆盖表格行列、标题/列表、脚本与五类特殊字符转义、非法图片协议、空/伪表格；selftest 检查预览 h1/ul/table、无 pre、导出含扫描表；实际浏览器点击 `.html` 下载已保存并读取成品验证。Browser Use 的 `wait_for_download` 超时但落盘文件存在时，以文件为准，不盲目重复下载。

## 45. M41 松弛绳自然垂坠/盘绕纯渲染（v3.23.0，本轮已交付）

`src/rope-render.js` 只计算显示像素：`shouldSlack` 用 2%/2px 进入、0.5%/0.5px 退出滞回；`drapePoints` 用二分反算 sag，使折线弧长≈自然长；共端点用向下单圈盘绕，并按 N 段弦长修正半径；`pointAt` 按弧长采样位置和切角。

**边界**：只处理 `plugin.ideal` 且 slack 的 rope_group；拖拽该绳时退出垂坠，张紧后回到原约束线。**不反写 body.position/constraint.length，不进 snapshot，不宣称解决重绳张力分布。** 链节绘制、`bodyAt`、`constraintAt` 共用 `S.slackRender` 的 posMap/曲线，避免视觉和点选分离。

**两个回归口径**：无限地面 static ground 会随相机平移（§42），“物理不变”断言只比较非静态体；命中测试必须取当前帧 posMap，不能用 8 帧前旧点。实测竖直松弛 rest=250px、显示 length=250px、横向 bow=78.72px，动态体坐标不变，链节命中 id 一致。

**回归**：m41 24 断言；selftest 20/20；手柄 `resetInterp` 原局部作用域 bug 已提升为全局函数，控制台复测无脚本异常。

## 46. 本轮无人值守交接与 GPT Plus 留存项（2026-12-14）

- 本地回滚提交：`9f33ead`（M39）、`4773783`（M40）、`881e79d`（M41）；文档/版本在后续提交。未执行 `git push`、PR、merge。
- `npm ci` 成功，**未启用 selftest 降级**；selftest 是额外交互门禁而非 npm 失败替代。最终 Node 22 套件 260 断言、浏览器 20/20。
- 当前工具目录无可指定 **DeepSeek v4.1 flash** 的子代理接口；未用其他模型冒充，也未让任何子代理修改核心。主代理独立完成测试与回归。
- **留 GPT Plus 只做最高耦合核心**：§24.1 约束-接触同环 🔴；§30.1 动滑轮完整动力学 🔴；重绳质量分布/capstan/缠绕定量求解与 §35 曲面能量定量子步 🟡。这些不是“三次失败 BLOCKED”，而是本轮规划时主动排除、未开始，状态表须写 NOT_STARTED/DEFERRED。
- 下一接手者先跑 `npm ci && npm test` 和 http 下 selftest，再读本报告包内状态表与本地 diff；不要重开已交付 M39–M41。


## 43. M42 无限地面真无限 + 拖拽释放唤醒（v3.23.1，U 已交付；D 接手剩余攻坚）

### 43.1 三个用户实测 bug 的根因（已修，勿重踩）
1. **"地面不是无限的、且始终居中"**：旧实现 ground 宽仅 2400（69% zoom 下 1656px < 1920 屏 → 看起来是小平台），且 `followGroundInfinite` 每帧把 ground.position.x 滑到相机中心 → 地面永远在视野正中。修：ground 默认宽 1e6 固定静态、删 follow。1e6 宽 broadphase 实测 58–60 fps，可承受；不要再做"地面跟随相机"。
2. **"拖起物体松开后悬停半空、整个项目卡死、刷新就好"**：demo 预设 `enableSleeping=true`（压制约束蠕滑的历史决策）。休眠体被拖拽时 `setStatic(true)` 掩盖了 sleeping；释放时 `setStatic(false)+setVelocity` **不唤醒** → Matter 求解器跳过 sleeping body，速度写了也不积分 → 悬停；场景其余体也休眠 → 看起来全场卡死。刷新好 = 休眠态不入序列化。修：`releaseDrag`/`cancelDrag` 对非 wasStatic 成员补 `Matter.Sleeping.set(b,false)`。**任何新增"临时 static 化"路径（手柄/吸附/摇杆）释放时都必须同样唤醒**。
3. **地面可被拖走**：`startDrag` 开头拒绝 `label==='ground'` + toast。地面是基准，不是物体。

### 43.2 配套口径
- 旧存档/旧预设窄地面：启动与 `restoreSnapshot` 后 `ensureGroundWide()`（宽<1e5 时 `resizeBody` 到 1e6，保留角度；勿用 `Body.scale`，世界轴缩放旋转体各向异性，见 §33）。
- 小地图：bbox 排除 ground/view_wall；ground 画横贯线；仅地面时视口∪地面 y 兜底。真宽地面入 bbox 会把小地图缩到全黑（用户反馈"上面啥也没有"的另一成因）。
- M41 松弛命中：`bodyAt` 松弛渲染点集改**全集最近邻**（原半径内即返回+倒序，点距<半径时选错节）。`_slackHit` 语义不变。

### 43.3 selftest harness 三坑（T/D 写新案必读）
1. **capture shim 作用域**：pointerdown 第一行 `canvas.setPointerCapture(e.pointerId)`；合成 pointerId 非活跃指针，真实现抛 NotFoundError **中断整个监听**（表现为 hover 正常但 drag 不启动）。合成拖拽区间必须 shim `Element.prototype.setPointerCapture`，区间结束再恢复；恢复过早会让后续案假绿/假失败（M42 首跑 6c2 的 groundDx=0 就是 down 抛错根本没 pan 的假绿）。
2. **空格残留**：键盘案 Space keydown 无 keyup 会留 `S.spaceHeld=true` → 后续 pointerdown 走"空格+左键=平移"分支吞掉拖拽。合成拖拽前补 `keyup Space`。
3. **多点触控表残留**：`S.pointers.size>2` 时 pointerdown 直接 return。捏合案后合成拖拽前用 ids 1..16 的 pointerup 冲刷。
- 诊断：`_debug()` 现含 `hover/tool/ptr`（拾取标签/当前工具/指针表大小），定位"hover 命中但 drag 不启动"类问题先看这三项。

### 43.4 断言基线
- m42（4）：预设地面真宽≥1e5 / 全预设无窄地面 / 地面静态且 x=0 / 序列化往返保留 1e6。
- selftest +2：地面真宽且右 pan 后 groundDx=0；demo 滑块入睡后慢拖释放 `wasSleeping && grabbed && !isSleeping`。
- 全量：Node 23 套件 264；selftest 22/22。

### 43.5 留 D 攻坚（🔴/🟡）
- 🔴 **唤醒后的蠕滑复发**：enableSleeping 是约束-接触同环蠕滑的压制手段（§24.1）。M42 唤醒后，被拖过的物体长期静置可能重新蠕滑（尤其绳/杆连接体）。需要约束-接触同环求解器或接触缓存静摩擦锁定，而不是重新全局 sleep。复现：demo 拖滑块释放后静置 60s 看 position 漂移。
- 🟡 **真无限地面**：1e6 是工程近似（±5km）。超出后物体落出地面。真无限需分块 ground（相机邻域 chunk 生成/回收）或解析地面平面（y≥groundY 即接触），后者要改碰撞宽phase与渲染，勿在 UI 层补丁。
- 🟢 小地图比例缩放：用户 earlier 反馈"肯定要有比例缩放"，当前小地图仅点击跳转+自动 bbox；加滚轮/双指缩放与手动复位属 UI 增量，非攻坚。


## 44. M43 小地图比例缩放补全（v3.23.2，U 已交付）

- 既有：M15 已加滚轮 + ± 按钮（`S.mmZoom` 0.4–6）。本轮补：**⌂/双击复位**、**放大锚点=主相机中心**（1× 仍 bbox 适配居中）、**移动端双指捏合**（独立指针表 `mmPts`，捏合后 300ms 抑制 click 跳转）、**×N.N 角标**。
- 坑：小地图 click 跳转监听注册在捏合变量声明之前，靠闭包运行时取值可行（TDZ 只在调用时判定）；新增监听勿在注册期读这些变量。
- 坑：隐藏态小地图 clientWidth=0 的自愈逻辑在 renderMinimap 开头（M15），改渲染时勿删。
- 断言：selftest「M43 小地图按钮/滚轮缩放与复位」z0=1→zIn>1→zWheel>zIn→zReset=1。
- 留 🟢：小地图拖拽平移（zoom>1 时单指拖动视野）未做；当前放大锚定主相机中心已覆盖多数课堂场景，若教师要求自由浏览小地图再增量。


## 45. M44 合并 D 的「理想绳 live 修复」（v3.23.3，U 合并入库）

### 45.1 编号冲突（交接必读）
D 的 zip 自称 **M42 / v3.23.1**，与 U 已推送的 M42（无限地面真无限 + 拖拽唤醒）撞号；且 D 的包基线是 05a3e1d（不含 U 的 M42/M43）。合并时一律按"U 侧已发布编号优先"，D 的这部分重编为 **M44 / v3.23.3**：
- `tests/m42.test.mjs`（D，绳 8 断言）→ `tests/m44.test.mjs`（import 改本仓 `../src/vendor/matter.min.js`，日志前缀 `m44:`）。
- `src/selftest.html` 内 D 的两条断言标题由 `M42 ...` 改为 `M44 ...`。
- 后续接手的第三方若也用包形式交付，先做**编号与基线比对**，再谈合并。

### 45.2 核心修复：松弛绳为什么会被"冻结"
旧 `enforceRopes` 对每条绳统一走"沿当前弯折方向逐节定长放样"，松弛时也会把每节长度重排到自然长并按直线/折线覆盖 `setPosition`，同时按目标位置差覆写速度 → 真实动力学被抹平：绳看起来像一根刚性折线，链节永不摆动。
D 的解法（`enforceSlackRope`）：
- 触发条件：`!compressSlack && endpointSpan < restTotal - 0.5`（live 且整绳未张紧）。
- 松弛段只做**距离上限**（`d <= length` 直接跳过，不恢复旧方向、不补速度）。
- 超限时质量加权双向投影（静态体反质量 0），迭代 `max(32, iterations*8)`。
- 速度清理只消**径向拉长分量**（`radial > 0`），切向与重力速度保留 —— 这是"绳能甩、能摆"的关键。
- 张紧、阿特伍德、斜面滑轮、`compressSlack` 暂停随动仍走原精确路径，**不要**把这些也改柔性，会破坏 T 值与预设标定。

### 45.3 UI 口径（两处，缺一不可）
- `applyDrag`：`compressSlack: !S.running` —— live 拖端点也走柔性路径，否则拖一下绳就把其它链节速度清零。
- `drawConstraints`：静态垂坠曲线 `active` 加 `!S.running` —— live 必须画真实链节，M41 的静态曲线只用于暂停展示，否则运动被"漂亮的静态下垂"盖住，用户以为又冻结了。

### 45.4 实证与断言
- 活体：双端固定水平绳 rest 403.8px → live 900ms 后 sag 131.6px、最大位移 155.8px、速度 1.389、`_slack().length = 0`。
- 反例（勿再用作判据）：**竖直悬挂 + 球自由落体到拉直**的场景，链节始终在直线上，位移天然为 0，不能用来判断"是否冻结"。要用双端固定/中部下垂或侧向摆动。
- 断言：m44 8 条（下垂位移、真实速度、无侧漂、无 NaN、逐段比 <1.03、live 拖拽不冻结、自由端摆动、张紧跨距≤自然长）；selftest 2 条（live 真实运动+静态曲线退出、live 拖拽不冻结其他链节）。
- 基线：**Node 24 套件 272 断言 / 浏览器 25/25**。

### 45.5 合并后仍需 D 攻坚（不变）
- 🔴 约束-接触同环求解（静摩擦蠕滑、负摩擦冲量、带摩擦斜面扫描 `ramp-aθ μ>0` 仍 BLOCKED）。
- 🔴 动滑轮省力 2 倍完整动力学（a₂=2a₁、2T=m₂a₂）。
- 🟡 重绳质量分布 / capstan / solid rope 缠绕定量（M41/M44 都不是重绳动力学）。
- 🟡 曲线曲面能量定量子步（60Hz 分段接触耗散仍在，需 CCD/子步归一化）。
- 另：M42 唤醒休眠体后，长期静置的绳连接体可能重新蠕滑（见 §43.5），并入 🔴 同环求解一并根治。


## 47. M45 AI 讲题闭环（v3.25.0，U 已交付；D 接手"讲得对不对"的攻坚）

### 47.1 这一轮把哪条链路补上了
审计结论（对照 D 的 v3.24）：MCP 侧已有 `explain/highlight/annotate/focus`，**站内 AI 一条都用不上**——学生看到的只有文字。本轮把同一套能力搬进站内，并让"文字"和"画布"在**同一个节拍**上：

| 层 | 文件 | 职责 |
|---|---|---|
| 协议+执行 | `src/ai-coach.js`（新） | `@@…` 指令解析 → 动作数组 → 逐条执行；无 Key 的内置脚本；高亮/气泡覆盖层 |
| 站内接入 | `src/index.html` | 系统提示词、`answerKey` 注入、分步卡、自动钉侧栏、演示讲题、流式隐藏指令 |
| 桥 | `src/mcp-bridge.js` | 窄屏抽屉、`focus` 让位偏移、等待期"举手提问"→ `action:"question"` |

### 47.2 指令协议（改提示词前必读）
- 一条指令**独占一行**，形如 `@@step 标题`、`@@focus 滑块`、`@@highlight 滑块`、`@@note 滑块|一句话`、`@@pause/@@play`、`@@advance 600`、`@@reset/@@clear/@@clearnote`。
- 标签是**物体 label**（`bodyById` 口径），不是 id；已做宽松解析（精确 → 忽略大小写 → 包含，排除 ground/view_wall），所以模型写"滑块 2kg"也能命中"滑块"。**新增物体类型时不要改这套解析，改 label 命名约定更稳**。
- `apply()` 对找不到的目标**不抛错**：返回 `{ok:false, note:'未找到…'}`，整段讲解继续。这条契约是"模型偶发写错不毁掉一节课"的底线，勿改成 throw。
- `advance` 上限 3000ms/次、总量 180 步：防止模型写 `@@advance 99999` 把页面卡死。
- 流式阶段用 `aiLiveText()` 藏指令行与半行。**任何新增流式渲染路径都必须同样过滤**，否则学生会看到 `@@fo`。

### 47.3 分步卡与布局
- 有视觉动作（focus/reset/highlight/note）时**自动 dock**：宽屏左栏 340px（`margin:84px 0 12px 10px`，84 是给工具栏让位），窄屏底部抽屉 `48vh`。
- 覆盖层气泡用 `safeRect` 回调避让面板：宽屏只允许用面板右侧，窄屏只用面板上方。加新面板/新 HUD 时，把它的矩形并进 `aiOverlayInst()` 的 safeRect，否则气泡会被压住。
- 一个 UI 坑：`.ai-ans` 与"展开全部"的列表容器（class `ai-ans all`）同名。写选择器时用 `.ai-ans:not(.all)`，selftest 首跑就是这么假失败三次的。

### 47.4 顺带修掉的独立 bug：初始 zoom 0.2
`frameScene()` 把 1e6 宽的 `ground/wall/view_wall` 一起算进"缩放包围盒"，进项目与"复位视野"都缩到 zoom 下限 0.2，整个场景变成一粒小点，还容易被误报成"引擎没加载"。现按 label 排除背景件（`isBackdrop`），只在没有内容物体时才回退到地面。**以后加背景级静态体（新地面、边界墙、装饰）必须同步 `isBackdrop`**。

### 47.5 断言与基线
- `tests/m45.test.mjs`（33）：解析切步/去指令、未知指令计数、`advance` 夹取、执行失败不抛错、8 套脚本的标签必须在真实预设里存在、每套脚本至少一步带画布动作、提示词含协议与 answerKey、无 DOM 时显式报错。
- `tests/mcp-bridge.test.mjs` +1：`question` 透传。
- selftest +3：演示讲题生成分步卡、`›` 推进且自动 dock、390 底部抽屉不盖画布。
- 基线：**Node 23 套件 285 断言 / 浏览器 28/28**。跑法：`npm test`；浏览器 `python3 -m http.server 8765`（在 `src/`）后开 `/selftest.html`，等约 30s 读表。

### 47.6 留给 D 的攻坚（按优先级，🔴 先做）
1. 🔴 **讲解正确性的离线评测集**（最该做的一条）。现在"讲得对不对"没有任何机器判据：模型可能把 `N=mg cosθ` 说成 `mg`。建议：拿 14 个预设 + 题目模板，每个场景固化 5~8 个"应出现/不应出现"的断言（关键式、关键数值、方向词），跑 LLM 输出做字符串/数值比对，形成 `npm run eval:explain` 的回归门槛。**注意**：`answerKey` 已把权威数值喂进上下文，评测应当校验"模型是否引用它"，而不是让模型自己算。
2. 🔴 **流式 + 指令的时序一致性**。当前指令在**收流后**一次性执行（`aiRenderAnswer`），所以学生看到的是"先出一大段字，再突然跳镜头"。目标：把 `@@step` 当 SSE 分隔符，收到一步就渲染一步并执行该步动作——需要模型端按步吐字（或前端按 `@@step` 边界切分缓冲）。改造点在 `aiSend()` 的流读取循环，别动 `ai-coach.js` 的协议。
3. 🟡 **多轮追问的上下文裁剪**。现在每轮都把整段历史 + 场景 JSON 发回去，长课堂会顶到上下文上限，且旧场景数据会污染新题。建议：只保留最近 2 轮全文 + 更早轮次的一句话摘要 + 当前场景快照（快照永远用最新）。
4. 🟡 **讲解与"暂停/播放"的所有权**。`@@pause` 会真的暂停仿真，讲解结束后不自动恢复；学生若手动点了播放，下一步的 `@@advance` 语义会变（推进的是运行中的仿真）。需要一个显式的"讲解会话"状态机：进入讲解记下 `running`，退出/关闭面板时恢复，`advance` 在运行态改为"等待 N ms 墙钟"。
5. 🟢 **语音/板书式节奏**（可选）：`@@note` 支持多行与公式排版；TTS 接 `text_to_audio` 类能力时按 step 分句。

### 47.7 不要重踩
- `bu.js` 在隔离世界执行：读 `window.AICoach / PhysicsLab` 一律 `undefined`，会被误判成"引擎加载失败"。要在页面世界探针就注入 inline `<script>` 写隐藏 `<pre>` 再读 DOM。
- `bu.evaluate` 不存在（只有同步的 `bu.js`）；`bu.resize` 无效，窄屏用 390×844 iframe 壳页（media query 按 iframe 视口生效）。
- 静止页面改了 `src/*.js` 一定要 bump `index.html` 里的 `?v=`，否则浏览器吃缓存（本轮 `mcp-bridge.js?v=8` 就是这么来的）。
- selftest 里点「🎬 演示讲题」前必须先 `#btn-ai` click 打开面板，否则 `.ai-ans` 根本不会生成（面板未 show 时消息容器仍存在，容易误判）。

## 48. A/B/C 曲面创建修复 · 受力比例平滑 · 亮色主题（v3.26.0，U 已交付）

> 本轮与 D 的界面收敛（§17.1 D1–D6）**并行开发同一个工作树**。为此本轮刻意把改动面压到最小：`index.html` 只加 2 行引入主题，其余全部放进新文件；对 `index.html` 的既有代码一律用精确替换而非整文件覆写。**后续多人并行时请沿用这个纪律。**

### 48.1 A 曲面"点了没反应"——两处接线错误，不是引擎问题
`LC.createCurve` / `buildCurveSegs` 一直是好的（预设里的圆弧槽能用就是证据）。坏在应用层：
1. `pointerdown` 的创建分支白名单 `['box','circle','ramp','platform']` **漏了 `'curve'`** → 按下画布根本不进创建流程。
2. `finishCreate()` 里 `c.type === 'curve'` 的分支被**嵌在 box/circle/ramp/platform 的 `if` 内部** → 永远走不到的死代码。

修法：白名单加 `curve`；曲面分支提为独立 `else if`；新增 `curveGeomFromDrag(start,end)` 给创建与预览共用。交互口径：**单击 = 默认 r=2m 凹弧；拖拽距离 = 半径（clamp 0.4~8m）；向下拖 = 凹 valley，向上拖 = 凸 hill**。`drawPreview` 画真实圆弧（valley 圆心在上方 `arc(cx,cy-r,r,π/2±half)`，hill 圆心在下方 `arc(cx,cy+r,r,-π/2±half)`）。创建时若 `S.frictionless` 为真同步置零摩擦。
**排查这类"工具点了没反应"的通用手法**：先看 `pointerdown` 白名单，再看 `finishCreate` 分支是否可达——比读物理核心快得多。

### 48.2 B 受力比例：为什么"峰值包络"是死路，最后用了什么
旧式 `pxPerN = clamp(140/maxMag, .5, 40)` 每帧按**瞬时**最大力重算。球落地冲击一两帧几百 N，比例瞬间被压到下限，整屏箭头一起缩没 → 用户说的"受力一直抽搐、零点几反复跳"。

试过并**否决**的两版（勿重踩）：
- 瞬时 attack + 慢 release：单帧仍掉 16%，抽搐没解决。
- attack 也加时间常数 τ=0.15s：不抽了，但每次弹跳后比例要"呼吸"好几秒才回到稳态（0.5s 后仍 2.41 vs 稳态 5.71），观感更差。

**最终方案 = 时间窗高分位 + 对数域缓动 + 保持型死区**（`LC.createForceScale()`，`src/lab-core.js`）：
| 环节 | 取值 | 为什么 |
|---|---|---|
| 时间窗 | `window: 0.75s` | 按**时间**而非帧数取样，30Hz / 120Hz 表现一致 |
| 基准力 | `pct: 0.85`（p85） | 一两帧尖峰在窗口里只占 2~5%，**抬不动 p85**；持续大力 ~0.6s 自然接管 |
| 缓动 | `ease: 0.22s`，**对数域** | 比例是乘性量，线性插值在大小值之间观感不均 |
| 死区 | `dead: 0.008`，**保持旧值** | 一开始写成"吸附到目标"，±0.5% 波动照样传导，测试第 9 条才逼出这个语义 |
| 兜底 | `dt` clamp 0~0.25s、`floor: 0.01`、NaN 安全 | 长帧/切后台不炸 |

默认 cfg `{budget:140,min:0.5,max:40,window:0.75,pct:0.85,ease:0.22,dead:0.008,floor:0.01}`；FBD 用独立实例 `{budget:44,min:0.2,max:400}`。**手动档完全 bypass，即时生效**（用户手动调不该有延迟）。`reset()` 已挂 `loadPreset / restoreSnapshot / clearScene`——**新增任何"换场景"入口都要记得调**。
实测同一弹跳场景逐帧跳变：**新 0% / 旧 62.9%**。

配套两点：
- 画布箭头改用 `dispForces(body)`（原先用裸 `LC.analyzeForces`），与属性栏**同源**，数值一致并复用 M21 的矢量平滑/死区/近静法线稳定。
- **`frameDt()` 必须每帧只算一次**：最初每次调用都更新 `_lastFrameT`，一帧内 `drawForces` 与 `drawFBD` 各调一次 → 第二次 dt≈0 → 缓动几乎不动。现在 `loop()` 里算 `S._frameDt`，`frameDt()` 只读。
- `_debug()` 新增 `pxPerN / fbdPxPerN`，自动化采样用。

### 48.3 C 亮色主题：双层运行时映射（本轮最重要的架构决策）
全仓约 300 处硬编码颜色（CSS 152 + JS 108）。逐处改既易漏、又会和并行改版大面积冲突。改用**在颜色被写入的那一刻做映射**：

1. **画布层**（`src/theme.js`，UMD，Node 可 require）：hook `CanvasRenderingContext2D.prototype` 的 `fillStyle/strokeStyle/shadowColor` setter 与 `CanvasGradient.prototype.addColorStop`。好处是**覆盖所有画布**——主画布、`ai-coach`/`mcp-bridge`/`agent-lab` 各自新建的覆盖层，以及**未来新增的绘制代码**，都不需要改一行绘制逻辑。
   映射规则：亮度取反 `L→100−L`；`l<=25 && s<=60` 的深色面转**暖米纸** `hsl(40, min(s,26)*0.9, 100−l*0.4)`；阴影**不取反**（保持暗但更淡）；`nl>88` 收饱和 ×0.55、`nl<20` 饱和 ≤65。统一 `toHsl()` 支持 hsl/hsla、#hex(3/4/6/8)、rgb/rgba。
   人工表 `PAPER` 覆盖三处不能机械取反的：画布底 `hsl(215,40%,8%)→hsl(40,30%,97%)`、**网格加深**（minor α .12→.18、major .2→.28）、**静态体填充** `hsla(215,25%,20%,.9)→hsla(215,18%,86%,.95)`——否则浅底上网格"发飘"、平台像白纸。
2. **CSS 层**（同文件 `transformCss()`）：剥注释 → brace 扫描解析（保留 `@media/@supports` 嵌套）→ **只重写颜色类声明**（`COLOR_PROP` 白名单或 `--var`，**绝不复制布局声明**）→ 选择器加 `html[data-theme="light"]` 前缀（keyframes 的 `from/to/%` 不加）。
   - 对**运行时注入的 `<style>`**（`agent-lab.js` 的 `#agent-style`、`mcp-bridge.js` 注入样式）生成"亮色孪生表"插在原节点之后，WeakMap 缓存 + MutationObserver 监听 head 的 `childList/characterData`。**原样式保持不动**，所以暗色分支不受影响。
   - 对 `index.html` 的首个 `<style>` 与**内联 style 属性**，由 `scripts/build-light-theme.mjs` 离线生成 `src/theme-light.css`（96 规则）。内联样式必须 `!important` 才压得住（摇杆 `#vel-joy` 就是这么漏黑的）。
   **改完 CSS 记得重跑 `node scripts/build-light-theme.mjs`；`theme-light.css` 是生成物，不要手改。**

接入只有 2 行：`<script src="theme.js?v=1">`（放 matter 之后、report-html 之前，**必须早于首帧**）+ `<link rel="stylesheet" href="theme-light.css?v=1">`（放 `</style>` 之后）。
主题默认 light，`localStorage['physics-lab-theme']`，`?theme=dark|light` URL 参数优先于本地保存（分享/演示可强制）。`LabTheme.toggle()` 可切回暗色；`set()` 后 `dispatchEvent(new Event('resize'))` 借宿主 resize 清 `S.bgGrad` 缓存渐变——**这样不必改渲染代码**。

生成器踩过三个坑（都会造成大面积漏覆盖）：① 规则前有 `/* 注释 */` 时 head 以 `/*` 开头被整条跳过 → 必须先剥注释；② 生成器里残留旧 `scope()` 与 `transformCss` 内部 `scopeSel` 叠加 → `html[data-theme="light"][data-theme="light"]` 双前缀；③ 只处理 hsl 导致 agent-lab 的 hex/rgba 面板全黑 → 统一 `toHsl` 解析。

### 48.4 顺带修掉的"全场卡死"（值得所有人记住）
界面改版移除了 `#m-btn-sweep` 按钮，但 `setupUI` 仍 `$('m-btn-sweep').addEventListener(...)` → **空引用抛错 → init 中断 → 渲染循环根本不启动**。表现是"页面像卡死、`pxPerN` 永远停在初值 2.2"，很容易被误判成物理引擎问题。
已加存在性判断并注释说明。**通用纪律：删按钮前先全仓搜它的 ID**；本轮写了静态扫描（提取 `$('x').addEventListener` 的 id 与 HTML 中 `id="x"` 比对）确认全仓仅此一处，建议保留为门禁。
这也解释了用户"GitHub Pages 上是好的"——Pages 跑的是**已提交**版本，不含工作树里的半成品。

### 48.5 断言与基线
- `tests/force-scale.test.mjs`（**18**，已接入 `npm test`）：稳态收敛 / 单帧尖峰不塌陷 / 逐帧跳变 <12% / **新旧算法对照** / 持续大力收敛 / 手动 bypass / 30Hz vs 120Hz 一致 / 长帧钳制 / 死区不抖 / reset / NaN 安全。
- `src/selftest.html` **+6**：A1 三条（向下拖=圆弧槽、向上拖=凸弧且面板可编辑、序列化往返不丢段）+ B 一条（弹跳 150 帧采样 `maxJumpPct`）+ C 两条（默认 light 且页面/画布亮度 >0.85、注入样式有孪生表）。
- `tests/agent-lab.test.mjs` 的版本断言**改为跨文件一致性**（`APP_VERSION === package.json === MCP serverInfo`，且 CHANGELOG 有当前版本条目），不再硬编码字面量——以前每次 bump 都要改测试。
- 基线：**Node 28 套件（汇总 321 断言）全绿 / 浏览器 selftest 34/34 PASS**。

### 48.6 留给 D 的攻坚（本轮新增，接在 §47.6 之后）
1. 🔴 **亮色主题的窄屏与对比度审计**。本轮只实测了桌面 1280×960。需要 390×844 / 768×1366 / 横屏 844×390 三档跑一遍：重点看**移动端底栏、小地图、比例尺、toast、引导聚光灯卡片**在浅底上的对比度（WCAG AA 4.5:1），以及 `tour-overlay` 的挖孔遮罩在亮色下是否还够"暗得下去"。方法沿用 §17.1 的 iframe 审计 + `verify_ui.py`。
2. 🔴 **暗色分支的回归保护**。现在 `LabTheme.toggle()` 能切回暗色，但**没有任何断言保证暗色仍然完好**。建议在 selftest 加一条：`LabTheme.set('dark')` 后页面/画布亮度 <0.2、孪生表不生效、再切回 light 数值还原。否则以后改主题很容易只保住一边。
3. 🟡 **受力比例的"教学正确性"边界**。p85 平滑让箭头不再抽搐，但**冲击瞬间的箭头长度不再等于该帧真实力**（这是刻意的观感取舍）。若要在报告/答辩里给"力的定量读数"，必须走属性栏数值或 `analyzeForces` 原始值，**不能用屏幕箭头长度反推**。建议在帮助页写一句口径说明，并考虑给 HUD 加"冲击峰值"标记。
4. 🟡 **主题色的语义化收口**。当前是"运行时映射 + 生成器"，好处是零侵入，代价是**颜色语义仍散落在各处**。长期正解是把画布绘制也改成读 CSS 变量/主题令牌（`Theme.token('grid.minor')` 之类），映射层退化为兼容层。可分模块渐进迁移，先迁 `drawGrid/drawBody/drawForces` 三个高频函数。
5. 🟢 **曲面创建的手感**：目前半径靠拖拽距离线性映射，缺"吸附到整数半径 / 显示半径读数"的即时反馈；可在预览旁标 `r=1.2m` 与凹凸图标。

### 48.7 不要重踩（本轮新增）
- 峰值包络 attack/release 两版都不行（见 §48.2）；死区语义必须是 **hold**，不是 snap。
- `frameDt()` 每次调用更新时戳 → 一帧多次调用互相吃 dt。
- `bu.js` 在**隔离世界**：`Element.prototype.setPointerCapture` 的 shim 在隔离世界无效（真实现抛 `NotFoundError` 会中断整个 `pointerdown` 监听）。探针必须注入**页面世界**的 inline `<script>`，结果写隐藏 `<pre>` 再回读。
- `bu.console_messages()` 的 error 缓冲会混入**上一个页面**的旧错误；判断当前页失败要看 URL 里的 `?cb=` 标记。
- 改了 `src/*.js` 必须 bump `index.html` 的 `?v=`（本轮 `lab-core.js?v=3.26.0`）。

## 49. M48 地面铺满/地下禁建 · 曲面三点定位 · 游戏式新手任务（v3.28.0，U 已交付）

### 49.1 地面：从"薄板"到"土层"
旧地面是 `Bodies.rectangle(0,400,1e6,40)` 画出来的 40px 灰带，带子下面露空白网格——用户原话"地面要占满下面的空间，不然怎么叫地面"。
现在 `drawGroundSlab(ctx)` 在**相机变换内**用 `visibleWorld()` 矩形把 `ground.bounds.min.y` 以下到视口底全部填 `COLORS.groundFill` + 顶缘实线 + 稀疏斜短线纹理；`drawBodies` 里 `if (body.label==='ground') return;` 避免薄板双描边。相机任意平移/缩放都铺满；地面不在视口内时直接 return（不画）。
**口径**：小地图仍画横贯线（§M42）；`groundTop()`（取最大 static 的 min.y）只服务关系图线，**夹取一律用 `groundBody()`（label==='ground'）**——场景里若有更低的平台，groundTop 会指错。
**地下禁建三处同口径**：`finishCreate`（box/circle/ramp/platform 用 `clampBodyAboveGround`；曲面整组用 `clampCurveAboveGround`，同步 meta.cy/ocy 与每段 plugin.curve）、`applyDrag`（boxed 夹取之后再加地面夹取，meta 中心改按**夹取后实际位置**同步，含 ocx/ocy）、`drawPreview`（预览即夹取，标"贴地"）。越界 toast 提示。
**踩坑**：`applyDrag` 原来按 dx/dy 同步 meta，加夹取后必须改按实际位置差，否则曲面存档中心漂移。

### 49.2 曲面三点定位：外接圆 + 角度区间
`LC.curveFromThreePoints(p1,p2,p3)`：按 x 排序归位左/中/右（**点击顺序任意**）→ 外接圆公式求 (ocx,ocy,r) → kind 由中点相对两端弦的高低定 → 取**经过中点**的那一侧角度区间 [a0,a1]（span≤300°、≥8°）→ 弧顶/底在区间内取极值（含 π/2 或 −π/2 的周期副本）写回 cx/cy。拒绝条件：共线（|d|<1e-6）、r∉[0.4,8]m、span 越界、两点 x 重合。
`buildCurveSegs` 见 `meta.a0!=null` 走三点分支：标准圆参数角 θ 采样，段朝向统一 `θ+π/2`（valley/hill 差 π 不影响矩形朝向）；rr 仍按 kind 取 r±thick/2 保证内/外表面半径=r。
**兼容契约**：cx/cy 仍是弧顶/底（面板、预设、MCP `curve` 工具口径不变）；三点信息只增 `ocx/ocy/a0/a1`；`serializeScene` 整存 `plugin.curve` 自动往返；`setCurve` 收到 r/spanDeg/kind patch 时**丢弃角度区间回对称弧**（否则改参后弧不随参数走），仅改 friction 等不丢。
交互：曲面工具激活时顶部 `#curve-mode` 芯片切「拖拽/三点」（`localStorage physics-lab-curve-mode`）；三点模式 pointerdown 逐次收点（第三点落定即 `finishCreate`），`drawCurvePts` 画编号点 + 未点第三点前的**镜像 provisional 弧**；Esc/换工具清点。
**回归隔离踩坑（重要）**：三点模式记忆本地 → selftest 复跑时 A1 的"拖拽"会被当成三次单击而建不出弧。selftest 已在 A1 前 `#cm-drag.click()`、M48 段末恢复拖拽。**任何记忆交互模式的改动都要检查回归页是否被上一轮状态污染。**

### 49.3 游戏式新手任务 quest.js
与 D6 聚光灯 tour 分工：D6 教"按钮在哪"，quest 给"闯关目标"。6 关判定混合用事件总线（`preset:load/template:load/select/scene:export`）+ 250ms 轮询（物体计数/running/选中/AI 面板消息数）+ `#btn-save` 捕获点击。进度/毕业/退出三个 localStorage key；毕业彩带自绘 canvas（颜色走 theme hook，亮色下自动变深色彩纸）。
**退出路径有三条**且都记忆：任务卡×、设置「关闭所有引导」（轮询 `sw-guides-off` aria-checked）、毕业自动收。帮助页与首跑弹窗各有重玩/入口按钮。
**踩坑**：`render()` 会在 `reset()` 里被调，而用户曾退出时 HUD 尚未 build → 必须 `if (!hud) return;`，否则回归页直接 harness 异常。
窄屏：HUD top 116 / 卡片 top 152（≤1366），芯片 top 150 且 ≤600 隐藏提示文字——否则与顶栏/任务 HUD 叠（390 实测矩形相交验证）。

### 49.4 顺带修掉的 Esc 崩溃
D 的学习面板重构把 `setLearn` 留成 setupUI 闭包私有，而 document 级 Esc 处理器在闭包外直接调它 → **每次按 Esc 抛 ReferenceError 并中断后续清理**（选中/手柄/弹层清不干净）。加 `window._setLearnBridge` 桥接。**通用纪律：闭包内函数被外部事件 handler 引用时，必须显式桥接或提升作用域；这类错误只在按键时爆，静态扫 ID 扫不出来。**

### 49.5 回归基建补强
- selftest iframe `src='index.html?st='+Date.now()`：python http.server 无 cache-control，浏览器启发式缓存会喂旧 index（本轮曾因此出现"新 core + 旧 index"的混合假象）。
- M48 地面/夹取断言改在 **demo 预设**跑：freefall 预设地面在视口外，地面线上下采样会落到画布外（getImageData 越界返回透明 0），断言假通过/假失败都源于此。**凡采样画布像素的断言，先确认目标在视口内。**
- 基线：**Node 30 套件（汇总 338 断言）/ selftest 39/39**。

### 49.6 留给 D 的攻坚（接 §48.6）
1. 🔴 **三点弧的物理接触精度**。三点弧允许非对称与 >180° 跨度，段弦重叠 12% 在陡段仍可能漏球/ notch 耗散（沿用 §24/§43 的曲面子步问题）。建议给 span>180° 或 r<0.6m 的弧自动 segDeg=3，并补"球贴弧滚一圈能量衰减"定量断言。
2. 🔴 **地下禁建与绳/约束的交互**。夹取只管刚体位置；绳端点/弹簧锚点仍可能被拖到地下（约束点不夹）。需要把 `projectDrag` 与绳放样也纳入 groundOver 口径，否则"绳拴在地下"的怪场景仍可复现。
3. 🟡 **新手任务的判定鲁棒性**。当前 AI 关靠 `.ai-ans/.ai-step/.ai-msg` 选择器计数，M45 改消息 DOM 时会静默失效；建议改听 ai-coach 的事件（若无则加 `coach:reply` 事件）而非 DOM 计数。物体关用计数差，用户"删一个再放一个"会误判完成——可改听创建事件。
4. 🟡 **地面土层的视觉层级**。斜纹在 zoom<0.5 时摩尔纹风险；建议按 zoom 自适应 step（step=46/zoom 取整到 2 的幂）或 zoom 阈值以下只填色不画纹。
5. 🟢 **三点模式的移动端手感**：390 下三次单击易误触平移（双指才平移，单指单击 OK），但缺"撤销上一个点"的手势；建议长按画布=撤点、或芯片加「撤点」小按钮。

### 49.7 不要重踩（本轮新增）
- localStorage 记忆交互模式会污染回归页（见 §49.2）；selftest iframe 必须破缓存（见 §49.5）。
- `getImageData` 越界返回透明零，不报错——像素断言要先夹取坐标并检查 alpha。
- quest `render()` 空 HUD _guard_；Esc 闭包桥接。
- 曲面 meta 同步必须按夹取后实际位置，不能按目标 dx/dy。

## 50. M49 用户反馈七项（v3.30.0，U 已交付；合并 D 的 v3.29.0 之后）

### 50.1 跟随+拖拽正反馈飞车
渲染循环的跟随块每帧把相机 lerps 向选中物块；拖拽又把「屏幕→世界」换算的新位置赋给物块。相机一动，同一鼠标位置的世界坐标就变 → 物块再动 → 正反馈，镜头越飞越快。
**修**：跟随条件加 `&& !S.drag && !S.create`（创建拖拽同病）。松手后跟随恢复、平滑跟到新位置，是预期行为。
**验证口径**：selftest M49 用自带 capture shim 的合成拖拽**跨帧**（每步 await frames(2)）断言相机漂移 <6px；实测 0。注意：单任务内完成的快拖（bu.drag 一把梭）渲染帧插不进去，复现不了飞车，也验证不了修复——**必须跨帧**。

### 50.2 首屏地下球 + 离开视野轰炸
来源＝M48 之前的自动存档残留地下物体（首屏 restore 不走夹取）。**修**：`clampSceneAboveGround()`（按 curveId 整组夹曲面、其余单体夹）挂到首屏 restore、`restoreSnapshot`（撤销/重做/导入）、`loadPreset` 三处。
`checkOutOfView` 加两条：地下物体不算离开视野；`S._ovHinted[id]` 同一物体只提示一次，回到视野删除标记后再出才再提示（30s 全局冷却保留）。

### 50.3 平地斜向上假支持力（真 bug，不是用户看错）
近静稳定（speed<0.03 && aMag<0.1）旧实现把 N/f 方向重建为**两物心连线**。地面是 1e6×40 大板、中心在 x=0：x≠0 的物块"法线"斜指地面中心 → 平地斜向上箭头。斜面同理（两心连线≠斜面法线）。
**修**：圆接触保留两心连线；多边形接触取**离本物心最近边的外法线**（点-线段最近点 + 边垂线两候选取朝向本物者），f 用该法线的切向。残差归入末个 N 设 **1N 上限**——超过说明是真合力，不再偷偷抹平（旧代码无条件抹平会把真实非平衡显示成平衡）。
**口径写进帮助**：画布实线＝真实力七类；FBD **虚线＝合力**（加「合力(虚线)」标注，亮色下 theme.js L 取反自动变黑可见）；v/a 是运动学矢量、默认关。审计结论：画布从不画合力箭头，不存在"分力+合力混排"。

### 50.4 FBD 置顶 / 默认自由探索 / 小地图地面为底
- FBD：`#prop-fbd-block` 固定 150px 高插到 `#prop-panel-body` 最前；`#prop-force-block` 只留数值列表（底部、max-height 230 滚动）——图不随力个数变高，止抖口径不破坏。
- 默认态：agent-lab 初始化 greeting 走 `addMsg(teacher,…,{open:false})`（addMsg 默认 openPanel → body.agent-open 隐藏左编辑面板，这就是"首屏进 AI 导师、工具没了"的来源）。两处 greeting 调用都改。quest 第 5 关同时认 `#ai-panel .ai-*` 与 `#agent-panel .al-msg` 增量（「AI 老师」按钮现开 agent-lab，旧判定只盯 ai-coach 面板会永远完不成）。
- 小地图：无限模式 bbox 的 maxY 夹到 groundTop、地下体不入 bbox 不绘制、视口虚线框高度夹到地面线、地面线以下填土层色；地面横线改画 `bounds.min.y`（旧画 position.y=板中心，差 20px）。受限模式口径不变。

### 50.5 首帧闪暗色（FOUC）
theme-light.css 的选择器带 `html[data-theme="light"]` 前缀（scopeSel），而旧 theme.js 到 **DOMContentLoaded** 才 init() 落 data-theme → 首帧必暗、随后变白。**修**：theme.js 解析期即 `mode=pickMode(); install(); applyDom();`（pickMode 抽函数复用 URL>localStorage>默认优先级），DOMContentLoaded 只做 twinAll/watchStyles。meta theme-color 随模式更新。
**纪律**：任何"带主题前缀的覆盖层"都必须在首帧前落前缀属性，别等 DOMContentLoaded。

### 50.6 死代码清扫与回归自污染
- `m2-sweep` 代理指向底栏改版已删的 `m-btn-sweep` → 点击 `null.click()` 抛错；改直连 `openSweep()`，代理映射缺任一端跳过（不再中断 setupUI）。扫法：`$('id')/getElementById` 引用集合 ∖ HTML id 集合（动态创建的 id 如 mcp-badge 属误报，需人工过一遍）。
- **selftest 污染主站**：M48「任务卡可开可退出」断言点 quest-exit → `stop(true)` 写 `quest-off='1'` 进**同 origin** localStorage → 之后主站首屏新手任务直接不启动（本轮排查 quest"失效"的真凶）。修：回归段前后保存/还原 quest-progress/off/done + guides-off 四键。**与 M48 curveMode 泄漏同类：凡回归会写的 localStorage 键，必须存还原。**

### 50.7 留给 D 的攻坚（接 §49.6）
1. ✅ 已定位并修复（v3.31.1，见 §52.1：帧≠步的回归 helper 问题 + 输入框空格切换播放的真 bug）。原文：🔴 **selftest 里 play 后物理不步进的疑点**。M49 6o 原写法 play+frames(100) 后物块 vy=0 且无接触力（像没步进），改"摆位+PL.step()×3"才稳定。主站手动 play 正常。怀疑 iframe 内 rAF/accumulator 与 frames() helper 的交互（或 D 的讲解暂停所有权 02bd875 在 iframe 误触发）。请定位：是回归 helper 问题还是真暂停所有权 bug；后者会影响"AI 讲解结束后学生按播放没反应"。
2. 🟡 **近静法线的动态切换迟滞**。几何法线只在近静分支生效；速度阈值 0.03 m/s 附近来回穿越时 N 方向会在"接触法线/几何法线"间跳（两者多数场景一致，斜面微滑时不一致）。建议加 0.05 m/s 迟滞带或方向 blend。
3. 🟡 **quest 判定仍靠 DOM 计数**（§49.6-3 未决）：agent-lab 改消息 DOM 时第 5 关会静默失效；建议 agent-lab 发 `coach:msg` 事件、quest 听事件。
4. 🟢 **小地图土层色与主画布 groundFill 同步**：目前两处各写一份 hsl，改主题时易漏；建议都读 COLORS.groundFill。
5. 🟢 **iPad/横屏亮色对比度审计**（§48.6 遗留）与窄屏 quest/芯片叠放复测（本轮只复测 390 与 1280）。

### 50.8 不要重踩（本轮新增）
- 快拖（单任务内 down→up）验证不了跟随类 bug，必须跨帧采样。
- 合成 PointerEvent 在主站裸 dispatch 会因 `setPointerCapture(fakeId)` 抛 NotFoundError 中断 handler；selftest 有 prototype shim 可用，主站探针要么真鼠标要么临时 shim（测完还原）。
- 面板受力刷新有节流，select 后读 `#prop-forces` 至少等 ~20 帧。
- 暂停态摆位后必须 `PL.step()` 建立接触对，否则 analyzeForces 无 N。
- 回归写 localStorage 必须存还原（quest 四键前车之鉴）。

## 51. M50 留存项收口（v3.31.0）

> 范围：只做 §48.6 / §49.6 / §50.7 里**可验证、低风险**的项；🔴 物理攻坚（同环求解、三点弧接触精度、绳端地下夹取、讲解正确性评测）均未动，清单不变。

### 51.1 已完成（勿重复）
| 来源 | 改动 | 位置 |
|---|---|---|
| §49.6-3 / §50.7-3 | 总线新增 `coach:msg {source, role, passive}`；ai-coach 面板 `aiAppend('user')` 与 `aiRenderAnswer` 发、agent-lab `addMsg` 发（`open:false` 记 passive）；quest AI 关改听事件，删掉 DOM 计数 | `lab-core.js` EVENTS、`index.html`、`agent-lab.js`、`quest.js` |
| 顺带 bug | quest 事件回调不经 tick 显隐判断 → 退出/关闭引导后加载场景仍弹"任务完成"；`mark()` 统一守卫 `!st.on \|\| st.off \|\| guidesOff()` | `quest.js` |
| §50.7-2 | 近静判定迟滞：进 v<0.03 & a<0.1，出 v≥0.05 或 a≥0.15，状态存 `plugin._nearStatic`（序列化是字段白名单，不会入档） | `dispForces()` |
| §49.6-4 | 土层斜纹间距 `46·2^ceil(log2(1/zoom))`（zoom<1 时），屏幕密度恒定；同时消除缩小时线段数平方增长 | `drawGroundSlab()` |
| §50.7-4 | 小地图土层读 `COLORS.groundFill` | `drawMinimap` 地面分支 |
| §48.4 | ID 引用门禁：`$('id')/getElementById('id')` 必须对应静态 `id=` 或运行时 `.id=`/模板 `id="…"`；删 `m-btn-sweep` 残留 | `tests/m50.test.mjs` |
| §48.6-2 | selftest 暗色往返：`LabTheme.set('dark',{noStore:true})` 页面/画布亮度 <0.2，切回亮色数值还原 | `selftest.html` 6g2 |

### 51.2 断言与基线
- Node：**32 套件全绿**（新增 `m50` 12 断言）。
- selftest：**47 条**（新增「M50 暗色分支完好且可切回亮色」「M50 新手任务 AI 关按事件判定」）。本机 3 次跑：47/47 一次；另两次 M44「live 拖拽不冻结其他松弛链节」与 M42「拖拽释放唤醒休眠体」偶发失败——**改动前基线同样复现**（M44 speeds 全 0、M42 `wasSleeping:false` 前置条件不成立），即 §50.7-1 的 iframe 步进疑点，非本轮回归。

### 51.3 留给 D 的攻坚（接 §50.7，优先级不变）
1. ✅ §50.7-1 已在 v3.31.1 定位并修复，见 §52。原文：🔴 iframe 内 play 后不步进：现有两条 selftest 已成**可复现样本**（M44/M42 时好时坏），定位时直接拿它们做判据。
2. 🔴 §49.6-1 三点弧接触精度、§49.6-2 绳端/弹簧锚点地下夹取、§47.6-1 讲解正确性离线评测——未动。
3. 🟡 §47.6-3 多轮上下文裁剪、§47.6-4 讲解暂停所有权状态机——未动。
4. 🟢 §48.6-1 / §50.7-5 窄屏与 iPad 亮色对比度审计——未动。

### 51.4 不要重踩（本轮新增）
- 新增"会推进进度"的事件订阅时，判定函数内部要自己守卫显隐/退出状态——事件不走轮询的早退分支。
- 新增 DOM 引用前先确认元素存在或运行时创建；门禁的运行时 id 识别靠 `.id = '…'` 与模板 `id="…"` 字面量，**拼接出来的 id 会被误报**，此时改成字面量而不是放宽门禁。

## 52. M51 §50.7-1 收口：帧≠步 + 输入框空格切换播放（v3.31.1）

### 52.1 定位结论：回归 helper 问题 + 一个真 bug；主循环与暂停所有权无问题
- **帧 ≠ 步**：`loop()` 是 60Hz 定步长累加器，rAF 跟屏幕刷新率走。本机 rAF 间隔中位 9.7ms（~103Hz），`await frames(win, 100)` 实测只走 58–59 步；60Hz 屏上才是 100 步。"像没步进"都出在这里：
  - M42：demo 滑块第 60 步才入睡（Node 纯引擎实测同值），58 步时 `wasSleeping:false`。
  - M44：建绳后球上移 100px，恰与第 9 节初始位置重合（250−9×16.67=100）。~6 步时节还压在球心，`bodyAt` 按 z 序先命中节 → 选中整绳 → **整绳刚性拖拽**（探针：14 节全静态、球不静态），速度全 0 被误读成"链节被冻结"；60Hz 下 10 步节已落开，所以时好时坏。
  - S16-3「受力增减不推动摇杆」：球第 61 步落地，高刷屏下 100 帧没落地，断言**空过**（一直是绿的，但没测到"落地前后"）。
- **真 bug：输入框空格切换播放**。keydown 在 `inInput` 处返回，keyup 却无条件 `togglePlay` → 在 AI 老师聊天框/设置里每打一个空格（拼音输入法空格选词同理）仿真就停/走一次。真键盘实测："a b" 打进 `#agent-input` 后 running 由 true 变 false。这是"AI 讲解后学生按播放没反应"的一个现实来源。M42 用合成 keyup 空格"清残留"也因此悄悄暂停了仿真（释放后 vy 恒为 −30，10 帧不变）。

### 52.2 改动
| 改动 | 位置 |
|---|---|
| 空格 keyup 只认 keydown 记下的按键：`const held = S.spaceHeld; … if (held && !S.spacePanned) togglePlay()` | `setupKeyboard()` |
| 回归页新增 `steps(win, PL, n, until)`：按 `step` 事件计数等待，`until` 满足提前返回，连续 30 帧无步进即退出（暂停态不挂死） | `selftest.html` 顶部 |
| S16-3 `steps(100)` + 断言加 `landed`（`analyzeForces` 有 normal） | `selftest.html` 4) |
| M44 live `steps(10)`；拖拽前在球内找 `_slackHit` 解析为球本身的点（detail 带 `pick`），拖拽中 `steps(3)` | `selftest.html` 6a |
| M42 `steps(300, 入睡即停)`（detail 带 `sleepSteps`）；keyup 后显式 `PL.play()`；释放后 `steps(10)` 并要求 `|dy|>1`（醒了必须真的动，原 bug 是"悬停半空"） | `selftest.html` 6c3 |
| 新断言「M51 输入框打空格不切换播放、画布空格仍切换」 | `selftest.html` |
| M50 暗色往返去抖：画布取 9 点中位数、切回亮色按 >0.85 判定 | `selftest.html` 6g2 |
| 静态门禁：keyup 须 held；selftest 有 `steps()` 且不得出现 `PL.play(); await frames(` | `tests/m51.test.mjs` |

### 52.3 断言与基线
- Node：**33 套件全绿**（新增 `m51` 4 断言）。
- selftest：**48/48**。修复后连续 9 次复跑 M42/M44 全过，`sleepSteps` 恒为 60、M44 `pick` 命中球本体。

### 52.4 留给 D（新增一项，其余接 §51.3 不变）
- 🟡 **绳端物体与链节的拾取优先级**（本轮发现，未改，需定口径）：live 态在绳的端点物体内点击，若恰有链节压在该点，`bodyAt` 按 z 序选中链节 → 整绳刚性拖拽而不是拖物体。可考虑"命中链节且该点在同绳端点物体内时，优先端点物体"。

### 52.5 不要重踩（本轮新增）
- **回归页里"等仿真推进"一律用 `steps()`；`frames()` 只用于等渲染/UI**（相机跟随收敛、面板刷新、逐帧采样）。
- 合成拖拽前用 `PL._slackHit(x, y)` 确认点位解析到目标物体；绳/曲面/重叠物体处的"物体中心"不一定命中物体本身。
- 键盘处理成对设计：keyup 的副作用只能作用于本处理器 keydown 记录过的按键。
- 画布像素断言别用单点：网格线会随相机移动，取多点中位数。

## 53. M52 高速防穿透与绳索修复（v3.31.2）

- 60 Hz 步进顺序：`applyCustomForces` → `const prev = captureMotion(Matter, engine)` → `Engine.update` → `enforceRopes` → `solvePulleys` → 可选 `boxedBounds` → `preventTunneling(Matter, engine, prev)` → `trackAccel` → `checkRopeBreak`。页面、MCP 和扫描共用核心；不要只在摇杆上限速。
- 防穿透使用步末姿态的凸体相对平移扫掠，尊重碰撞过滤，单体单步仅补最早漏碰；不做高速旋转扫掠、多次碰撞剩余时间积分或约束接触同环。地面高度取 `ground.bounds.min.y`，物体最低点用实际顶点，不能拿带速度扩展的 bounds 当穿深。
- 虚拟绳仍不碰普通障碍，但物理链节和暂停垂绳均受地面限制。剪断后首端可能就是链节，绘制和拾取按关节数插值。同绳端物体与链节重叠时优先端物体。张紧双动端虚拟轻绳按相对分离速度、逆质量投影，张力仍是估算，不是重绳或绕绳定量解。
- 自测页加载脚本前隔离每个 iframe 的 localStorage/sessionStorage；请通过 HTTP 打开。新增小地图、失焦、摇杆持续顶墙、高速穿地、重叠拾取、整绳删除用例。手动保存成功发 `scene:save`，自动保存不发。
- 导师 API 只提交完整轮次，保留最近两轮和更早四轮摘录。后台显式暂停取消回前台自动恢复；完整讲解暂停所有权、三点弧接触精度和讲解评测仍需单独验证。

## 54. v3.32.0 物理契约与绳索动力学修复（2026-12-27，一人维护 / MCP 优先基线）

### 54.1 已交付（勿重复修）
| 项 | 根因与修法 | 位置与门禁 |
|---|---|---|
| **理想绳单摆只落一半不回来（大 bug）** | 旧 `enforceRopes` 把零刚度链节逐节强搬到折线上，并用相邻链节方向清端点“绝对速度”，把切向摆动速度当拉伸抹掉。改为两端为外部刚体时直接对两端锚点解单边距离约束 `d≤L0`：PBD 位置投影 + `stepSimulation` 传入步前位置表回算速度；内部链节沿线排布仅作显示/拾取。直接调低层 `enforceRopes`（无 `preStepPositions`）走相对径向速度投影兼容手动平移 | `physics-engine.js` `enforceRopes/projectUnilateralAnchor`；测试 `contracts-3-32` 与 selftest「V32 理想绳单摆回摆且不伸长」。实测与原生 `rod` 10s 每秒位置一致（minX≈-145px） |
| **实体绳持续被撑长（大 bug）** | 默认 `stiffness:1` 时 solid 也走 `plugin.ideal` 强搬；链节与自身两端锚体（出生在箱体内部）碰撞，排斥后被拉回再穿透形成棘轮能量泵（200px 绳 10s 涨到 729px）。改 `ideal = mode==='virtual' && stiffness>=0.9`；solid 用原生链式约束；链节专用 `ROPE_SOLID_CATEGORY=0x40000000`（mask 全开，同绳靠负 group 不互撞），端锚体由 `refreshRopeEndpointMasks` 屏蔽该类别并按 `_ropeMaskSaved` 恢复 | `makeRope / setRopeTuning / rebuildRope / splitRopeAt / deserializeScene`；测试验证 10s 稳定在 ~197–200px、无端点碰撞对、切回 virtual 后 mask 恢复 |
| 世界锚弹簧 `bodyA/bodyB=null` | 旧 `anchorWorld(null)` 崩溃、`applyCustomForces` 读 `.isStatic` 崩、`analyzeForces` 跳过、`drawConstraints` 不画、`deserializeScene` 丢约束。全部支持 null 端（世界坐标锚点），且区分“显式 null 世界锚”与“非 null 下标引用了被过滤非法体（直接丢弃该约束）” | `physics-engine.js`、`index.html`；测试含正反两向世界弹簧受力方向、往返存读、外部 NaN JSON 索引与滑轮 |
| 静态摩擦强写 1 | `createRampBody` 与 `lab-core ground()` 补 `staticMu`/显式回写；`ramp-pulley`、`ramp-pulley-eq` 原几何有隐患（悬挂块嵌入斜面左侧立面 8.4px、滑轮距滑块仅 160px 致约 40 步相撞），将滑轮沿斜面外移至 240px、悬挂块移到 y=120，扩大测量窗口余量 | `physics-engine.js`、`lab-core.js`；m11 加速度实测 4.90、张力 9.81；m13 平衡保持 |
| MCP frictionless / airDrag | headless 旧局部实现不删 `_fric` 且加载预设不清新体摩擦；改为复用 `PE.setFrictionless` 并在 `stepSimulation` 传 `frictionless`。`frictionless` 与 `airDrag` 在 headless 与 `mcp-bridge` 均跨预设/模板保持（`load_scene` 按 `scene.extra` 恢复）。`airDrag.perMass` 默认 true 与页面一致，`query_forces` 与 `mcp-bridge` 按同一 `perMass` 计算 `dragK`。存档中 `friction` 写当前值（0），原摩擦另存 `frictionBase`，避免关闭光滑后恢复 0 | `mcp/server.mjs`、`mcp-bridge.js`、`index.html`；测试用子进程 MCP stdio 端到端验证 |
| AI `simulate` fy 与 `matchForces` | `simulate` schema fy 向上为正但直传世界坐标 → 传 facade `applyForce` 时取 `-fy`（facade 仍为世界坐标 y 向下），并加步数 ≤3600。`matchForces` 删 `dirHit` 死分支，两轮匹配消耗 student/truth 索引，输出 `wrong{kind,angleDeg,truth}`，UI 面板与本地 AI 纠错显示“大小应为多少 N / 方向偏多少度” | `agent-lab.js`、`lab-core.js`、`index.html`；VM 测真实 `executeApiTool` + Node/selftest |
| 单例与管线 | UMD 用 `Symbol.for('physics-lab-engine@1.0.1')` 去重工厂实例（同页 script 后动态 import `.mjs` 不再复制 `_pulleys`）；`lab-core` `scanStep` 改调 `PE.stepSimulation`；`MCP step/run/advance` 单次限 3600 步 / 60000 ms | 测试含动态 import 带 query 去重、包裹 `PE.stepSimulation` 验证 `simulateScan` 调用 |

### 54.2 测试基建与当前实测
- `npm test` = `scripts/run-node-tests.mjs` 自动发现所有 `tests/*.test.mjs`（39 套件），不再手抄 `&&` 长串；`npm run test:browser` = 零 npm 依赖 Node CDP 脚本（找本机 Chrome/Edge/Chromium 或 `CHROME_BIN`），`npm run test:all` 串起两者。
- CI `deploy.yml` 新增 `pull_request` 触发和 `npm run test:browser`，`deploy` job 加 `if: github.event_name != 'pull_request'` 防止 PR 触发 Pages 部署。
- 版本/缓存门禁已加进 `tests/agent-lab.test.mjs`：`package.json === APP_VERSION === serverInfo === lab-core ?v= === worker ?v=`，引擎脚本 `?v=` 对齐 `src/physics-engine/package.json`。

### 54.3 面向“定量物理 + MCP 主推 + 一人维护”的下一步硬边界（尚未完成）
1. **MCP 执行层必须先成为唯一事实源**：网页内 AI 工具（`agent-lab` 的 `TOOL_DEFS/executeApiTool`、旧 `index.html` 的 `@@` 指令）与 MCP 40 工具仍有重复实现；下一步把 40 工具里的核心场景/施力/查询/绳滑轮操作抽成无 UI 依赖的共享 command handler，网页 AI 与 MCP 桥都只是传输适配器。否则每次修物理/坐标 bug 都要改三处。
2. **持久引用 `uid` 未加**：`body.id` 读档后仍会变（本轮已修正文档不再谎称稳定）。MCP 跨多轮引用物体时，建议 schema v2 增加可选 `uid`（字符串），`bodies` 索引继续用于约束连接，MCP 返回同时给 `uid`，避免读档/重建后误引用。
3. **定量求解器目标“后者”还没完成**：用户已明确连摩擦连接体、大跨度三点弧、重绳都要求定量。当前 Matter 0.20 `Engine.update` 内 `Constraint`（位置 Gauss-Seidel）与碰撞 Resolver 分离，外加步后绳投影，做不到一般摩擦-绳约束同环收敛。建议路线（按投入产出排序）：
   - **先做无滑轮纯摩擦刚体基准自动化**（斜面 μ 扫描、板块叠放相对滑动临界），明确当前 Matter 接触 μ 能做到什么；
   - 对**绳/滑轮系统**优先引入广义坐标/脉冲级约束（或与接触同迭代的速度级求解器，如评估 Planck.js/Rapier 或自研 impulse solver 并与现有 schema 适配），不要在 `Engine.update` 后无限叠 `setPosition` 补丁；动滑轮、capstan 和重绳连续性要用解析基准（`a₂=2a₁`、Euler-Eytelwein 张力比 `e^{μθ}`、悬链线）验收；
   - **曲面/三点弧能量精度**：120Hz/子步只是缓解，分段矩形弦近似曲率在长弧仍会耗散；目标定量应上解析圆弧碰撞法线或加密曲面子步 + 能量误差门禁。
4. **MCP 协议与转发安全仍未加固**：`tools/call` 未按 `inputSchema` 全量校验；桥 token 仍写入静态 HTML 且无 Host 白名单；`callTool` 转发失败后对所有写工具也会回退 headless 重跑（非幂等风险）。一人维护下优先补轻量校验与“仅在未投递时回退”判断，不要先扩工具数量。
