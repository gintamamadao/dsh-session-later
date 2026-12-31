# DSH 升级检查清单 · dsh-session-later

每次升级 **DSH**（或本插件）后，按这份清单快速回归。
目标：约 5 分钟内确认「稍后」的标记、计数、行尾徽标、专属面板、打开会话与持久化都仍然可靠。

- 适用基线：DSH `0.4.0-rc.2`，插件 `0.1.1`（`engines.dsh: ^0.4.0-rc.1`）
- 环境要求：Node.js 22+、pnpm 11
- 升级前先记录：旧 DSH 版本 → 新 DSH 版本；插件版本 / 提交哈希；本机 profile 使用本地 `link:` 还是 npm 版本
- 升级前建议先读 DSH 的升级说明，并保留上一个可用的插件版本，方便回退

## 1. 自动检查（约 1 分钟）

在仓库根目录执行：

```bash
cd /path/to/dsh-session-later
git status --short
git log -1 --oneline
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test
```

验收标准：

- [ ] `git status` 只有预期的升级改动（或干净）
- [ ] 类型检查通过（源码 `strict: true`；测试配置单独通过）
- [ ] 构建通过，并生成 `dist/index.js`、`dist/typert.js`、`dist/store.js`、`dist/shared.js`、`dist/view.js`、`dist/later-client-store.js`、`dist/client.js`
- [ ] 全部 Vitest 测试通过（当前 6 个测试文件 / 49 项：存储与校验、真实 Cordis 宿主服务、视图模型、客户端状态、真实 Client bundle 的 jsdom 应用、构建与打包契约）
- [ ] 构建产物包含当前实现的关键标识（以下命令应输出非零计数）：

  ```bash
  grep -c "session-later.bookmark" dist/client.js   # 书签菜单图标 key（若改回其它 key 请同步本清单）
  grep -c "uiWorkspace" dist/client.js              # 打开会话所需的注入
  grep -c "session_later" dist/store.js             # 持久化单元
  ```

- [ ] 没有遗留未跟踪的 `.tgz`、缓存或调试文件

## 2. DSH 加载检查（约 1 分钟）

在 DSH 中（或让 Agent 通过插件管理器 / `cordis_inspect` 只读检查）：

- [ ] 插件管理器中 `include:dsh-session-later`（`dsh-session-later`）为 `enabled: true`、`fiberPhase: "active"`
- [ ] 插件重载 / 重新安装的结果为 `applied`，且没有与 `dsh-session-later` 相关的 warning
- [ ] **插件** 页显示 **稍后**，版本为 `0.1.1`（或本次升级后的版本），图标是书签（不是时钟），描述与 README 一致
- [ ] 侧栏「全局面板」列表中有「**稍后**」（书签图标，位于「插件市场」之后、「自动化任务」之前）；它不再与「自动化任务」的时钟图标重复
- [ ] 实时 Client Slots 检查（`cordis_inspect` `Slots.listSubTree`）：
  - `sidebar.workspaces.session.row.action`：`session-later` 处于 `archive`(100) 与 `pin`(200) 之间，`order: 150`，`active: true`
  - `sidebar.session.row.trailing`：`session-later-marker`（`order: 35`）`active: true`
  - `sidebar.panellist`：`session-later`（`order: 5`）`active: true`
  - `sidebar.panellist.trailing`：`session-later` `active: true`
  - `main`：key `session-later` `active: true`
  - `contextMenu.icon`：key `session-later.bookmark` `active: true`
  - `contextMenus`：存在 target `session`、id `session-later.toggle` 的菜单项
- [ ] 若入口缺失：先刷新 DSH 页面（或完全退出并重启 DSH）再查；确认当前 profile 的 `link:` 指向本仓库的 `packages/dsh-session-later`（或已从 npm 安装目标版本）

> 如果插件管理器报旧路径 / 模块加载 / `failed to import`：先确认 profile 的 `link:` 指向本仓库的 `packages/dsh-session-later`（或已安装目标 npm 版本），再完全退出并重启 DSH。运行中的旧 DSH 进程可能缓存了升级前的模块路径。

## 3. 核心流程回归（约 3 分钟）

先保持「稍后」为空（或记录当前已标记的会话，测试后恢复原状）。

