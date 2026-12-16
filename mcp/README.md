# Physics-Lab MCP Server

把物理实验室暴露为 MCP tools。**标准 MCP stdio server（JSON-RPC 2.0），不绑定任何特定客户端**：Claude Desktop / Claude Code / Cursor / Cline / VS Code Copilot / Continue / Minis / 自研 agent 等任何支持 MCP 的客户端，填配置即用。
零运行时依赖：原生 JSON-RPC 2.0 over stdio，复用 `src/lab-core.js` + headless `matter-js`，与网页**同一套物理/单位/受力**。

## ★ 简化调用层（首选，v3.27；旧工具全部保留兼容）

AI 讲题时只需要记 **11 个工具**：参数少、返回小、单位统一、物体引用不挑写法。

**统一约定（仅简化层）**：坐标/速度/加速度/力全部用 SI 且 **x 向右、y 向上为正**（m、m/s、m/s²、N）；`body` 可写完整 label、id 或唯一子串（如 `"木板"`、`"B"`、`"2kg"`），内部自动解析，报错会列出当前可用物体。每个写操作都直接返回动作后的精简状态，不用再多调一次查询。

| tool | 作用 | 常用参数 |
|---|---|---|
| `page` | 看/开页面 | `{}` 查看；`{open:true}` 自动打开并等接管 |
| `catalog` | 列题库：预设 / 模板（含参数表）/ 关系函数 | `{what?:"presets"\|"templates"\|"relations"}` |
| `load` | 一键加载并返回加载后的精简状态 | `{id}` 自动识别 preset/template；`{scene}` 自定义场景；模板附带 `problem/steps`；默认不回传整段 scene，`{returnScene:true}` 才回 |
| `state` | 精简状态（物体/暂停/聊天/覆盖层） | `{}`；`{full:true}` 返回完整 scene |
| `advance` | 推进仿真并返回运动状态 | `{ms, speed?}` 播放 / `{steps}` 步数 / `{play:true\|false}` 三选一 |
| `inspect` | 受力 + 运动学 + 合力（SI，y 向上） | `{body?, what?:"both"\|"forces"\|"kinematics"}` |
| `apply` | 恒力 / 初速度 / 理想化开关 | `{body?, force:{x,y}, velocity:{vx,vy}, ideal:{frictionless?,airDrag?}}` |
| `curve` | 关系函数曲线点列 | `{id, params?, n?}`（默认 60 点） |
| `teach` | 教学复合节拍（= teach_step 简化入口） | 同 `teach_step`，但所有 `bodyId` 支持模糊匹配；快捷字段 `runMs / runSpeed / askQuestion / askOptions` |
| `ask` | 聊天面板提问并阻塞等回答 | `{question, options?, timeoutMs?}`（`q / opts` 别名） |
| `build_scene` | 声明式自建场景（板块/传送带/连接体/斜面/滑轮/绳） | `{bodies:[…], ground?, pulleys?, ropes?, dryRun?}`，单位米、y 向上，建完即加载并暂停 |

**最短教学流程**
```
page {}                                    # 看页面；没开则 page {open:true}
load {id:"tpl-ramp", params:{m:2,theta:30,mu:0.3}}      # 自动识别模板，返回题面+步骤+物体列表
teach {title:"受力分析", step:1, total:3, text:"…",
       highlights:[{bodyId:"滑块"}], annotations:[{bodyId:"滑块", text:"受重力 mg"}],
       focus:{bodyId:"滑块", zoom:1.2},
       askQuestion:"摩擦方向？", askOptions:["沿斜面向上","沿斜面向下"]}
advance {ms:500, speed:0.6}                # 也可写在 teach 的 runMs/runSpeed
inspect {body:"滑块"}                       # 受力+运动学+合力 一次给齐
build_scene {bodies:[{type:"box",label:"板A",w:4,h:0.3,mass:2},
                     {type:"box",label:"块B",w:0.4,h:0.4,mass:1,x:-1.5,y:0.5,vx:4,friction:0.2}]}
```
`build_scene` 说明：地面默认光滑（`ground:{friction:0.2}` 可改、`ground:false` 关闭）；ramp `side:"left"`（默认高端在左、向右下倾斜）/`"right"`；物体可带 `vx,vy`（m/s）、`force:{x,y}`（N）、`mass`（kg）、`friction`、`angleDeg`、`static`；`pulleys:[{a:"label",b:"label"}]`、`ropes:[{a:"label",b:"label",aOffset?,bOffset?,end?}]`、`knownLabels:[{text,x,y}]`。

> 已有的 29 个细粒度工具保持原样（字段与返回结构不变），可继续使用；`explain / highlight / annotate / focus / teach_step / ask_user / get_state / open_page / bridge_info` 等仍按下方文档工作。简化层在页面未连接时会明确返回 `mode:"headless"` + `note`。

## 两种模式（v3.25 实时桥 + 网页内 AI 老师）

| 模式 | 触发条件 | 行为 |
|---|---|---|
| **浏览器联动** | 浏览器打开了本 server 托管的页面（默认 `http://127.0.0.1:8765/`），或从其他静态地址带 `?bridge=…&token=…` 接入 | 工具调用转发给**页面里真实运行的引擎**执行：画布实时加载场景/播放/施力；页面右侧自带 **AI 物理老师聊天面板**（`agent-lab.js`），`teach_step / ask_user` 会在聊天面板里显示老师消息/选项并等待学生回答 |
| **headless 兜底** | 没有页面连接（或页面超时/断开），或 `--no-bridge` | 本进程内的 headless Matter 引擎执行，返回结构与以前完全一致；讲解/聊天类工具返回 `delivered:false` |

