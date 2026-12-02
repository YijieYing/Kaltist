# Kaltist

Kaltist 是基于 DeepSeek Harness npm 包组装的个人 agent。需求原文见 [human/design.md](human/design.md)。

当前是 **试验 1 CLI**。DSH 精确锁到 `0.2.2-rc.5`。DeepSeek 使用官方 Messages 适配器，支持 API key 和账号登录。离线认证测试、NewAPI 的真实工具回合与插话已通过。**DeepSeek 两种认证的真实调用尚待用户验收。** 暗色前端、手机互联、插件商店和 RSI 尚未实现。

## 运行

需要 Node.js 22+；本次验证使用 24.21.0。依赖缓存留在仓库内：

```sh
npm ci --cache .kaltist/npm-cache --ignore-scripts
npm test
npm run kaltist
```

默认渠道 `deepseek`、模型 `deepseek-flash`、认证 `api-key`。先由用户在启动环境设置 `DEEPSEEK_API_KEY`，程序不索取或打印密钥。API key 验收命令：

```sh
node src/cli.js --auth api-key --once '先用 shell 执行 pwd，成功后只回答 AUTH_OK' deepseek deepseek-flash
```

账号登录验收命令：

```sh
node src/cli.js --auth account --login
```

复制终端给出的授权链接到本机浏览器，完成 DeepSeek 授权。看到 `[login succeeded]` 后输入提示词。登录是浏览器回调和 PKCE 兑换，不是设备码。凭据只存本工作树 `.kaltist/state/credentials.yaml`，文件权限 0600，目录 0700，已忽略。不会读取或复用 Harness.app 的 `~/.dsh` 登录态。

## 交互

```text
/auth
/auth api-key
/auth account
/login
/logout
/provider deepseek deepseek-flash
先用 read_file 读取 human/design.md，再用 shell 执行 pwd。
/provider newapi gpt-6-luna
用一句话概括刚才的文件。
/quit
```

`/auth` 显示当前渠道、模型、认证方式及本地凭据状态，不发请求验证凭据。`credential-stored` 不等于服务端确认有效。`/auth account` 只选择认证，不自动登录。`/logout` 删除账号授权，保留 API key；远端撤销由 DSH 在进程内后台执行，退出进程会中止未完成的撤销。

切换从下一步生效，已发出的请求不更换认证。渠道之间沿用同一历史，历史会发送给新渠道。流中直接输入并回车，消息按 FIFO 在当前响应及工具批次后处理。退出登录会取消正在使用账号的回合。`/quit`、Ctrl-C 取消；EOF 等待已提交工作。

每轮显示渠道、模型、认证方式、总输入、输出和 cache hit。未知 cache 显示 `?`。Messages 的总输入为未缓存输入加 cache read/write；NewAPI 则由 Chat Completions 总输入拆分。详见 [试验 1](docs/trial-1.md)。

## NewAPI 冒烟

NewAPI 使用 `https://newapi.hangjuan.cn/v1`，环境变量为 `SWN_key`，默认模型 `gpt-6-luna`。`NEWAPI_MODEL`、`DEEPSEEK_MODEL` 可覆盖默认模型。只有 NewAPI 使用临时 `Compat`。

```sh
node src/cli.js --once '只回答 OK' newapi gpt-6-luna
npm run smoke -- newapi gpt-6-luna
```

冒烟仅允许 NewAPI；进程内缺少 `SWN_key` 时，只查询 macOS launchd 的同名变量，不查询 DeepSeek key。每次冒烟最多 12 次模型请求，普通 CLI 最多 30 个模型步骤，不自动重试。预算不跨进程累计。冒烟 exit 1 为失败，exit 2 为缺凭据跳过，不能算通过。API 请求可能产生费用。

只读工具只允许白名单文本读取及固定 `pwd`、`ls`。不提供任意 shell、文件写入、通知或常驻服务。登录回调服务仅在 `/login` 时绑定 `127.0.0.1` 的随机端口，随 CLI 退出。会话只有进程内寿命；认证凭据可跨重启保存。

当前实现与验收见 [docs/trial-1.md](docs/trial-1.md)。[试验 0](docs/spike-0.md) 是升级前的历史记录，其旧版本和旧命令不代表当前用法。