### 3.1 空态与入口

- [ ] 点击侧栏「**稍后**」打开主面板：标题「稍后」、说明「手动留到以后再看的会话会一直在这里，只有移出才会消失。」、空态图标（书签）、空态提示含「在侧栏会话行悬停点击书签，或在会话菜单选择「标记为稍后」」、页脚隐私提示；没有残留的旧文案（例如「点击时钟」「稍后处理」）
- [ ] 侧栏「稍后」行带书签图标；没有标记时不显示数量角标（鼠标悬停到该行时显示原生 unpin 图标属正常，移开后数量角标恢复显示）

### 3.2 标记

- [ ] 悬停任意会话行：在归档与置顶之间出现书签按钮，`title` / `aria-label` 为「标记为稍后」；未标记时是灰色空心书签
- [ ] 同一会话的右键 / `⋯` 菜单中有「**标记为稍后**」（书签图标，位于「置顶会话」之后）；不遮挡或替换原生「归档会话」「置顶会话」等动作
- [ ] 点击行内书签按钮：图标变为琥珀色实心；出现成功提示「已标记为稍后」；侧栏「稍后」计数变为 1；该会话行时间旁出现非交互的琥珀色书签
- [ ] 点击菜单「标记为稍后」：效果与上面一致，并出现同样的提示；重复标记是幂等的（不重复计数、不改变 `markedAt`）
- [ ] 若「稍后」面板正打开，标记后列表立即出现该行：标题、工作区、`最近活动 … 前`（无活动时间时显示 `标记于 …`）以及状态标签（运行中 / 等待交互 / 有新动态）；标题优先使用会话的 `displayTitle`（无标题会话回退到项目目录名或会话 id，而不是只显示“未命名会话”）

### 3.3 查找、搜索与打开

- [ ] 面板有内容时显示搜索框；按标题片段或工作区名过滤（不区分大小写，首尾空白忽略）；无匹配时出现「没有匹配的会话」与「清除搜索」；清空后恢复
- [ ] 面板默认把活跃会话排在前面、其次是已归档、最后是已失效；同组内按最近活动倒序
- [ ] 点击面板中的会话行：切换到该会话的对话视图，面板关闭；**标记仍然保留**（再次打开「稍后」仍能看到它，侧栏计数与行尾书签不变）
- [ ] 键盘可聚焦列表行、搜索框与移出按钮，焦点可见；按 Enter / Space 可打开或移出

### 3.4 取消 / 移出

- [ ] 已标记会话的行内书签按钮变为实心琥珀色，提示为「移出稍后」；菜单项变为「移出稍后」；点击后提示「已移出稍后」，计数与行尾书签消失
- [ ] 面板中每行尾部有 × 「移出稍后」按钮；点击后该行立即消失并提示「已移出稍后」；最后一项移出后回到空态，侧栏计数消失
- [ ] 移出未标记的会话（或对已标记会话重复移出）是幂等的，不报错、不改变其它标记
- [ ] 测试完成后恢复为进入测试前的状态（测试用标记要移出，不要把临时标记留给用户）

### 3.5 归档与失效（准备一个可安全归档的测试会话）

- [ ] 归档一个已标记会话后：它仍在「稍后」列表中，带「已归档」标签，且排在同组活跃会话之后；点击该行不打开会话，而是提示「该会话已归档；在侧栏恢复归档后可打开」；该行仍可键盘聚焦（`aria-disabled="true"`，不是原生 `disabled`）
- [ ] 在侧栏恢复归档后，该行可正常点击打开（标记未丢失）
- [ ] 手工制造失效项（仅在 DSH 停止时，备份后向 `session_later.json` 的 `items` 加一条不存在的 `sessionId`，再启动 DSH）：显示「已失效」、排最后、点击提示「对应的会话已不在 DSH 中」；可用 × 移出；测试后恢复备份 / 删除该测试项
- [ ] 面板对加载中、Host 不可用有明确提示；Host 不可用（Remote 尚未挂载）时不显示无效的「重试」按钮

### 3.6 多窗口与热重载

