# Physics-Lab v3.23.0 交接包

本包是本地工作区源码快照，不包含 `.git`、`node_modules`，未执行任何远端提交。

## 先读

1. `任务清单与状态.md`：已完成、BLOCKED、留 GPT Plus 与原因。
2. `改动说明.md`：架构、文件、提交和边界。
3. `测试结果摘要.md`：最终门禁与数值限制。
4. `logs/`：npm、Node、MCP、浏览器原始结果。

## 复现

```bash
cd Physics-Lab
npm ci
npm test
node scripts/mcp-demo.mjs
```

浏览器回归：

```bash
cd Physics-Lab/src
python3 -m http.server 8765
# 打开 http://127.0.0.1:8765/selftest.html
# 预期标题：SELFTEST 20/20
```

主应用：`http://127.0.0.1:8765/index.html`。函数图线 →「运行仿真扫描」可复验 Worker；实验报告 →「下载 .html」可复验真实表格。

## 回滚点（完整 Git 历史中）

- 原始基线：`3c3fe0c`
- M39：`9f33ead`
- M40：`4773783`
- M41：`881e79d`
- 最终版本/文档/交接：另有一个本地提交；zip 为其工作树快照。

## 注意

- μ>0 斜面扫描是唯一 BLOCKED 子项，已显式拒绝失真数据。
- 松弛绳只是显示层，不是重绳动力学。
- DeepSeek v4.1 flash 子代理接口不可用，未调用其他模型冒充。
