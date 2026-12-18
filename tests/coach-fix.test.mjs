import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

// 在 VM 内接入假 API 和工具，直接运行导师原有的异步循环，不发网络请求。
const src = fs.readFileSync(new URL("../src/agent-lab.js", import.meta.url), "utf8");
const requests = [], replies = [];
const ctx = {
  AbortController, window: {},
  document: { readyState: "loading", addEventListener() {}, getElementById: () => null },
  async fetch(url, options) {
    requests.push(JSON.parse(options.body).messages);
    const message = replies.shift();
    return { ok: true, json: async () => ({ choices: [{ message }] }) };
  },
  scene: "A", tool: async () => ({ ok: true })
};
vm.runInNewContext(src.replace("function initAll() {", [
  "window.run = runApiAgent;",
  "executeApiTool = (...args) => tool(...args);",
  "canvasBrief = () => scene;",
  "function initAll() {"
].join("\n")), ctx);
const { AgentLab: lab, run } = ctx.window;
const state = lab._internal.state;
const answer = content => ({ role: "assistant", content });
const calls = { role: "assistant", tool_calls: ["a", "b"].map(id => ({
  id, type: "function", function: { name: "simulate", arguments: "{}" }
})) };
replies.push(answer("答一"));
await run("问题一");
const saved = JSON.stringify(state.apiMessages);

// 第二个工具被停止后立刻重开一轮；过期的工具即使完成也不能回写。
function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}
const pending = deferred(), entered = deferred();
let count = 0;
ctx.tool = async () => {
  if (++count === 1) return { ok: true };
  entered.resolve(); return pending.promise;
};
replies.push(calls);
const interrupted = run("应取消");
await entered.promise;
lab.stop();
assert.equal(JSON.stringify(state.apiMessages), saved);
ctx.tool = async () => { throw new Error("模拟工具失败"); };
replies.push(calls);
await run("应失败");
assert.equal(JSON.stringify(state.apiMessages), saved);
ctx.tool = async () => { ctx.scene = "B"; return { ok: true }; };
replies.push(calls, answer("答二"));
await run("问题二");
pending.resolve({ late: true }); await interrupted;
assert.deepEqual(requests.at(-2).slice(1).map(m => m.content), ["问题一", "答一", "问题二"]);
assert.ok(requests.at(-1)[0].content.endsWith("[当前画布] B"));
assert.deepEqual(requests.at(-1).slice(-2).map(m => m.tool_call_id), ["a", "b"]);
replies.push(answer("答三"), answer("答四"));
await run("问题三");
assert.equal(state.apiMessages.length, 7);
await run("问题四");
assert.match(requests.at(-1)[1].content, /问题一.*答一/);
assert.deepEqual(requests.at(-1).slice(1).map(m => m.role),
  ["user", "assistant", "tool", "tool", "assistant", "user", "assistant", "user"]);
assert.equal(state.apiMessages.length, 4);
for (let i = 0; i < 8; i++) { replies.push(answer("长".repeat(1000))); await run("追问" + i); }
assert.equal(state.apiSummary.split("\n").length, 4);
assert.ok(state.apiSummary.length < 850);
replies.push(...Array(8).fill(calls));
const beforeLimit = JSON.stringify(state.apiMessages);
await run("超过调用上限");
assert.equal(JSON.stringify(state.apiMessages), beforeLimit);
lab.resetChat();
assert.equal(state.apiMessages.length, 0);
assert.equal(state.apiSummary, "");
assert.ok(state.quick.some(q => q.label.includes("传送带互动课")));
console.log("导师回归通过：中断、异常、过期回写、多工具配对、最新画布、历史裁剪、超限、重置");
