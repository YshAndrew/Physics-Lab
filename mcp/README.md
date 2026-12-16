# Physics-Lab MCP Server

把物理实验室暴露为 MCP tools。**标准 MCP stdio server（JSON-RPC 2.0），不绑定任何特定客户端**：Claude Desktop / Claude Code / Cursor / Cline / VS Code Copilot / Continue / Minis / 自研 agent 等任何支持 MCP 的客户端，填配置即用。
零运行时依赖：原生 JSON-RPC 2.0 over stdio，复用 `src/lab-core.js` + headless `matter-js`，与网页**同一套物理/单位/受力**。

## 两种模式（v3.24 实时桥）

| 模式 | 触发条件 | 行为 |
|---|---|---|
| **浏览器联动** | 浏览器打开了本 server 托管的页面（默认 `http://127.0.0.1:8765/`），或从其他静态地址带 `?bridge=…&token=…` 接入 | 工具调用转发给**页面里真实运行的引擎**执行：画布实时加载场景/播放/施力，并支持 `explain / highlight / annotate / focus` 讲解类工具，用户能看着 Agent 操作画布 |
| **headless 兜底** | 没有页面连接（或页面超时/断开），或 `--no-bridge` | 本进程内的 headless Matter 引擎执行，返回结构与以前完全一致；讲解类工具返回 `delivered:false` |

- 单一事实来源 = 页面里正在运行的 Matter 世界；页面回传的场景会同步进 headless 影子引擎，页面关掉后兜底状态仍与最后画布一致。
- 传输：`node:http` 本地桥（默认仅监听 127.0.0.1，随机 token，支持 CORS 预检），页面用长轮询接命令、POST 回执；无需 WebSocket、无需任何 npm 依赖。
- 多标签页：最新打开的页面接管桥（旧标签页显示未连接，不会轮流拿命令导致状态错乱）。
- 桥模式默认**暂停自动播放**：场景加载后不会自己跑，只有 `step` / `run` 会按可见节奏推进（确定性、可复现）；要交还给用户手动播放用 `set_paused {paused:false}`。

## 客户端配置（任意 MCP 客户端）

stdio 配置（各客户端字段名略有差异，核心都是 `command` + `args`）：

```json
{
  "mcpServers": {
    "physics-lab": {
      "command": "node",
      "args": ["/abs/path/to/Physics-Lab/mcp/server.mjs"],
      "env": { "PHYSICS_LAB_BRIDGE_PORT": "8765" }
    }
  }
}
```

> 需要 Node.js ≥ 22。Windows 路径写成 `C:\\path\\to\\Physics-Lab\\mcp\\server.mjs` 即可（或给 `command` 用完整 node 路径）。

### 让前台网页连上（任选一种）

1. **直接用 server 托管的页面（推荐）**
   打开 **`http://127.0.0.1:8765/`**（端口被占用时 server 会自动 +1，以实际打印为准）。页面顶部出现「🤖 MCP 已连接」徽标即可，不需要手动带 token（HTML 响应里已注入）。
   - 不知道端口/token？调用 MCP 工具 **`bridge_info`**，它会返回 `url` / `connectUrl` / `externalPageHint` / 是否已连接。
   - 客户端不显示 server 的 stderr？桥地址同时写入临时文件：`<系统 tmpdir>/physics-lab-bridge.json`（`{url, token, port, host, pid}`），可用 `PHYSICS_LAB_BRIDGE_INFO_FILE` 指定路径。
   - server 启动时 stderr 也会打印：`[physics-lab-mcp] bridge http://127.0.0.1:8765/?token=<token>`。
2. **页面由别的静态服务器托管**（例如 `npm run dev` → `http://localhost:3000`，或 `cd src && python3 -m http.server 8000`）
   在页面 URL 后追加查询参数即可跨源接入（桥已开启 CORS）：
   ```
   http://localhost:3000/index.html?bridge=http://127.0.0.1:8765&token=<token>
   ```
   `token` 与 `bridge` 地址从 `bridge_info` 返回的 `externalPageHint` 复制。
3. **直接打开 `src/index.html`（file:// 或 minis:// 等无参数方式）**：不启动桥逻辑、不显示额外 UI，手动使用完全不受影响。

之后 agent 的每次调用都会在画布上实时发生（加载场景、运动、施力、高亮、标注、镜头聚焦、讲解卡片），页面顶部还会滚出「AI：加载预设 · ramp-pulley」之类的操作摘要。

### 命令行参数 / 环境变量

| 参数 | 环境变量 | 默认 | 说明 |
|---|---|---|---|
| `--port N` | `PHYSICS_LAB_BRIDGE_PORT` | 8765 | 桥端口（占用自动 +1 重试；`0` = 随机端口，测试用） |
| `--host H` | `PHYSICS_LAB_BRIDGE_HOST` | 127.0.0.1 | 监听地址；`0.0.0.0` 可让局域网设备访问（注意 token 保护，仅可信网络使用） |
| `--no-bridge` | `PHYSICS_LAB_BRIDGE_DISABLE=1` | — | 关闭 HTTP 桥，只用 headless（纯计算场景） |
| — | `PHYSICS_LAB_BRIDGE_TOKEN` | 随机（写入信息文件并跨重启复用） | 固定 token；不指定时会复用信息文件里的旧 token，server 重启后已打开页面无需刷新即可重连 |
| — | `PHYSICS_LAB_BRIDGE_TTL_MS` | 8000 | 无长轮询在途时判定页面断开的超时 |
| — | `PHYSICS_LAB_BRIDGE_INFO_FILE` | `<tmpdir>/physics-lab-bridge.json` | 桥信息文件路径 |
| `--help` | — | — | 打印用法 |

