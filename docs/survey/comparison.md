# 实现对照

**DSH 足以作为第一版底座。差异主要在交互、扩展契约和验收，不在是否有 agent loop。** 本表是源码阅读结果，不是横向性能排名。源码固定在 [sources.md](sources.md) 的提交；DSH 与 opencode 为本次远端快照，Codex 为本机快照。Claude Code 全部标记为“公开文档”，未读取闭源实现、未现场复现行为。

为了便于阅读，四家拆成两张同维度表。源码链接文字给出文件名；链接本身含完整仓库路径和提交。目录级证据只表示相应模块存在，不代表所有配置都启用。

## DSH 与 opencode

| 维度 | DSH（上游，非本机封装） | opencode（现为 anomalyco/opencode） |
| --- | --- | --- |
| agent loop | `turn()` 循环调用 `preStep()`/`step()`，组装上下文、采样、执行工具、写步骤事件；工具结果可触发后续步骤。[agent.ts:285–422][D1]、[pipeline.ts][D5] | Effect 服务把 drain、模型准备、单步流与工具执行分开；单步返回 Completed/Retry/RecoverFull 等结果，带是否续跑标志。[runner/index.ts][O1]、[runner/step.ts][O3] |
| 上下文与压缩 | tokenMeter 测压力；pre-step/模型切换/溢出进入 compaction；摘要替代部分 surface，保留来源事件引用。不是删除所有原始会话记录。[compaction-basic/index.ts][D3]、[summarizer.ts][D4] | 自动/溢出/手动摘要，保留近期原文；支持提前后台生成摘要，到阈值才换入，减少中途破坏缓存前缀。[compaction.ts:310–480][O4]。配置决定是否开启。 |
| 工具与权限/沙箱 | 工具管线经过 policy、ask、guard、执行封装；缺审批通道时 ask 拒绝。文件策略与本地 runner 分开，Linux bwrap/landlock、macOS Seatbelt、Windows ACL/restricted token。[pipeline.ts:255、511][D5]、[sandbox-policy][D6]、[sandbox-local:170][D7]。没有在本机验收隔离。 | action/resource 规则求值 allow/ask/deny，审批与 unattended 策略独立。[permission.ts:208–326][O5]。这些代码不能证明 OS 级隔离；所读路径中通用内核沙箱未证实。 |
| 子 agent 与调度 | manager 管子会话、激活与生命周期；控制协议有 prompt(queue/steer)、interrupt、selectModel。[manager.ts][D8]、[control.ts:17][D9]。本机封装另有 WorkerSlots，不把它算入核心。[本机来源](sources.md) | subagent 工具创建/复用子 Session，检查深度和权限，模型可显式选择或继承。[tool/plugin/subagent.ts:82–170][O6]。不据此宣称无限并发或自动隔离工作树。 |
| 会话持久化与恢复 | Session 事件驱动；JSONL 后端有连续追加、租约/所有权和 torn-tail 修复，agent-loop 恢复时补中断收尾事件。[storage.ts:187、322][D10]、[agent-loop/index.ts:805][D11]。恢复记录不等于撤销已执行工具。 | Store 在数据库中保存消息和执行 claim；inbox 有重启唤醒标记，执行器处理恢复。[store.ts][O7]、[inbox.ts][O2]、[execution.ts][O14]。崩溃后外部操作恰好一次未证实。 |
| 主动性/事件触发 | Cordis scoped events；`steer` 可唤醒，`inject` 只插入而不主动唤醒。[dispatch.ts][D12]、[agent.ts:168–185][D1]。外部 GitHub/飞书监听属于本机封装；上游此处未证实完整常驻调度产品。 | 当前源码已有 Automation，含定时/cron/event 分支、MCP 订阅，SQLite lease 选单个 scheduler。[automation.ts:124、194][O9]。未启动或创建任何自动化。 |
| 多 provider 与切换 | llm 抽象和 pi-ai 适配；界面按 provider 分组列模型，读取宿主能力。[llm-pi-ai/adapter.ts][D13]、[ModelSelect.tsx][D14]。pre-step 捕获当步模型；换模型可能先压缩。[D1][D3] | provider 插件表含 OpenAI、Bedrock、Ollama、OpenRouter 等；图形端有统一模型选择器。[plugin/provider.ts][O8]、[select-dialog.tsx][O12]。具体端点的兼容性仍需实测。 |
| 流式与中途插话 | `steer()` 写 next-step，`followup()` 写 next-turn；preStep claim 后进上下文，cancel 另走 AbortSignal。[agent.ts:168–195、285][D1]、[inbox.ts:195][D2]。已证实宿主步骤边界插话；本机旧版与全部前端入口未证实。 | TUI submit 默认 steer，另有 queue 命令；runner 的步骤边界只取 steer，回合边界才取排队 prompt。[prompt/index.tsx:477、1155][O11]、[runner/index.ts:39][O1]。不等于改写正在生成的同一请求。 |
| token/cache 统计 | TokenUsage 的 input 是未缓存输入，与 cache read/write 分列；TurnUsagePanel 展示总量与命中率。pi-ai 在值为 0 时省略缓存字段，不能把缺失当精确 0。[types.ts:175][D15]、[TurnUsagePanel.tsx:31][D16]、[stream.ts:24][D17] | Usage 归一化 input/output/reasoning/cache read/write；成本优先取端点报告，否则按目录价估算。当前 helper 将缺失计数变成 0，Kaltist 不应照搬该未知值语义。[usage.ts:9–56][O10] |
| 插件/扩展机制 | Cordis 服务、scoped events/waterfall；公开 npm exports；web bundle 组装服务。可组合运行与前端，不需先 fork。[dispatch.ts][D12]、[agent/package.json][D18]、[web-app/index.ts][D19] | Plugin host 按作用域加载 Effect 插件；有 provider/工具扩展及 GUI bundle 支持。[plugin.ts][O13]、[effect/plugin.ts][O15]。没有把旧版 JS hook API 当现版契约。 |
| 前端形态 | Web app bundle，模型选择和聊天用量为独立 React 组件。[web-app/index.ts][D19]、[ModelSelect.tsx][D14]、[TurnUsagePanel.tsx][D16]。本次未截图验收暗色外观。 | TUI 与图形 app 有各自输入/模型选择组件。[prompt/index.tsx][O11]、[select-dialog.tsx][O12]。用户喜欢的像素风应作为设计参考，不能推断所有前端都采用它。 |

