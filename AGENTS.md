# AGENTS.md

本仓库是 DeepSeek Harness（DSH）插件 **稍后 / Later** 的 pnpm workspace，约束维护者与 Agent。

## 仓库与契约

- 仅发布 `packages/dsh-session-later/`；根目录只负责依赖、构建、测试与市场条目。
- npm 包名 `dsh-session-later`；显示名「稍后 / Later」；定位为**手动「稍后」清单**，不做定时 snooze。
- 以下标识属兼容契约，改名需迁移方案：
  - **包 / 命名空间**：包名 `dsh-session-later`；Cordis patch 行 id `dsh-session-later`；locale 命名空间 `sessionLater`（热重载冲突时可用私有命名空间 `sessionLater.<rev>`）。
  - **Host 服务 / Remote**：服务 key 与 Remote 命名空间 `sessionLater`；10 个方法 `getState`、`setLater`、`setTags`、`renameTag`、`deleteTag`、`setSummary`、`summarize`、`importState`、`deleteRemoved`、`clearRemoved`。
  - **存储**：JSON KV 单元 `session_later`，`version: 1`，`hasGlobal: true`；状态 `{ version: 1, items: [{ sessionId, markedAt, tags?: string[], summary?: string }], removed?: [{ sessionId, markedAt, tags?: string[], summary?: string, removedAt }] }`（可选字段仅在非空时写入；旧版 `pinDisabled` 读取时忽略、下次写入丢弃）；文件 `<DSH_HOME>/storages/session_later.json`；局部损坏恢复前先写备份单元 `session_later_backup_<time>_<rand>`。
  - **插槽**（id 或 key + order）：
    - 行内书签 `sidebar.workspaces.session.row.action#session-later`（150）
    - 行尾徽标 `sidebar.session.row.trailing#session-later-marker`（35）
    - 入口 `sidebar.panellist#session-later`（5）与 `sidebar.panellist.trailing#session-later`
    - 面板 `main#session-later`；菜单图标 `contextMenu.icon#session-later.bookmark`
    - 会话菜单 `contextMenus.register({ id: 'session-later.toggle', target: 'session', order: 170 })`
    - 置顶图标占位器 `sidebar.workspaces.session.row.action#pin`（id `pin`，order 200，`priority: -1`，固定注册、无条件渲染 `null`；只隐藏行内置顶图标，不改变置顶状态）
  - **多窗口**：`BroadcastChannel('dsh-session-later:sessionLater')`，只发 `'changed'`。
  - **握手与写保护（协商区间）**：`HOST_API_VERSION = 5`、`MIN_COMPATIBLE_HOST_API = 4`、`MIN_COMPATIBLE_CLIENT_API = 4`（`src/shared.ts`）；`getState` 附带运行时 `api` 字段与可选 `recovery: { skipped, backup? }`；所有写方法与 `summarize` 携带 `clientVersion`，Client 发送 `min(HOST_API_VERSION, host.api)`，Host 接受 `[MIN_COMPATIBLE_CLIENT_API, HOST_API_VERSION]` 内的整数，区间外 / 缺失才拒绝并返回「插件已更新，请刷新页面后再操作」。不要恢复精确相等校验。

## 维护边界