## 工具清单（24 个）

### 场景 / 模板
| tool | 作用 |
|---|---|
| list_presets / load_preset | 列出/加载 14 个教学预设 |
| list_templates / load_template | 列出/按参数加载题目模板（返回场景+题目+分步讲解） |
| get_scene / export_scene | 场景序列化（schema v2） |

### 查询 / 驱动
| tool | 作用 |
|---|---|
| query_forces | 某物体真实受力（牛顿） |
| get_kinematics | 某物体运动学（SI） |
| apply_force / set_velocity | 设外加恒力(N)/速度(m/s) |
| step / run | 推进 n 步 / ms 毫秒（页面模式下按约 60 帧/秒可见播放；可加 `speed` 0.1~4 调慢/加快，如 `speed:0.5` 半速） |
| set_air_drag / set_frictionless | 理想化开关 |
| list_relations / relation_curve | 关系函数库与曲线点列 |
| get_rope / set_rope | 绳参数查询/调整 |

### 讲解类（仅页面连接时生效）
| tool | 参数 | 页面效果 |
|---|---|---|
| `explain` | `text, title?, step?, total?, sticky?, wait?, waitTimeoutMs?` | 页面左侧出现讲解面板（支持 `**粗体**` 与 `` `公式` ``），带 `step/total` 进度、`‹ ›` 上一步/下一步、折叠、关闭；非 sticky 约 6.5s 后淡出。**`wait:true` 时该调用阻塞，直到用户点击面板上的「继续 ▶」（或按 Enter）才返回 `{action:"continue"}`，超时返回 `{action:"timeout"}`**——用来把节奏交给用户、做真正的互动讲解。等待期间面板底部有「举手提问」输入框：学生提交后返回 `{action:"question", question:"…"}`，Agent 应当先回答这句再继续下一步（见 §讲解序列）|
| `highlight` | `bodyId, on?=true, color?, label?` | 物体加脉动描边光圈 + 标签 |
| `annotate` | `bodyId? / x,y, text, offsetX?, offsetY?, color?, clear?, replace?` | 物体旁挂标注气泡；**自动避让**讲解面板、属性面板、其他标注气泡与屏幕边缘（不叠字、不盖主体）；`clear:true` 清空，`replace:true` 先清空再加 |
| `focus` | `bodyId? / x,y, zoom?, follow?, duration?` | 镜头平滑聚焦；不传参数复位视野。讲解面板打开时自动把主体画面右移让位 |
| `set_paused` | `paused` | true 暂停 / false 恢复页面自动播放 |

### 桥信息（任何模式都可用）
| tool | 作用 |
|---|---|
| `bridge_info` | 返回页面 URL、connectUrl、外部静态页面接入提示、是否已连接（mode: browser/headless）、信息文件路径 |

`bodyId` 可用物体 id 或 label（如 `"滑块 m=2kg"`，数字 id 也可传字符串）。

### 推荐讲解序列（Agent 边操作边讲）

```
bridge_info {}                                                 # 拿页面地址；页面未开时提示用户打开
load_template {id:"tpl-ramp", params:{m:2,theta:30,mu:0.3}}   # 画布出题（自动暂停）
focus {bodyId:"滑块 m=2kg", zoom:1.2}                           # 镜头推近
highlight {bodyId:"滑块 m=2kg", label:"研究对象", color:"#ffb454"}
explain {title:"斜面滑块", step:1, total:4, sticky:true, wait:true, text:"**审题**：……"}  # 等用户点「继续 ▶」或提交提问
# 若返回 {action:"question", question:"为什么支持力不是 mg？"}，先解释这个问题，再继续下一步：
explain {title:"回答提问", text:"……", sticky:true}  # 不阻塞，讲完即可

run {ms:500, speed:0.5}                                        # 画布上慢速可见运动
query_forces {bodyId:"滑块 m=2kg"}                              # 读数
annotate {bodyId:"滑块 m=2kg", text:"N = mg·cos30° = 17.0 N"}
explain {step:2, ...}
```

## 本地自检

```bash
npm test          # 含 tests/mcp.test.mjs（headless）与 tests/mcp-bridge.test.mjs（桥：转发/串行/鉴权/CORS/bridge_info/断开回退）
node mcp/server.mjs --help
# 或用官方 inspector 调试：
npx @modelcontextprotocol/inspector node mcp/server.mjs
```

## 注意

- stdout 只输出 JSON-RPC；调试信息走 stderr（任何 console.log 会污染协议）。
- 物理/单位一律走 lab-core，禁止另写；Matter 坑见根目录 `DEV_GUIDE.md` §1。
- 安全：桥默认只绑 127.0.0.1 且 `/bridge/*` 需要 token；`--host 0.0.0.0` 时请仅在可信局域网使用。
- 页面托管的 `src/` 文件每次请求实时读取（`cache-control: no-store`），改了 `src/` 刷新即可；`mcp-bridge.js` 在 `index.html` 里带 `?v=` 版本号。
- 桥逻辑只在页面检测到注入配置或 `?bridge=…&token=…` 时启动，静态页面直接打开零副作用。
