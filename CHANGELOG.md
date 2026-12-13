# Changelog

## 3.11.0 (2026-12-13)

M15 交互改造八项（学生/教师反馈驱动）。

- **面板吸附+常驻**：磁铁按钮或拖面板到物体上松手即吸附，面板跟着物体走；点空白/别的物体不再隐藏面板，仅关闭按钮/Esc 隐藏。
- **静态物体精简**：隐藏质量/初速度/摇杆/恒力等无关数值，只留位置/尺寸/摩擦/弹性。
- **暂停快捷键**：`.` / `Pause`（空格短按保留）。
- **初速度 2D 摇杆**：拖摇杆直接设 vx/vy（±30 m/s），免手输；恒力 Fx/Fy 加拖动条（±500 N）。
- **刷新频率可调**：设置 1–60 Hz（默认 10），低倍速更跟手。
- **小地图修复+缩放**：修"空白"bug（隐藏时尺寸自愈），加 +/− 按钮与滚轮缩放（0.4–6×）。
- **去掉受力概念卡**：受力明细统一在属性面板（支持多选对比），界面更聚焦。
- 浏览器实证：静态面板精简、摇杆 vx=25.7、暂停键、小地图内容+缩放、概念卡零残留。

## 3.10.0 (2026-12-13)

M14 自学闭环扩展。

- **自测题**：滑轮/斜面滑轮/平衡条件/测g 4 预设各 2 题（含解析），即时反馈。
- **学习路径**：扩至 12 节点（连接体→平衡→测g 进阶），进度 localStorage 持久化。
- **实验报告**：自动附滑轮张力 T；atwood-g 预设附 g 反推计算与标准值对照。
- 浏览器实证：报告含滑轮/g 段、路径 12 节点。

## 3.9.0 (2026-12-13)

M13 探究闭环。

- **剪断成两段**：绳面板「剪断成两段」按钮 + `cutRope/splitRopeAt` API，中段剪断后两段各自独立 ropeId/碰撞 group，可分别选中分析；序列化往返保留。
- **斜面滑轮·平衡条件预设**：光滑斜面 m₂g=m₁g·sinθ → 沿绳合力为零系统平衡（连接体平衡条件）。
- **张力读数改自由侧**：滑轮 T 由 b 侧（自由悬挂侧）反推，含摩擦/斜面场景读数正确（T=m₂g 平衡时精确）。
- 预设增至 12 个；tests/m13 8 断言，合计 140。
- 已知限制（留 D）：理想滑轮速度投影与静摩擦同环耦合未解，含摩擦连接体请用实体绳搭滑轮（见 DEV_GUIDE §24.1）。

## 3.8.0 (2026-12-13)

M12 鲁棒 + 自学闭环。

- **序列化索引对齐**：serialize 与 deserialize 同口径过滤非法坐标，constraints/pulleys 索引不再因 NaN body 漂移。
- **断裂后独立成绳**：断 joint 后下游链节/关节归新 ropeId（实体绳另分配碰撞 group），各自面板/受力管理；序列化往返保留。
- **阿特伍德测 g 预设**：m₁=3/m₂=1，读 a 反推 g=a(m₁+m₂)/(m₁−m₂)=9.81（实验测重力加速度）。
- **扩展示例**：examples/plugin-example.mjs 与 plugin-browser.js 补 registerRelation/registerRopePreset 演示。
- 预设增至 11 个；tests/m12 9 断言，合计 132。

## 3.7.0 (2026-12-13)

M11 连接体经典 + 绳材质预设 + 断裂模型。

- **广义滑轮约束**：沿绳切向投影（支持固定切向 tA/tB），不再限于竖直两侧；斜面+滑轮连接体精确成立。
- **斜面+滑轮连接体预设**：光滑 30° 斜面 1kg 块经定滑轮连 2kg 悬挂块，a=(m₂−m₁sinθ)g/(m₁+m₂)=4.9 m/s²、T=9.8 N（高考经典）。
- **绳材质预设**：棉绳/橡皮绳/钢丝一键切换；`registerRopePreset` 供插件扩展。
- **绳断裂模型**：绳面板「断裂阈值(N)」，张力超阈值断最弱 joint（一次断裂后阈值清零防连断）；阈值进序列化/撤销/导出导入。
- 预设增至 10 个；tests/m11 12 断言，合计 123。

## 3.6.0 (2026-12-13)

M10 课堂交付收尾。

