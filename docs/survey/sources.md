# 来源与核验边界

调研时间：2026-12-02 至 12-03。需求原文是仓库 `human/design.md`；本次任务补充也是需求来源，但不回写 human 文件。R27 是用户给出的任务编号，当前工作树未找到 ROADMAP 文件，未伪造或修改 R27 状态。

## 源码快照

| 项目 | 本次版本依据 | 阅读方式与边界 |
| --- | --- | --- |
| DSH | [841f76d3c51966375ebed9b25512ebce4ac02079](https://github.com/deepseek-ai/deepseek-harness/tree/841f76d3c51966375ebed9b25512ebce4ac02079)，GitHub API 的 master tree；agent 包版本 `0.2.3-alpha.3` | 读取 GitHub tree 后按固定提交下载源码；没有完成全仓检出，也没安装运行。 |
| opencode | [b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9](https://github.com/anomalyco/opencode/tree/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9) | 当前仓库为 anomalyco/opencode；partial clone 取得 tree/HEAD，按固定提交读取源码。未完成全仓检出。当前路径是 `packages/core/`、`packages/tui/`，非旧 `packages/opencode/`。迁移另见[维护仓库记录](https://github.com/anomalyco/opencode/issues/16045)。 |
| Codex CLI | `~/research/LearnCodex/codex-src`，HEAD `be2951ea34f0d295ed0becf97079f92fa5f6950e` | 本机源码；读取时工作树 clean。只代表此快照，不称在线最新。没有运行模型、编译或上游测试。 |
| dsh-superagent | `~/research/DsHarness`，HEAD `8c32a9dc5d72c033816c6a8110b37f40cf94fba4` | 只读 package.json、`src/executor/dsh.ts`。包自身为 0.1.0，DSH peers 以 `^0.2.1-alpha.2` 为主，devDependencies 锁相应旧版。没有检查安装中的有效版本，不能据 manifest 断定实际运行版本。 |
| PRTS 研究 | `~/research/PRTS`，HEAD `379fc5f19893d2387a82d1107391fc03775ba3fd` | 只读 README、notes/02–04、phaseB/REPORT-main.md；数字以本次读到的报告草稿为准，不把 README 的简写当最终结论。 |
| Claude Code | 官方公开文档，读取日同本报告 | 闭源实现未审计，行为未现场测试；文档随版本变化，没有虚构文件:行。 |

[源码索引 source-index.tsv](source-index.tsv) 保存读取文件的路径、固定提交和 SHA-256。DSH/opencode 的哈希对应下载文本；Codex 对应本机文件。索引列的是取证文件，不意味着每份大文件都逐行审计。引用行号以表中提交为准。

## npm、许可证与只读本机参考

已读取 [npm agent 0.2.3-alpha.3 元数据](https://registry.npmjs.org/@deepseek-ai%2fdsh-agent/0.2.3-alpha.3)，返回 name/version/license 与源码一致。只证明单包已发布，未验证整套 peers 的安装、构建或兼容性。

DSH [根 LICENSE](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/LICENSE) 和 agent package.json 声明 MIT；opencode [根 LICENSE](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/LICENSE) 为 MIT。未完成逐包和传递依赖许可清单，尤其不将背景中的 BSD-3 说成所有包的统一许可。

本机参考位置：

- `~/research/DsHarness/src/executor/dsh.ts`：WorkerSlots 预留并发槽；DshExecutor 管持久 worker 会话、输入投递与恢复。包描述还列 GitHub/飞书主动来源，本次没有启动它们。
- `~/research/LearnCodex/notes/01-agents-md-and-context.md`、`02-codexbridge-thread-routing.md`、`03-compaction-algorithm.md`：用作定位线索。对照表的关键行为回到源码核验；未沿笔记操作其他仓库。
- `~/research/PRTS/README.md`、`notes/02-context-paging-literature.md`、`03-agent-communication.md`、`04-pass-by-reference.md`：提供静默缺页、审计成本、带版本引用的研究问题，不将其中所有二手论文数字重新背书。
- `~/research/PRTS/results/phaseB/REPORT-main.md`：标题明确为草稿；4032 个主阶段单元到终态，3415 有可用语义标签；人工 364 条待审。它明言不能宣布某策略胜出。Kaltist 仅据此设计有/无存根对照。

## 沙箱受阻与其他取证失败

**提交受阻**：`git add docs/survey last.md` 返回原文：

```text
fatal: Unable to create '/Users/prts/Projects/Kaltist/.git/worktrees/trial0-survey/index.lock': Operation not permitted
```

因此未暂存、未提交，完成标准中的“分支提交”尚未达到。没有尝试替换 index、改用其他工作树或绕过权限。文档内容、相对链接和源码哈希检查已完成；空暂存区的 `git diff --cached --check` 不作为验证证据。

**沙箱受阻**：辅助命令 `ps -Ao pid,etime,command` 返回原文 `zsh:1: operation not permitted: ps`。未取得进程清单，未完成“检查慢速 clone 进程状态”。未用文件大小或别的命令冒充进程检查通过，也未申请绕过沙箱。该项不影响已成功读取的固定提交源码。

其余失败不归因为沙箱：

- DSH 的 `main` tree 请求返回 `Not Found`；读取仓库元数据后确认默认分支为 `master`，再取正确 tree 成功。未确认 HEAD 前的 `rev-parse` 失败只是 clone 未完成。
- 全仓下载较慢。主动中止 DSH clone，返回 `fetch-pack: unexpected disconnect while reading sideband packet`（exit 130）；主动中止 opencode checkout，返回 `warning: Clone succeeded, but checkout failed.`（exit 130）。这两项是本次取消，不是权限拒绝。改为按 SHA 下载选定文件；其成功不算全仓检出成功。
- shell 第一次未引用含 `?` 的 tree URL，返回 `zsh:1: no matches found: ...`；加引号后重发。它是命令书写问题。
- 网页工具无法读取 `https://learn.chatgpt.com/docs/changelog.md`，返回 `URL https://learn.chatgpt.com/docs/changelog.md is not accessible via this tool.`；HTML changelog 可读。dot 的判断以直接产品文档为主，没有推断发布日期。
- 初次按旧路径读 Codex `core/src/codex.rs` 不存在；重新定位到 `core/src/session/turn.rs`。没有拿旧笔记路径假装源码已核验。

未运行项：上游测试、模型 API 试跑、UI/手机互联验收、OS 沙箱攻击测试、论文复现、npm 全包安装。它们不是本次文档任务的通过项。

## 对照表源码完整路径

| 编号 | 固定提交路径 |
| --- | --- |
| D1 | [packages/core/agent-loop/src/agent.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent-loop/src/agent.ts) |
| D2 | [packages/core/agent-loop/src/inbox.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent-loop/src/inbox.ts) |
| D3 | [packages/compaction/compaction-basic/src/index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/compaction/compaction-basic/src/index.ts) |
| D4 | [packages/compaction/compaction-basic/src/summarizer.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/compaction/compaction-basic/src/summarizer.ts) |
| D5 | [packages/core/tools/src/pipeline.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/pipeline.ts) |
| D6 | [packages/sandbox/sandbox-policy/src/index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/sandbox/sandbox-policy/src/index.ts) |
| D7 | [packages/sandbox/sandbox-local/src/index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/sandbox/sandbox-local/src/index.ts) |
| D8 | [packages/subagent/subagent/src/manager.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/manager.ts) |
| D9 | [packages/subagent/subagent/src/control.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/control.ts) |
| D10 | [packages/session/session-persistence-jsonl/src/storage.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/session/session-persistence-jsonl/src/storage.ts) |
| D11 | [packages/core/agent-loop/src/index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent-loop/src/index.ts) |
| D12 | [packages/core/agent/src/dispatch.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent/src/dispatch.ts) |
| D13 | [packages/llm/llm-pi-ai/src/adapter.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/llm/llm-pi-ai/src/adapter.ts) |
| D14 | [packages/client/ui-model-selection/src/client/ModelSelect.tsx](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-model-selection/src/client/ModelSelect.tsx) |
| D15 | [packages/llm/llm/src/types.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/llm/llm/src/types.ts) |
| D16 | [packages/client/ui-chat/src/client/chat/TurnUsagePanel.tsx](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-chat/src/client/chat/TurnUsagePanel.tsx) |
| D17 | [packages/llm/llm-pi-ai/src/stream.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/llm/llm-pi-ai/src/stream.ts) |
| D18 | [packages/core/agent/package.json](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent/package.json) |
| D19 | [packages/bundle/web-app/src/index.ts](https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/bundle/web-app/src/index.ts) |
| O1 | [packages/core/src/session/runner/index.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/runner/index.ts) |
| O2 | [packages/core/src/session/inbox.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/inbox.ts) |
| O3 | [packages/core/src/session/runner/step.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/runner/step.ts) |
| O4 | [packages/core/src/session/compaction.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/compaction.ts) |
| O5 | [packages/core/src/permission.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/permission.ts) |
| O6 | [packages/core/src/tool/plugin/subagent.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/tool/plugin/subagent.ts) |
| O7 | [packages/core/src/session/store.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/store.ts) |
| O8 | [packages/core/src/plugin/provider.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/plugin/provider.ts) |
| O9 | [packages/core/src/automation.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/automation.ts) |
| O10 | [packages/core/src/session/usage.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/usage.ts) |
| O11 | [packages/tui/src/component/prompt/index.tsx](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/tui/src/component/prompt/index.tsx) |
| O12 | [packages/app/src/providers/models/select-dialog.tsx](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/app/src/providers/models/select-dialog.tsx) |
| O13 | [packages/core/src/plugin.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/plugin.ts) |
| O14 | [packages/core/src/session/execution.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/execution.ts) |
| O15 | [packages/plugin/src/effect/plugin.ts](https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/plugin/src/effect/plugin.ts) |
| C1 | [codex-rs/core/src/session/turn.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/session/turn.rs) |
| C2 | [codex-rs/core/src/compact.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/compact.rs) |
| C3 | [codex-rs/rollout/src/recorder.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/rollout/src/recorder.rs) |
| C4 | [codex-rs/core/src/sandboxing/mod.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/sandboxing/mod.rs) |
| C5 | [codex-rs/core/src/tools/handlers/multi_agents_v2](https://github.com/openai/codex/tree/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/tools/handlers/multi_agents_v2) |
| C6 | [codex-rs/core/src/session/rollout_reconstruction.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/session/rollout_reconstruction.rs) |
| C7 | [codex-rs/hooks/src/events/mod.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/hooks/src/events/mod.rs) |
| C8 | [codex-rs/model-provider-info/src/lib.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/model-provider-info/src/lib.rs) |
| C9 | [codex-rs/protocol/src/protocol.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/protocol/src/protocol.rs) |
| C10 | [codex-rs/tui/src/chatwidget.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/tui/src/chatwidget.rs) |
| C11 | [codex-rs/skills/src/loading.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/skills/src/loading.rs) |
| C12 | [codex-rs/core/src/session/mcp.rs](https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/session/mcp.rs) |
