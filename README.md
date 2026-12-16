# Physics Lab · 物理实验室

面向**高中力学**的交互式二维物理实验室，基于 Matter.js，浏览器直接运行，**零依赖、完全离线**。

🌐 **在线体验**：https://yshandrew.github.io/Physics-Lab/

## 快速开始

```bash
# 直接打开 src/index.html 即可使用（无需构建）
npm run dev                 # 或：npx serve src → http://localhost:3000
npm ci && npm test          # 全部回归测试
```

浏览器回归页：`cd src && python3 -m http.server 8765`，打开 `/selftest.html` 自动跑全部断言。

## 主要功能

- **力学实验室**：方块/圆球/斜面/平台/曲面/弹簧/杆/绳索自由搭建；拖拽、缩放、变换手柄、多选、撤销重做、场景导入导出与自动保存。
- **真实受力分析**：按接触冲量换算牛顿值（N、f、张力、弹力），箭头/自由体图/正交分解/ΣF 平衡校验；支持受力比例缩放。
- **理想绳与滑轮**：默认不可伸长轻绳，张力色带、绳材质切换、断裂、剪断；理想定滑轮与斜面滑轮连接体（阿特伍德、测 g 等预设）。
- **运动学可视化**：实时数据面板、轨迹、速度/加速度矢量、v–t 等关系图线、16 条关系函数与 9 类仿真实测扫描对比。
- **教学场景与题目**：14 个教学预设 + 参数化题目模板（斜面/平抛/单摆/圆弧槽），附已知量标注、题目与分步讲解、自测题、学习路径、实验报告（HTML/Markdown）。
- **AI 物理老师**：网页内右侧聊天面板（`src/agent-lab.js`），内置离线互动课与可选 DeepSeek/OpenAI 兼容 Key 的自由问答。
- **开发者接口**：`window.PhysicsLab` facade、事件总线、`registerPreset/Template/Relation/RopePreset` 扩展（见 [docs/API.md](docs/API.md)）。
- **亮/暗主题**：默认亮色，`?theme=dark` 切换；移动端/平板适配。

## MCP（让 AI 驱动画布）

内置零依赖 MCP stdio server（`mcp/server.mjs`，任意 MCP 客户端可用）。

```json
{ "mcpServers": { "physics-lab": { "command": "node", "args": ["/abs/path/Physics-Lab/mcp/server.mjs"] } } }
```

浏览器打开 **`http://127.0.0.1:8765/`**（server 自带托管页面），页面顶部显示「🤖 MCP 已连接」后，AI 的每次调用都会在画布上实时执行（加载场景、播放、标注、高亮、提问等）；未开页面时自动退回 headless 引擎。

AI 优先用 **11 个简化层工具**：`page / catalog / load / state / advance / inspect / apply / curve / teach / ask / build_scene`（统一 SI、y 向上、物体引用支持模糊匹配、写操作直返精简状态）。旧细粒度工具全部保留兼容。

详见 **[mcp/README.md](mcp/README.md)**。

## 项目结构

```
src/           应用（index.html、lab-core.js、mcp-bridge.js、agent-lab.js、selftest.html…）
mcp/           MCP server（server.mjs）与说明
tests/         Node 回归测试（npm test）
docs/          API、验收、用户测试、演示脚本、优化清单等
examples/      插件示例（Node / 浏览器）
DEV_GUIDE.md   开发指导与踩坑记录（贡献者必读）
CHANGELOG.md   版本记录
```

## 文档

| 文档 | 内容 |
|---|---|
| [mcp/README.md](mcp/README.md) | MCP 配置、实时桥、简化工具与调用流程 |
| [docs/API.md](docs/API.md) | 开发者 API / facade / 场景 schema / MCP 桥协议 |
| [DEV_GUIDE.md](DEV_GUIDE.md) | 开发契约、Matter 坑、攻坚记录 |
| [CHANGELOG.md](CHANGELOG.md) | 全部版本变更 |
| docs/DEMO_SCRIPT.md · USER_TEST.md · ACCEPTANCE.md · OPTIMIZATION.md · PITCH_QA.md | 演示脚本 / 测试任务卡 / 验收 / 优化 / 答辩 |

## 技术栈

Matter.js 0.20（本地 vendor）· 原生 JS/Canvas · 零构建 · Node 22 内置 assert 测试 · GitHub Pages（推送 `main` 且 `npm test` 通过后自动部署）

## License

MIT · AndrewYin
