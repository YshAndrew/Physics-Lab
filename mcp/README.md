# Physics-Lab MCP Server

标准 MCP stdio server（JSON-RPC 2.0，零运行时依赖，Node ≥ 22），复用 `src/lab-core.js`，与网页共用同一套物理/单位/受力。任何 MCP 客户端（Claude Desktop/Code、Cursor、Cline、VS Code、Minis、自研 agent）填配置即用。

## 配置

```json
{
  "mcpServers": {
    "physics-lab": {
      "command": "node",
      "args": ["/abs/path/Physics-Lab/mcp/server.mjs"],
      "env": { "PHYSICS_LAB_BRIDGE_PORT": "8765" }
    }
  }
}
```

启动后 stderr 打印桥地址并写入 `<tmpdir>/physics-lab-bridge.json`；也可调用 `page {}` 或 `bridge_info {}` 查看。**浏览器打开 `http://127.0.0.1:8765/`**，页面顶部出现「🤖 MCP 已连接」后，工具调用会转发到页面真实引擎执行（画布实时可见）；未连接/断开时自动回退 headless 引擎，讲解/提问类工具返回 `delivered:false`。

页面由其他静态服务器托管时：在页面 URL 后加 `?bridge=http://127.0.0.1:8765&token=<token>`（CORS 已支持，`page {}` 返回 `connectUrl`）。

- 多标签页：**可见页面**接管桥，后台标签不抢；旧标签长轮询立即收到 409 转被动（`bridge_info` 返回活动页 `visible/focused/lastSeenAgoMs`）。
- 桥模式加载场景后**默认暂停**（`paused:true`），只有 `advance/run/step/teach.runMs` 会按可见节奏推进；等待提问时学生在聊天面板/讲解面板点「继续」或提交「举手提问」，工具返回 `{action:"continue"|"question"|"timeout"}`，Agent 应先回答 `question` 再继续。
- `teach` / `teach_step` 每次会清空上一步的标注与高亮（不传即清空）；`load_scene {keepOverlays:true}` 可保留聊天与覆盖层。

| 参数 / 环境变量 | 默认 | 说明 |
|---|---|---|
| `--port` / `PHYSICS_LAB_BRIDGE_PORT` | 8765 | 桥端口（占用自动 +1；`0`=随机） |
| `--host` / `PHYSICS_LAB_BRIDGE_HOST` | 127.0.0.1 | 监听地址 |
| `--no-bridge` | — | 关闭桥，仅 headless |
| `PHYSICS_LAB_BRIDGE_TOKEN` | 随机（写入信息文件并跨重启复用） | 固定 token |
| `PHYSICS_LAB_BRIDGE_TTL_MS` | 8000 | 判定页面断开的空闲超时 |
| `--help` | — | 用法 |

## ★ 简化调用层（AI 首选）

AI 讲题只需记 **11 个工具**：单位统一 SI、**x 向右、y 向上为正**；`body` 可写 label / id / 唯一子串（自动解析，歧义会列出候选）；写操作直接返回动作后的精简状态。

| tool | 作用 | 常用参数 |
|---|---|---|
| `page` | 看/开页面 | `{}`；`{open:true}` 自动打开并等待接管 |
| `catalog` | 列题库：预设/模板/关系函数/错题题库 | `{what?:"presets"\|"templates"\|"relations"\|"bank"}`；bank 返回 `id/title/topic/hasScene` |
| `load` | 一键加载（自动识别 preset/template/bank/scene） | `{id}`、`{id,params}`、`{id:"M#104"}`、`{scene}`；模板附 `problem/steps`；bank 附 `bank:{id,title,stem,answer,trap,errorType}` + `problem/answer/trap`；默认不回传整段 scene |
| `state` | 精简状态（物体/暂停/聊天/覆盖层） | `{}`；`{full:true}` 返回完整 scene；页面模式下 `chat.voice` 原样保留（ttsAvailable/ttsOn/speaking/asrAvailable/listening），并附 `chat.ttsOn` / `chat.listening` |
| `advance` | 推进/播放/暂停 | `{ms,speed?}`、`{steps}`、`{play:true\|false}` 三选一 |
| `inspect` | 受力 + 运动学 + 合力 `sumF` | `{body?, what?:"both"\|"forces"\|"kinematics"}` |
| `apply` | 恒力 / 初速度 / 理想化开关（支持批量） | 单个 `{body?, force:{x,y}N, velocity:{vx,vy}, ideal:{frictionless?,airDrag?}}`；批量 `{ops:[{body, force?:{x,y}, velocity?:{vx,vy}}, …]}`，可与单个 body/force/velocity/ideal 混用，`applied.ops` 逐项回执 |
| `curve` | 关系函数点列 | `{id, params?, n?}`（默认 60 点） |
| `teach` | 一个教学节拍（= teach_step 简化入口） | 消息+标注+高亮+聚焦+`runMs`动画+阻塞提问；`ask:{question, options?}` 与其快捷字段 `askQuestion/askOptions` 等价；所有 `bodyId` 模糊匹配 |
| `ask` | 聊天面板提问并阻塞 | `{question, options?, timeoutMs?}` |
| `build_scene` | 声明式自建场景（box/ball/ramp/pulley/绳/滑轮/地面） | `{bodies:[…], ground?, pulleys?, ropes?, dryRun?}`，米、y 向上，建完即加载并暂停 |

