# 试验 0-A：开源 agent 设计对照（R27）

**建议：以 DSH 的 npm 包为底，做 Kaltist bundle；暂不维护完整 fork。** 当前上游已经有步骤边界插话、持久化输入队列、子 agent、压缩及 token/cache 展示。第一版应先验证并组装这些能力。源码证据见[对照表](comparison.md)，版本与边界见[来源记录](sources.md)。本次只完成调研，未实现或运行 Kaltist。

## 各取什么

| 来源 | Kaltist 应取的设计 | 第一版取舍 |
| --- | --- | --- |
| DSH | Cordis 插件组合；Session 事件记录；Agent 循环；队列与取消；provider、工具、压缩和统计插件 | 作为运行底座。不要再写平行的循环和会话数据库。见对照表 D1–D14。 |
| opencode | 同一个入口选渠道与模型；明确区分 steer/queue；TUI 与图形前端共享会话能力 | 借交互契约和暗色、紧凑的视觉方向。像素风是用户偏好，不是性能证据。见 O1、O2、O8、O11、O12。 |
| Codex CLI | 活跃上下文与持久日志分开；权限判断与 OS 沙箱分开；子任务控制与用量归属 | 借可恢复、可审计的边界，不照搬 Rust 栈。见 C1–C9。 |
| Claude Code | 技能按需加载；可解释的权限和生命周期 hooks；摘要后的长期规则 | 借扩展体验。闭源实现不能据公开文档复刻为“等价”。见对照表的官方文档链接。 |
| 本机 dsh-superagent | 输入经过授权、排队，再绑定独立工作会话；并发槽位与消息归属 | 只读参考 `src/executor/dsh.ts` 的 WorkerSlots/DshExecutor。试验期不接 GitHub、飞书或任何发送渠道。 |

## 第一版骨架（提案，未实现）

```text
暗色前端 / 未来手机端
         ↓ 输入、排队、停止、选择模型
Runtime（DSH Agent + 插件组合）
    ├─ Session → Log → Projection → 前端流式状态
    ├─ Context → Provider → 模型流 → Tool → Policy
    └─ Skill（指令与可选资源）
```

以上是责任图，不要求每个词都新建一个包。**沿用 `Agent`、`Session`、`Provider`、`Tool`、`Skill`；用 `Runtime` 表示组装入口，`Context` 表示上下文策略，`Policy` 表示执行约束。`Log` 是 Session 的事实记录，`Projection` 是其派生视图。** 不增加 AgentManager、ConversationEngine、MemoryManager 等同义层；当前仓库没有旧实现，本次无重复类型可删。依据：DSH 的 agent、session、dispatch、inbox 源码，以及本次命名规则。

第一条验收链：环境变量 `DEEPSEEK_API_KEY` → 选渠道/模型 → 只读文件任务 → 流式输出时提交 steer → 下一步骤使用新输入 → 重启后恢复会话 → 核对逐请求及会话 token/cache。前端右下角常驻渠道/模型入口；显示“待接收/已进入上下文”，不能收到 HTTP 成功就声称模型已读。来源：[DSH 队列与统计](comparison.md#双工与统计的验收边界)。

人格是 Skill/指令配置；Context 策略可替换；前端通过 DSH 接口挂载。手机互联、主动触发和 dot 式持续协调留接口，试验期只做本地回放，不部署后台服务。[dot 判断](dot.md)给出产品边界。[小模型实验](small-model-amplification.md)与[RSI 草案](rsi.md)分别定义预算和晋升门槛。

## 为什么依赖 npm，而不是立刻 fork

DSH 有公开 package exports、peerDependencies 和 bundle 入口；本机封装也已采用 bundle。已核实 npm 上存在 `@deepseek-ai/dsh-agent@0.2.3-alpha.3`，但**未核验整套包可共同安装运行**。建议选同一发布列、精确锁版、提交 lockfile，再做契约验收。当前源码是 alpha，升级必须复验队列、持久化格式、provider 与插件契约。[来源](sources.md)

只有出现“必需能力无法通过公开插件口实现”的最小复现，才建立小范围 fork/patch，并记下上游 issue、替代版本和删除条件。新增兼容代码命名为 `compat`，上游修复并通过验收后删除。npm 依赖也不是稳定性保证；这里只是把维护成本集中在 Kaltist 的差异上。DSH 根 LICENSE 与 agent 包为 MIT；第三方/派生包须逐包保留许可证，不能把任务背景中的 MIT/BSD-3 视为统一许可。[版本与许可核验](sources.md)