## Codex CLI 与 Claude Code

| 维度 | Codex CLI（本机源码快照） | Claude Code（闭源；以下均为公开文档） |
| --- | --- | --- |
| agent loop | `run_turn` 在循环中组装 history、发 sampling request，按工具续跑或待处理输入决定下一轮。[session/turn.rs:417–600][C1] | 收集上下文→行动→验证的循环，工具用于实际读写和执行。[How Claude Code works](https://code.claude.com/docs/en/how-claude-code-works#the-agentic-loop)。内部调度算法未证实。 |
| 上下文与压缩 | 本地摘要按预算保留近期用户文本，再添摘要；另有远端压缩分支。活跃 history 与 rollout 分离，不宜称为简单 LRU。[compact.rs:686][C2]、[session/turn.rs:1407][C1]、[recorder.rs][C3] | 接近容量时摘要；CLAUDE.md 保存长期规则，auto memory 保存经验。摘要仍可能丢早期细节。[工作原理](https://code.claude.com/docs/en/how-claude-code-works)、[memory](https://code.claude.com/docs/en/memory)。内部保留/淘汰规则未证实。 |
| 工具与权限/沙箱 | 工具执行构造带 sandbox、filesystem/network policy 的执行环境；macOS Seatbelt 和 Windows restricted token 等分支。[sandboxing/mod.rs][C4]。审批是否允许与 OS 能否执行不是同一判断。 | Bash 沙箱用 macOS Seatbelt、Linux/WSL2 bubblewrap，网络经代理；并非所有工具都因此隔离。[sandboxing](https://code.claude.com/docs/en/sandboxing)。未运行平台验收。 |
| 子 agent 与调度 | v2 工具提供 spawn、send_message、followup_task、wait、interrupt；followup 会触发回合，普通消息语义另分。[multi_agents_v2/][C5]。可用性受版本/配置影响。 | 子 agent 有独立上下文、系统提示和工具范围；后台 agents、团队为另列能力。[sub-agents](https://code.claude.com/docs/en/sub-agents)。不能将所有机制视为同一调度器。 |
| 会话持久化与恢复 | RolloutRecorder 写 JSONL，恢复时重建会话 history；日志有专门持久化筛选策略。[recorder.rs][C3]、[rollout_reconstruction.rs][C6]。不是所有流式 UI 事件都永久保存。 | 会话支持继续/恢复，公开命令有 `--continue`、`--resume`。[sessions](https://code.claude.com/docs/en/sessions)、[model-config](https://code.claude.com/docs/en/model-config)。内部事务一致性未证实。 |
| 主动性/事件触发 | hooks 枚举 session_start、user_prompt_submit、pre/post_tool_use、stop、interrupt、compact 等。[hooks/events/mod.rs][C7]。这些是生命周期事件；独立常驻云调度不能由 CLI 这些文件推出，dots 另见 [dot.md](dot.md)。 | 生命周期 hooks 在指定事件运行命令/其他处理器。[hooks](https://code.claude.com/docs/en/hooks)。此表未进一步核验所有定时、远程和长期后台产品能力，标为未证实。 |
| 多 provider 与切换 | ModelProviderInfo 含 base_url、env_key 等配置；run_turn 有模型切换及压缩路径。[model-provider-info/src/lib.rs][C8]、[turn.rs][C1]。不保证任意非兼容 API 都可直接接入，也未证实 CLI 中一键切所有渠道。 | `/model` 切模型；支持 Anthropic、Bedrock、Google、Foundry 等部署路径及网关。[model-config](https://code.claude.com/docs/en/model-config)、[llm-gateway](https://code.claude.com/docs/en/llm-gateway)。任意 GPT/DeepSeek 协议和 UI 热切渠道未证实。 |
| 流式与中途插话 | TUI 有输入队列；core 在下一 sampling 前 drain pending input，压缩后有特定延迟规则。[chatwidget.rs][C10]、[turn.rs:417–440][C1]。此路径证实步骤间续输入，不证明同一请求内实时改 prompt。 | 工作中 Enter 排队；工具调用完成后消息可在同一回合进入下一步。[interactive-mode](https://code.claude.com/docs/en/interactive-mode#queue-messages-while-claude-works)。具体发送时机依所处阶段，不能统一叫立即生效。 |
| token/cache 统计 | TokenUsage 含 input、cached_input、cache_write、output、reasoning；TokenUsageRecord 同时给 request/turn/thread 口径。[protocol.rs:2233–2265][C9]。不能把各层累计值相加。 | OpenTelemetry token.usage 分 input、output、cacheRead、cacheCreation；input 不含缓存读写。[monitoring-usage](https://code.claude.com/docs/en/monitoring-usage)。不是“每个 UI 默认显示 cache hit”证据。 |
| 插件/扩展机制 | Skills loader、MCP runtime 和 hooks 是独立扩展面；插件与服务端目录也有实现。[skills/loading.rs][C11]、[session/mcp.rs][C12]、[C7] | 插件可打包 skills、agents、hooks、MCP，当前文档还列 JS hooks module/mod。[plugins](https://code.claude.com/docs/en/plugins/overview)。公开打包契约不暴露闭源 agent loop。 |
| 前端形态 | 本项是终端 TUI；App、浏览器和 dots 不自动计入 CLI。[tui/chatwidget.rs][C10] | 官方列终端、IDE、桌面、浏览器形态。[overview](https://code.claude.com/docs/en/overview)。本文不将文档列表视为每个平台已现场验证。 |

## 双工与统计的验收边界

**第一版把“双工”定义为：输出不中断时仍可接收输入，并清楚标记其生效边界。** DSH 和 opencode 的队列实现都可作为起点。[D1][D2][O1][O11]

1. `queue`：完成当前回合后再开始；`steer`：下一安全步骤读取；`interrupt`：取消当前工作，再明确决定保留哪些输入。三者不能共用模糊的“发送成功”。
2. 推理与非推理模型都经过 provider 适配。DSH 的 pi-ai translator 分别映射思考、文本、工具事件；推理模型不能因此被假定支持同一在途请求修改。协议是否支持原生 mid-turn steering，须按端点能力单独核验。[D17] 本次没有验证该能力，不作“所有 API 都不支持”的断言。
3. 将插话延迟拆成“UI 接收→持久化”“持久化→进入上下文”“进入上下文→有响应”。测试流式正文、推理阶段、长工具调用、压缩、取消与重连。日志应证明消息恰好认领一次；工具副作用另测幂等。
4. 缓存率建议定义为 `cacheRead / (uncachedInput + cacheRead + cacheWrite)`；只有字段齐全且分母大于 0 才显示。来源是 DSH 的互斥输入桶定义 [D15]。不把缓存命中 token 比例说成请求命中率；上下文占用与累计计费量分开。
5. 保存 provider 原始用量与归一化结果。缺失标“未知”，估算标“估算”；中断流未返回 usage 时不能写 0。跨渠道切换后分请求记账；推理 token 是否包含在 output 内由适配器声明。[D15][D17][O10][C9]

以上编号是 Kaltist 的验收提案，尚未执行。

<!-- 固定提交的源码引用；完整路径索引见 sources.md。 -->
[D1]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent-loop/src/agent.ts
[D2]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent-loop/src/inbox.ts
[D3]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/compaction/compaction-basic/src/index.ts
[D4]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/compaction/compaction-basic/src/summarizer.ts
[D5]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/tools/src/pipeline.ts
[D6]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/sandbox/sandbox-policy/src/index.ts
[D7]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/sandbox/sandbox-local/src/index.ts
[D8]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/manager.ts
[D9]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/subagent/subagent/src/control.ts
[D10]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/session/session-persistence-jsonl/src/storage.ts
[D11]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent-loop/src/index.ts
[D12]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent/src/dispatch.ts
[D13]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/llm/llm-pi-ai/src/adapter.ts
[D14]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-model-selection/src/client/ModelSelect.tsx
[D15]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/llm/llm/src/types.ts
[D16]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/client/ui-chat/src/client/chat/TurnUsagePanel.tsx
[D17]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/llm/llm-pi-ai/src/stream.ts
[D18]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/core/agent/package.json
[D19]: https://github.com/deepseek-ai/deepseek-harness/blob/841f76d3c51966375ebed9b25512ebce4ac02079/packages/bundle/web-app/src/index.ts
[O1]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/runner/index.ts
[O2]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/inbox.ts
[O3]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/runner/step.ts
[O4]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/compaction.ts
[O5]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/permission.ts
[O6]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/tool/plugin/subagent.ts
[O7]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/store.ts
[O8]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/plugin/provider.ts
[O9]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/automation.ts
[O10]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/usage.ts
[O11]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/tui/src/component/prompt/index.tsx
[O12]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/app/src/providers/models/select-dialog.tsx
[O13]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/plugin.ts
[O14]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/core/src/session/execution.ts
[O15]: https://github.com/anomalyco/opencode/blob/b9cc1597b96cafbbeffcaad3bbf9ddc5086b26b9/packages/plugin/src/effect/plugin.ts
[C1]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/session/turn.rs
[C2]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/compact.rs
[C3]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/rollout/src/recorder.rs
[C4]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/sandboxing/mod.rs
[C5]: https://github.com/openai/codex/tree/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/tools/handlers/multi_agents_v2
[C6]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/session/rollout_reconstruction.rs
[C7]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/hooks/src/events/mod.rs
[C8]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/model-provider-info/src/lib.rs
[C9]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/protocol/src/protocol.rs
[C10]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/tui/src/chatwidget.rs
[C11]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/skills/src/loading.rs
[C12]: https://github.com/openai/codex/blob/be2951ea34f0d295ed0becf97079f92fa5f6950e/codex-rs/core/src/session/mcp.rs
