# 试验 0-B：最小可运行原型

> 历史记录：下文版本、命令和未提交状态属于试验 0。当前运行方式和升级结论见 [试验 1](trial-1.md) 与 [README](../README.md)。

结论：DSH 可以作为这个原型的真实 agent 底座。NewAPI 上已跑通工具回合、流中插话和统计。DeepSeek 直连尚未验收：当前进程和 launchd 查询都没有返回 key。不能把 NewAPI 的成功替代成 DeepSeek 成功。

## 需求与范围

需求以用户亲写的 `human/design.md` 为准，原文件未改。当前实现 CLI；可切换所有已配置渠道，展示 token/cache，支持输出期间继续输入。暗色前端、像素风、手机互联、个性化插件、super agent、RSI 和“小模型通过 harness 追赶大模型”只保留为后续方向。本试验没有验证这些能力。

没有对外消息、提醒、日历或常驻进程。没有启动本机 dsh-superagent，也未装入它的通知和外部集成。只有用户授权的模型 API 和开发依赖下载发生联网。

## 为什么依赖 npm 包

选择固定版本 npm 依赖，不 vendoring、不 fork。`@deepseek-ai/dsh-*` 固定为 `0.2.1-alpha.2`，Cordis 固定为 `4.0.5`，已生成 `package-lock.json`（Git 提交受阻，见后文）。这是本机封装使用的 DSH 版本，能以少量包加载真实循环。默认 npm 标签当时指向 `0.1.0-rc.6`，所以不能直接使用 latest。没有采用完整桌面 bundle，以免把无关工具和外部副作用带进原型。

上游只读 clone 放在忽略的 `.kaltist/upstream`。检查的 HEAD 是 `841f76d3c51966375ebed9b25512ebce4ac02079`，默认分支为 master，版本 `0.2.3-alpha.3`。它与安装版本不同：实现以安装包的 `lib/index.js`、类型声明和 README 为准；上游 TypeScript 用于交叉核对。没有声称跑过上游主分支整套测试。

主要读过：

- 上游 `packages/core/agent/src/index.ts`、`agent-loop/src/{agent,inbox,index}.ts`：注册、工厂、循环与队列。
- 安装包 `dsh-agent`、`dsh-agent-loop`、`dsh-session`、`dsh-session-projection`、`dsh-tools`、`dsh-system-prompt`、`dsh-llm` 的实现和声明。
- 上游 `packages/llm/llm-deepseek/src/{adapter,config}.ts`，以及安装版适配器声明。该版本原生适配器采用 Messages 协议；配置明确拒绝改用其他协议。
- 本机只读参考 `~/research/DsHarness/src/{index,app/runtime,app/sessions}.ts`。它组合会话、渠道、工作区与大量外部服务；本试验只复用架构理解。

DSH 包保留各自 MIT/BSD 等原许可；本仓库没有复制其源码。许可证以锁定依赖包内 LICENSE 为准。

## 组装与命名

`Runtime` 是唯一组装入口。Cordis 挂载 Session、Projection、Prompt、Llm、Tools、Agent、Loop。`ctx.agents.create()` 返回拥有销毁权限的 handle；底层 `dsh-agent-loop` 负责模型→工具→模型循环。`dsh-agent` 单独加载不会发模型请求。

`Session` 使用 DSH 的事件日志与派生历史，未另造会话类。未加载持久化插件，日志只有内存寿命。

`Provider` 保存所选渠道和模型；`installModelSelection` 在组装边界快照选择，使 prompt 和请求路由一致。切换后 DSH 加入模型变更提示，历史保留。当前请求不中途换 endpoint。

`Compat` 明确是临时 Chat Completions 兼容层。它继承 DSH `LlmAdapter`，把 HTTP SSE 转成 DSH 的 block、usage、finish；循环、工具调度、输入队列都由 DSH 执行。它不是自建的聊天循环。替换阶段：渠道能力表确认后，优先迁移到适配协议的官方 DSH adapter；通过同一组线协议测试后删除 `Compat`。不把临时适配器升级成产品核心架构。

本次规范词是 Runtime、Provider、Session、Tool；没有新增 Intent/Plan 等暂时无责任的层，也没有需要删除的既有同义模块。源文件名保持 `runtime`、`provider`、`tools`、`cli`。

## 工具边界

`read_file` 只接受 README、package.json、last.md、human/design.md，以及 src/test/docs 下限定扩展名的普通文件。拒绝绝对路径、上级路径、隐藏路径、符号链接及越界 realpath。每次最多 16 KiB，已知凭据值会脱敏。截断是固定字节上限，暂不支持分页。

`shell` 仅允许精确字符串 `pwd` 或 `ls`。传给 `/bin/sh -c` 的命令来自程序内常量，不拼接模型参数。子进程只继承固定 PATH/LANG，不继承 key。超时 3 秒，输出上限 16 KiB。没有重定向、管道、写命令或联网命令。