- **手动清单**：打开会话不清除标记，只有「移出稍后」才离开活跃列表；移出是软删除，保留 30 天（含标签、简介、`removedAt`），可恢复；重新标记同 id 恢复原标签、简介与 `markedAt`；归档 / 失效会话保留并标注，不是 bug。
- **数据最小化**：活跃条目只存 `sessionId`、`markedAt`、用户输入的 `tags` 与可选 `summary`；移出条目另存 `removedAt`；不保存完整对话、标题、路径或备注；不写会话日志。默认不读取聊天历史、不调用模型——唯一例外是用户点击「生成简介」：只读取真实用户 / 助手对话（按 `source.kind` 过滤压缩检查点、运行时上下文、技能目录、时间提醒、工作区规则等系统注入；选首个 + 最近 4 个用户回合及各自最后助手回复；每条截断到 4000 码点），经 DSH 当前默认模型生成 `summary`（关闭思考、输出上限 500 tokens、提示要求 2–3 句 150–200 字纯文本、生成结果按句子边界截断到 500 码点、存储 / 手动编辑上限 2000 码点）；不点击不读取、不调用。长简介（>120 码点）在面板折叠 3 行并可展开 / 收起，不裁剪存储内容。
- **数据恢复与备份**：已知 `version: 1` 内逐条校验，跳过损坏条目 / 字段并计数；写回修复状态前先备份原始 `global` 到同后端的 `session_later_backup_<time>_<rand>` KV 单元；备份失败则不激活、原文件不动；未知版本 / 顶层结构不可识别仍拒绝激活并保留原文件。`getState` 的 `recovery` 只作运行时字段；Client 显示可关闭提示。
- **导入导出**：客户端导出 `LaterState`（活跃 + `removed`）为 JSON；导入文件先限制 ≤5 MB，再 `normalizeState` 校验并清理过期 `removed`，展示「新增 / 跳过」预览；用户选择合并（已有活跃 / 移出条目一律保留，只新增本机不存在条目）或经二次确认替换（整体替换活跃 / 移出条目）；两种模式都忽略旧版导入的 `pinDisabled` 字段；导出文件含标签与简介，文档须提醒妥善保管。
- **回收站提前清理**：`deleteRemoved(id)` 永久删除单条、`clearRemoved()` 清空全部；Host 每小时执行 `pruneExpired()`，配合打开 / 写入时的 30 天清理；单条移出后 Client 提供可关闭的行内「撤销」提示。
- **默认不动原生状态**：
  - 不调用 `pinSession` / `unpinSession` / `archiveSession` / `unarchiveSession` / `sessionStatus`，不改归档 / 未读 / 置顶状态，不改写 `workspace.json`。
  - 只通过插槽覆盖隐藏侧栏会话行的原生 `pin` 图标；会话菜单里的「置顶会话 / 取消置顶」仍由 DSH 原生提供且正常生效，不撤销、不监听置顶列表、不提示、不重试。
  - 不注入 `workspaces`、不使用 `remote.workspace`，不修改 `ctx.workspaces` / `ctx.remoteAccess` 或注入 CSS / DOM hack；禁用 / 卸载插件后原生行内图标恢复。
- **固定隐藏图标（无开关）**：不提供关闭置顶的开关、存储字段或自动取消置顶逻辑；文档与文案必须表述为“隐藏行内置顶图标，置顶仍可在会话菜单使用”，不得暗示插件会取消置顶。
- **标签规则**（实现集中在 `src/shared.ts`，各层不得另写一套）：
  - 每会话 ≤5 个，每个 1–24 个码点；`normalizeTagText` 做 NFC、trim、去开头 `#`/`＃`、合并空白、拒绝控制字符。
  - `normalizeTagList` 大小写不敏感去重、保留首次写法、限额；`normalizeStoredTags` 对非法 / 重复 / 超限数据按损坏拒绝。
  - `setTags` / `setSummary` 拒绝未标记（活跃）会话；移出时标签 / 简介随条目进入 `removed` 保留 30 天，重新标记恢复，到期自动清理；`renameTag` / `deleteTag` 在 Host 一次提交内对活跃与 `removed` 条目全局原子执行（大小写不敏感、重名合并、源不存在 no-op）。
  - 批量加标签 / 批量移出由客户端逐条调用 `setTags` / `setLater`；批量加标签前必须做 5 个上限预检，超限整批不执行。
