# Physics Lab · 物理实验室

面向**高中力学**的交互式二维物理实验室，基于 Matter.js，浏览器直接运行，**零依赖、无构建步骤、完全离线**。

🌐 **在线体验**：https://yshandrew.github.io/Physics-Lab/

> **改代码前先读**：本页「架构与开发约定」+ [DEV_GUIDE.md](DEV_GUIDE.md)（共享 lab-core 契约、Matter 坑、攻坚清单）+ [docs/API.md](docs/API.md)（facade / schema / MCP 桥协议）+ [mcp/README.md](mcp/README.md)（MCP）。

## 快速开始

```bash
# 直接打开 src/index.html 即可使用（无需构建）
npm run dev                 # 或 npx serve src → http://localhost:3000
npm ci && npm test          # 自动发现全部 tests/*.test.mjs（当前 39 套件）
npm run test:browser        # 自动找本机 Chrome/Edge（或设 CHROME_BIN）跑浏览器 selftest（58 条）
npm run test:all            # Node + 浏览器全量门禁；也可手动用 http 打开 src/selftest.html

> 当前基线 **v3.32.0**：Node 39 套件全绿 + 浏览器 selftest 58/58，CI 在 PR 与推送时同时执行两层门禁（仅 main/master 推送部署 Pages）。本版重点修复：理想绳单摆“只落一半不回来”（两端锚点单边约束，轨迹与原生杆一致）、实体绳链节撞自身端锚体导致的持续拉伸发散（原生链式约束+碰撞类别隔离）、世界锚弹簧（`bodyA/bodyB=null`）崩溃与读档丢失、非法坐标过滤后约束/滑轮下标错位、斜面/地面静态摩擦被强写为 1、MCP `frictionless` 与空气阻力 `perMass` 施力/读数一致、AI `simulate` 的 `fy` 方向写反、`matchForces` 大小错误报缺力。同时 UMD/ESM 共享引擎单例、扫描 Worker 复用 `stepSimulation`，新增步数/时长预算门禁。
```

## 核心特性

- **自由搭建**：方块 / 圆球 / 斜面 / 平台 / 弹簧 / 杆 / 绳索 / 圆弧槽·凸弧；拖拽、缩放、变换手柄（缩放/旋转/移动）、多选、组拖拽、复制删除；画布默认无限地面，可切受限视野；抛掷释放、轨迹、镜头跟随/回正。
- **真实受力分析**：重力、支持力、摩擦力（接触冲量换算牛顿值）、弹簧 F=k·Δx、绳/杆张力动力学反推、恒力；受力箭头 + 比例尺 + 自由体图 FBD + 正交分解 + ΣF 平衡校验；教学手动受力图与仿真受力双模式 + 一键批改；静止物体读数去抖。
- **绳与滑轮**：默认理想轻质不可伸长绳（题目口径）；张力色带/读数、绳材质（棉/橡皮/钢丝）、断裂阈值、剪断成两段、松弛垂坠渲染；理想定滑轮约束（两侧张力相等）；14 个教学预设含阿特伍德、斜面滑轮连接体、测 g、平衡条件等。
- **运动学与图线**：实时数据面板（m/v/a/Eₖ/p/F合/h）、x–y 图（17 个量任选）、16 条关系函数扫描 + 9 类 Web Worker 仿真扫描（实测散点叠解析曲线、误差、CSV 导出）；实验报告导出 `.md/.html`（语义表格 + 截图 + 扫描对照）。
- **参数化题目与自学**：4 个题目模板（斜面滑块 / 平抛 / 单摆 / 圆弧槽压力，填参数即生成场景 + 题面 + 分步讲解）；自测题、学习路径、课堂投影模式。
- **AI 物理老师（网页内）**：右侧聊天面板「AI 老师」；**无 Key 可用**的互动课（传送带两阶段动力学、力矢量扫描），点选项/自由输入，答错先提示；可配 DeepSeek/OpenAI 兼容 Key 做自由问答 + 工具调用（`src/agent-lab.js`）。支持 🔊 自动朗读与 🎤 语音输入（Web Speech API；Edge/Chrome，可调语速/音色）；打开 AI 老师时自动进入教学演示模式隐藏编辑面板，标注气泡自动避开物体与其他气泡。
- **AI 一键教学 / 自学导师**：讲解场景、出同类题、纠错受力图，DeepSeek/OpenAI 兼容直连（Key 仅存浏览器本地）或本地规则兜底。
- **交互与主题**：默认亮色（米白纸感）/暗色（`?theme=dark` 或 `LabTheme.toggle()`）；统一 Pointer Events（鼠标/触摸/触控笔）、移动端底部工具栏/属性面板/小地图；快捷键（空格播放、V/B/C/R/P/S/H/K 等）；可访问性（aria-label、toast aria-live）。