这是极窄工具白名单，不是通用 OS 沙箱。抵御同机并发恶意替换文件的完整 TOCTOU 隔离不在本试验范围。不要把任意命令添加进这个 shell 表而仍称其无副作用。

## 双工流结论

可行，采用应用层双向交互：CLI 一边显示 SSE，一边继续收 stdin。新消息经 `createUserMessage()` 获得独立身份，再送入 `agent.steer()`。必须使用 DSH 消息工厂；直接传普通对象会导致连续消息共享 undefined id，已由多条插话测试捕获并修正。

`steer` 不修改已经发出的 HTTP 请求。它进入 `next-step` 队列，在当前模型响应及整批工具完成后被认领。即使当前响应没有工具，挂起输入也会触发下一请求。多条插话保持 FIFO，空闲时也能唤醒 agent。已经派发的工具不会被新输入撤销。

取舍：不丢半截工具参数，不必重放或补齐被中断工具，usage 也更容易收到。代价是长推理或慢工具时插话不会立即影响执行。`/quit` 和 Ctrl-C 才执行取消；取消时没有 usage 就显示未知，不估算计费。单请求总时限为 90 秒。

Codex 参考快照：`be2951ea34f0d295ed0becf97079f92fa5f6950e`。本机 `codex-rs/core/src/session/inject.rs` 将运行中输入追加到 pending queue；`session/turn.rs` 约 416–432 行在下一模型请求前 drain，并在首请求和部分压缩恢复场景延后。这里只借鉴边界队列思路，不宣称两者所有调度语义相同。

推理模型和普通模型都可走 SSE，区别在 payload 和重放约束，不在 stdin 是否可并发读取。此兼容层把 `reasoning_content` 与普通 `content` 分成独立 block，CLI 不展示推理正文。模型名含 `reasoner` 时回传保留的 reasoning_content，供 DeepSeek 工具续跑使用；这是原型级规则，不是通用模型能力识别。普通模型不发送 reasoning_content。Messages、Responses、隐藏推理签名等协议没有因此自动兼容。真实 reasoning 模型尚未验证；离线已验证分块、工具参数拼接和历史映射。

## token/cache 口径

DeepSeek `prompt_tokens` 是总输入；`prompt_cache_hit_tokens` 是命中输入。兼容接口也可能返回 `prompt_tokens_details.cached_tokens`。解析优先用 DeepSeek 字段；缺失或无效的 cache 数显示未知，不能当零。

DSH `inputTokens` 是未缓存输入，cacheReadTokens/cacheWriteTokens 与其互斥。因此内部转换为 `inputTokens = prompt_tokens - cache_hit`，CLI 显示时加回 cache。输出来自 completion_tokens；reasoning_tokens 若存在则单列，它通常是输出的子集，不能再加到总输出。DeepSeek miss 字段不额外相加，避免重复计算。

每个模型请求显示一次统计，不把多步 agent 回合误当一个请求。usage 通常在流末尾出现；被取消、断流或服务端不返回时显示 `?`。没有费用换算、持久累计和跨进程总账。

## 实测记录

执行环境 Node.js 22.23.1。工具时钟记录为 `2026-12-02T15:00:42Z`；任务环境消息日期后来更新为 12-03，这里保留实际工具时间，不推断时区原因。

从锁文件执行 `npm ci --cache .kaltist/npm-cache --ignore-scripts --no-audit --no-fund` 后，离线 `npm test`：10/10 通过。覆盖 provider 原子切换、总输入/cache 解析、SSE UTF-8 跨包、连续插话、工具返回与插话顺序、路径和 shell 拒绝、推理历史映射、错误脱敏和预算、碎片工具参数、取消时不执行半截工具。假 provider 接入的是真 DSH loop，不是只测孤立队列。

真实网络共 **8 次模型请求 + 1 次模型列表 GET = 9 次**，小于 30。无自动重试。

| 检查 | 实际结果 |
| --- | --- |
| DeepSeek 凭据 | 当前环境为空；`launchctl getenv DEEPSEEK_API_KEY` exit 0、stderr 空、值为空。直连 CLI 在请求前 AUTH 失败，发出 0 次 HTTP。不能算直连冒烟通过 |
| NewAPI / deepseek-chat | 两次 Chat Completions 都返回 HTTP 503，无 usage，无工具执行。未输出响应正文；不能推断其具体上游原因 |
| NewAPI `/models` | HTTP 200；当前列表有 gpt-6-luna 等模型，无 deepseek-chat。默认 NewAPI 模型改为 gpt-6-luna |
| NewAPI / gpt-6-luna 工具回合 | 3 次请求；read_file 和 shell 均收到成功结果 |
| NewAPI / gpt-6-luna 插话 | 2 次请求；首个 text-delta 时注入补充输入，下一响应包含 STEER_OK |
| CLI `--once` / NewAPI | 1 次请求，输出 CLI_OK，exit 0；input=167、output=6、cache_hit=0、reasoning=0 |