- **Host 只暴露上述 10 个 Remote 方法**，持久化只用单元 `session_later`（局部恢复备份用同后端的 `session_later_backup_*` 单元）；未知版本 / 顶层结构损坏时拒绝启动并保持原文件不动，已知版本局部损坏按「数据恢复与备份」处理。
- **Host 版本握手**：不要靠检查 `remote.sessionLater` 上是否有某方法识别旧 Host（Client 自己的 descriptor 会安装全部方法）；由 `remoteApi.getState` 校验 `getState.api` 为整数且 `>= MIN_COMPATIBLE_HOST_API`（不是 `>= HOST_API_VERSION`），否则抛 `hostOutdated`，`refresh()` 进入错误态；Host 重载后重试 / focus 刷新自愈。`summarize` 由 Host 侧通过可选服务 `sessionQuery` / `sessions` / `llm` / `agentDefaultModel` 完成；这些服务缺失或调用失败时返回 RPC 错误，不写简介。
- **热更新友好（避免动辄重启 DSH）**：DSH `typert-loader` 按包名缓存 `./typert` manifest 直到进程结束，因此**不要改变 Remote 方法集合、参数或结果形状来发布普通功能 / 修复**；优先用现有 10 个方法、Host 内部实现、Client UI 与兼容的 `getState` 字段完成。仅改变 Host 实现 / Client 逻辑且 manifest 形状不变时，DSH HMR 可替换模块而无需重启；若必须改契约，按发布流程明确告知需一次完整重启。`summarize` 固定 `reasoningEffort: 'off'` + `maxTokens: 500`（`SUMMARY_OUTPUT_MAX_TOKENS`），不要让推理模型把额度耗在思考上；只从真实用户 / 助手对话选材（来源过滤在 `summarize.ts`），不要把用户角色里的系统注入当对话；输入 / 输出与展示上限由 `shared.ts` 常量统一，展示只做折叠不裁剪数据。
- **客户端健壮性**：
  - Remote 永不挂载时，`namespaceFiber.await()` 后检测 `remoteAttached` 并 `fail`，不能停在 loading。
  - `refresh()` 成功清除 `lastError`；`sessions.phase !== 'ready'` 视为未知、不标失效；`phase === 'error'` 且为空时不显示空态 / 加载文案。
  - locale 回退语言按 `getLocale()/getSnapshot().active`（`zh*` → 中文，否则英文）；菜单在非 `ready` 时返回 disabled 项；`pending` 期间点击提示「正在更新…」。
  - 同一会话有在途写时 `setLater` / `setTags` 返回 `false` 并禁用控件；标签编辑用 `compositionstart/end` + `isComposing` 保护中文输入法，Esc /「完成」后焦点回到标签按钮，行移除后编辑区自动收起。
- **隐私与网络**：无遥测 / 上报；默认不发起网络请求、不调用模型。唯一例外是用户点击「生成简介」时，读取首选 / 最近真实用户回合与对应助手回复的文本片段（自动过滤系统注入，每条最多 4000 字）并交由 DSH 当前默认模型（可能经模型提供方网络处理）；文档、UI 与 locale 必须如实说明。跨窗口只用同源 `BroadcastChannel` 发 `'changed'`，状态以 Host 为准。
- **DSH 集成面**：
  - `inject: ['slots', 'remote', 'locale', 'contextMenus', 'uiWorkspace']`。
  - 只用公开插槽、标准 hooks（`useSessions` / `useWorkspaces` / `useSessionStatus`）与官方 Remote；不使用 `remote.workspace`。
  - 不 require `@deepseek-ai/dsh-*` 客户端包，不直接写宿主 DOM。
- **外观与版本**：主题只用 `--dsw-alias-*` token；图标为自绘书签（空心 / 琥珀色实心），不要换回时钟或第三方素材；兼容 `engines.dsh: ^0.4.0-rc.2`（仅在 0.4.0-rc.2 实测），升级先跑测试再按 `UPGRADE-CHECKLIST.md` 实机回归。
- **文档同步**：
  - 职责：README 介绍与快速上手；GUIDE 用户操作 / FAQ；ARCHITECTURE 设计 / 依赖 / 兼容；UPGRADE-CHECKLIST 升级回归；CHANGELOG 版本变化；本文件维护与发布。
  - 用户行为 / 文案变化同步 README、GUIDE、`DICT`（中英 key 一致）、`locale/*.json`；结构 / 依赖变化更新 ARCHITECTURE、UPGRADE-CHECKLIST。