## 架构与开发约定（Agent 改代码前必看）

| 文件 | 职责 |
|---|---|
| `src/index.html` | 应用层：UI / 渲染 / 输入 / 面板 / 图线 / 报告入口；内含 `window.PhysicsLab` facade、`S` 全局状态 |
| `src/physics-engine/` | **抽离的独立物理引擎**（无 DOM、无构建）：固定步进管线、CCD、受力/运动学、绳/滑轮、曲面、序列化、`PhysicsWorld` 世界封装（碰撞事件/地面检测/射线检测/边界反弹）；浏览器 `window.PhysicsEngine`、ESM `.mjs`、CommonJS `.js` 三格式，可直接拷进其他 2D 平台/跑酷游戏，用法见 [src/physics-engine/README.md](src/physics-engine/README.md) |
| `src/lab-core.js` | **教学/扩展层（UMD）**：委托 `physics-engine` 的核心物理，保留预设 PRESETS、模板 TEMPLATES、关系曲线、仿真扫描、撤销栈、事件总线与扩展注册；浏览器先加载 `physics-engine/physics-engine.js`，Node 自动 require 引擎 |
| `src/mcp-bridge.js` | MCP 页面侧桥（长轮询、工具分发、讲解面板/高亮/标注覆盖层）；由 `index.html` 以 `?v=` 引入 |
| `src/agent-lab.js` | 网页内 AI 物理老师聊天面板 + 互动课 + 学生提问通道（`window.AgentLab`） |
| `src/theme.js` / `theme-light.css` | 亮/暗主题；`sim-scan-worker.js` 后台扫描；`report-html.js` 报告渲染；`rope-render.js` 松弛绳显示几何 |
| `mcp/server.mjs` | 零依赖 MCP stdio server（40 tools：11 简化层 + 29 细粒度）+ 本地 HTTP 桥（默认 127.0.0.1:8765） |
| `src/selftest.html` | 浏览器回归页（打开即跑） |
| `tests/*.test.mjs` | Node 回归测试（`npm test`）；新增功能请补测试 |

**硬约定**
- 单位：`1 m ≈ 101.94 px`（`PX_PER_M`）；`v(m/s)=v(px/step)×0.5886`；`F(N)=冲量×35.316`；施加力 `F引擎=F(N)/9810`；弹簧 `k×Δx×1e-6`。物理/单位一律走 `src/physics-engine/`（页面/MCP 经 `LabCore` 透传），禁止另写。
- 步进管线唯一来源：`physics-engine.stepSimulation`（页面 `stepPhysics`、MCP `step`、`PhysicsWorld.step` 与扫描 Worker 的 `simulateScan` 全部共用），顺序 `applyCustomForces → captureMotion/步前位置 → Engine.update → enforceRopes → solvePulleys → boxedBounds → preventTunneling → trackAccel → checkRopeBreak`。
- **绳模型分工**：`virtual` + `stiffness>=0.9` 是理想轻绳（两端外部刚体直接受单边不可伸长约束，内部链节作显示/拾取载体）；`mode:"solid"` 使用 Matter 原生链式约束与碰撞（链节专用类别 `0x40000000`，端锚体自动屏蔽与链节碰撞并随解绑恢复）。弹簧/普通约束的 `bodyA/bodyB` 可为 `null`（世界固定锚点，`point` 即世界坐标）。
- **Matter 坑**：`Body.setStatic` 会把 `friction` 强制写成 1，`createRampBody`/`ground`/`deserialize` 均已回写；复杂含摩擦连接体的定量精度边界仍见 DEV_GUIDE §54（不能夸大为已解决所有摩擦/重绳问题）。
- 坐标：Matter 世界像素 **y 向下**；`window.PhysicsLab.focus/focusWorld` 用世界像素；MCP 简化层统一 **米、x 右 y 上**（内部换算）；`get_state` 输出米/y 向上。
- 场景序列化 = **schema v2**（`serializeScene/deserializeScene`），新增字段必须往返兼容旧数据；改 `lab-core.js` 必须同步 bump `index.html` 与 `sim-scan-worker.js` 里的 `?v=` 及 `APP_VERSION`（`tests/agent-lab.test.mjs` 会自动门禁，不再靠手抄命令清单，新测试文件放 `tests/*.test.mjs` 即被 `npm test` 自动发现）；改其他 `src/*.js` 同理 bump 对应 `?v=`（`physics-engine` 脚本 `?v=` 对齐 `src/physics-engine/package.json`）。
- 扩展接口：`window.PhysicsLab`（`loadPreset/loadTemplate/serialize/deserialize/applyForce/setVelocity/step/play/pause/focus/focusWorld/setPaused/select/bodies/byId/on...`）、事件总线 `EVENTS`、`registerPreset/Template/ForceType/Relation/RopePreset`（见 [docs/API.md](docs/API.md)）。
- 物理正确性靠 `npm test` 门禁；推送 `main` 由 GitHub Actions 先跑测试再部署 Pages（`src/`）。

