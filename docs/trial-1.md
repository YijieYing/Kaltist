# 试验 1：rc.5 与 DeepSeek 双认证

结论：已升级到 DSH `0.2.2-rc.5`，以 npm 包组装，不 fork。官方 Messages 两种认证已通过本地假服务测试；NewAPI 真实冒烟通过。DeepSeek 真实 API key 和账号验收留给用户，本次没有尝试真实登录，也没有查询 DeepSeek key。

## 版本与迁移

`package.json` 中全部 15 个 DSH 直接依赖精确锁为 `0.2.2-rc.5`。lockfile 内全部 34 个 DSH 包也是该版本，无 alpha 混用。Cordis 从 4.0.5 升到 4.1.0，符合 rc.5 的 `~4.1.0` peer 要求。安装不用 `--force` 或 `--legacy-peer-deps`。

任务所述 `dsh-deepseek-auth` **没有 rc.5 发布版，也没有 0.2.2 同列版本**。npm 查询只有 stage 和 `0.2.3-alpha.1` 至 `.3`。rc.5 的 `llm-deepseek-account` 实际依赖 `dsh-deepseek-account@0.2.2-rc.5`，仍使用 `resolveToken/rejectToken`；API key 路由仍使用 `resolveDeepSeekApiKey`。因此没有安装后续 alpha 的 auth 包。以同列的账号服务和授权服务完成该职责，没有缺失必需 peer。