- 单一事实来源 = 页面里正在运行的 Matter 世界；页面回传的场景会同步进 headless 影子引擎，页面关掉后兜底状态仍与最后画布一致。
- 传输：`node:http` 本地桥（默认仅监听 127.0.0.1，随机 token，支持 CORS 预检），页面用长轮询接命令、POST 回执；无需 WebSocket、无需任何 npm 依赖。
- 多标签页与可见性：**可见页面**接管桥；后台标签页不会抢走活动页，旧标签页的长轮询会立即收到 `409` 并转为被动，等它切回前台再重新接管。`bridge_info` 返回活动页的 `title / visible / focused / lastSeenAgoMs`，不再出现“连到了用户看不见的旧标签页”。
- 聊天与提问通道：页面右侧「AI 物理老师」面板同时服务网页内学生和外部 MCP Agent。外部 Agent 调 `ask_user` / `teach_step {ask}` 时，问题和选项会出现在这个聊天面板，学生的回答/选项会作为工具返回值。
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

## 完整工具清单（40 个 = 简化层 11 + 原有细粒度工具 29，均可用）

### 首选：教学复合工具（把 6~8 次调用压缩成 1 次）
| tool | 作用 |
|---|---|
| **teach_step** | 一次调用 = 一个教学节拍：`message` 老师消息（进聊天面板）+ `annotations` 气泡 + `highlights` 高亮 + `focus` 镜头 + 可选 `action`（`force` 设恒力 → `run {ms,speed}` 可见播放动画）+ 可选 `ask {question,options}` **阻塞等学生回答**。返回 `{answer}`。传 `askAt:"before"` 可先问后动；`annotations:[]` 清空气泡；`explain:true` 可选保留左侧讲解卡。 |
| **ask_user** | 只提问不动画布：`{question, options?, allowText?, timeoutMs?, message?}`，阻塞直到学生点选项/输入或超时，返回 `{action,text,index}`。 |
| **get_state** | 精简状态（远小于 `get_scene`）：主要物体位置/速度/加速度、暂停/运行、聊天是否打开/等待回答、当前互动课阶段、覆盖层计数。 |
| **open_page** | 自动用系统默认浏览器打开 `connectUrl` 并等待页面接管；已连接时直接返回 `alreadyOpen:true`。`dryRun:true` 只返回 URL（测试用）。 |

**最小教学流程（Agent 只需 3 类调用）：**
```
open_page {}                                                  # 用户没看到页面时：一次打开并等接管；已连接则 alreadyOpen
teach_step { text:"审题：…", annotations:[…], focus:{…}, ask:{question:"工件相对带向哪滑？", options:["向下","向上"]} }
teach_step { text:"…", action:{force:{bodyId:"滑块",fx:10,fy:0}, run:{ms:800,speed:0.6}}, ask:{question:"…", options:[…]} }
```
每次 `teach_step` 已完成：讲解消息 + 标注/高亮/聚焦 + 动力学动画 + 等学生回答。不必再分别调用 `annotate / highlight / focus / apply_force / run / explain(wait) / ask_user`。

### 场景 / 模板
| tool | 作用 |
|---|---|
| list_presets / load_preset | 列出/加载 14 个教学预设 |
| list_templates / load_template | 列出/按参数加载题目模板（返回场景+题目+分步讲解） |
| get_scene / export_scene | 场景序列化（schema v2）；`get_state` 更适合 Agent 快速看状态 |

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
| **`teach_step`** | 见上「教学复合工具」；**需要边讲边操作边提问时的首选**，消息走聊天面板 |
| **`ask_user`** | 见上；学生回答走聊天面板 |
| **`get_state`** | 见上；快速读取精简状态 |
| `explain` | `text, title?, step?, total?, sticky?, wait?, waitTimeoutMs?` | 页面左侧出现讲解面板（支持 `**粗体**` 与 `` `公式` ``），带 `step/total` 进度、`‹ ›` 上一步/下一步、折叠、关闭；非 sticky 约 6.5s 后淡出。**`wait:true` 时该调用阻塞，直到用户点击面板上的「继续 ▶」（或按 Enter）才返回 `{action:"continue"}`，超时返回 `{action:"timeout"}`**——保留给需要“左侧讲解卡”的场景；普通教学优先用 `teach_step` 的聊天消息。等待期间面板底部有「举手提问」输入框：学生提交后返回 `{action:"question", question:"…"}`，Agent 应当先回答这句再继续下一步（见 §讲解序列）|
| `highlight` | `bodyId, on?=true, color?, label?` | 物体加脉动描边光圈 + 标签 |
| `annotate` | `bodyId? / x,y, text, offsetX?, offsetY?, color?, clear?, replace?` | 物体旁挂标注气泡；**自动避让**讲解面板、属性面板、其他标注气泡与屏幕边缘（不叠字、不盖主体）；`clear:true` 清空，`replace:true` 先清空再加 |
| `focus` | `bodyId? / x,y, zoom?, follow?, duration?` | 镜头平滑聚焦；不传参数复位视野。讲解面板打开时自动把主体画面右移让位 |
| `set_paused` | `paused` | true 暂停 / false 恢复页面自动播放 |

### 桥信息（任何模式都可用）
| tool | 作用 |
|---|---|
| `bridge_info` | 返回页面 URL、connectUrl、外部静态页面接入提示、是否已连接（mode: browser/headless）、**活动页面元数据 `page:{cid,title,visible,focused,lastSeenAgoMs,fresh}`**、等待/队列数、信息文件路径 |
| `open_page` | 打开/唤起可见页面；`{force?, waitMs?, dryRun?}` |

`bodyId` 可用物体 id 或 label（如 `"滑块 m=2kg"`，数字 id 也可传字符串）。

### 推荐讲解序列（旧版细粒度工具仍可用）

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
