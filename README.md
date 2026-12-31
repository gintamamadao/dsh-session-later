# dsh-session-later

DeepSeek Harness（DSH）插件 **稍后 / Later** 的 pnpm workspace 仓库。仓库：[gintamamadao/dsh-session-later](https://github.com/gintamamadao/dsh-session-later)。

## 文档

| 文档 | 内容 |
|---|---|
| [插件 README](packages/dsh-session-later/README.md) | 介绍、安装、功能与隐私 |
| [GUIDE](packages/dsh-session-later/GUIDE.md) | 使用指南、状态说明与常见问题 |
| [ARCHITECTURE](packages/dsh-session-later/ARCHITECTURE.md) | 设计不变量、DSH 依赖契约、兼容策略与测试矩阵 |
| [UPGRADE-CHECKLIST](packages/dsh-session-later/UPGRADE-CHECKLIST.md) | DSH / 插件升级回归清单 |
| [CHANGELOG](packages/dsh-session-later/CHANGELOG.md) | 版本变化 |
| [AGENTS.md](AGENTS.md) | 维护边界与发布流程 |

## 目录结构

```text
dsh-session-later/
├── AGENTS.md             # 维护边界与发布清单
├── package.json          # workspace 根脚本
├── pnpm-workspace.yaml / pnpm-lock.yaml
├── scripts/build-package.mjs
├── market/               # 插件市场条目
├── .github/workflows/    # CI
└── packages/dsh-session-later/
    ├── src/ test/ locale/
    ├── README.md / GUIDE.md / ARCHITECTURE.md
    ├── UPGRADE-CHECKLIST.md / CHANGELOG.md
    └── package.json / cordis.patch.yml / icon.svg
```

## 开发

```bash
pnpm install --frozen-lockfile
pnpm typecheck     # 自动构建后检查源码与测试
pnpm test          # 自动构建后运行全部 Vitest
```

需要 Node.js 22+、pnpm 11。`dist/` 由构建脚本生成、不入库；CI 在 push / PR 时执行同样的检查与 `npm pack --dry-run --json` 白名单校验。测试说明见 [ARCHITECTURE](packages/dsh-session-later/ARCHITECTURE.md#11-测试与-ci)。

## 发布状态

- 当前工作区版本：`0.8.4`（尚未发布）；GitHub 仓库已公开。
- npm：[`dsh-session-later`](https://www.npmjs.com/package/dsh-session-later) 已发布，`latest` = `0.8.3`。
- 市场收录尚未提交；后续发布步骤见 `.local/PUBLISHING.md`（不入库），发布检查见 [AGENTS.md](AGENTS.md)。

## License

MIT。
