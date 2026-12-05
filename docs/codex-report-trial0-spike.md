# 试验 0-B 交接

原型已可通过 NewAPI 运行。DeepSeek 直连尚缺凭据，因此整项验收仍有这一缺口。

运行：Node.js 22+；`npm ci --cache .kaltist/npm-cache --ignore-scripts`，再 `npm test`、`npm run kaltist`。交互输入 `/provider newapi gpt-6-luna`。凭据只从 `SWN_key`、`DEEPSEEK_API_KEY` 环境变量读取。完整命令见 README。

验证：10 项离线测试通过。真实调用为 8 次模型请求和 1 次模型列表查询，未超过 30。NewAPI 上的工具、流中插话、token/cache 展示及 CLI 单回合均实际跑过。deepseek-chat 在该渠道返回 503；改用模型列表中的 gpt-6-luna 后成功。DeepSeek 直连 key 查询为空，未发出请求，不算通过。

双工结论：用 DSH 原生 steer 队列。输出时可以继续输入，当前响应和工具批次完成后处理。不是修改正在生成的 HTTP 请求；长推理期间不会立刻转向。连续插话和下一步渠道切换已离线验证，真实流中插话也成功。真实推理模型还未验证。

DSH 集成限制：需显式组合多个包；消息必须有独立身份；token 输入字段不含 cache；原生 DeepSeek adapter 已是 Messages 协议。本试验的 Compat 只接 Chat Completions，后续能力表和官方适配器验证完成后删除。会话仅在内存，只有两个白名单只读工具。

下一步先补 DeepSeek 直连与 reasoner 冒烟，再考虑持久化、上下文存根/recall和前端。不应根据这次 smoke 宣称完整 Codex 能力、RSI 或小模型能力提升。

更新文档：README.md、docs/spike-0.md、本文件。human/design.md 未修改。已忽略本地状态与依赖。移除 .DS_Store 索引时，Git 创建 index.lock 被沙箱拒绝（Operation not permitted）。所以 .DS_Store 仍被跟踪，改动尚未暂存或提交。恢复 Git 工作树元数据写权限后的收尾命令见 docs/spike-0.md；不 push。

沙箱缓存 EPERM、恢复命令、调用统计、dot 的不确定判断与证据都在 docs/spike-0.md。