## MCP（AI 驱动画布 + 讲解）

内置零依赖 MCP stdio server（任意 MCP 客户端可用，配置示例见 [mcp/mcp.config.example.json](mcp/mcp.config.example.json)）：

```json
{ "mcpServers": { "physics-lab": { "command": "node", "args": ["/abs/path/Physics-Lab/mcp/server.mjs"] } } }
```

浏览器打开 **`http://127.0.0.1:8765/`**（server 自带托管页面，顶部显示「🤖 MCP 已连接」）后，AI 的调用实时在页面画布执行（加载场景、播放、标注、高亮、聚焦、提问）；未开页面自动回退 headless 引擎（讲解类工具返回 `delivered:false`）。

- **AI 首选 11 个简化层工具**（统一 SI、y 向上、body 支持模糊匹配、写操作直返精简状态）：`page / catalog / load / state / advance / inspect / apply / curve / teach / ask / build_scene`。`apply` 可用 `ops:[…]` 批量改多个物体；`catalog` 支持 `bank` 题库，`load {id:"M#104"}` 直载题库场景与题面。
- 细粒度工具（兼容）：预设/模板/场景加载、受力/运动学查询、恒力/初速度/理想化、关系曲线、绳参数、`teach_step / ask_user / get_state / open_page / bridge_info`、`explain / highlight / annotate / focus / set_paused` 等共 29 个。
- 详见 **[mcp/README.md](mcp/README.md)**（配置、实时桥、工具表、最短教学流程、`build_scene` 字段）。

## 项目结构

```
src/           应用（index.html、lab-core.js、mcp-bridge.js、agent-lab.js、theme.js、selftest.html…）
src/physics-engine/  抽离的独立物理引擎包（可直接嫁接到其他 2D 跑酷/平台游戏）
mcp/           MCP server（server.mjs）+ README + 配置示例
tests/         Node 回归测试（npm test）
data/          物理题库（physics-bank/：错题 JSON、题库页面 index.html、可加载场景）
docs/          API / 验收 / 用户测试 / 演示脚本 / 优化清单 / 答辩
examples/      插件示例（Node / 浏览器）
DEV_GUIDE.md   开发指导、Matter 坑、攻坚记录（贡献者必读）
CHANGELOG.md   版本记录
```

## 物理题库

`data/physics-bank/`：高一物理错题（牛顿运动定律与摩擦 · 板块模型 / 连接体，M#102–M#108），含题干、正解、易错点、错因；`index.html` 可搜索浏览（内联数据可直接打开），`mistakes-physics.json` 供程序读取，部分题目附 `*-scene.json`（schema v2）。MCP 可直接 `catalog {what:"bank"}` 列题、`load {id:"M#104"}` 一键加载题面+场景+答案/易错点（也兼容 `load {scene}` / `load_scene`）。

## 文档

| 文档 | 内容 |
|---|---|
| [mcp/README.md](mcp/README.md) | MCP 配置、实时桥、简化层 11 工具与流程、完整工具清单 |
| [docs/API.md](docs/API.md) | 开发者 API / facade / 事件 / 场景 schema / MCP 桥与简化层 |
| [DEV_GUIDE.md](DEV_GUIDE.md) | 共享契约、已验证 Matter 坑、攻坚清单 |
| [CHANGELOG.md](CHANGELOG.md) | 全部版本变更 |
| docs/DEMO_SCRIPT.md · USER_TEST.md · ACCEPTANCE.md · OPTIMIZATION.md · PITCH_QA.md | 演示 / 测试任务卡 / 验收 / 优化 / 答辩 |

## 技术栈与部署

Matter.js 0.20（本地 vendor）· 原生 JS/Canvas · 零构建零运行时依赖 · Node 22 内置 `assert` 测试 · GitHub Pages（`main` 推送触发测试门禁后部署 `src/`）。

## License

MIT · AndrewYin
