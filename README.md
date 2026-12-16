# schagent

用 TypeScript 编写的网页研究 Agent。模型可以选择直接回答、用 Serper 搜索，或打开公开网页查证。命令行、Ink 终端和 Harness Bench 共用一套会话与工具循环。

**WebSearch Bench v1 首次正式提交得到 60.00%（3/5）**。[逐题记录](docs/verification.md) · [模型与工具实测](docs/live.json) · [重复率数据](docs/similarity.json)

## 安装和首次运行

验证环境为 Node.js 20.12.2 和 pnpm 10.5.0。Windows 和 Linux 分开安装，确保 SQLite 和 esbuild 使用当前平台的原生模块。项目用 tsx 直接运行源码，需保留开发依赖。

~~~sh
git clone https://github.com/ravicc02/schagent.git
cd schagent
corepack pnpm install --frozen-lockfile
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
~~~

首次使用时，从 [.env.example](.env.example) 新建本地 `.env`。先确认模型地址属于你信任的服务商，再填写该地址对应的 `NEWS_AGENT_API_KEY` 和独立的 `SERPER_API_KEY`。Linux 下用 `chmod 600 .env` 限定读取权限。进程环境变量优先。基础测试无需凭据。

~~~sh
corepack pnpm start "搜索 Node.js 的官网并打开页面核对标题"
corepack pnpm dev
corepack pnpm tui
corepack pnpm live
~~~

`dev` 打开多轮对话，输入 `/exit` 退出。TUI 中用 `/model` 列出模型，`/model 名称` 切换并保留会话。用 `/cancel` 或 Esc 中断，`/home` 返回首页，`/quit` 退出。真实联调 `live` 会消耗模型和 Serper 配额。

| 设置 | 用途 |
| --- | --- |
| NEWS_AGENT_PROVIDER、NEWS_AGENT_BASE_URL、NEWS_AGENT_MODEL | 默认使用 OpenAI 兼容协议，地址含 /v1。可选 anthropic 使用 Messages 协议 |
| NEWS_AGENT_MODELS | TUI 展示的模型名，用英文逗号分隔 |
| WEB_SEARCH_BACKENDS | 固定为 serper，仅接入 Serper |
| AGENT_MAX_STEPS、AGENT_MAX_TOOL_CALLS、AGENT_MAX_TURN_MS | 本地每轮默认 14 步、16 次工具调用、150000 毫秒 |
| NEWS_DB_PATH、NEWS_MAX_ITEMS | 默认写入 .local/news.db，每个来源每轮最多采集 20 条，最高 100 条 |

## 新闻

~~~sh
corepack pnpm news sources
corepack pnpm news refresh node github
corepack pnpm news news --since 60d --field tech --limit 10
corepack pnpm news brief --since 7d
~~~

`refresh` 可接多个来源 ID 或领域（ai、tech、finance），省略时采集默认启用的 8 个来源。其余 12 个可按 ID 选用。查询支持 `--keyword`、`--topic chips` 和小时或天数窗口。TUI 提供同名斜线命令，`/open 1` 可打开列表第一条。来源健康度基于近 24 小时新增量和失败请求数。采集和查询无需模型。

## 实现与复用范围

项目在独立目录执行 `git init -b main`，用 GitHub CLI 创建公开仓库。package.json 的 private 标记防止误发到 npm。两个参考工程均在 Git 根目录外。仅依据 agent-harness 的架构说明、命令行为和接口要求重新设计，没有复制其源码。核心参考 [DeepSeek Harness 的 packages/core](https://github.com/deepseek-ai/deepseek-harness/tree/main/packages/core)，重点是 agent-loop 的 turn/step 调度、inbox、session 事件和 scope 注册。本项目独立实现这些机制，未直接引入两套工程的源文件或依赖它们运行。

| 代码 | 运行方式 |
| --- | --- |
| [核心](src/core) | Fleet 管理实例。Researcher 将同一会话的请求排队。Journal 追加消息与结束事件，投影出轮次和步数，只把最近八个成功轮次交给模型。每个实例拥有工具注册表快照。context 提供有序提示词、变量、内存附件和可取消的追问接口 |
| [模型](src/model.ts) | 将文本、图片和函数调用映射到 Chat Completions。按调用 ID 关联工具结果，模型可继续查询。另有本地 [Messages 适配](src/anthropic.ts) |
| [网络](src/web) | 两个工具通过 Zod 校验输入。搜索支持站点过滤、链接去重。抓取检查 robots、地址和每次重定向，连接绑定解析后的公网地址。限时 12 秒，解压后最多 250 万字节，HTML 提取正文、时间、链接及媒体。成功结果缓存 10 分钟 |
| [新闻](src/news) | 按来源域名限制 RSS、Atom、Sitemap、JSON 和 HTML 列表。游标回看 6 小时，按 URL 和内容指纹去重。根据策略保存正文、摘要或元数据，简报按规范化标题分组 |
| [跑分](src/bench) | Linux 脚本每题启动一次，只接收 Runner 六个参数。模型请求使用平台地址、凭据、临时代理及 CA。工具结果回传后可进行无工具复核。标准输出只有一个结果块，另写独立 JSONL 轨迹 |

本实现使用自己的终端布局和来源配置。工具只访问公开网页，不执行页面脚本，不提供任意文件或命令执行能力。JS 渲染站点可能只有摘要。模型会接收问题、工具返回的网页内容及已提交的图片信息，请勿输入敏感资料。详见[运行记录及验证范围](docs/verification.md)。
