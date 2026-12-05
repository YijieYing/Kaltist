# 试验 0-A 交付记录（R27）

**文档完成，提交未完成。** `git add` 被沙箱拒绝，所有交付文件仍未暂存。只改本分支的文档；未 push，未修改 `human/`，未启动 Kaltist、外部消息、提醒或后台服务。

## 产出

- [docs/survey/README.md](docs/survey/README.md)：一页架构结论、各家取舍、npm 与 fork 建议。
- [docs/survey/comparison.md](docs/survey/comparison.md)：四家 11 个维度的对照；双工与用量验收边界。
- [docs/survey/small-model-amplification.md](docs/survey/small-model-amplification.md)：方法、成本口径、agent 证据及三个实验草案。
- [docs/survey/rsi.md](docs/survey/rsi.md)：已有做法、最小技能改进方案、固定评测与回滚。
- [docs/survey/dot.md](docs/survey/dot.md)：dots 产品判断与未确认的用户意图。
- [docs/survey/sources.md](docs/survey/sources.md)：版本、46 个源码引用、只读资料、受阻与未运行项目。
- [docs/survey/source-index.tsv](docs/survey/source-index.tsv)：64 个取证文件的版本、路径与 SHA-256。
- `last.md`：本交付记录。

## 三条最重要的结论

1. **先依赖 DSH npm 包组装 bundle。** 上游有步骤边界 steer、持久队列、恢复与用量 UI；“DSH 没有双工”不适用于本次所读上游。全包安装兼容性和本机旧版行为尚未验证。
2. **小模型优先做独立验证与有限重试，RSI 从离线 Skill 候选开始。** 多候选覆盖率不等于最终选中成功率；候选不能修改评测器和 Policy。PRTS phaseB 仍是待人工终裁草稿。
3. **dot 最可能是 OpenAI dots 个人 agent 产品。** 官方有手机、云端和本地 Codex 任务协调说明；这不是已经在开源 Codex CLI 中找到的可搬运模块。

## 没把握的地方

- 用户最馋的是 dots 的持续协调、手机入口，还是视觉角色，未最终确认。
- DSH 包仍为 alpha；npm 单包存在不证明整套版本可安装或 provider/沙箱在本机有效。前端所有插话入口、本机封装实际加载版本未证实。
- 未核验任意端点的同一在途模型请求能否接受新输入。报告确认的是所读宿主的步骤边界语义。
- Claude Code 内部实现闭源；公开文档可能随版本变化。Codex 只读本机快照，不称最新。
- 论文结果未复现，小模型实验与 RSI 门槛均为提案。计费倍数是明确假设下的预算公式，不是通用实测数。

## 检查与限制

已核对 7 个 Markdown 文档的相对链接、引用和行尾空白；46 个源码引用目标存在，64 个取证文件 SHA-256 一致；新文档的常见凭据形态检查未发现匹配。临时下载已清理，当前改动只有 docs/survey 与 last.md。没有改名旧模块，无需迁移既有源码；规范术语列在 survey/README。仓库原先没有可更新的项目说明，本次新增上述文档；受保护的 human/design.md 保持原样。

沙箱受阻：`ps -Ao pid,etime,command` 返回 `zsh:1: operation not permitted: ps`；慢速 clone 的进程状态检查未完成。全仓 clone/checkout 后来主动取消，选定源码按固定 SHA 读取成功，不冒充完整检出。具体记录见 sources.md。

没有运行代码测试、模型实验或界面验收。纯文档调研不以这些未执行项声称产品已可用。

## 提交阻塞

分支：`trial0-survey`。`git add docs/survey last.md` 的原始错误：

```text
fatal: Unable to create '/Users/prts/Projects/Kaltist/.git/worktrees/trial0-survey/index.lock': Operation not permitted
```

没有创建提交，也没有 push。解除该 worktree Git 元数据的写限制后，可在本工作树执行：

```sh
git add docs/survey last.md
git diff --cached --check
git commit -m "docs: 完成 R27 试验 0-A agent 设计对照与实验草案"
```

以上是待执行命令，不是本次已完成记录。