成功的五步工具/插话 smoke 的实际统计：

| 阶段 | 总输入 | 输出 | cache hit | reasoning |
| --- | ---: | ---: | ---: | ---: |
| 工具 1 | 193 | 20 | 0 | 0 |
| 工具 2 | 487 | 17 | 0 | 0 |
| 工具 3 | 537 | 11 | 0 | 0 |
| 插话前 | 573 | 111 | 0 | 0 |
| 插话后 | 705 | 115 | 0 | 0 |

这是服务端返回的零命中，并非真实验证了非零命中。DeepSeek 命中字段目前只有离线样例覆盖。跨 provider 同会话切换目前由假 provider 验证；真实请求只验证了 NewAPI 渠道。

可重跑 `npm run smoke -- newapi gpt-6-luna`。脚本只输出统计、工具名和验证布尔值，不写对话或凭据。新增的通过条件要求两个工具成功、确实在流中插入、最终标记出现；缺 key exit 2，不会伪装为成功。

## 受阻与恢复

首次 `npm view @deepseek-ai/dsh-agent version repository --json` 使用默认缓存，失败原文包括：

```text
npm error code EPERM
npm error syscall open
npm error path /Users/prts/.npm/_cacache/tmp/ae608256
npm error errno EPERM
npm error Your cache folder contains root-owned files, due to a bug in
npm error previous versions of npm which has since been addressed.
npm error Log files were not written due to an error writing to the directory: /Users/prts/.npm/_logs
```

这是写工作区外缓存失败；npm 的 root-owned 提示未被独立核实。改用 `--cache .kaltist/npm-cache` 后，同类元数据查询和安装实际成功，测试也实际运行。没有通过修改全局权限来绕过。最终没有因这个缓存问题缺失的检查。

最后执行 `git rm --cached .DS_Store` 被沙箱拒绝，原文：

```text
fatal: Unable to create '/Users/prts/Projects/Kaltist/.git/worktrees/trial0-spike/index.lock': Operation not permitted
```

当前工作树的 Git 元数据在权限列表中是只读。`.gitignore` 已写好，但 `.DS_Store` 仍在索引。正常暂存、提交也依赖该索引，因此未提交；没有绕过限制改写共享 Git 状态。代码和文档仍在当前工作区，`human/` 未动。恢复元数据写权限后执行：

```sh
git rm --cached .DS_Store
git add .gitignore README.md docs/spike-0.md last.md package.json package-lock.json src scripts test
git diff --cached --check
git commit -m "feat: add Kaltist DSH trial 0-B CLI"
```

最初访问上游 main 分支 raw URL 得到 HTTP 404，确认默认分支 master 后读取成功。曾误查不存在的 dsh-context 包，得到 npm E404；随后按 agent-loop 实际依赖表组装。二者是路径/包名问题，不归因于沙箱。

DeepSeek 缺凭据是当前独立阻塞，不能从成功但为空的 launchctl 输出诊断为沙箱拒绝。已请求用户在环境配置，不索要聊天明文 key。

## dot 的判断

本机 Codex 开源源码和 notes 中，未找到把“dot”定义成目标产品功能的可靠证据；常见 dot 字符串不足以证明。当前会话提供的 Computer Use 工具文档明确列出浏览器 ID `dot`，并说明它访问 Dot active main thread 的标签页。因此较合理的候选是 Codex/Work 的浏览器工作界面，而不是代码里的点号功能。但这是工具接口线索，不能确认用户当时所指，也不能证明开源 Codex CLI 自带该 UI。需要用户给出功能场景后再确定；本次没有把猜测写成实现需求。

## 研究资料与下一步

已只读参考 PRTS README、notes/02–04 和 results/phaseB/REPORT-main.md。文献笔记强调显式检索、引用与可审计通信；phaseB 报告仍有 364 条人工待审，不能把初步结果当终裁。这个原型没有实现或声称验证了上下文压缩。

优先下一步：补齐 DeepSeek key，重跑工具/插话并记录真实 cache 字段；再验证 deepseek-reasoner 工具续跑。随后用能力表替代模型名判断，决定是否移除 Compat。然后再做持久会话与上下文预算、存根和显式 recall，最后接暗色前端与右下角渠道切换。

DSH 限制与集成成本：包拆分细，Agent 需要 Loop 及多个服务；alpha 版本变动快；已识别消息是必要契约；steer 只在边界生效；usage 是可选数据；各 provider 的线协议和推理重放并不统一。这些是试验观察，不是完整产品性能评估。