## 开发与检查

```bash
pnpm install --frozen-lockfile
pnpm typecheck     # 包内脚本先构建 dist 再检查
pnpm build
pnpm test          # 全部 Vitest
pnpm test:later    # 仅本插件
```

- 提交前 `pnpm typecheck` 与全部 Vitest 必须通过；`dist/` 由 `scripts/build-package.mjs` 生成（`tsc` + esbuild 包装 `window.__ModuleLoader__.load`），不入库、不手改。
- 测试文件：
  - `store.test.ts`：存储 / 校验 / 标签 / 全局操作
  - `host-service.test.ts`：真实 Cordis Host
  - `view.test.ts`、`client-store.test.ts`
  - `client-apply.test.ts`：jsdom 加载真实 Client bundle，覆盖固定隐藏行内置顶图标（Host 不可用与卸载恢复）、标签编辑 / 联想 / 筛选 / 批量 / 管理 / 输入法、Host 握手
  - `artifacts.test.ts`：打包与导出契约
- 依赖边界：宿主提供的 `@deepseek-ai/cordis` 声明在 `peerDependencies`（`^4.3.0`），运行时由 DSH 解析到宿主副本；`devDependencies` 精确锁定 `4.3.0`，仅用于构建、类型检查和测试。`@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6` 仍在 `dependencies` 精确锁定；React 由 DSH 提供，不得打进 bundle。升级前先核对 DSH 运行时版本。
- 保持 TypeScript 严格检查与现有风格；存储、校验、Remote、状态队列、排序、状态判断、文案或 UI 交互改动必须补 / 改测试。
- 限制常量单一来源：标签 / 简介 / 摘要 / 保留期的上限统一来自 `src/shared.ts`；`src/typert.ts` 的 zod 请求 / 结果 schema 必须引用这些常量，禁止写死数字（历史 0.8.1 的 `300` 曾导致长简介保存被网关拒绝）。修改 Typert schema 后按热更新边界提醒完整重启 DSH，并在 `artifacts.test.ts` 校验实际 descriptor。
- Client 模块：`src/client.ts`（入口 / Remote / 隐藏置顶图标占位器）、`src/client-panel.ts`（面板主组件）、`src/client-widgets.ts`（行内按钮 / 入口 / 角标）、`src/client-data-actions.ts`（导出 / 导入预览与合并或替换）、`src/client-removed.ts`（最近移出与批量操作）、`src/client-glyphs.ts`、`src/client-styles.ts`、`src/client-dict.ts`；Host 摘要逻辑在 `src/summarize.ts`；保持职责边界。
- 热重载安全：注册与资源都经 `ctx.effect` / disposer 托管；locale 重复注册失败不阻断激活；卸载后可再次 `apply`。
- CI：`.github/workflows/ci.yml` 在 push / PR 时执行 install、typecheck、build、test，并用 `npm pack --dry-run --json` 校验 tarball 文件白名单；不替代实机回归。

## 开源与隐私卫生

- 禁止提交个人绝对路径、个人邮箱、Token、Cookie、密钥、内部业务信息或本地调试记录；提交使用仓库本地配置的 GitHub noreply 身份。
- 本机发布笔记、调试信息放 `.local/`（已 gitignore、不进 npm 包）；不要强制提交或加入 `files`。
- 发布白名单为 `packages/dsh-session-later/package.json` 的 `files`；新增文件前确认不会误发布本地内容。
- 修改隐私边界（读写数据、本地存储、网络行为）时同步 README「隐私与数据」、locale 描述、UI 文案与 CHANGELOG。
- 用户文案准确、简洁、不夸大；改图标 / 按钮名 / 交互后清理过期文案（如历史「时钟」已全部改为「书签」）。

## 发布前检查

按顺序完成；区分「构建通过」「已暂存 npm」「已批准公开」，未 `stage approve` 前不要称已发布。

### 1. 范围与行为

