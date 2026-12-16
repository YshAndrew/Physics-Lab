# Physics Lab · 物理实验室

![GitHub Pages](https://img.shields.io/badge/hosted%20on-GitHub%20Pages-blue)
![Matter.js](https://img.shields.io/badge/physics-Matter.js_0.20-amber)
![Tests](https://img.shields.io/badge/tests-280_assertions-brightgreen)
![Offline](https://img.shields.io/badge/offline-ready-success)

一个面向**高中力学学习**的交互式二维物理实验室，基于 [Matter.js](https://brm.io/matter-js/)，直接在浏览器中运行，无需安装、**完全离线可用**。

🌐 **[在线体验](https://yshandrew.github.io/Physics-Lab/)**

> 📌 **开发者 / 攻坚必读：[DEV_GUIDE.md](DEV_GUIDE.md)**（仓库根目录）——共享 lab-core 契约、已验证 Matter 坑、AI/MCP 方案、M2 攻坚清单（标难度 🔴🟡🟢）。
> 🗓 排期见 [docs/HACKATHON_PLAN.md](docs/HACKATHON_PLAN.md)；优化清单见 [docs/OPTIMIZATION.md](docs/OPTIMIZATION.md)；MCP 集成见 [mcp/README.md](mcp/README.md)；开发者 API 见 [docs/API.md](docs/API.md)；演示脚本见 [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md)；用户测试见 [docs/USER_TEST.md](docs/USER_TEST.md)。

---

## ✨ 核心特性

- **绳索系统**：**默认理想轻质不可拉伸细绳**（题目口径，stiffness=1/线密度0.02）；劲度/线密度/段长精度/粗细可调，橡皮绳/棉绳/钢丝一键切换；自然长滑条恒定不抖、当前拉伸长单独只读显示；实体化可搭滑轮绕物体，虚拟化穿过物体；选中链节=整绳；链节默认不画受力箭头（整绳张力带保留）。
- **张力色带 + 理想滑轮（v3.5）**：绳按张力着色(蓝→红)+线宽加权+端点/最大张力读数；理想滑轮约束(绳不可伸长、两侧张力相等、只改方向)，阿特伍德预设 a=±3.27 m/s²、T=13.08 N 与理论精确一致。
- **课堂交付（v3.6）**：图线一键导出 PNG；滑轮耦合进序列化/撤销/导出导入（存盘恢复不丢约束）；`registerRelation` 让插件贡献关系曲线。
- **连接体与绳进阶（v3.7）**：斜面+滑轮经典预设(a=4.9/T=9.8 精确)；广义滑轮约束(沿绳切向)；绳材质一键切换(棉绳/橡皮绳/钢丝)+`registerRopePreset`；绳断裂模型(张力超阈值断 joint，阈值可序列化)。
- **鲁棒与自学闭环（v3.8）**：序列化索引对齐(含 NaN 过滤不漂移)；断裂后下游链独立成绳；阿特伍德测 g 预设(读 a 反推 g=9.81)；扩展示例补 registerRelation/registerRopePreset。
- **画布双模式（v3.22）**：默认无限地面（地面左右无限、下 pan 受限、上/左/右无限）；顶栏一键切受限视野（屏幕四边实体边界、碰边反弹、拖拽不出界、平移缩放锁定）。
- **仿真扫描图（v3.23）**：9 类关系由 Web Worker 批量重建 headless 独立场景，实测散点叠解析曲线，显示平均/最大误差并可导出实测 CSV；扫描不改写当前场景。带摩擦斜面因既有静摩擦锁定显式拒绝失真数据。
- **语义化实验报告（v3.23）**：预览和 `.html` 下载均为真实标题/列表/响应式表格（不再用 `<pre>`），自定义标签安全转义，自动附扫描实测/理论/误差表与场景截图；保留 `.md` 导出。
- **松弛绳自然垂坠（v3.23）**：理想绳按自然长与端点跨距生成垂坠曲线，共端点盘绕，张紧/松弛滞回防抖；链节显示与点选共用映射，物理坐标和序列化不变。
- **浏览器回归页（v3.23）**：`src/selftest.html` 打开即自动跑 **25 项**断言（含 NaN、S15/S16/M38、Worker 扫描、报告 HTML、松弛绳与移动布局），结果表格+JSON，零依赖可重复。
- **画布变换手柄（v3.21）**：面板「变换」按钮后拖角手柄缩放/拖圆手柄旋转/拖物体移动；平台/斜面天生静态无开关防误点；受力分析置面板底部限高滚动止抖；iPad 小地图左置不被面板遮。
- **约束拖拽/初速投影（v3.20）**：杆上/张紧绳上拖拽与摇杆初速按约束投影（不穿模）；松弛方向自由；暂停拖拽链节随动。
- **探究闭环（v3.9）**：绳面板「剪断成两段」(中段剪断各自独立)；斜面滑轮平衡条件预设(m₂g=m₁g·sinθ)；滑轮张力读数改自由侧(含摩擦场景正确)。
- **自学闭环扩展（v3.10）**：滑轮/连接体/测g 4 预设补自测题+学习路径(12 节点)；实验报告自动附滑轮张力与 g 反推计算。
- **交互八项（v3.11）**：属性面板吸附跟随物体+常驻不消失；静态物体隐藏无关数值；空格/. 暂停；初速度 2D 摇杆+恒力拖动条；界面刷新 Hz 可调(1–60)；小地图修复空白+缩放；受力概念卡移除(明细归面板)。
- **移动端适配（v3.11.1）**：小地图缩放钮/面板滚动/触摸摇杆 390 宽无遮挡；首次引导同步新交互。
- **叠画对比（v3.12–3.13）**：函数扫描图保留最多 4 条参数曲线同图叠画(彩色图例+chips 高亮/移除)；导出 PNG 自带图例、导出 CSV 宽表(BOM)；download 挂载 DOM 更稳健。
- **自由体图+止抖（v3.15）**：属性面板内 FBD 小画布——物体形状居中固定、受力箭头实时（ΣF 白虚线）；读数 EMA+死区+近静平衡修正，静止物体 ΣF 恒 0 不再"零点几反复跳"；默认 e=0 理想不弹；弹簧锚点与连接点同高。
- **移动端 FBD 首屏+演示静力学（v3.15.1）**：FBD/受力列表上移到类型行后，390 宽免滚动可见；综合演示滑块真正上坡并静止（μ=1.2+sleeping 压制蠕滑）、球不再滚出地面飞走。
- **AI 一键教学三键（v3.16）**：🎓 讲解场景 / 📝 出同类题 / ✏️ 纠错受力图；上下文自动带约束与学生手动受力图；DeepSeek 默认、OpenAI 兼容、无 Key 本地兜底。
- **默认交互与情境引导（v3.17）**：抛掷释放默认开；自由落体/平抛/碰撞默认镜头跟随；物体出视野自动提示跟随/回正；设置「关闭所有引导」一键退出全部引导（持久化）。
- **曲面实验（v3.18）**：圆弧槽/凸弧工具（Y）+ 半径/跨度/凹凸整组参数 + 第 14 预设「曲面槽(能量守恒)」默认跟随；槽底 N>mg 向心读数，序列化往返不丢。
- **曲面进阶（v3.18.1）**：整组拖拽不散弧、μ 滑条（修复 Matter setStatic 强制 friction=1 根因）、3 道自测+学习路径节点+报告向心校验 N−mg≈mv²/r；facade 增 worldToScreen 供插件换算坐标。
- **曲面题目与过山车（v3.19）**：第 4 题目模板「圆弧槽压力」（m/r/μ 已知量标注+槽底向心解析）；第 14 预设「凸弧过山车」拱顶 N=mg−mv²/r、初速>√(gr) 脱离；模板自测按考点映射不再回退。
- **关系图线**：实时 X-Y 图(17 量任选) + 16 条关系函数扫描图(滑块 ghost/多曲线叠画) + 9 类 Worker 仿真实测散点，回答"一个量变另一个量怎么变"并对照解析与数值误差；MCP `relation_curve` 可供 AI 取解析数。
- **受力可视化/多选（v3.1）**：受力箭头等比缩放（自动/手动）+ 画布受力比例尺；属性面板内受力分析（逐力 N/方向/ΣF 平衡）；多选（Shift 点选/框选/移动端开关）+ 组拖拽/删除/复制。
- **自学辅助（M5）**：自测题即时反馈；学习路径进度；实验报告导出 .md/.html（含截图、真实表格与扫描实测对照）；受力明细在属性面板逐力展示。
- **开发者平台（M4）**：`registerPreset/registerTemplate/registerForceType` 注册即进场景库/模板；事件总线 `on/off/emit`；公共 facade `window.PhysicsLab` 驱动整个实验室；契约见 [docs/API.md](docs/API.md)，示例见 [examples/](examples/)。
- **AI 自学导师（M3）**：DeepSeek / OpenAI 兼容直连，baseURL/模型/Key 可配、Key 仅存浏览器本地；流式对话 + 分级提示（提示/思路/解答）；无 Key/断网/跨域自动本地规则兜底；自学任务单（观察什么/为什么/试一试）。
- **AI 物理老师（网页内对话 + 动态互动课）**：顶栏「AI 老师」打开右侧聊天面板；**不填 Key 也能用**的「传送带互动课」用真实 Matter 动力学分阶段演示（等效摩擦 75N / 30N、实时 HUD、轨迹、第(3)问力矢量方向扫描），每到关键点停下来提问，学生点选项或自由输入，答错先提示。填 DeepSeek / OpenAI 兼容 Key 后，自由问题交给 API Agent：它可调用画布工具、播放阶段、提问等待，真正一步步指导（`src/agent-lab.js`）。
- **内置 MCP server（v3.25 实时桥）**：零依赖 stdio，复用 lab-core，**40 个 tools**（标准 MCP stdio，任何客户端可用；其中 **11 个简化层工具** page/state/catalog/load/advance/inspect/apply/curve/teach/ask/build_scene 专为 AI 讲题快速调用设计）；浏览器打开 `http://127.0.0.1:8765/` 后，agent 的每次调用都在**页面画布上实时发生**；`teach_step` 一次完成“消息 + 标注 + 高亮 + 聚焦 + 动画 + 提问等待”，`open_page` 自动唤起可见页面，`bridge_info` 暴露活动页可见性/标题，后台标签页不再抢桥；没开页面自动退回 headless（见 [mcp/README.md](mcp/README.md)）。
- **参数化题目模板**：斜面(m/θ/μ)、平抛(v₀/h)、单摆(L/m/θ₀) 填参数即生成场景，画布标注已知量，附题目文本与分步讲解（数值随参数重算）。
- **教学作图（静力学手动受力图）**：拖拽画标准受力图、改名/删除，一键检查对照真实受力并给 ΣF 平衡判定；与仿真受力双模式不混淆。
- **正交分解**：选中物体把力沿水平/竖直虚线分解标分量；**课堂投影模式**隐藏编辑 UI 放大数据。
- **真实受力分析**：所有力箭头标注真实牛顿值。支持力/摩擦力由接触冲量严格换算（斜面 N=mg·cosθ、静摩擦 f=mg·sinθ 均精确成立）；弹簧 F=k·Δx；杆/绳张力动力学反推（单摆最低点 T=mg+mv²/L）。
- **8 个教学场景**：综合演示、自由落体、斜面滑块、平抛运动、单摆、弹簧振子、碰撞与动量、牛顿第二定律，一键加载。
- **实时数据面板**：选中物体的 m、v、a、Eₖ、p、F合、h，全部国际单位。
- **运动轨迹 / 速度·加速度矢量**：平抛抛物线、单摆弧线可视化，运动学与动力学对照。
- **初速度 + 恒力设置**：属性面板直接设 vx/vy 与 Fx/Fy，做平抛与 F=ma 定量实验。
- **暂停单步、撤销/重做（50 步）、场景自动保存、导出/导入 JSON、截图 PNG**。
- **双端一致**：统一 Pointer Events，鼠标/触摸/触控笔同一套逻辑；移动端底部工具栏 + 属性/设置面板。
- **可访问性**：开关键盘可操作、图标按钮 aria-label、toast aria-live、prefers-reduced-motion。

## 🧰 工具与快捷键

| 快捷键 | 功能 | 快捷键 | 功能 |
|--------|------|--------|------|
| `V` | 选择/拖拽 | `B` / `C` | 方块 / 圆球 |
| `R` / `P` | 斜面 / 平台 | `S` / `H` / `K` | 弹簧 / 杆 / 绳索 |
| `D` | 删除工具 | `Del` | 删除选中 |
| `空格` | 播放/暂停（按住拖拽=平移） | `→` | 单步（暂停且未选中时） |
| `Ctrl+Z` / `Ctrl+Y` | 撤销 / 重做 | `Ctrl+D` | 复制选中 |
| `F` | 聚焦选中 | `G` / `T` | 网格 / 轨迹 |
| `0` | 重置视图 | `+` / `−` | 缩放 |
| `方向键` | 微调选中（Shift 加速） | `Esc` | 取消/回到选择 |

触屏：单指拖空白=平移，双指捏合=缩放，长按物体=菜单。

## 📏 单位制

引擎量纲与国际单位严格换算（经 Node 实证）：

- 长度：**1 m ≈ 101.94 px**（网格每 5 格 ≈ 2 m，左下角有 1 m 比例尺）
- 速度：`v(m/s) = v(px/step) × 0.5886`
- 力：`F(N) = 接触冲量 × 35.316`；施加力 `F引擎 = F(N) ÷ 9810`
- 弹簧：`F引擎 = k(N/m) × Δx(px) × 1e-6`

## 📁 项目结构

```
.
├── src/
│   ├── index.html          ← 应用层（UI/渲染/输入，自写 CSS，零外部依赖）
│   ├── lab-core.js         ← 纯逻辑核心（单位制/受力分析/序列化/场景预设/绳求解器/仿真扫描）
│   ├── sim-scan-worker.js  ← 后台独立建场扫描（不访问主页面场景）
│   ├── report-html.js      ← 报告 Markdown 子集安全语义化渲染（浏览器/Node）
│   ├── rope-render.js      ← 松弛绳垂坠/盘绕纯显示几何（不改物理）
│   ├── mcp-bridge.js       ← MCP 实时桥（页面侧长轮询客户端 + 讲解覆盖层）
│   ├── selftest.html       ← 浏览器回归页（25 断言，打开即跑）
│   └── vendor/matter.min.js← 本地化物理引擎（离线可用，CDN 兜底）
├── mcp/
│   ├── server.mjs          ← 零依赖 MCP stdio server（复用 lab-core，40 tools + 本地 HTTP 桥）
│   ├── mcp.config.example.json ← agent 填配置即用示例
│   └── README.md           ← MCP 工具表/自检
├── handoff/                ← 协作者交付原文（D 的任务清单/改动说明/测试摘要/logs + 合并记录）
├── tests/
│   ├── physics-regression.test.mjs  ← 紧急 bug 回归（7 断言）
│   ├── core.test.mjs                ← 核心逻辑（22 断言）
│   ├── m2.test.mjs                  ← 模板/分解/批改（8 断言）
│   ├── m4.test.mjs                  ← 扩展注册/facade（8 断言）
│   ├── m5.test.mjs                  ← 自学/健壮性（4 断言）
│   ├── m7.test.mjs                  ← 关系图线（26 断言）
│   ├── m8.test.mjs                  ← 绳系统（14 断言）
│   ├── m9.test.mjs                  ← 张力/理想滑轮（9 断言）
│   ├── m10.test.mjs                 ← 序列化/扩展注册（8 断言）
│   ├── m11.test.mjs                 ← 连接体/材质/断裂（12 断言）
│   ├── m12.test.mjs                 ← 鲁棒/测g（9 断言）
│   ├── m13.test.mjs                 ← 剪断/平衡/张力读数（8 断言）
│   ├── m26–m29.test.mjs             ← 引导/曲面/整组拖拽/题目模板（26 断言）
│   ├── m31.test.mjs                 ← 绳理想化/投影（21 断言）
│   ├── m38.test.mjs                 ← 画布双模式（16 断言）
│   ├── m39.test.mjs                 ← Worker 扫描对应的 headless 核心（29 断言）
│   ├── m40.test.mjs                 ← 报告语义 HTML/转义（14 断言）
│   ├── m41.test.mjs                 ← 松弛绳几何/滞回（24 断言）
│   ├── m42.test.mjs                 ← 无限地面真宽/序列化（4 断言）
│   ├── m44.test.mjs                 ← 理想绳 live 松弛动力学（8 断言，D 交付）
│   └── mcp.test.mjs                 ← MCP 端到端（5 断言）
├── examples/
│   ├── plugin-example.mjs  ← Node 扩展示例（注册预设/模板+事件）
│   └── plugin-browser.js   ← 浏览器 drop-in 插件示例
├── scripts/mcp-demo.mjs    ← MCP 苏格拉底演示脚本
├── docs/API.md             ← 开发者 API 契约（M4）
├── docs/USER_TEST.md       ← 教师/学生任务卡 S1–S16 + SUS 简表
├── docs/ACCEPTANCE.md      ← 验收矩阵（四目标+移动专项+已知限制）
├── docs/PITCH_QA.md        ← 答辩 Q&A + 已知限制主动披露
├── docs/HACKATHON_PLAN.md  ← 7 天排期与里程碑状态
├── docs/DEMO_SCRIPT.md     ← 课堂演示脚本（含绳节拍）
├── DEV_GUIDE.md            ← 开发指导（仓库根·显眼，标难度攻坚清单）
├── docs/OPTIMIZATION.md    ← 66 项优化清单与落地状态
├── .github/workflows/deploy.yml  ← 测试门禁 + Pages 部署
├── CHANGELOG.md
└── package.json
```

无构建步骤。`lab-core.js` 为 UMD 模块，浏览器与 Node 共用同一份代码，物理正确性可单元测试。

## 🤖 MCP 集成（agent 直连仿真）

内置零依赖 MCP stdio server，复用 `lab-core`，把场景加载/步进/受力查询/施力/理想化开关暴露为 tools，供支持 MCP 的 agent（Claude Desktop/Code、Cursor 等）填配置即用：

```jsonc
// mcp/mcp.config.example.json
{ "mcpServers": { "physics-lab": { "command": "node", "args": ["/abs/path/mcp/server.mjs"] } } }
```

40 tools：**简化调用层（首选，v3.27）**`page / state / catalog / load / advance / inspect / apply / curve / teach / ask / build_scene`（统一 SI + y 向上、body 支持模糊匹配、写操作直接返回精简状态、声明式 build_scene 自建场景）；原有细粒度工具 `list_presets / load_preset / list_templates / load_template / get_scene / export_scene / query_forces / get_kinematics / apply_force / set_velocity / step / run / set_air_drag / set_frictionless / list_relations / relation_curve / get_rope / set_rope` + `teach_step / ask_user / get_state / open_page / bridge_info / load_scene` + 讲解类 `explain / highlight / annotate / focus / set_paused` 全部保留兼容。

**实时联动**：server 启动后在本地托管页面 `http://127.0.0.1:8765/`（默认 127.0.0.1 + token，`--port/--host/--no-bridge` 可调，CORS 允许其他静态托管页面用 `?bridge=…&token=…` 接入）；浏览器打开它，页面顶部显示「MCP 已连接」，agent 的工具调用就转发到页面真实引擎执行并在画布上可见；页面未连接/断开自动回退 headless。不知道地址可调 `bridge_info`。页面侧桥脚本是 `src/mcp-bridge.js`。自检：`node tests/mcp.test.mjs`、`node tests/mcp-bridge.test.mjs`。详见 [mcp/README.md](mcp/README.md)。

## 🚀 本地运行与测试

```bash
# 直接打开 src/index.html 即可运行（无需任何依赖）
# 或本地服务器：
npm run dev            # npx serve src → http://localhost:3000

# 运行全部回归测试（25 套件 280 断言）：
npm ci
npm test

# 浏览器回归页（25 断言，零依赖）：
cd src && python3 -m http.server 8765   # 或 npm run dev
# 打开 http://localhost:8765/selftest.html 自动跑物理/交互/Worker/报告/松弛绳/移动矩阵
```

## 🚢 部署

推送 `main` 分支 → GitHub Actions 先跑 `npm ci && npm test`，**测试通过才部署** `src/` 到 GitHub Pages。

## 🛠 技术栈

- 物理引擎：Matter.js 0.20.0（本地 vendor）
- 样式：自写 CSS 设计系统（已移除 Tailwind CDN，离线可用、无控制台警告）
- 输入：统一 Pointer Events
- 测试：Node 22 内置 assert（零测试框架依赖）
- 部署：GitHub Pages

## 🤝 交接资源（三人团队入口）

- **U（主代码）**：本 README + `DEV_GUIDE.md` §0 共享契约 / §39 变换手柄 / §40 回归 harness；改 `lab-core.js` 必须 bump `?v=` 并跑 `npm test`。
- **D（攻坚，持 GPT Plus）**：`DEV_GUIDE.md` 难度标记 🔴🟡🟢 清单（§24.1 约束-接触同环、§30.1 动滑轮省力 2 倍、§35 曲面定量子步、§37 绳 capstan/质量分布等）；已验证死路同章列出，勿重踩。
- **T（测试）**：`docs/USER_TEST.md` 任务卡 T1–T11 / S1–S20 + SUS 简表；自动化先跑 `src/selftest.html`（28 断言）与 `npm test`（324 断言），FAIL 按实测列复现。
- **三层回归门禁**：Node 324 断言（27 套件） → 浏览器回归页 28 断言 → 手工任务卡真机手感；`.github/workflows/deploy.yml` 测试门禁后 Pages 部署。
- **交接原文清单（全部已直接写入仓库文件，不依赖任何外部链接）**：`DEV_GUIDE.md`（开发指导/攻坚清单/Matter 坑/交接冻结清单）、`docs/HACKATHON_PLAN.md`（排期与里程碑）、`docs/ACCEPTANCE.md`（验收矩阵+已知限制）、`docs/PITCH_QA.md`（答辩 Q&A）、`docs/USER_TEST.md`（教师/学生任务卡+SUS）、`docs/DEMO_SCRIPT.md`（课堂演示脚本）、`docs/API.md`（开发者 API 契约）、`docs/OPTIMIZATION.md`（优化清单与状态）、`CHANGELOG.md`（全版本记录）、`mcp/README.md` 与 `mcp/mcp.config.example.json`（MCP 填配置即用）。飞书云盘如有镜像仅为可选副本，交接一律以仓库原文为准。
- **外部阻塞项（交接后待输入）**：教师对静力学手动受力图的进一步意见；DeepSeek Key（浏览器直连 CORS 实测，当前无 Key 走本地兜底+MCP 旁路）；D 的 🔴 攻坚排期。
- **当前基线**：v3.27.0，14 预设 / 40 MCP tools（含 11 个简化层工具） / **Node 28 套件（汇总 321 断言）+ 34 浏览器断言全绿**；默认**亮色（米白）主题**，`?theme=dark` 可切暗色；曲面工具可单击/拖拽创建（向下拖凹弧、向上拖凸弧）；受力比例改时间窗高分位+对数缓动，弹跳场景不再抽搐；origin/main 已含 D 的 M39–M41、M44 绳 live 修复、U 的 M42 无限地面 / M43 小地图 / M45 AI 讲题闭环，以及网页内 AI 物理老师聊天面板 + 传送带动态互动课 + MCP 复合教学工具（`teach_step / ask_user / get_state / open_page`，详见 `mcp/README.md`）。

## License

MIT · 开发者：AndrewYin
