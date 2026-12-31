# dsh-session-later

DeepSeek Harness（DSH）插件 **稍后 / Later**（`dsh-session-later`）的独立 pnpm workspace 仓库。

- npm 包名：`dsh-session-later`
- 插件目录：[`packages/dsh-session-later`](packages/dsh-session-later/README.md)
- 详细说明：[`packages/dsh-session-later/README.md`](packages/dsh-session-later/README.md)
- 使用指南与常见问题：[`packages/dsh-session-later/GUIDE.md`](packages/dsh-session-later/GUIDE.md)
- 架构与 DSH 兼容性指南：[`packages/dsh-session-later/ARCHITECTURE.md`](packages/dsh-session-later/ARCHITECTURE.md)
- 升级回归清单：[`packages/dsh-session-later/UPGRADE-CHECKLIST.md`](packages/dsh-session-later/UPGRADE-CHECKLIST.md)
- 变更记录：[`packages/dsh-session-later/CHANGELOG.md`](packages/dsh-session-later/CHANGELOG.md)
- 维护与发布约定：[`AGENTS.md`](AGENTS.md)
- 个人发布笔记（本地、不入库）：`.local/PUBLISHING.md`

## 目录结构

```text
dsh-session-later/
├── AGENTS.md             # 维护边界、开发检查与发布前检查清单
├── package.json          # workspace 根：私有包、统一脚本
├── pnpm-workspace.yaml   # packages/*
├── pnpm-lock.yaml        # 唯一的依赖锁文件
├── scripts/
│   └── build-package.mjs
├── tsconfig.base.json
├── market/
│   └── awesome-dsh-plugin/  # 提交到 awesome-dsh-plugin 的条目文件
└── packages/
    └── dsh-session-later/
        ├── src/          # Host 服务 + Remote、Client UI、存储与视图模型
        ├── test/         # Vitest：存储、Host Cordis、视图、状态、jsdom bundle、打包契约
        ├── locale/       # 插件标题/描述（zh、en）
        ├── UPGRADE-CHECKLIST.md
        ├── ARCHITECTURE.md  # 设计不变量、失败模式、DSH 依赖与升级策略
        ├── GUIDE.md         # 面向用户的使用指南、状态说明与常见问题
        ├── README.md
        └── CHANGELOG.md
```

## 安装

在 DSH 的**插件**页点击**添加插件**，输入 `dsh-session-later` 安装（发布到 npm 后）；或：

```bash
dsh plugin --profile <profile> add dsh-session-later
```

本地开发安装时，在**插件 → 添加插件**中选择 `packages/dsh-session-later` 目录的绝对路径。安装后刷新页面：侧栏会话行悬停出现书签按钮，左侧「全局面板」列表出现「稍后」入口。

## 开发

需要 Node.js 22+ 与 pnpm 11。

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test          # 构建并运行全部测试
pnpm test:later    # 仅构建并测试 dsh-session-later
```

`dist/` 由 `scripts/build-package.mjs` 生成，不入库。测试不访问网络、不启动 DSH、不读写真实会话：Host 服务在真实 Cordis 上下文测试，Client bundle 在 jsdom 中加载并断言渲染与交互，另含存储、视图模型、状态队列与打包契约测试。详见 [AGENTS.md](AGENTS.md) 与 [UPGRADE-CHECKLIST.md](packages/dsh-session-later/UPGRADE-CHECKLIST.md)。

## 发布

### npm staged publishing（标准流程）

1. 在 `packages/dsh-session-later/package.json` 更新版本号，并同步更新 `CHANGELOG.md`；按 `AGENTS.md` 的发布前检查清单完成审计、文档/文案、构建/测试/打包与 Git 提交推送。
2. 在包目录检查发布内容并暂存版本：

   ```bash
   cd packages/dsh-session-later
   npm pack --dry-run          # 检查 tarball 清单（会触发 prepack 构建）
   npm login                   # 首次或 token 失效时登录有发布权限的账号
   npm stage publish --access public
   ```

   `npm stage publish` 需要 npm CLI `>= 11.15.0`。如果本机 npm 较旧，可用 `npx npm@11.15.0 stage publish --access public` 临时执行；高版本 npm 可能要求更高 Node 版本，按本机环境选择兼容版本。暂存操作**不需要 2FA/OTP**，但版本此时还不会公开可安装。

3. 查看暂存状态并等待维护者批准：

   ```bash
   npm stage list
   npm stage view <stage-id>
   npm stage approve <stage-id>   # 批准需要维护者 2FA
   npm stage reject <stage-id>    # 需要时拒绝并移除暂存版本
   ```

   也可以在 npmjs.com 的暂存发布页面审核批准。只有执行 `stage approve` 后版本才会正式发布；发布后可用 `npm view dsh-session-later version dist-tags` 确认，并在隔离 profile 中安装回归（见 `UPGRADE-CHECKLIST.md`）。直接 `npm publish --access public` 会要求 OTP，不作为标准流程。

> 当前状态（2026-12-31）：插件已本地安装并验证；npm 包尚未发布，GitHub 仓库 `gintamamadao/dsh-session-later` 尚未创建。`package.json` 的 `repository` / `homepage` / `bugs` 与市场条目已按该仓库名准备，若使用别的仓库名需一起改名。个人发布步骤见 `.local/PUBLISHING.md`。

### 市场条目

提交到 DSH 插件市场的条目位于
`market/awesome-dsh-plugin/gintamamadao__dsh-session-later--packages-dsh-session-later.yml`（`category: session`）。
提交收录前先完成 GitHub 推送与 npm 正式发布；版本变更见 [CHANGELOG](packages/dsh-session-later/CHANGELOG.md)。
