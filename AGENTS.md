# AGENTS.md

本文件约束在本仓库中工作的 Agent 与维护者。本仓库是 DeepSeek Harness（DSH）插件 **稍后 / Later** 的独立 pnpm workspace。

## 仓库结构

- 根目录是私有 workspace，只负责依赖、构建、测试与市场条目；真正发布的只有 `packages/dsh-session-later/`。
- npm 包名：`dsh-session-later`；显示名：稍后 / Later；核心定位是**手动“稍后”清单**，不做时间型 snooze。
- 以下内部标识属于兼容契约，除非有明确的迁移方案，否则不要改名：
  - Cordis patch 行 id 与包名：`dsh-session-later`；
  - Host 服务 key / Remote 命名空间 / locale 命名空间：`sessionLater`；Remote 方法：`getState`、`setLater`、`setPinDisabled`、`setTags`、`renameTag`、`deleteTag`（wire 端点 `sessionLater/getState`、`sessionLater/setLater`、`sessionLater/setPinDisabled`、`sessionLater/setTags`、`sessionLater/renameTag`、`sessionLater/deleteTag`，Host Typert id 形如 `dsh-session-later#sessionLater/getState`）；
  - JSON KV 单元：`session_later`，`version: 1`，`hasGlobal: true`，状态形如 `{ version: 1, items: [{ sessionId, markedAt, tags?: string[] }], pinDisabled?: true }`（`tags` 与 `pinDisabled` 仅在非空 / 开启时写入，空数组不落盘）；本机文件 `<DSH_HOME>/storages/session_later.json`；
  - Client 插槽标识：行内按钮 `sidebar.workspaces.session.row.action#session-later`（order 150）；行尾徽标 `sidebar.session.row.trailing#session-later-marker`（order 35）；侧栏入口 `sidebar.panellist#session-later`（order 5）与 `sidebar.panellist.trailing#session-later`；主面板 `main#session-later`；右键/菜单项 `contextMenus.register({ id: 'session-later.toggle', target: 'session', order: 170 })`；菜单图标 `contextMenu.icon#session-later.bookmark`；置顶占位器 `sidebar.workspaces.session.row.action#pin`（order 200，**priority: -1**，仅在 `pinDisabled` 时注册，以低优先级影子覆盖原生 `pin` priority 0 并用空组件隐藏行内置顶按钮，释放即恢复原生项）；
  - 多窗口同步频道：`BroadcastChannel('dsh-session-later:sessionLater')`；
  - locale 命名空间 `sessionLater`；热重载时若基础命名空间被旧构建占用，允许为本次 fiber 使用临时私有命名空间 `sessionLater.<rev>`。

## 维护边界