当前上游的 [deepseek-request-auth 升级指南](https://github.com/deepseek-ai/deepseek-harness/tree/master/docs/upgrade-guide/v0.2.2-rc.3/deepseek-request-auth) 已描述新的 `ctx.deepseekAuth`，与 rc.5 npm 包不同。指南只作对照，不能按目录名认定其等同 rc.5。实现依据是安装包内 `src/`、`lib/`、README 和 package.json。

遇到并修复的差异：

- 原 Cordis 版本导致 npm ERESOLVE，升级到匹配的 4.1.0。
- 工具执行从 `dsh-tools` 拆出，必须挂 `dsh-tool-executor-native`；否则在模型请求前抛 `ToolExecutorUnavailableError`。
- `installModelSelection()` 只负责模型切换提示。运行时选择改为 `agent.model.select()`，写 DSH 自己的选择事件。不会再传已无效的外部选择器参数。
- DeepSeek 默认目录是 `deepseek-flash`、`deepseek-v4-pro`。默认改用前者；旧 `deepseek-chat` 不再作为验收模型。
- 账号路由从带认证的 `/models` 获取模型目录；API key 官方路由也可能查询目录。这是模型调用以外的 HTTP，不计作模型请求。
- 账号 401 会删除当前授权、发出失效事件，并取消正在使用账号的回合。取消流可能没有 `finish` chunk；CLI 监听失效事件，并将无 finish 的流报告为未完成。

## 组装与命名

沿用 `Runtime`、`Provider`、`Session`、`Tool`。新增 `auth.js` 只负责认证组装和 CLI 可用的安全操作，没有另造账号协议或凭据存储。

DeepSeek 渠道映射到 DSH 原生路由：

| CLI 选择 | DSH 路由 | 插件与请求头 |
| --- | --- | --- |
| deepseek + api-key | deepseek-official | llm-deepseek-api-key，`x-api-key` |
| deepseek + account | deepseek-account | llm-deepseek-account，`x-dsh-auth-token` |
| newapi | newapi | Compat，Bearer API key |

两条 DeepSeek 路由均由 `llm-deepseek` 实现 Messages，默认根地址 `https://api.deepseek.com/anthropic`，请求 `/v1/messages`。无 DeepSeek Chat Completions 分支。没有需要新建的同义核心类型。

`Compat` 只剩 NewAPI 的 OpenAI Chat Completions 转换，并明确拒绝 DeepSeek provider。保留其 reasoning/tool/SSE 映射供中转使用。将来官方 OpenAI 适配器通过相同线协议测试后替换并删除，不把 Compat 变成新的产品模块。

普通运行最多 30 个模型步骤，冒烟最多 12 次请求。不挂自动重试插件，官方路由配置 `maxRetries: 0`。NewAPI 单请求总时限 90 秒；DeepSeek 的 90 秒是流读取空闲时限，不是整轮硬截止时间。账号登录默认最长 10 分钟，平台请求默认 30 秒，以 rc.5 包配置为准。

## 登录与本地状态

挂载 `credentials-local` → `authorization` → `deepseek-account`，再挂两条模型路由。所有凭据路径显式指定为本工作树 `.kaltist/state/credentials.yaml`。不采用 `DSH_HOME` 或默认 `~/.dsh`。文件用 DSH 原子写入和跨进程锁，权限 0600，目录 0700；会话不持久化。API key 从启动环境 `DEEPSEEK_API_KEY` 解析，不由 CLI 写盘。

`/login` 才启动官方 `host-webserver`，仅监听 `127.0.0.1` 随机端口。随后：

1. DSH 注册 `/oauth/callback`，生成 state 和 S256 PKCE verifier/challenge。
2. 请求 Platform `/auth-api/v0/dsh/auth_init`。
3. CLI 显示平台授权链接，用户在本机浏览器打开并授权。CLI 不代填账号密码。
4. 浏览器回到本地 callback。DSH 校验 state，向 `auth_exchange` 发送 code、verifier、同一 redirect URI 和独立设备 UUID。
5. 授权提交到本地文件后显示 `[login succeeded]`；浏览器跳转平台完成页。没有设备码轮询。

`/auth` 只显示已选择的路由和本地存在性，不查询资料、余额或通知。`credential-stored` 只表示本地保存了凭据，不能当真实验证通过。

`/logout` 先删除本地账号授权并取消账号回合，保留环境 API key 和设备 UUID。DSH 在后台请求 Platform logout；默认最多额外重试五次，退出 CLI 会中止仍在进行的撤销。本地删除成功与远端撤销成功是两件事。模型 401 清除匹配的当前账号授权，下次请求必须重新登录。API key 401 不删除环境变量。

错误输出不包含服务端原始正文、嵌套 cause 或请求头。工具不能读取隐藏状态目录，模型历史不含认证凭据。授权 URL 是登录交互入口；CLI 不输出账号 grant、PKCE verifier、API key 或凭据文件内容。

### 能否复用 Harness.app 登录

**技术上，同版本服务可指向同一 credentials-local 文件；本项目不应共享，也未实现导入。** rc.5 存储里有平台签发来源、账号 grant 和设备 UUID，账号服务会校验 issuer 与推理目标 origin。共用会耦合设备身份、401 清除和登出；一方的远端撤销可能影响另一方。手工复制则会制造不可独立撤销的同一授权副本。

该结论只依据发布包的存储和账号实现。未打开、读取或复制 `~/.dsh` 中任何凭据文件；未检查或修改 Harness.app 的数据。实际 app 存储布局和兼容性没有现场验证。Kaltist 使用独立登录、独立文件、独立设备身份。

## 测试与真实记录

从锁文件重新执行 `npm ci --cache .kaltist/npm-cache --ignore-scripts --no-audit --no-fund` 成功。随后 `npm test` 包含原有 10 项回归和 4 项认证集成测试（共 14 项，全部通过）。认证测试使用回环 HTTP 假 Platform 与假 Messages 服务，运行真实 DSH 账号服务、认证插件、适配器和 agent loop；不访问生产 DeepSeek。

覆盖 API key 成功、缺 key、401；账号缺凭据、PKCE 校验、错误 state 拒绝、登录持久化与 0600、重启恢复、两种认证及 NewAPI 切换、账号 401 失效、登出后拒绝请求、流中登出取消、流中切换认证只影响下一步。官方 Messages 工具回合也有覆盖，旧测试保留工具顺序、FIFO 插话和下一请求切换验证。

Messages 用量以 rc.5 `translate.ts` 为准：`input_tokens` 映射为未缓存输入，`cache_read_input_tokens` 和 `cache_creation_input_tokens` 分别映射 cache read/write；`message_delta.usage` 累计更新，`message_stop` 才输出最后 usage。样例 20 + 80 + 5 输入、7 输出，显示 `input=105 output=7 cache_hit=80`，内部 total=112。缺 cache 字段显示 `?`，不补成零。rc.5 内部 input/output 初始为零；不能由缺字段的零反推服务端真实计量。中断未收到 usage 时整体显示未知。

真实冒烟只访问 NewAPI，模型 `gpt-6-luna`。执行 `npm run smoke -- newapi gpt-6-luna`：exit 0，6 次模型请求，`injected=true`、`markerObserved=true`、`toolsVerified=true`，failures 为空。三个工具执行结果均成功（工具阶段 read_file、shell，插话阶段另一次 read_file）。没有模型列表 GET。

| 请求 | 阶段 | 总输入 | 输出 | cache hit |
| --- | --- | ---: | ---: | ---: |
| 1 | 工具 | 193 | 20 | 0 |
| 2 | 工具 | 487 | 17 | 0 |
| 3 | 工具 | 536 | 11 | 0 |
| 4 | 插话 | 572 | 63 | 0 |
| 5 | 插话 | 866 | 137 | 0 |
| 6 | 插话 | 1024 | 140 | 0 |

另用 CLI `--once` 调用同一模型，输出 `CLI_OK`，exit 0；input=167、output=6、cache_hit=0。**本次合计 7 次真实模型请求，未超过 15 次。**

以上是真实零命中，不证明非零 cache 已实测。非零 cache 来自本地假 Messages 流测试。工具时钟为 2026-12-02 UTC，任务环境日期为 12-03，保留此差异。

## 用户真实验收

先在本机启动环境中自行设置 `DEEPSEEK_API_KEY`，不要将值贴入聊天或提交仓库。API key 一条命令：

```sh
node src/cli.js --auth api-key --once '先用 shell 执行 pwd，成功后只回答 AUTH_OK' deepseek deepseek-flash
```

预期：状态含 `deepseek model=deepseek-flash auth=api-key`，有 `[tool shell: ok]`、回答 `AUTH_OK` 和每轮 token/cache 统计，exit 0。若缺 key，输出 `MISSING_CREDENTIAL` 且 exit 1。若服务端拒绝、额度不足或模型不可用，记录安全错误码，不能算通过；具体 token 数不固定。

账号登录一条命令：

```sh
node src/cli.js --auth account --login
```

在本机浏览器打开终端链接，完成授权。预期先看到“请在本机浏览器打开完成授权”及链接，随后 `[login succeeded]`。输入 `/auth` 应显示 `auth: account`、`account: credential-stored`。然后输入：

```text
先用 shell 执行 pwd，成功后只回答 ACCOUNT_OK
/logout
/auth
只回答 SHOULD_FAIL
/quit
```

第一条预期 `auth=account`、工具成功、`ACCOUNT_OK` 和统计。登出后 `/auth` 为 `signed-out`，下一模型请求报 `ACCOUNT_SIGN_IN_REQUIRED`。CLI 会记住本进程失败，最后 exit 1 是这个故意的负例；验收成功请求时应在登出负例之前确认输出。CLI 切换认证无需重启；账号登录不会自动切换当前认证，启动命令已显式选 account。

## 未验证项

真实 DeepSeek 两种认证、真实浏览器授权页面、账号额度/模型目录、真实非零 cache、远端登出确认均未验证。没有验收 app 状态复用。没有 fork、push、提醒、launchd 安装、外部消息或其他仓库修改。`human/` 保持原样。