**最短教学流程**

```
page {}                                  # 看页面；没开则 page {open:true}
load {id:"tpl-ramp", params:{m:2,theta:30,mu:0.3}}
teach {title:"受力分析", step:1, total:3, text:"…",
       highlights:[{bodyId:"滑块"}], annotations:[{bodyId:"滑块", text:"受重力 mg"}],
       focus:{bodyId:"滑块", zoom:1.2}, askQuestion:"摩擦方向？", askOptions:["沿斜面向上","沿斜面向下"]}
advance {ms:500, speed:0.6}              # 也可直接写在 teach 的 runMs / runSpeed
inspect {body:"滑块"}                     # 一次拿齐 受力+运动学+合力
build_scene {bodies:[{type:"box",label:"板A",w:4,h:0.3,mass:2},
                     {type:"box",label:"块B",w:0.4,h:0.4,mass:1,x:-1.5,y:0.5,vx:4,friction:0.2}]}
```

`build_scene` 补充：`type` 还可为 `ramp`（`width/height/side:"left"|"right"`）、`pulley`（`r`）；物体可带 `vx,vy`（m/s）、`force:{x,y}`（N）、`mass`、`friction`、`angleDeg`、`static`；`ground` 默认光滑（`{friction:0.2}` 可改，`false` 关闭）；`knownLabels:[{text,x,y}]` 标已知量。

**错题题库（bank）直连**：`catalog {what:"bank"}` → `[{id,title,topic,hasScene}]`；`load {id:"M#104"}` 自动读取 `data/physics-bank/M104-scene.json`（按 server.mjs 位置解析，任意 cwd 可用），返回 `bank:{id,title,stem,answer,trap,errorType}`、`problem`（=stem）、`answer`、`trap`、`errorType`、`steps` 及加载后的精简状态（暂停）。无关联 scene 的 bank 题返回 `kind:"bank", loaded:false, scene:null` 和同一份题干/答案/易错点，**不会**改动当前场景。M#104 场景按题库条件校准：`g=10`、A 等效恒力 6N、B −5N；60Hz 仿真 60 步相对位移约 3.93m（半隐式积分误差），解析解 4.0m。

**简化层小贴士**：`apply {ops:[…]}` 可一次给多个物体设恒力/初速度（不用多次调用）；`load` / `load_scene` 会恢复场景自带的 `gravity`（自定义 g 如 `build_scene {gravity:10}` 不再被重置为 9.81）；`inspect` 的 `vx/ax` 与 x 同向（向右为正），`vy/ay` 已翻成 y 向上为正（向下为负）；`teach` 的 `action.force` 的 `fx/fy` 同样 y 向上为正（服务端换算成 Matter y 向下后交给 teach_step）。

**环境开关与预算（v3.32.0 起，headless 与页面桥同口径）**：
- `set_air_drag` 的 `perMass` 默认 `true`（与网页一致：`F_drag = -k·m·v`，二次模型 `-k·m·|v|·v`；传 `perMass:false` 则 `F=-k·v`），`inspect` / `query_forces` 与步进施力公式完全一致。`apply {ideal:{airDrag:{on,k,model,perMass}}}` 同样支持。
- `set_frictionless` 与 `set_air_drag` 是**有状态环境开关**：跨 `load_preset` / `load_template` 持续生效并作用于新场景所有刚体（`get_scene` 中 `friction` 为当前真实摩擦，关闭后恢复 `frictionBase`/原值）；`load_scene` 按场景自带 `scene.extra` 覆盖这两项环境状态。
- `step` / `run` / `advance` 单次预算上限：**1~3600 物理步**或 **1~60000 ms**，超出范围返回明确 `isError` 错误而非同步卡死，长过程请分批推进。

## 完整工具清单（40 个 = 简化层 11 + 原有 29，均可用）

- 场景：`list_presets / load_preset / list_templates / load_template / get_scene / export_scene / load_scene`
- 查询与驱动：`query_forces / get_kinematics / get_state / apply_force / set_velocity / step / run / set_paused / set_air_drag / set_frictionless / list_relations / relation_curve / get_rope / set_rope`
- 教学与讲解：`teach_step / ask_user / open_page / bridge_info / explain / highlight / annotate / focus`
- 简化层：`page / state / catalog / load / advance / inspect / apply / curve / teach / ask / build_scene`

字段细节见 `tools/list` 的 inputSchema，或 [docs/API.md](../docs/API.md) §9–§10。`explain {wait:true}` 会等用户点「继续」；`teach_step` 每次清空上一步标注/高亮。

## 自检与注意

```bash
npm test                      # 含 tests/mcp.test.mjs / mcp-bridge.test.mjs / simple-api.test.mjs
node mcp/server.mjs --help
```

- stdout 只输出 JSON-RPC，调试信息走 stderr；物理/单位一律走 lab-core。
- 桥默认只监听 127.0.0.1 且 `/bridge/*` 需 token；`--host 0.0.0.0` 仅用于可信局域网。
- 页面以 `file://` / `minis://` 直接打开（无桥注入）时不启动桥逻辑、不显示额外 UI。
- 修改 `src/` 后刷新页面即可（server 读实时文件，`cache-control: no-store`）。