- **滑轮耦合序列化**：serialize 存 pulleys 索引、deserialize 重建 makePulley、solvePulleys 自动清理离世物体；撤销/重做/自动保存/导出导入恢复后约束不丢。
- **图线 PNG 导出**：实时图线与函数图线均加「导出PNG」，课件/作业直接插图。
- **registerRelation**：插件可贡献关系曲线（校验/去重/卸载），自动进函数图线下拉与 MCP list_relations/relation_curve。
- 文档同步：DEMO_SCRIPT v3.5/v3.6 加演、USER_TEST T8/S6 任务卡、HACKATHON_PLAN §7 执行状态、OPTIMIZATION K 段、DEV_GUIDE §21。
- tests/m10 8 断言，合计 111。

## 3.5.0 (2026-12-13)

M9 绳张力可视化 + 理想滑轮约束。

- **张力色带**：绳/滑轮绳按张力大小着色（蓝→红）+ 线宽加权；设置「张力色带」开关；绳面板与属性面板显示端点/最大张力读数(N)。
- **理想滑轮约束**：`makePulley/solvePulleys/listPulleys`——绳不可伸长、两侧张力相等、滑轮只改方向；每步速度投影(vA.y+vB.y=0)+位置等分投影(yA+yB=常值)。
- **滑轮组(阿特伍德)预设**：2kg/1kg 实测 a=±3.27 m/s²、T=13.08 N，与理论 (m₁−m₂)g/(m₁+m₂)、2m₁m₂g/(m₁+m₂) 精确一致；画布标注「T=…N(两侧相等)」。
- facade 新增 `pulleys()/makePulley()`；MCP step 同步接入 solvePulleys。
- tests/m9.test.mjs 9 断言（静挂绳张力梯度/轻绳处处相等/阿特伍德/绳长守恒/张力相等），合计 103 断言；DEV_GUIDE §20（含 D 攻坚：动滑轮/绳质量/capstan/序列化）。

## 3.4.0 (2026-12-13)

M8 绳系统重构（回应教师四点反馈）。

- 弹性/阻尼可调（stiffness/damping 进 Constraint，原地调不重建）；改长度按段长重布链节(≤80)保留锚接。
- 实体化/虚拟化：实体=同绳共享负 collisionFilter.group（彼此永不撞、与外物按 mask 撞）可搭滑轮绕物体；虚拟=mask 0 穿过物体。
- 链节大小/质量由段长·线密度·粗细导出，不单独编辑；选中链节=整绳；绳参数面板置顶；整绳受力只列前 2 节+合计防刷屏。
- ropeInfo.length 改实测跨距（显示伸长）；ropeTensions 下游链含末端悬挂物。

## 3.3.0 (2026-12-13)

M7 关系图线（教师反馈「两个物理量关系直接出函数图线」）。

- 实时 X-Y 图：17 个物理量任选 X/Y，暂停单步也采样；面板可折叠、移动端压缩。
- 关系函数扫描：16 条高中力学关系（v-t/v²-x/F-a/T-θ 等）参数扫描出函数曲线，ghost 虚线对比改参前后。
- facade `getPlot/openPlot/openSweep/QUANTITIES/RELATIONS/relationCurve`；MCP 新增 list_relations/relation_curve/get_rope/set_rope（18 tools）。

## 3.2.1 (2026-12-13)

移动端常见宽高无遮挡实证与修复：390×844 等 8 组宽高 iframe 审计（elementFromPoint+矩形相交）；canvas 高度全 CSS（内联 height 会压过媒体查询）；版本号/CHANGELOG/DEV_GUIDE §17.1 同步。

## 3.2.0 (2026-12-13)

移动端适配 + 按钮布局重构：≤1366 顶栏去重下沉底栏(17+2 键)；≤480 视图组第二行、徽标/数据面板让位；≤520 高隐藏数据面板、图线压缩；safe-area 适配；按钮位置 rationale 见 DEV_GUIDE §17。

## 3.1.0 (2026-12-13)

受力可视化与多选增强。

- **受力箭头等比缩放**：设置「受力比例」自动（按可见最大力适配 px/N）/手动滑杆；小力不再短到看不见。
- **受力比例尺**：画布左下新增参考力长度条（如"10 N"）+ 当前 px/N 标注，与 1 m 比例尺并列。
- **属性面板受力分析**：选中物体即列出每个力的大小(N)、方向(°)、ΣF 与平衡判定；多选时逐物体列出并给合计；100ms 节流刷新。
- **多选**：Shift+点选叠加/取消、Shift+空白拖拽框选；顶栏「多选」开关供移动端；多选后组拖拽/删除(Del)/复制(Ctrl+D)；`S.selection` 数组 + `S.selected` 主物体向后兼容。
- 投影模式隐藏多选开关；帮助增补三功能说明；DEV_GUIDE §16。