- [ ] 打开同一 Host 的第二个页面 / 窗口：在一个窗口标记或移出后，另一个窗口的计数、行尾书签与列表在窗口获得焦点或收到 `BroadcastChannel` 通知后同步更新
- [ ] 修改源码并重新构建，经 HMR 重新加载后：入口与插槽仍在、状态不丢、旧文案不残留；卸载再重新应用不会报重复注册或重复 id

## 4. 数据、隐私与边界（约 2 分钟）

- [ ] 首次标记后出现 `<DSH_HOME>/storages/session_later.json`（当前机器上为 `~/.dsh/storages/session_later.json`），结构形如：

  ```json
  {
    "unit": { "name": "session_later", "version": 1 },
    "global": { "version": 1, "items": [{ "sessionId": "…", "markedAt": 1798679440820 }] },
    "tables": {}
  }
  ```

  只包含 `sessionId` 与 `markedAt`；不包含标题副本、会话正文、消息、标签、工作区内容或路径。
- [ ] 重启 DSH 后，已标记会话仍在「稍后」列表中（测试后移出，恢复干净状态）
- [ ] 标记 / 移出不会写入会话日志，不改变会话内容，不调用 `pinSession` / `unpinSession` / `archiveSession` / `unarchiveSession` / `sessionStatus`；原生置顶、归档与未读状态保持原样
- [ ] 插件不发起网络请求、不加遥测；跨窗口只发同源 `BroadcastChannel` 的 `'changed'` 通知，数据始终以 Host 的 `getState` 为准
- [ ] 损坏保护：在 DSH 停止时备份 `session_later.json`，把文件改成非法 JSON、未知 `version`、重复 `sessionId` 或负数 `markedAt` 后启动 DSH：Host 的 `sessionLater` 服务不应激活，文件保持原样不被清空或覆盖；恢复备份并重启即可。若前端抢在 Host 之前渲染，应显示「稍后的标记暂时不可用」而不是空列表
- [ ] 存储写入失败（可在测试中用只读目录 / 故障注入模拟）：前端保留旧状态并提示错误，不崩溃、不重试死循环
- [ ] 禁用或卸载插件：入口、菜单、徽标消失，会话本身不受影响；`session_later.json` 不被自动删除；重新启用后恢复

## 5. 升级后重点检查的 DSH 契约

以下都是本插件依赖的点。升级后如出现异常，优先对照官方包源码 / README / `cordis_inspect` 检查：

- [ ] `src/client.ts` 的 `inject` 仍为 `['slots', 'remote', 'locale', 'contextMenus', 'uiWorkspace']`；`ctx.uiWorkspace.openSession(sessionId)` 仍会打开会话并切回 `conversation` 主面板（缺少 `uiWorkspace` 时 apply 能成功，但点击面板行会抛错）
- [ ] Client Slots 仍存在且语义未变：`sidebar.workspaces.session.row.action`（list，root，owner props `{ sessionId, displayTitle }`，hoverless 设备隐藏）、`sidebar.session.row.trailing`（list，非交互，owner props `{ sessionId }`）、`sidebar.panellist`（owner props `{ size, active }`）、`sidebar.panellist.trailing`（owner props `{ wide, active }`，渲染在面板按钮内部、不可放交互元素）、`main`（keyed）、`contextMenu.icon`（keyed）
- [ ] 这些插槽仍传入标准 props：`useSessions`、`useWorkspaces`、`useSessionStatus` 等 snapshot hooks。实际字段形状：
  - `useSessions(s => s)`：`{ phase, byId: { [id]: { id, displayTitle, title?, cwd?, updatedAt, running?, blank?, origin?, … } } }`。`displayTitle` 始终存在（标题 → 项目目录名 → 会话 id），`title` 可能缺失；空白会话 `blank` 时侧栏不一定显示行
  - `useWorkspaces(s => s)`：`{ items: [{ workspaceId, title, path, sessionIds, … }], archivedSessionIds, pinnedSessionIds, phase, … }`
  - `useSessionStatus(s => s)`：`Map<sessionId, { running: boolean, pendingInteraction?: object, completionUnread?: boolean, … }>`。DSH 0.4 的 `pendingInteraction` 是对象或 `undefined`（不是布尔值）；`view.ts` 用 truthy + 非 `false` 判断
  - 若其中字段变化：`src/view.ts` 的 `buildRows` 会降级（标题为空、状态不显示、归档/失效判断失效）；需按新契约更新并补 `test/view.test.ts`