- [ ] 明确目标版本与范围；`git status` / `git diff` 无无关改动、调试残留或未提交文件。
- [ ] 复核核心链路：行内书签与菜单标记 / 移出、提示、计数、行尾书签；面板排序 / 搜索 / 标签 / 批量 / 管理 / 清除筛选、打开会话保留标记、归档 / 失效行提示、空 / 加载 / 错误态、多窗口刷新；行内置顶图标隐藏与会话菜单置顶正常（无开关、不取消置顶）；Host 握手。
- [ ] 新能力具备失败 / 空 / 不可用 / 写入失败降级；不新增遥测 / 网络；不写会话日志、不调归档 / 未读、只存约定字段。
- [ ] 重构不暗改行为；涉及 UI、Remote / 存储契约、可访问性或兼容边界的改动，在 `UPGRADE-CHECKLIST.md` 加回归项。

### 2. 版本、文档与文案

- [ ] 更新 `packages/dsh-session-later/package.json` 版本与 `CHANGELOG.md`（日期、行为、数据 / 隐私变化）。
- [ ] 同步 README（介绍 / 能力 / 快速上手 / 隐私 / 限制）与 GUIDE（操作 / 状态 / FAQ）；`DICT` 中英 key 一致；`locale/en.json`、`locale/zh.json` 同步。
- [ ] 更新 `UPGRADE-CHECKLIST.md` 的插件版本与新增回归项；仓库 / 包名 / 显示名变化时同步 `repository` / `homepage` / `bugs`、市场条目、根 README 与 `.local/PUBLISHING.md`。
- [ ] `git diff --check` 通过；改动不含个人路径、邮箱、Token、凭据或本地文件（`.local/` 不入库）。

### 3. 构建、测试与打包

```bash
cd <workspace-root>
pnpm install --frozen-lockfile
pnpm typecheck
pnpm test
git diff --check
```

- [ ] 类型检查与全部 Vitest 通过。
- [ ] 在 `packages/dsh-session-later/` 执行 `npm pack --dry-run`，包内仅含：
  - `dist/`、`cordis.patch.yml`、`locale/*.json`、`icon.svg`、`package.json`
  - `README.md`、`GUIDE.md`、`ARCHITECTURE.md`、`UPGRADE-CHECKLIST.md`、`CHANGELOG.md`、`LICENSE`
- [ ] tarball 不含 `src/`、`test/`、`.local/`、`node_modules/`、缓存、日志、凭据、`.tgz` 或绝对路径；`git status --short` 为空。

### 4. Git 与 npm 发布

- [ ] 发布提交包含版本、CHANGELOG、README / GUIDE / locale / 升级清单 / 市场条目、测试与全部源码；推送到 `origin main` 并确认 `git status -sb` 不领先 / 落后；记录提交哈希。
- [ ] `npm whoami` 成功且有发布权限；401 / 需 OTP 时请维护者 `npm login`，不要输出或提交 token。
- [ ] 从包目录执行：

  ```bash
  npm pack --dry-run
  npx npm@11.15.0 stage publish --access public
  npx npm@11.15.0 stage list
  npx npm@11.15.0 stage view <stage-id>
  npx npm@11.15.0 stage approve <stage-id>   # 需维护者 2FA
  ```

  本机 npm `< 11.15.0` 时用 `npx npm@11.15.0`；`stage publish` 不需 OTP，`stage approve`（或网页批准）后才公开；不要把直接 `npm publish` 作为标准流程。
- [ ] 核对暂存输出的包名、版本、大小、文件数与本地 pack 一致；批准前只称「已暂存」。
- [ ] 批准后 `npm view dsh-session-later version dist-tags` 确认 `latest`；在隔离 profile 安装目标版本并按 `UPGRADE-CHECKLIST.md` 回归。
- [ ] 市场条目：`market/awesome-dsh-plugin/gintamamadao__dsh-session-later--packages-dsh-session-later.yml`（仓库已公开，npm `latest` 已发布当前版本）；提交收录前确认 npm `latest` 为当前版本，步骤见 `.local/PUBLISHING.md`。
