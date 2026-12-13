# Physics-Lab 开发指导

> 读者：D（持 GPT Plus，负责 AI/MCP 与高难点）。主力代码 U 负责界面/物理/渲染。
> 配套：`docs/HACKATHON_PLAN.md`（7 天排期）、`src/lab-core.js`（共享纯逻辑核心）、`tests/`（28 断言）。
> 难度标记：🔴 高（需攻坚/有坑） 🟡 中 🟢 低（常规）。

## 0. 共享底层契约（先读，所有模块都依赖）

`src/lab-core.js` 是 UMD 纯逻辑核心，**浏览器与 Node 共用同一份**，物理一致性靠它保证。Node 用前先 `LabCore.bindMatter(Matter)`。

导出 API：
- 常数：`G0=9.81`、`PX_PER_M≈101.94`（1m 的像素）、`VEL_TO_MS≈0.5886`、`IMPULSE_TO_N≈35.316`、`FORCE_TO_MATTER=1/9810`、`SPRING_K_TO_MATTER=1e-6`、`SCHEMA_VERSION=2`。
- `serializeScene(engine, extra)` → `{version:2, bodies, constraints, extra}`；`deserializeScene(Matter, engine, data)`。
- `analyzeForces(engine, body, {g, accel, dragOn, dragK, dragModel})` → 力数组 `[{type,label,fx,fy,px,py,mag}]`（真实牛顿）。type: gravity/normal/friction/tension/spring/airResistance/applied。
- `applyCustomForces(Matter, engine, {dragOn, dragPerMass, dragK, dragModel})`：每步施加恒力(plugin.fx/fy)、胡克弹簧、空气阻力。**必须在 Engine.update 前调用**。
- `kinematics(body)` → `{vx,vy,speed,ax,ay,aMag,ke,px,py}`（SI）。`trackAccel(Matter,engine,dt)` 每步更新加速度。
- `createRampBody(Matter,cx,cy,w,h,descendRight)`、`makeRope(...)`、`cloneBody(...)`、`anchorWorld(...)`、`contactForces(...)`、`UndoStack`、`PRESETS`（id: demo/freefall/ramp/projectile/pendulum/spring/collision/newton2）。
- 工具：`clamp`、`num`、`polygonCentroid`。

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

## 5. 🔴 静力学手动受力图（已进 MVP）—— U 主导渲染/交互，D 攻分解/求解

需求：物体静止也能画标准受力图（教学受力图模式），与引擎自动受力（仿真受力模式）**双模式切换**，避免混淆。
- 手动矢量编辑器：在选中物体上添加/拖拽/命名力箭头（F₁、T、N、G…），存 `body.plugin.manualForces=[{label,fx,fy}]`，纳入序列化。
- 🟡 正交分解：一键沿斜面或水平/竖直分解，标分量值（D 做分解数学：给定方向单位向量，投影 `F·u`）。
- 🟡 平衡校验：ΣF≈0 判定并提示"平衡/不平衡"，可显示缺口力。
- 🔴 双模式一致性：手动模式不驱动仿真（纯标注），仿真模式用 analyzeForces；UI 明确标签切换。
- 验收：静止共点力平衡题能画出 N/G/F 且 ΣF=0 提示平衡；正交分解分量值正确（斜面 N=mg·cosθ、下滑分量 mg·sinθ）。

## 6. 🔴 滑轮/连接体参数化模板 —— D 攻坚

Matter **无原生滑轮**。近似方案：定滑轮用静态圆 + 绳约束绕过（多段 rope 约束或单约束改向），连接体用绳/杆约束串联。难点是绳不可伸长+改向+质量传递的稳定性。建议先做"水平/竖直连接体（绳直连）"🟡，滑轮改向 🔴 作为 stretch。验收：两物块连接体 a 相同、绳张力合理；滑轮版至少定性正确。

## 7. 🟡 参数化题目模板（斜面/抛体/单摆）—— U/D

复用 `PRESETS` 扩展为"填参数生成"：斜面(θ/μ)、抛体(v₀/角)、单摆(L/m)。θ→顶点用 `createRampBody`；v₀→`setVelocity(v/VEL_TO_MS)`。已知量标注（m/θ/μ/v₀）渲染在物体/边上。

## 8. 🟢 已由 U 完成（D 不必重复）

空气阻力可控（开关默认关+系数+线性/二次模型；**每步清零引擎内置 `frictionAir`，阻力唯一由开关控制**——否则自由落体 a 会随速度衰减，已修复并加回归）、镜头跟随+面板常驻、能量条(Eₖ/Eₚ/总能量)、平衡状态提示、光滑无摩擦开关、29 项测试、CI 门禁。

## 9. 🟡 平台扩展接口骨架（本期轻量）

预留 `PhysicsLab.register({bodies,forces,presets,panels})` + 事件总线 + 场景 schema 版本化（已 v2）。补 API 文档与一个示例插件。不展开完整实现。

## 10. 联调 / 验收 / 时间盒

- 测试：`npm ci && npm test`（28 断言，含阻力默认关/线性/二次）。新增物理逻辑必须补断言。
- MCP 联调：`npx @modelcontextprotocol/inspector node mcp/server.mjs`。
- Demo 闭环：老师搬斜面题→受力图+正交分解→学生自学 AI 苏格拉底提问→镜头跟随抛体→能量条看转化。
- 时间盒（对应排期）：D1 脚手架+连通性探测；D2 MCP 核心 tools+直连封装；D3 prompt+任务单+配置示例；D4 自学面板+端到端；D5 兜底+隐私+文档；D6 平台骨架+MCP 演示脚本；D7 彩排冻结。
- 求助：物理/单位/受力一律走 lab-core，别另写；遇到 Matter 行为异常先查第 1 节坑列表。