## 3.0.0 (2026-12-13) · 黑客松发布

M1–M5 全量落地并冻结。面向高中力学的离线物理实验平台 + AI 自学导师 + MCP/开发者平台。

- **M1**：空气阻力可控/理想化默认、能量条、镜头跟随+面板常驻、回正、首次引导、UI 大改、渲染插值（低倍速平滑）、移动端适配。
- **M2**：参数化题目模板+已知量标注+分步讲解、教学作图（静力学手动受力图）+检查、正交分解、课堂投影模式。
- **M3**：DeepSeek/OpenAI 兼容直连（key 仅本地/流式/分级/兜底）+自学任务单；内置 MCP server（14 tools 填配置即用）。
- **M4**：注册扩展+事件总线+`window.PhysicsLab` facade+docs/API.md+示例+MCP 演示脚本。
- **M5**：概念卡/自测/学习路径/实验报告；导入校验/视口裁剪/焦点陷阱。
- **工程**：54 项物理回归断言；CI test 门禁+Pages；文档齐备（API/DEMO_SCRIPT/USER_TEST/DEV_GUIDE 含交接§15）。
- 两紧急 bug 修复：受力箭头方向（接触法线符号）、斜面预览与生成位置一致（质心补偿）。

## 2.4.0 (2026-12-13)

M5 自学辅助 + 健壮性 + 性能 + 可访问性。

- **概念卡**：点击受力箭头弹出力的概念/公式/常见误区（7 力）；命中优先于静态 body、不抢非静态 body 选中。
- **自测题**：8 场景各 2 题，即时反馈+解析；全对自动标记学习路径进度。
- **学习路径**：自由落体→抛体→牛二→斜面→单摆→弹簧→碰撞→综合，localStorage 进度✓。
- **实验报告**：场景/理想化/选中物体 m·v·a·Eₖ·p·受力·ΣF 汇总，导出 .md / .html（含截图）。
- **健壮性**：deserialize 丢弃 NaN/Infinity 坐标、钳制 ±1e6、过滤非法多边形顶点；非法数据抛错。
- **性能**：drawBodies/drawForces 视口裁剪。
- **可访问性**：模态焦点陷阱（Tab 循环）、通用 data-close、Esc 关闭新模态。
- 自测/路径/报告入口置顶栏（常显、不遮挡）；tests/m5.test.mjs 4 断言（合计 54）；DEV_GUIDE §14。

## 2.3.0 (2026-12-13)

M4 开发者平台：扩展注册 + 事件总线 + 公共 facade + API 文档/示例/演示脚本。

- **注册扩展**：`registerPreset / registerTemplate / registerForceType`（校验+id 去重+返回卸载函数）；场景库/模板弹窗打开时重建，注册即生效。
- **事件总线**：`on/off/emit`，8 事件（preset/template/scene load/export、select、step、force:change、register）；插件回调异常隔离不拖垮主程序。
- **公共 facade** `window.PhysicsLab`：loadPreset/loadTemplate/getScene/serialize/deserialize/exportScene/bodies/byId/select/applyForce/setVelocity/step/play/pause/setAirDrag/setFrictionless + core/on/off/emit/register*。
- **文档/示例**：`docs/API.md`（三层复用/单位/注册/事件/facade/schema 契约）、`examples/plugin-example.mjs`（Node）、`examples/plugin-browser.js`（drop-in）、`scripts/mcp-demo.mjs`（MCP 苏格拉底演示）。
- **测试**：`tests/m4.test.mjs` 8 断言（合计 50）。
- DEV_GUIDE §13 M4 深化清单（D：渲染钩子/力计算器/插件加载器/TS 类型）。

## 2.2.0 (2026-12-13)

M3：AI 自学导师 + 内置 MCP server。开发指导增 §12 M3 攻坚清单（D）。

### M3 AI + MCP
- **AI 自学导师**：DeepSeek / OpenAI 兼容直连；baseURL/模型/Key 可配，Key 仅 localStorage；连接测试；SSE 流式对话；分级提示（提示/思路/解答，苏格拉底式）；无 Key/断网/跨域自动本地规则兜底。
- **自学任务单**：按当前预设/模板给"观察什么/为什么/试一试"。
- **内置 MCP server**（`mcp/server.mjs`）：零依赖 stdio JSON-RPC，复用 lab-core + headless Matter；14 tools（场景/模板/受力/运动学/施力/步进/理想化）；`mcp.config.example.json` 填配置即用；`tests/mcp.test.mjs` 端到端 5 断言。
- 序列化补 `body.id`，供 MCP/AI 按 id 引用物体。
- 修复 `hidden-panel` 全局生效（任务单/对话/讲解/约束行切换）；AI 输入框配色统一。