- [ ] `ctx.contextMenus.register({ id, target: 'session', order, resolve })` 仍可用；`resolve({ sessionId }, signal)` 返回 `{ id, label, icon: { key }, run }` 数组；`ctx.contextMenus.notify(text, ok)` 仍弹出 toast；菜单项仍显示在置顶/重命名等原生动作之间
- [ ] `ctx.locale.register(ns, { zh, en })` 仍返回 disposer，并对重复的 `ns + locale` 抛错；`ctx.locale.bind(ns)` 返回的翻译函数未命中时返回 key。`apply` 在基础命名空间被旧热重载占用时会注册临时私有命名空间，`tr` 未命中时回退到内置 `DICT`
- [ ] `ctx.remote.$mount(contribution)` 仍接受 `{ package, descriptors }`；客户端描述符 id 为 `sessionLater/getState`、`sessionLater/setLater`，`namespace`/`service` 均为 `sessionLater`；Host 方法返回 `{ ok: true, value }` / `{ ok: false, error }`；卸载函数可释放
- [ ] Host 侧仍通过 `exports['./typert']` 提供 `TYPERT`（`package: 'dsh-session-later'`、`face: 'host'`、`invocations` 为两个方法描述符），`SessionLaterService` 继承 `TypertRemoteService` 并在构造后由 `Remote(name)` 初始器在原型上注册标记
- [ ] Host 侧 `static inject = ['storage', 'storage.backend.json', 'typert']` 仍有效；`ctx.storage.backend.get('json')` 返回带 `kv.open()` 的后端；JSON KV 单元描述符 `{ name: 'session_later', version: 1, tables: [], hasGlobal: true }` 可打开；`unit.loadAll()` / `setGlobal()` / `close()` 存在；`Service.init` 仍会被 Cordis 调用
- [ ] 依赖包版本与 DSH 运行时匹配：`@deepseek-ai/cordis@4.3.0`、`@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6`（均为运行时依赖；Host 通过 `tsc` 输出 ESM，未打包进 bundle）；`react` 仍是 Client 的 external，不能打进 `dist/client.js`
- [ ] `package.json` 的 `exports` 仍包含 `.`、`./client`、`./typert`、`./locale/*.json`、`./icon`、`./package.json`；`dsh.bundle.patch` 与 `dsh.client`（`platform: 'web'`、`immediately: true`、`inject` 列表）仍被 DSH 识别
- [ ] `engines.dsh` 仍覆盖新版本；DSH 进入新版本线（例如 0.5+）时更新范围并完整回归
- [ ] 主题 token 仍存在：`--dsw-alias-bg-base`、`-bg-layer-1`、`-bg-layer-2`、`-border-l1/-l2`、`-brand-primary`、`-label-primary/-secondary`、`-state-error/success/warn-primary`；若更名，外观会降级但不影响功能，需按新 token 修正
- [ ] `ctx.effect` / `ctx.slots.inject` / `ctx.on` 等清理语义未变：插件卸载、HMR 重载后所有插槽、context menu 项、Remote 挂载、`BroadcastChannel`、`window` 焦点监听与 locale 字典都被释放，重新 `apply` 不报重复注册

## 6. 常见故障速查

