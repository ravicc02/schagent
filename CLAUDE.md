# schagent 开发指引

- 使用 pnpm 10.5.0 和 TypeScript 严格模式。提交前运行 corepack pnpm typecheck、corepack pnpm lint、corepack pnpm test。格式化用 corepack pnpm format。
- 改动按 feat、fix、test、docs 等 Conventional Commits 类型提交。核心只依赖模型与工具接口，保持 CLI、TUI 和跑分共用同一驱动。
- 日常测试使用模拟模型。live 消耗真实配额，harness-bench run 会正式提交。Linux 环境单独安装依赖，保留 bin/schagent 的 LF 和可执行位。
- 不提交参考工程、个人配置、密钥、登录信息、原始轨迹或本地数据库。对外发布仅使用已复核的脱敏证据。
