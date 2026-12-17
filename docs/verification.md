# schagent 验收记录

## WebSearch Bench v1

2026 年 12 月 17 日，参赛 ID HB-3A97D 的两轮正式提交均已发布，已在[个人提交记录](https://bench.ainami.tech:3072/#profile/runs)和[比赛详情](https://bench.ainami.tech:3072/#bench=websearch-bench%40v1&review=HB-3A97D)核对，个人详情需要登录。平台显示的第二轮成绩为 **80.00%**，比第一轮提升 20 个百分点。

| 项目 | [第一轮日志](runner.txt) | [插件版日志](runner-plugin.txt) |
| --- | --- | --- |
| 代码 | ef364ba | 43c578b |
| 平台时间 | 04:19 | 09:03 |
| Run ID | run_at5shxgdydf5yas7jhpm73sn64 | run_2kvkm7vlw435nzadil5brm35fo |
| 提交 / 评判 | 5/5 · 5/5 | 5/5 · 5/5 |
| accuracy@1 | 60%（3/5） | 80%（4/5） |
| 执行成功 / 失败 | 5 / 0 | 4 / 1 |
| 超时 / 格式错误 | 0 / 0 | 0 / 0 |
| 总用时 | 118.07 秒 | 213.98 秒 |
| Token | 已知 46,732，第五题未知 | 255,323 |

| 题号 | 第一轮 | 插件版 | 插件版耗时（秒） | 插件版 Token |
| --- | --- | --- | ---: | ---: |
| ws-17A4DA | 通过 | 通过 | 12.11 | 4,555 |
| ws-C29AF9 | 未通过 | 通过 | 8.93 | 4,741 |
| ws-A18A17 | 未通过 | 执行失败 | 57.80 | 54,741 |
| ws-773B4C | 通过 | 通过 | 63.91 | 78,917 |
| ws-CCEC19 | 通过 | 通过 | 71.24 | 112,369 |

两份日志均为 Runner 退出时的记录，去除了动态进度字符。退出时平台仍在评判最后一题，表格采用后续网页公布的完整结果。

## 失分与修复

第二题首轮答案正确，但缺少模型发起的工具调用。插件版在文本题第一次模型请求中要求联网查证，图文输入和本地对话仍支持直接回答。该题第二轮通过。

第三题首轮采用缺少观测日期的统计值，无法准确回答历史日期问题。第二轮的工具轨迹有 8 次搜索返回结果、7 次抓取返回错误，其中 2 次受 robots 限制。模型用完 15 次调用额度后又请求了两个工具，驱动抛出 Model exceeded turn budget，未能提交有效答案。

后续提交 1954f53 修正了预算耗尽时的收尾逻辑。在剩余步数和时间允许时，驱动明确要求根据已有证据作答。若模型仍请求工具，逐一返回拒绝结果并允许一次文本收尾。模拟网关和核心回归测试覆盖了这个过程。修复未再次正式提交，历史数据的准确性仍依赖可获得的带日期来源。

## 当前源码验证

- fd8980a 在 Windows 和 WSL Ubuntu 24.04 上使用 Node 20.12.2 和 pnpm 10.5.0 分别完成冻结锁文件安装、类型检查、ESLint 及 35 项测试，均通过。Linux 测试从空目录执行真实启动脚本，对接本地模拟网关。
- [真实联调](live.json) 使用 gpt-6.2-sol。模型先回答 37 加 28 等于 65，再用 web_search 搜索 Example Domain，Serper 在 2334 毫秒后返回首项 https://example.com/ 。web_fetch 在 1766 毫秒后获得 HTTP 200，模型返回标题、首句与链接。可用 [live 脚本](../scripts/live.ts) 复测。
- [重复率报告](similarity.json) 使用 [TypeScript 检测脚本](../scripts/similarity.ts) 与外部 agent-harness 对照。对每个 .ts 或 .tsx 文件独立取词元，忽略注释、空白与分号。分别匹配连续 12 个原文词元、连续 25 个语法类别。重叠位置只计一次，分母为主项目相应范围的词元数。该指标衡量源码重复，未衡量语义或架构相似度。任一指标达到 20% 会返回非零退出码。

| 目录 | 主项目 / 对照文件 | 原文覆盖 | 归一化覆盖 |
| --- | ---: | ---: | ---: |
| src | 21 / 77 | 109 / 8097 = 1.3462% | 102 / 8097 = 1.2597% |
| src/core | 4 / 11 | 25 / 2647 = 0.9445% | 25 / 2647 = 0.9445% |

## 复测和跑分

~~~sh
corepack pnpm install --frozen-lockfile
corepack pnpm typecheck
corepack pnpm lint
corepack pnpm test
corepack pnpm run plugin --list
corepack pnpm similarity ../参考项目/agent-harness
~~~

相似度检查需要本地参考项目，其余测试可在独立克隆中运行。正式跑分使用已绑定的 Linux 环境、独立 Serper 配置和 [官方 Runner](https://bench.ainami.tech:3072/#docs/download)。两轮使用的 Runner 版本为 3e6b2dd06eeb99f8。

~~~sh
test -x bin/schagent
harness-bench --version
harness-bench list
~~~

下列命令会检查图文题、协议和平台模型调用。临时代理可检查 HTTPS 流量，预检通过后会继续提交正式题目。已完成的记录需要明确加上 --rerun 才会重新开跑。中断时可改用 --resume 加本轮 ID 和同名入口。

~~~sh
harness-bench run --data-id websearch-bench@v1 -- ./bin/schagent
~~~