| 现象 | 优先检查 |
|---|---|
| 侧栏没有「稍后」入口、会话行没有书签按钮 | 插件是否 `enabled + active`（`list_plugins` 查 `include:dsh-session-later`）；Client bundle 是否加载最新构建（刷新页面 / 重启 DSH）；对应插槽是否有 `session-later` occupant；是否被其它插件占用了同一 id |
| 入口文字显示成 `navTitle`、旧文案或英文混入 | locale 注册失败或热重载遗留旧命名空间；刷新页面；确认 `ctx.locale.register` 的返回 disposer 已托管、重复注册时走到私有命名空间回退；检查 `src/client.ts` 的 `DICT` 与 `locale/*.json` |
| 面板显示“稍后的标记暂时不可用 — host offline”，且没有重试按钮 | Host 的 `sessionLater` 服务未激活：检查 Host 日志；核对 `static inject`（`storage`、`storage.backend.json`、`typert`）、`./typert` 导出、`Remote` 标记、存储后端是否可打开。`api === null` 时前端不提供无效重试，属预期；重新加载 / 重新安装会重试挂载 |
| 点面板行不打开会话 | `uiWorkspace` 是否仍在 `inject` 列表；`ctx.uiWorkspace.openSession` 是否仍存在；是否把行误判为归档 / 失效（`aria-disabled="true"`）；查看面板错误与 `useSessions` / `useWorkspaces` 快照 |
| 行内书签按钮或菜单项置灰 / 一直不可用 | `store.refresh()` 后是否仍停在 `loading` / `error`；Host Remote 是否挂载成功（`remote.sessionLater`）；点击是否发生在 `pending` 期间；面板的错误提示可作为线索 |
| 标记成功但刷新或重启后消失 | 是否写入了 `~/.dsh/storages/session_later.json`；存储目录是否可写；是否多个 `DSH_HOME` / profile；插件是否被禁用或 HMR 未完成；查看文件 `items` 是否包含该 `sessionId` |
| 列表里所有会话都叫“未命名会话” | `sessions.byId[id].displayTitle` 契约变化或 `useSessions` 未注入；`view.ts` 会回退 `title`/空值；对照 DSH 的 session controller 源码并更新摘要字段 |
| 从不显示「等待交互」 | `pendingInteraction` 形状变化（DSH 0.4 是对象或 `undefined`）；检查 `useSessionStatus` 是否仍是 `Map`、字段名是否变化；更新 `waiting` 判断并补测试（现有测试覆盖对象与 `null`） |
| 已归档 / 已失效标识不对，或归档会话被误判为失效 | `sessions.byId` 是否仍包含归档会话；`workspaces.archivedSessionIds` 是否仍存在；`sessions.phase` 是否仍有 `pending` / `loading`；`displayTitle` 是否存在 |
| 面板能打开但点击菜单/按钮没有提示 | `ctx.contextMenus.notify` 是否仍可用；成功提示在 UI 调用方中发出，失败提示由客户端 store 的 notifier 发出；检查点击路径是否真的调用了 `store.setLater` |
| 侧栏数量角标偶尔不见 | 鼠标悬停到「稍后」行时原生 unpin 图标会占用尾部空间，移开鼠标即恢复；若始终不显示，检查 `sidebar.panellist.trailing` 注册与 `wide` 参数（折叠侧栏只显示小圆点） |
| 图标仍显示为时钟 / 与自动化任务重复 | 页面缓存或旧 bundle；确认构建产物含 `session-later.bookmark`，刷新页面 / 重装插件；图标应为自绘书签（未标记空心、已标记琥珀色实心） |
| 存储损坏后插件不加载，或面板报「数据版本不兼容或已损坏」 | 这是有意的保护：Host 拒绝覆盖原数据。停止 DSH，备份后修正或删除 `session_later.json`，再重启；不要把损坏文件留在运行目录 |
| HMR 后插件消失 / 报重复注册 | 查看页面同步错误与插件页「重试本页面同步」；确认 `ctx.effect` 清理器、locale 重复注册回退与临时命名空间均生效；必要时刷新页面或重启 DSH |
| 面板历史旧文案（例如仍显示「点击时钟」） | 热重载遗留 locale 字典；刷新页面，或确认 `apply` 已为本次 fiber 注册独立命名空间 |

## 7. 回退方式

- 需要回退时，切回上一个可用的插件版本（Git 历史或 npm 版本），重新 `pnpm build` 后在 DSH 中重载插件（`set_plugin` 启用同一条目，或重新安装）；必要时完全退出并重启 DSH。
- 只想临时停用：在 DSH 中禁用 / 卸载插件即可移除全部入口与菜单；会话本身不受影响，`session_later.json` 不会被自动删除，重新启用后标记恢复。
- 想清空所有「稍后」标记：优先在面板中逐项移出；或停止 DSH 后备份并删除 `<DSH_HOME>/storages/session_later.json`（下次写入会从空状态开始）。**不要在 DSH 运行时直接编辑该文件。**
- 若 DSH 降级后与本插件不兼容：先禁用 / 卸载本插件，保留数据文件；回退到兼容的插件版本后再启用。