## 2.1.0 (2026-12-13)

M1 收尾 + M2 教学核心。开发指导外置到仓库根 [DEV_GUIDE.md](DEV_GUIDE.md)。

### M2 教学核心
- **参数化题目模板**：斜面(m/θ/μ)/平抛(v₀/h)/单摆(L/m/θ₀)，填参数生成场景+画布已知量标注+题目文本+分步讲解（数值实时重算）。`lab-core.TEMPLATES`。
- **教学作图（静力学手动受力图）**：双模式（仿真受力/教学作图）；拖拽画力、改名/删除；`matchForces` 检查对照真实受力 + `balanceOf` ΣF 平衡判定；作图不驱动仿真；`manualForces` 纳入序列化。
- **正交分解**：选中物体力沿水平/竖直虚线分解标 Fx/Fy；`decomposeAlong`。
- **课堂投影模式**：隐藏编辑 UI、放大数据与标注，Esc 退出。

### M1 收尾 / UI/UX
- 首次操作引导（双指平移/视角跟踪/回正等重点高亮）；场景库独立弹窗；设置面板可关闭+齿轮开关；撤销/重做外置左上。
- 物体尺寸/位置/角度可调（斜面/平台/方块/圆）；绳/杆/弹簧可点选改长度/劲度/阻尼。
- 低倍速渲染插值消除卡顿；移动端顶栏/模态适配。

### 修复
- **撤销跳回上一场景**：`loadPreset` 非静默加载补压"加载后"快照。
- **引擎内置 frictionAir 暗中阻尼**：清零下沉到 `lab-core.applyCustomForces`（网页/Node/MCP 单一来源）。

### 测试
- 37 断言（物理回归7 + 核心22 + M2 8），CI 门禁。

## 2.0.0 (2026-12-12)

全面升级。完整清单见 [docs/OPTIMIZATION.md](docs/OPTIMIZATION.md)（66 项，全部落地）。

### 紧急修复
- **受力分析支持力方向反转**：`collision.normal` 实际由 bodyB 指向 bodyA，旧代码两分支均取反，箭头指向支撑面内部。修正并经 Node 实证。
- **斜面预览框与实体错位**：`Bodies.fromVertices` 质心对齐导致 (w/6, h/6) 偏移，创建时补偿质心，像素级一致。

### 其他修复（14 项）
暂停时渲染/交互停摆、空格键冲突、重置丢弃用户场景、复制多边形变矩形、拖拽绕过 setStatic、释放瞬移 8px、约束锚点不随旋转、压缩弹簧不显示弹力、静摩擦不显示、力大小非真实牛顿、绳索链节不可选、版本号不一致、空气阻力纯装饰、输入无钳制。

### 新增
- 8 个高中力学教学场景预设
- 真实牛顿受力标注（接触冲量换算）+ 真实胡克弹簧 + 动力学反推张力
- 实时数据面板（m/v/a/Eₖ/p/F合/h）
- 运动轨迹、速度/加速度矢量、暂停单步
- 撤销/重做（Ctrl+Z/Y，50 步）
- 初速度 vx/vy、恒力 Fx/Fy 设置
- 场景自动保存（localStorage）、导出/导入 JSON、截图 PNG
- 创建预览尺寸/倾角标注、1m 比例尺、物体标签、聚焦与方向键微调

### 架构与工程
- 核心逻辑抽离 `src/lab-core.js`（UMD，浏览器/Node 共用，可单元测试）
- Matter.js 本地化 vendor + CDN 兜底 + 加载失败可见提示，完全离线可用
- 移除 Tailwind CDN，自写 CSS 设计系统
- 统一 Pointer Events，消除约 600 行 mouse/touch 重复逻辑
- 渲染性能：渐变缓存、阴影仅选中/悬停、面板/小地图 10Hz 节流、轨迹环形缓冲
- 可访问性：role=switch 键盘操作、aria-label、aria-live、prefers-reduced-motion
- 测试 25 断言（物理回归 7 + 核心逻辑 18）；CI 测试门禁通过才部署

## 1.2.0
移动端属性面板、右键菜单取消项、iPad 横屏适配、双版本说明书。

## 1.1.0
触摸事件支持、移动端底部工具栏与面板、响应式布局。

## 1.0.0
初始版本：基于 Matter.js 的物理模拟，桌面端完整功能。
