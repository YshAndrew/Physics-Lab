# Physics-Lab MCP Server

把物理实验室暴露为 MCP tools，任何支持 MCP 的 agent（Claude Desktop / 豆包 / Cursor 等）**填配置即用**。
零外部依赖：原生 JSON-RPC 2.0 over stdio，复用 `src/lab-core.js` + headless `matter-js`，与网页**同一套物理/单位/受力**。

## 填配置即用

把 `mcp.config.example.json` 的内容拷进客户端的 `mcpServers` 配置，**把 args 里的路径改成本仓库绝对路径**：

```json
{ "mcpServers": { "physics-lab": { "command": "node", "args": ["/abs/path/physics-lab/mcp/server.mjs"] } } }
```

相对路径写法（客户端支持 cwd 时）：`"args": ["mcp/server.mjs"], "cwd": "/abs/path/physics-lab"`。

## 工具清单

| tool | 作用 |
|---|---|
| list_presets / load_preset | 列出/加载 14 个教学预设 |
| list_templates / load_template | 列出/按参数加载题目模板（返回场景+题目+分步讲解） |
| get_scene / export_scene | 场景序列化（schema v2） |
| query_forces | 某物体真实受力（牛顿） |
| get_kinematics | 某物体运动学（SI） |
| apply_force / set_velocity | 设外加恒力(N)/速度(m/s) |
| step / run | 推进 n 步 / ms 毫秒 |
| set_air_drag / set_frictionless | 理想化开关 |
| list_relations / relation_curve | 关系函数库与曲线点列（"一个量变另一个量怎么变"出图） |
| get_rope / set_rope | 绳参数查询/调整（length/segLen/density/radius/mode/stiffness/damping） |

`bodyId` 可用物体 id 或 label（如 "滑块 m=2kg"）。

## 本地自检

```bash
npm test          # 含 tests/mcp.test.mjs：握手 + tools/list + load_preset + step + query_forces
# 或用官方 inspector：
npx @modelcontextprotocol/inspector node mcp/server.mjs
```

## 注意

- stdout 只输出 JSON-RPC；调试信息走 stderr（任何 console.log 会污染协议）。
- 物理/单位一律走 lab-core，禁止另写；Matter 坑见根目录 `DEV_GUIDE.md` §1。