- 「稍后」是插件自有的手动标记：不写入会话日志，不调用 DSH 的 `pinSession` / `archiveSession` / `sessionStatus`，不保存会话正文或标题副本（只存 `sessionId`、`markedAt` 与用户自己输入的标签文本 `tags`）。**默认不修改置顶、归档、未读状态**；唯一例外是用户主动开启「关闭置顶功能」时，经官方 `remote.workspace.unpinSession` 取消置顶（见下条）。文档与文案不要把默认行为写成绝对承诺。
- 标签规则（`src/shared.ts`，不要在不同层各写一套）：每会话最多 5 个（`MAX_TAGS_PER_SESSION`）、每个 1–24 个码点（按 `Array.from` 计，`MAX_TAG_LENGTH`）；`normalizeTagText` 做 NFC、trim、去掉开头 `#`/`＃`、合并空白、拒绝控制字符；`normalizeTagList` 大小写不敏感去重并保留首次写法、对上限定界；已存数据由 `normalizeStoredTags` 严格校验（非数组/非法类型/重复/超限 → `CORRUPT_MESSAGE`）。标签只挂在已标记会话上：`setTags` 拒绝未标记会话；移出稍后时标签随条目删除，重新标记从空开始；切换置顶开关、重复标记、幂等 `setTags` 不丢标签；客户端必须先本地校验再提交，Host 为权威。`renameTag(from, to)` / `deleteTag(tag)` 是 Host 原子全量操作：不区分大小写匹配所有条目、重命名到已有标签时合并去重、来源不存在为 no-op；批量加标签/批量移出在客户端逐条调用 `setTags`/`setLater`（非整批原子，批量加标签前必须做 5 个上限预检，整批不执行并提示）。
- 打开会话不会清除标记；只有「移出稍后」（行内按钮、菜单、面板 ×）才清除。归档会话保留并标注；已不存在的会话显示为失效；这不是 bug。
- 「关闭置顶功能」开关（`pinDisabled: true`）开启时：隐藏会话行置顶按钮，并通过官方 `ctx.remote.workspace.unpinSession({ sessionId })` 取消所有 `pinnedSessionIds`；同时监听 `ctx.workspaces.list`，发现有新的置顶就立即取消并提示。关闭开关只恢复行内置顶按钮，不自动重新置顶。不要为此修改 `ctx.workspaces` / `ctx.remoteAccess` 等共享服务，也不要注入 DOM/CSS 去隐藏原生控件。实现约定：`pinGeneration` 使关闭/卸载后的在途协程不再发后续 RPC；`unpinAgain`/`pendingBlockedAnnounce` 不丢在途事件；同一轮 pinned key 无变化或达到 5 轮上限即停止，避免失败热循环；`readPinnedSessionIds()` 返回 `null` 表示未知（不是空）；blocker 注册或 watcher 订阅失败只提示一次 `pinPolicyUnavailable`，不得阻断其它功能。上述行为在 `test/client-apply.test.ts` 有回归测试。
- DSH 目前没有公开 API 移除其它插件注册的会话菜单项（`contextMenus.register` 按 `target + id` 去重且原生 `session.pin` 无法由第三方释放），所以关闭置顶期间会话菜单里的「置顶会话」仍会显示；只能靠上述监听器自动撤销，并必须在文档中如实说明这一限制。
- Host 侧只暴露 `getState` / `setLater` / `setPinDisabled` / `setTags` / `renameTag` / `deleteTag` 六个 Remote 方法；持久化只使用 JSON KV 单元 `session_later`。数据损坏或版本未知时必须拒绝启动并保持原数据不动，不能静默清空。标签属于标记项本身（`LaterItem.tags?: string[]`，空数组省略），不建独立标签表；全局重命名/删除直接遍历所有条目原子提交。
- 不发起网络请求，不加遥测/上报，不把用户数据发送到第三方；唯一的跨窗口通信是浏览器同源 `BroadcastChannel`，只传 `'changed'` 通知，状态始终以 Host 为准。
- Client 只使用 DSH 公开插槽、服务与标准 props（`inject: ['slots', 'remote', 'locale', 'contextMenus', 'uiWorkspace', 'workspaces']`；`useSessions` / `useWorkspaces` / `useSessionStatus`），不要 `require('@deepseek-ai/dsh-*')` 客户端包，也不要直接写宿主 DOM。`remote.workspace` 不在 `inject` 中，只能作为可选依赖通过 `ctx.get('remote.workspace') ?? ctx.remote.workspace` 尽力获取，缺失时降级提示。全部 DSH 依赖与证据见 `packages/dsh-session-later/ARCHITECTURE.md` 第 9 节。
- 主题颜色只用 DSH 主题 token（`--dsw-alias-*`；当前使用 bg-base / bg-layer-1 / bg-layer-2 / border-l1 / border-l2 / brand-primary / label-primary / label-secondary / state-error-primary / state-success-primary / state-warn-primary），不要写死浅色或深色颜色。
- 图标使用自绘书签（未标记空心、已标记琥珀色实心），不要换回时钟——「自动化任务」已使用时钟，会重复；也不要直接复制第三方品牌素材。
- 必须兼容 `packages/dsh-session-later/package.json` 中 `engines.dsh` 声明的 DSH 版本（当前 `^0.4.0-rc.2`，仅在 0.4.0-rc.2 上实测）。DSH 升级后先跑完整测试，再按 `UPGRADE-CHECKLIST.md` 回归。
- 保持 `locale/en.json`、`locale/zh.json`、`src/client.ts` 的 `DICT`、`README.md`、`ARCHITECTURE.md`、`UPGRADE-CHECKLIST.md` 与当前显示名、图标、用户可见行为一致；中英文案 key 必须一一对应。
- 文档分工：`README.md` 是介绍与快速上手（保持简短）；`GUIDE.md` 是面向用户的使用指南与常见问题；`ARCHITECTURE.md` 记录设计不变量、失败模式与 DSH 依赖契约；`UPGRADE-CHECKLIST.md` 是升级回归清单；`CHANGELOG.md` 记录版本变化；本文件约束维护与发布。用户可见行为、文案或入口变化时同步 `README.md` 与 `GUIDE.md`；结构性、依赖或兼容性变化更新 `ARCHITECTURE.md` 与 `UPGRADE-CHECKLIST.md`。
- 置顶协程约定：`activePinned` 过滤自身 unpin 触发的快照通知，只对不在本轮集合中的新置顶回扫与提示；`failedInPass` 保证同一轮内失败项不被立即重复尝试，剩余 pinned 全部失败即停，等待显式重试/新事件。单个插槽注册失败只 warn，不得中断其余插槽/菜单/Remote 注册。
- 客户端健壮性约定：Host Remote 永远未挂载时 `apply` 必须在 `namespaceFiber.await()` 后检测 `remoteAttached` 并 `store.fail(...)`，不能停在 loading；`refresh()` 成功要清除 `lastError`；`sessionsLoaded` 仅当 `sessions.phase === 'ready'`（其它 phase 视为未知，不标失效）；locale 回退语言按 `ctx.locale.getLocale()/getSnapshot()` 的 `active` 选择（`zh*` → 中文，否则英文）；`phase === 'error'` 且列表为空时不显示空态/加载文案；菜单在 `phase !== 'ready'` 时返回 disabled 项；`pending` 期间菜单点击提示「正在更新…」；置顶策略安装失败/watcher 缺失要提示兼容性问题；同一会话存在在途写入（`pending` 含该 sessionId）时 `setLater`/`setTags` 返回 `false` 且界面禁用控件；标签编辑须用 `compositionstart/end` + `isComposing` 保护中文输入法，Esc/「完成」后焦点回到标签按钮，移除行后标签编辑区自动收起。修改这些路径时同步补 `test/client-apply.test.ts` / `test/client-store.test.ts` / `test/view.test.ts`。

