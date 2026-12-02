# Kaltist

Kaltist 是一个基于 DeepSeek Harness 的个人 agent。它由用户与 PRTS 共同创造，长期希望能自己成长。需求原文见 [human/design.md](human/design.md)。当前优先验证渠道切换、token/cache 可见性和流中插话。

当前是 **试验 0-B CLI**，不是完整产品。DSH 真循环、只读工具、流式输出和插话已通过 NewAPI 真请求验证。DeepSeek 直连因当前环境缺少 `DEEPSEEK_API_KEY`，尚未验收。暗色前端、手机互联、插件商店和 RSI 都未实现。

## 运行

需要 Node.js 22+。本次验证版本为 22.23.1。依赖和缓存都留在仓库内：

```sh
npm ci --cache .kaltist/npm-cache --ignore-scripts
npm test
npm run kaltist
```

默认渠道是 DeepSeek。只从环境变量 `DEEPSEEK_API_KEY` 读取凭据。若凭据存在于 macOS launchd 环境，可在本机启动时传入，不打印值：

```sh
DEEPSEEK_API_KEY="$(launchctl getenv DEEPSEEK_API_KEY)" npm run kaltist
```

交互命令：

```text
/provider deepseek deepseek-chat
请用 read_file 读取 human/design.md，再用 shell 执行 pwd。
/provider newapi gpt-6-luna
用一句话概括刚才的文件。
/quit
```

NewAPI 地址是 `https://newapi.hangjuan.cn/v1`，凭据变量是 `SWN_key`。可用 `DEEPSEEK_MODEL` 和 `NEWAPI_MODEL` 设置默认模型。渠道定义在 [src/provider.js](src/provider.js)，只保存变量名，不保存 key。切换会继续使用同一会话历史，因此切到新渠道后，历史内容会发给该渠道。

流式输出时可以直接输入新消息并按回车。它进入 DSH 的下一步队列；当前响应和工具批次完成后处理。切换渠道也从下一步生效。`/quit` 或交互终端 Ctrl-C 取消当前工作；标准输入 EOF 等待已有工作完成再退出。每个模型请求后显示总输入、输出和 cache hit；未知值显示 `?`。

非交互入口：

```sh
node src/cli.js --once '只回答 OK' newapi gpt-6-luna
npm run smoke -- newapi gpt-6-luna
npm run smoke -- deepseek deepseek-chat
```

冒烟会产生少量 API 费用。每次冒烟进程最多发出 12 次模型请求；普通 CLI 最多 30 次，不自动重试。跨进程不累计预算。冒烟 exit 1 表示失败，exit 2 表示缺凭据而跳过。两者都不算验收通过。

工具仅能读取白名单文件，以及执行不带参数的 `pwd`、`ls`。不提供写入、联网工具、任意 shell、消息发送或常驻服务。会话只保存在进程内，退出即丢失；`.kaltist/` 是忽略的本地实验目录。

实验依据、调用记录和限制见 [docs/spike-0.md](docs/spike-0.md)。交接见 [last.md](last.md)。
