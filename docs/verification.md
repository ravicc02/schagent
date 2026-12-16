# schagent 验收记录

## 正式跑分

[个人提交记录](https://bench.ainami.tech:3072/#profile/runs) 显示 2026 年 12 月 17 日 04:19 创建的记录为 **已发布**，已提交 5/5，已评判 5/5，正确 3/5，accuracy@1 为 **60.00%**。已在 [比赛详情](https://bench.ainami.tech:3072/#bench=websearch-bench%40v1&review=HB-3A97D) 逐题核对。个人记录和详情需登录对应账号。[公开榜单](https://bench.ainami.tech:3072/#bench=websearch-bench%40v1) 可查参赛 ID HB-3A97D 和 Agent 名称 schagent。

| 项目 | 记录 |
| --- | --- |
| 数据集 | websearch-bench@v1 |
| Run ID | run_at5shxgdydf5yas7jhpm73sn64 |
| 跑分源码 | [ef364ba](https://github.com/ravicc02/schagent/tree/ef364bac3c158b0abb7c7c6b5a156370d410681a) |
| 环境 | WSL Ubuntu 24.04 x86_64，Node 20.12.2，pnpm 10.5.0，Runner 3e6b2dd06eeb99f8 |
| 预检 | image-001 通过，平台已验证输入输出与模型调用 |
| 运行 | 执行成功 5，超时 0，格式错误 0，执行失败 0 |
| 耗时与用量 | 平台总耗时 118.071 秒。前四题 46,732 Token，第五题用量未知，平台未报告总数 |

| 顺序 | 题号 | 执行 | 评判 | 秒 | Token |
| --- | --- | --- | --- | ---: | ---: |
| 1 | ws-17A4DA | 已提交 | 通过 | 10.95 | 3,753 |
| 2 | ws-C29AF9 | 已提交 | 未通过 | 3.19 | 1,358 |
| 3 | ws-A18A17 | 已提交 | 未通过 | 21.21 | 17,342 |
| 4 | ws-773B4C | 已提交 | 通过 | 30.93 | 24,279 |
| 5 | ws-CCEC19 | 已提交 | 通过 | 51.79 | 未知 |

[Runner 输出](runner.txt) 去除了动态进度字符。首次进程结束时仍在评判最后一题。以同一 ID 执行 resume 查询得到“已发布 · 已评判 5/5”，与个人页面一致。仓库保留提交和评分明细，题面、作答原文、临时附件和模型轨迹留在平台或本机。

### 运行流程

在已绑定的 Linux 环境进入项目根目录，单独配置 Serper，安装 [官方 Runner](https://bench.ainami.tech:3072/#docs/download) 并按平台说明登录。离线检查使用本地测试服务，其中 Linux 子进程从空目录启动真实脚本。

~~~sh
corepack pnpm install --frozen-lockfile
corepack pnpm typecheck
corepack pnpm test
test -x bin/schagent
harness-bench --version
harness-bench list
~~~

下列命令会启动官方检查，通过后直接领题并提交。请先阅读检测说明，临时代理可检查 HTTPS 流量。平台模型、地址、凭据和 CA 由 Runner 注入，本地对话配置不参与评测。

~~~sh
harness-bench run --data-id websearch-bench@v1 -- ./bin/schagent
~~~

中断时使用原 run_id 和同名入口续跑。

~~~sh
harness-bench run --resume <run_id> -- ./bin/schagent
~~~

## 交付版本实测

[64e44c0](https://github.com/ravicc02/schagent/tree/64e44c0b29b20e81d6c1dc7cdccd80861995c67c) 增加了新闻、终端、本地模型切换、提示词变量、缓存和站点过滤等功能。正式记录对应前述 ef364ba，后续没有额外刷榜。

- Windows 和 WSL 分别安装依赖，类型检查、ESLint 均通过，各自运行 32 项测试，失败 0，跳过 0。覆盖工具结果配对、取消、作用域、预算、地址策略、新闻解析和存储、六参数入口、图片、单结果块与轨迹脱敏。
- Windows 在同一个会话执行 [live 脚本](../scripts/live.ts)。gpt-6.2-sol 对“计算 37 加 28，只输出数字，无需网络。”回答 65。下一轮指定先搜索再打开 Example Domain，模型生成两个函数调用。Serper 用时 2028 毫秒，首项为 https://example.com/ 。网页抓取用时 2342 毫秒，HTTP 200。回答包含页面标题、链接及首句 “This domain is for use in documentation examples without needing permission.”。[实测 JSON](live.json) 保留了 UTC 时间、调用 ID、参数和结果。
- Windows 实际采集 Node.js 和 GitHub Blog，TUI 通过 /news --since 60d 显示两条已入库记录，/quit 退出码为 0。WSL 实际采集并查询 Node.js。其他订阅源的当前可用性未逐一验证。可选 Anthropic 适配由模拟响应验证。

## 与 agent-harness 的代码重复率

[复测脚本](../scripts/similarity.ts) 使用 TypeScript 5.9.3 对同名目录下的 .ts 和 .tsx 文件解析取词元，排除空白、注释和分号。每个文件独立滑窗。凡在参考项目中连续出现的窗口，标记其在主项目覆盖的所有位置。重叠位置只计一次，分母仅为主项目该范围内的词元总数。两种口径分别使用连续 12 个原文词元和连续 25 个语法类别。后者会消去标识符名、字符串值和数值差异。

| 范围 | 主项目 / 参考文件 | 原文覆盖 | 归一化覆盖 |
| --- | ---: | ---: | ---: |
| src | 15 / 77 | 191 / 10,740 = 1.7784% | 236 / 10,740 = 2.1974% |
| src/core | 3 / 11 | 25 / 2,318 = 1.0785% | 25 / 2,318 = 1.0785% |

[报告和源码摘要](similarity.json) 可用于核对版本。任一结果达到 20% 时脚本返回非零值。以项目自身为对照时四个结果均为 100%。指标衡量源码片段重复程度，架构和语义上的相似性不在统计范围内。测试、配置、锁文件、依赖和文档不参与计数。

~~~sh
corepack pnpm similarity ../参考项目/agent-harness
corepack pnpm dlx jscpd@4.0.5 --min-lines 5 --min-tokens 40 --format typescript,tsx --reporters json --output .local/clones --silent src ../参考项目/agent-harness/src
~~~

独立交叉检查使用 jscpd 4.0.5。联合扫描共检出 11 组重复片段、91 行，逐组比对两端文件路径，11 组均在参考项目内部，跨工程 0 组。jscpd 原始报告含参考项目源码片段，仅在本地留存。