## 开发与检查

需要 Node.js 22+、pnpm 11。仓库只有一个根锁文件 `pnpm-lock.yaml`。

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test            # 先构建 dist/，再跑全部 Vitest 测试
pnpm test:later      # 仅构建并测试本插件
```

- 提交前必须通过 `pnpm typecheck` 与全部 Vitest 测试（源码与测试两套 tsconfig；当前 6 个测试文件 / 81 项：`test/host-service.test.ts` 在真实 Cordis 上下文验证 Host 服务，`test/client-apply.test.ts` 在 jsdom 加载真实构建的 client bundle 并用 React DOM 驱动「关闭置顶功能」开关与标签编辑/联想/筛选/批量/管理/输入法，覆盖 Host 版本探测、Remote 未挂载错误态、英文 locale 回退、置顶失败/竞态/中途关闭/重试与降级提示）。
- `dist/` 由 `scripts/build-package.mjs` 生成（Host 由 `tsc` 编译，Client 由 esbuild 打包并包进 `window.__ModuleLoader__.load`），**不入库、不要手改或提交**。
- 运行时依赖：`@deepseek-ai/cordis@4.3.0`、`@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6`（与当前 DSH 版本线匹配）；React 由 DSH 客户端提供，不得打进 bundle。不要随意升级这些版本；需要升级时先核对 DSH 运行时版本并完整回归。
- 保持 TypeScript 严格检查与现有代码风格；与核心行为相关的改动（存储、校验、Remote、状态队列、排序、状态判断、文案或 UI 交互）必须补充或更新测试。
- 修改 Client 时保持热重载安全：所有注册与资源都在 `ctx.effect` / 返回 disposer 中托管；locale 重复注册失败不能阻断激活；卸载后需能再次 `apply`。Host 能力握手不要靠检查 `remote.sessionLater` 上是否有某方法（Client 自己的 descriptor 会安装全部方法，旧 Host 也会通过）；使用 `getState` 结果中的运行时 `api` 字段（`HOST_API_VERSION`，见 `src/shared.ts`）：`remoteApi.getState` 发现 `api` 缺失或低于要求时抛 `hostOutdated`，让 `refresh()` 进入错误态；Host 重载后「重试」/focus 刷新自愈。新增 Remote 方法或依赖新结果形状时 bump `HOST_API_VERSION`。
- Client 已拆分为 `src/client.ts`（entry/Remote/置顶策略）、`src/client-panel.ts`（面板与行组件）、`src/client-glyphs.ts`、`src/client-styles.ts`、`src/client-dict.ts`；改动时保持职责边界，`client.ts` 只保留入口与策略。
- CI 位于 `.github/workflows/ci.yml`（push/PR：install、typecheck、build、test、pack dry-run）；包内 `pnpm test` 会先构建 `dist/`。发布前仍需本地实机回归。

## 开源与隐私卫生

- 禁止提交个人绝对路径（如 `/Users/...`）、个人邮箱、Token、Cookie、密钥、公司/内部业务信息或本地调试记录。
- Git 提交作者与提交者使用仓库本地配置的 GitHub noreply 邮箱；不要使用个人邮箱提交。
- 本地调试信息、个人发布命令与本机链接只放在 `.local/`（如 `.local/PUBLISHING.md`）。该目录已被 `.gitignore` 忽略，也不会进入 npm 包；不要强制提交，不要把它加入发布 `files`。
- 发布白名单是 `packages/dsh-session-later/package.json` 的 `files`。新增文件前确认不会误发布本地内容。
- 修改用户可见的隐私边界（数据读取、保存对象、本地存储、网络行为）时，必须同步更新 `README.md` 的「隐私与数据」、`locale` 描述、UI 文案与 `CHANGELOG.md`。
- 面向用户的文案准确、简洁、不夸大；改动图标、按钮名或交互后，要清理 README、locale、UI hint 与升级清单里的过时文案（例如历史上的“时钟”已全部替换为“书签”）。

## 发布前检查清单

发布前按顺序逐项完成；任何一项失败或未确认，都不得进入下一步。必须区分「构建通过」「已暂存到 npm」「已批准公开」三种状态，未执行 `stage approve` 前不要对外称已发布。

### 1. 范围与行为审计

- [ ] 明确目标版本号与变更范围；用 `git status`、`git diff` 复核所有改动，确认没有无关改动、调试残留或未提交文件。
- [ ] 复核核心链路未被破坏：行内书签按钮与右键/`⋯` 菜单「标记为稍后 / 移出稍后」；成功与失败提示；侧栏「稍后」计数；行尾琥珀色书签；面板列表、搜索、排序（活跃 → 已归档 → 已失效，同组按最近活动倒序）；点击面板行打开会话且**标记保留**；面板 × 与菜单移出；空态、加载态、错误态；归档/失效行 `aria-disabled` 与点击说明；多窗口刷新。
- [ ] 复核「关闭置顶功能」开关：默认关闭时原生置顶按钮与行为不变；开启后行内置顶按钮被隐藏（priority -1 影子覆盖）、已有置顶通过 `remote.workspace.unpinSession` 被取消、新的置顶会被监听器立即撤销并提示；关闭后原生置顶按钮恢复且不自动重新置顶；开关状态跨重启与多窗口一致；菜单项仍显示的限制已在 README / 升级清单中说明。
- [ ] 新增能力必须具备失败、空结果、宿主不可用或存储写入失败时的回退/降级路径：Remote 不可用时面板显示错误且不提供无效重试；写入失败保持原状态并提示；存储损坏时拒绝激活并保留原数据。
- [ ] 不新增遥测/网络请求；不写会话日志、不调用归档/未读接口、不保存会话正文或标题副本；开关关闭时不调用置顶/取消置顶接口，开启时仅通过官方 `unpinSession` 取消置顶。本地存储字段变化必须如实写入文档与 CHANGELOG。
- [ ] 重构不得悄悄改变行为；涉及 UI 交互、Remote/存储契约、可用性（键盘/读屏）或兼容边界的改动，要在 `UPGRADE-CHECKLIST.md` 增加对应回归项。

### 2. 版本、文档与文案

- [ ] 修改 `packages/dsh-session-later/package.json` 的版本号，并同步 `packages/dsh-session-later/CHANGELOG.md`（日期、用户可见行为、数据/隐私变化）。
- [ ] 同步 `packages/dsh-session-later/README.md`（介绍、能力、快速上手、隐私与数据、已知限制）与 `GUIDE.md`（操作步骤、状态说明、常见问题）；行为变化时更新，不要只改代码。
- [ ] 同步双语 UI：新增或修改的文案必须同时更新 `src/client.ts` 的 `DICT` 中文与英文字典（key 集合一致）；`locale/en.json`、`locale/zh.json` 的插件标题/描述同步更新，不能只改一边。
- [ ] 检查旧行为的过期文案（README、CHANGELOG、升级清单、UI hint、locale 元数据、市场条目），确保与最终实现一致，特别是图标（书签）、按钮名（「标记为稍后」/「移出稍后」）、持久化位置与手动清除语义。
- [ ] 涉及隐私边界、数据读取/保存对象或本地存储变化时，必须更新 README「隐私与数据」、locale 描述与 CHANGELOG。
- [ ] 更新 `UPGRADE-CHECKLIST.md` 的适用插件版本与本轮新增/变更的回归项；仓库地址、包名或显示名变化时，同步 `package.json` 的 `repository` / `homepage` / `bugs` 和 `market/awesome-dsh-plugin/` 下的条目文件名、`url`、`name` 与中英文描述，以及根 README 与 `.local/PUBLISHING.md`。
- [ ] 检查 `git diff --check` 通过，且改动中没有个人绝对路径、个人邮箱、Token、Cookie、密钥、公司/内部信息或本地调试记录（`.local/` 不入库）。

### 3. 构建、测试与打包检查

在最后一次源码或配置修改之后执行：

```bash
cd <workspace-root>
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
git diff --check
```

- [ ] TypeScript 严格检查通过（源码 `tsconfig.json` 与测试 `tsconfig.test.json`）。
- [ ] 全部 Vitest 测试通过；存储/校验、Host 服务、状态队列、视图模型、真实 Client bundle 渲染与打包契约、失败/回退路径均有覆盖。
- [ ] 构建成功；确认 `dist/index.js`、`dist/typert.js`、`dist/store.js`、`dist/shared.js`、`dist/view.js`、`dist/later-client-store.js`、`dist/client.js` 由最终代码重新生成（不要手改或提交 `dist/`）。
- [ ] 在 `packages/dsh-session-later/` 执行 `npm pack --dry-run`（会触发 `prepack` 构建），确认包名、版本号与 tarball 文件清单：只允许 `dist/`、`cordis.patch.yml`、`locale/*.json`、`icon.svg`、`README.md`、`GUIDE.md`、`LICENSE`、`CHANGELOG.md`、`ARCHITECTURE.md`、`UPGRADE-CHECKLIST.md`（以及 npm 固定包含的 `package.json`）。
- [ ] 确认 tarball 不含 `src/`、`test/`、`.local/`、`node_modules/`、缓存、日志、凭据、`.tgz`、绝对路径或其他本地文件；发布 `files` 白名单有变化时特别复核。
- [ ] 确认最终改动的检查结果对应当前 HEAD；检查构建、测试或打包过程中没有留下未跟踪缓存/临时文件（例如 `.pnpm-store/`、`.tgz`）；发布前 `git status --short` 应为空。

### 4. Git 提交与推送

- [ ] 提交作者与提交者使用仓库本地配置的 GitHub noreply 邮箱。
- [ ] 发布提交包含版本号、CHANGELOG、README、locale、升级清单、市场条目、测试以及所有源码改动，且没有把 `.local/`、凭据或构建缓存加入版本库。
- [ ] 先推送发布提交到远程发布分支并确认同步：`git push origin main`（或当前发布分支）后，`git status -sb` 不显示领先/落后远程。
- [ ] 记录发布提交哈希；如推送失败，先解决远程/权限问题，不要跳过推送直接发布 npm。
- [ ] 当前仓库尚未创建 GitHub 远程（见 `.local/PUBLISHING.md`）；在远程创建并推送成功前，不得声称已推送。

### 5. npm 登录与 staged publishing

- [ ] 在 `packages/dsh-session-later/` 确认 npm 登录状态：`npm whoami` 成功且账号有发布权限。若返回 401/E401、token 失效或需要 OTP，停止发布并让维护者执行 `npm login`；不要把 token 发到聊天、写进仓库、屏幕输出或日志。
- [ ] 如果 npm 全局 cache/log 目录不可写，仅在当前命令中通过环境变量使用可写临时目录（例如 `npm_config_cache=/tmp/... npm_config_logs_dir=/tmp/...`），不要修改全局配置，也不要把临时目录带进提交。
- [ ] 从包目录执行 `npm pack --dry-run` 复核最终 tarball，再执行 staged publish（本机 npm `< 11.15.0` 时使用 `npx npm@11.15.0`）：

  ```bash
  cd packages/dsh-session-later
  npm pack --dry-run
  npx npm@11.15.0 stage publish --access public
  npx npm@11.15.0 stage list
  npx npm@11.15.0 stage view <stage-id>
  ```

- [ ] 确认 `stage publish` 输出中的包名、版本、tarball 大小/文件数与本地 `npm pack --dry-run` 一致；`stage publish` 会自动触发 `prepack` 构建，不要从 workspace 根发布私有包。
- [ ] 只使用维护者亲自确认过的版本号；不要把直接 `npm publish --access public` 作为标准流程（它会要求 OTP）。
- [ ] 只有维护者执行 `npx npm@11.15.0 stage approve <stage-id>`（需要 2FA）或在 npmjs.com 批准后，版本才公开；在批准前只报告「已暂存」，不要声称已经发布。
- [ ] 批准后验证公开结果：`npm view dsh-session-later version dist-tags` 显示目标版本且 `latest` 指向它；在隔离 profile 中安装目标版本，按 `UPGRADE-CHECKLIST.md` 回归加载、标记/取消、面板打开/移出与持久化。

## 发布与市场条目

以下为发布命令、staged publishing 细节与市场条目的操作补充；发布前仍须逐项完成上一节清单。

- 版本号在 `packages/dsh-session-later/package.json` 修改，并同步更新 `packages/dsh-session-later/CHANGELOG.md`。
- 发布前在包目录执行 `npm pack --dry-run`（会触发 `prepack` 构建），确认包内只包含 `dist/`、`cordis.patch.yml`、`locale/`、`icon.svg`、`README`、`GUIDE`、`LICENSE`、`CHANGELOG`、`ARCHITECTURE.md`、`UPGRADE-CHECKLIST`。
- npm 使用 staged publishing 作为标准发布流程，需要 npm CLI `>= 11.15.0`（`npm stage publish`）。本机 npm 较旧时可从包目录通过 `npx npm@11.15.0 ...` 临时执行；不要从 workspace 根发布私有包。

  ```bash
  cd packages/dsh-session-later
  npm pack --dry-run
  npx npm@11.15.0 stage publish --access public
  npx npm@11.15.0 stage list
  npx npm@11.15.0 stage view <stage-id>
  npx npm@11.15.0 stage approve <stage-id>   # 批准需要维护者 2FA
  npx npm@11.15.0 stage reject <stage-id>
  ```

  `stage publish` 只把版本送入 npm 暂存区，**不需要 2FA/OTP**，也不会立即公开可安装；维护者需在 npmjs.com 或 CLI 中执行 `stage approve`（批准这一步需要 2FA），之后该版本才正式发布。不要使用直接 `npm publish --access public` 作为标准流程（它会要求 OTP）。
- 当前准备的仓库名是 `gintamamadao/dsh-session-later`（截至 2026-12-31 尚未在 GitHub 创建）；`package.json` 的 `repository` / `homepage` / `bugs` 与 `market/awesome-dsh-plugin/gintamamadao__dsh-session-later--packages-dsh-session-later.yml` 已按该名称写好。若最终仓库名不同，四者（含根 README 与 `.local/PUBLISHING.md`）一起改。
- 市场条目的中英文描述保持准确、简洁，不夸大功能；提交收录前先确认仓库已公开推送、npm 版本已正式发布。个人发布步骤见 `.local/PUBLISHING.md`（不入库）。
