# 架构与 DSH 兼容性指南 · dsh-session-later

本文记录插件的设计不变量、失败模式、DSH 依赖契约与升级策略。逐项回归见 [UPGRADE-CHECKLIST.md](./UPGRADE-CHECKLIST.md)。

- 基线：DSH `0.4.0-rc.2`（Desktop/macOS 实测），插件 `0.4.1`
- 声明范围：`engines.dsh: ^0.4.0-rc.2`、`engines.node: ^22.19.0 || >=24.0.0`

## 1. 目标与边界

- **手动清单**：标记一直保留，只有手动移出才消失；没有定时唤醒、提醒或模型调用。
- **本机、最小数据**：只存 `sessionId`、`markedAt`、用户标签 `tags` 与置顶开关 `pinDisabled`；不保存标题、正文、路径或备注。
- **不破坏 DSH 状态**：不写会话日志，不调用归档 / 未读接口；默认不碰置顶。唯一例外是用户开启「关闭置顶功能」时，经官方 `unpinSession` 取消置顶。
- **只用公开集成面**：DSH 插槽、标准 hooks、Remote、主题 token；不 require 其它 DSH 客户端包，不写宿主 DOM。

## 2. 架构与源码

```text
Host（Node / Cordis）
  SessionLaterService（TypertRemoteService，key "sessionLater"）
    ├─ getState / setLater / setPinDisabled / setTags / renameTag / deleteTag
    └─ SessionLaterStore ── 串行写队列 ──▶ JSON KV unit "session_later" v1
                                              └─ <DSH_HOME>/storages/session_later.json

Client（浏览器 / React）
  apply(ctx)
    ├─ locale：注册 sessionLater 字典（失败时用私有命名空间 / 内置 DICT）
    ├─ remote.$mount + remote.sessionLater → LaterClientStore（串行队列 + 状态镜像）
    ├─ 插槽：行内书签、行尾徽标、侧栏入口与角标、主面板
    ├─ contextMenus：菜单图标 + 「标记为稍后 / 移出稍后」
    ├─ BroadcastChannel + window focus → refresh
    └─ 置顶策略：影子占位 pin 单元格 + 监听 pinnedSessionIds + 协调撤销
```

| 文件 | 职责 |
|---|---|
| `src/shared.ts` | 常量（`HOST_API_VERSION`、标签上限）、`LaterState`/`LaterItem`、`normalizeState`、标签规范化、`sameState` |
| `src/store.ts` | JSON KV 打开 / 加载 / 串行写入 / 关闭；`setLater`、`setPinDisabled`、`setTags`、`renameTag`、`deleteTag` |
| `src/index.ts` | `SessionLaterService`（`Service.init` 打开存储、六个 Remote 方法、卸载时 `close`）与 `./typert` 标记 |
| `src/typert.ts` | Host Remote 描述符与 zod codec（`TYPERT`） |
| `src/later-client-store.ts` | `LaterClientSnapshot`、`LaterApi`、串行队列、`refresh` / `setLater` / `setPinDisabled` / `setTags` / `renameTag` / `deleteTag` |
| `src/view.ts` | 纯函数：`buildRows`、`collectTags`、`filterRows`（搜索 + 标签 AND + 未加标签）、`formatRelative`、`basename` |
| `src/client.ts` | Client 入口：locale、Remote 挂载与版本握手、插槽与菜单、置顶策略、`apply` / 清理 |
| `src/client-panel.ts` | 面板与行组件：标签编辑 / 联想 / 筛选 / 管理、批量栏、置顶重试 |
| `src/client-glyphs.ts` / `client-styles.ts` / `client-dict.ts` | 自绘图标与 chip、`PANEL_CSS`、中英文字典与 `fill` |
| `test/*.test.ts` | 见第 11 节 |

## 3. 数据模型与不变量

### 3.1 形状

```ts
interface LaterState {
  version: 1
  items: { sessionId: string; markedAt: number; tags?: string[] }[] // 新标记在前
  pinDisabled?: true                                                  // 仅开启时写入
}
```

- KV 单元：`{ name: 'session_later', version: 1, tables: [], hasGlobal: true }`；`<DSH_HOME>/storages/session_later.json` 的 `global` 即 `LaterState`。
- 上限 `MAX_LATER_SESSIONS = 10_000`；超限拒绝新增，不删旧数据。
- 标签：每会话最多 `MAX_TAGS_PER_SESSION = 5` 个，每个 1–24 个码点（`MAX_TAG_LENGTH`）；`normalizeTagText` 做 NFC、trim、去掉开头 `#`/`＃`、合并空白、拒绝控制字符；`normalizeTagList` 大小写不敏感去重（保留首次写法）并检查上限；`normalizeStoredTags` 对已存数据严格校验，非法、重复或超限按损坏拒绝。

### 3.2 不变量

1. **手动清单**：读取 / 打开 / 刷新 / 聚焦都不删除标记；只有 `setLater(id, false)` 才移除。
2. **幂等**：重复标记保留原 `markedAt` 与位置；移出未知 id、同值 `setPinDisabled`、规范化后相同的 `setTags`、无匹配的 `renameTag`/`deleteTag` 都是 no-op 且不写盘。
3. **标签属于标记**：未标记会话不能有标签；移出时标签一并删除，重新标记从空开始；切换置顶开关、重复标记不丢标签。
4. **全局标签操作原子**：`renameTag(from, to)`、`deleteTag(tag)` 在一个 `commit` 内更新所有条目；不区分大小写匹配；重命名到已有标签时合并去重；保留 `markedAt`、条目顺序与 `pinDisabled`。
5. **默认不动原生状态**：开关关闭时不调用 `pinSession` / `unpinSession` / `archiveSession` / `unarchiveSession` / `sessionStatus`，不改写 `workspace.json`。
6. **置顶开关只做约定的事**：开关开启时隐藏行内置顶按钮，并通过官方 `unpinSession` 取消 `pinnedSessionIds`、持续撤销新置顶；不自动恢复旧置顶，不修改 `ctx.workspaces` / `ctx.remoteAccess`，不注入 CSS / DOM hack。
7. **损坏即拒绝**：数据损坏或版本未知时 Host 拒绝激活并保留原文件；客户端显示错误态而不是空列表。
8. **Host 唯一状态源**：窗口之间只互发 `'changed'` 通知；每次写入结果以 Host 返回的 `LaterState` 为准。
9. **资源可释放**：插槽、菜单、Remote 挂载、locale、监听器、定时器与 `BroadcastChannel` 随 fiber 释放；同一页面可重复 `apply`。

### 3.3 校验边界（`normalizeState`）

| 输入 | 处理 |
|---|---|
| `undefined` / `null` | 空状态 |
| 非对象、`version !== 1` | 拒绝（`CORRUPT_MESSAGE`） |
| `items` 非数组或超过 10000、缺 `sessionId`、`markedAt` 非非负整数、重复 `sessionId` | 拒绝 |
| `pinDisabled` 非布尔 | 拒绝；`false` 归一化为省略 |
| `tags` 缺失 / `[]` | 接受，省略字段 |
| `tags` 非数组、非字符串元素、空串、超长、控制字符、超过 5 个、大小写不敏感重复 | 拒绝 |
| 额外顶层字段（如 `getState` 的运行时 `api`） | 读取时忽略；写入时会丢失 |

Host zod codec 同样校验 `version`/`items`/`tags`/`pinDisabled`/`api`；Client `stateSchema` 用 `normalizeState` 校验，不把 zod 打进 bundle。

## 4. Host 与存储

- `SessionLaterService extends TypertRemoteService`，`super(ctx, 'sessionLater')`；`static inject = ['storage', 'storage.backend.json', 'typert']`；`Service.init` 中 `store.open()`；`ctx.effect` 托管 `store.close()`。
- `store.open()`：`kv.open(DESCRIPTOR)` → `loadAll()` → `normalizeState(global)`；失败时关闭 unit 并抛错，文件不动。
- `commit(action)`：写入接到 `writeChain` 串行执行；`sameState` 相同则不写盘；`setGlobal(next)` **成功后才更新内存**；失败不污染后续队列。
- `snapshot()` 深拷贝（含标签数组）；`close()` 等待已排队写入后关闭 unit；关闭后拒绝新写入。
- 方法要点：
  - `setLater(id, later, now)`：校验参数；只新增时检查上限；保留 `pinDisabled` 与其它条目的标签；移出删除标签；新标记无标签。
  - `setPinDisabled(bool)`：只改开关。
  - `setTags(id, tags)`：仅允许已标记会话；规范化 / 去重 / 上限校验后替换该条目标签，空列表移除字段。
  - `renameTag(from, to)` / `deleteTag(tag)`：规范化输入；遍历所有条目；源不存在为 no-op；一次提交。
- 错误语义：数据损坏 → Host 不激活；写盘失败 → RPC `ok:false`，内存保持旧值；参数非法 / 超限 → 拒绝且不写盘。

## 5. Remote 协议

- 命名空间 `sessionLater`；6 个端点：`sessionLater/getState`、`setLater`、`setPinDisabled`、`setTags`、`renameTag`、`deleteTag`。
- Host：`src/typert.ts` 导出 `TYPERT`（`package: 'dsh-session-later'`、`face: 'host'`、6 个 invocation），`exports['./typert']` 暴露。
- Client：`ctx.remote.$mount({ package, descriptors })` 后 `ctx.plugin({ inject: ['remote.sessionLater'], apply })` 等待服务；返回 `{ ok: true, value }` / `{ ok: false, error }`，`unwrap` 转为异常。
- 参数：`sessionId`/`from`/`to`/`tag` 为非空字符串，`later`/`disabled` 为布尔，`tags` 为最多 100 项原始字符串数组（Host 去重后 ≤5）。
- **Host 版本握手（`HOST_API_VERSION = 2`）**：
  - DSH 的 `remote.sessionLater` 方法表由 Client 自己的 descriptor 安装，旧 Host 对象上也有新方法名，因此不能用“方法是否存在”识别旧 Host。
  - Host 的 `getState()` 返回 `{ ...LaterState, api: HOST_API_VERSION }`（运行时字段，不落盘）；Client `remoteApi.getState` 要求 `typeof api === 'number' && api >= HOST_API_VERSION`，否则抛 `hostOutdated`，`refresh()` 进入错误态并提示重载插件。
  - Host 重载后「重试」/ focus 刷新自愈。新增 Remote 或依赖新结果形状时 bump `HOST_API_VERSION`；老 Client 忽略 `api`，新 Host 兼容老 Client。
- **Host 重载**：新增 Remote 方法后仅热重载 Client 会 404；需重载 Host 插件（`plugin_manager set_plugin` 重新启用同一条目）或重启 DSH。

## 6. Client 设计

### 6.1 启动与清理（`apply`）

1. 注册 locale 字典（`sessionLater`；被旧 fiber 占用时用私有命名空间 `sessionLater.<rev>`，再失败回退内置 `DICT`）。
2. 注册插槽与菜单：单个插槽失败只 `console.warn`，不中断其余注册。
3. 建立置顶策略与监听。
4. `ctx.remote.$mount(contribution)`，再以 `inject: ['remote.sessionLater']` 挂载命名空间；`namespaceFiber.await()` 后若 `remoteAttached === false`（服务从未出现）则 `store.fail(unavailable)`，避免永久 loading。
5. 监听 `BroadcastChannel('dsh-session-later:sessionLater')` 与窗口 `focus` → `store.refresh()`。
6. 清理：置 `disposed`、使置顶代数失效、释放 blocker / watcher / listeners / channel，dispose namespace fiber 与 Remote 挂载。

### 6.2 插槽面

| 插槽 / 注册 | id / key | order | 说明 |
|---|---|---|---|
| `sidebar.workspaces.session.row.action` | `session-later` | 150 | 行内书签按钮（归档 100、置顶 200 之间） |
| `sidebar.session.row.trailing` | `session-later-marker` | 35 | 行尾琥珀色书签（非交互） |
| `sidebar.panellist` | `session-later` | 5 | 侧栏「稍后」入口 |
| `sidebar.panellist.trailing` | `session-later` | 0 | 数量角标（折叠侧栏为小圆点） |
| `main` | key `session-later` | — | 主面板 |
| `contextMenu.icon` | key `session-later.bookmark` | — | 菜单书签图标 |
| `contextMenus.register` | `session-later.toggle`（target `session`） | 170 | 会话菜单标记 / 移出 |
| `sidebar.workspaces.session.row.action` | `pin`（priority −1） | 200 | 仅在 `pinDisabled` 时注册的占位器，渲染 `null`，覆盖原生 `pin`（priority 0） |

### 6.3 状态镜像（`LaterClientSnapshot`）

```ts
{
  phase: 'loading' | 'ready' | 'error'
  items: readonly LaterItem[]
  pinDisabled: boolean
  pinPending: boolean      // setPinDisabled 在途
  tagPending: boolean      // renameTag / deleteTag 在途
  pending: ReadonlySet<string> // 每个 sessionId 的在途 setLater / setTags
  error: string | null     // 首次加载失败（驱动错误态与重试）
  lastError: string | null // 最近一次读写失败（可关闭横幅）
}
```

- 所有 Remote 调用走同一串行队列，与 `refresh` 互斥；同一 sessionId 有在途写时 `setLater`/`setTags` 直接返回 `false`，界面禁用控件。`renameTag`/`deleteTag` 由全局 `tagPending` 单飞。
- 成功刷新 / 写入会清除 `lastError`；刷新失败在 `ready` 时只设 `lastError`，否则进入 `error`；`clearError` 只清横幅。
- `attach(api)` 只设置 api，不自动 refresh；`canRetry()` 仅在有 api 时为真。
- 批量加标签 / 批量移出由客户端对每个选中会话逐条调用 `setTags` / `setLater`（`Promise.all`，Host 仍串行），因此逐条原子而非整批原子；全部成功才清空选择并提示。

### 6.4 面板行为

| 状态 | 呈现 |
|---|---|
| 加载且为空 | 「正在读取稍后的会话…」 |
| 错误且为空 | 仅错误横幅（`loadError — error`）；有 api 时才显示「重试」；不显示空态 / 加载文案 |
| 空且 ready | 书签图标 + 空态提示 |
| 筛选无匹配 | 「没有匹配的会话」+「清除搜索」或「清除筛选」 |
| 行 | 标题、工作区、最近活动 / 标记时间、状态 chip、`#标签`；归档 / 失效行 `aria-disabled="true"`（仍可聚焦，点击解释），不是原生 `disabled` |
| 顶部开关 | `role="switch"` + `aria-checked` + `aria-describedby`；`loading`/`error` 或 `pinPending` 时禁用 |
| 置顶残留 | `pinDisabled` 且 `pinnedSessionIds` 非空时显示「仍有 N 个置顶未取消」+「重试取消置顶」 |
| 标签编辑 | 行内展开；提交、计数、上限提示、输入法保护、焦点回收（细节见下） |
| 标签筛选 / 管理 | 未加标签 + 标签多选（AND）+ 展开 + 管理区 |
| 多选与批量 | 复选框 + 批量栏：加标签、二次确认移出 |
| 移除行 | 焦点回到面板标题 `h1#dsl-panel-title`（`tabIndex: -1`） |

- 排序：活跃 → 已归档 → 已失效；同组按 `updatedAt ?? markedAt` 倒序，再按 `markedAt` 倒序、`sessionId` 字典序。
- `sessionsLoaded` 仅当 `sessions.phase === 'ready'`；其它 phase 视为未知，不标「已失效」。
- 搜索匹配标题 / 工作区 / 标签文本；`collectTags` 以行顺序首次写法为显示拼写，按数量降序再 `localeCompare`。

**交互细节**

- **标签编辑**：回车 / `,` / `，` 提交；支持粘贴多个标签；显示 `2/5` 计数，满 5 个禁用输入；用 `compositionstart/end` + `isComposing` 保护中文输入法；Esc /「完成」收起并还原焦点到标签按钮；编辑区不是行主按钮的子元素，行被移除时自动收起；联想只列该会话未使用的已有标签，并按输入过滤。
- **标签筛选与管理**：标签栏包含「未加标签」、标签（使用数降序、大小写不敏感合并）、展开全部（>20）与「管理标签」；多选 AND、与搜索 AND、「未加标签」与具体标签互斥；陈旧选择自动清理；管理区支持重命名 / 删除（删除二次确认），走 Host 全局原子操作。
- **多选与批量**：每行复选框；批量栏显示已选数、批量加标签（5 个上限预检，任一超限整批不执行）、二次确认移出所选、清除选择；消失的行自动移出选择。

### 6.5 locale 回退

- `tr(key)`：先用 `ctx.locale.bind(ns)`；空串或 key 本身视为未命中，回退内置 `DICT`。
- 回退语言按 `ctx.locale.getLocale?.() ?? getSnapshot?.()` 的 `active`：`zh*` → 中文，其余（或读取失败）→ 英文。
- 热重载：基础命名空间被占用注册失败时使用私有命名空间；都失败只 `console.warn`，界面仍用内置 `DICT`。

## 7. 置顶策略（「关闭置顶功能」）

- 触发点：`store.subscribe(syncPinPolicy)`（本窗口切换、其它窗口同步、启动恢复共用）。
- **开启**：注册 `pin` 占位器（`id: 'pin'`, `order: 200`, `priority: -1`，渲染 `null`）；订阅 `ctx.workspaces.list`；进入开启态时 `pinGeneration += 1` 并 `reconcilePins(false)`。
- **关闭**：`pinGeneration += 1`（使在途协程失效）、释放 blocker、取消 watcher、重置 `pinWasDisabled`；不恢复旧置顶。
- **影子规则**：DSH list 插槽同 `id` + 同 `priority` 重复注册抛错；同 `(slot, id)` 不同 priority 时**数值最低者渲染**；释放后次低（原生）恢复。原生 `pin` 为 `order 200, priority 0`；开关关闭 / 卸载时 dispose 占位器。该规则属半公开契约，升级时需复核。
- **协调器 `reconcilePins(announceBlocked)`**：
  - 单飞：运行中收到调用只置 `unpinAgain = true`（以及 `pendingBlockedAnnounce`）；`activePinned` 标记本轮 id，`workspaces.list` 监听只对不在 `activePinned` 中的新置顶回扫 / 提示，忽略自身 unpin 触发的快照更新。
  - 每轮从 `ctx.workspaces.list.getSnapshot().pinnedSessionIds` 取列表；`readPinnedSessionIds()` 返回 `null` 表示未知（不当空列表），提示「置顶服务暂时不可用」并停止。
  - 逐个 `await remote.unpinSession({ sessionId })`（`remote = ctx.get('remote.workspace') ?? ctx.remote.workspace`，可选依赖）；每次 await 前后检查 `pinIsActive(generation)`（存活 && 未 disposed && 代数一致 && `pinDisabled === true`）。
  - 成功计数 `removed`；失败记录 `lastError` 并加入本轮 `failedInPass`，后续迭代跳过；剩余项全部失败即停；每轮结束一次性提示 `取消置顶失败: <message>`。
  - 无进展（同一 pinned key）或达到 5 轮上限停止；期间有新置顶（`unpinAgain`）则在 finally 以 `setTimeout(0)` 再起一轮，仍受代数 / 开关检查。有新置顶且成功撤销时提示「置顶已关闭，已自动取消置顶」。
  - `installPinBlocker` 或 watcher 订阅失败：`warnPinPolicy()` 只提示一次「置顶策略未能完全生效…」，其它功能继续。
- **重试**：`apply` 通过 `pinRetryRef` 把 `reconcilePins(false)` 暴露为面板 `retryPins` prop；仅在开关开启且仍有 pinned 时按钮可见；卸载置空。

**残余风险**

1. 会话菜单里的原生「置顶会话」仍显示（DSH 无公开移除 API）；点击后由监听器撤销。
2. 已发出的单次 `unpinSession` RPC 无法取消；关闭开关只阻止后续调用。
3. 失败后不自动循环重试；需点「重试」或出现新置顶事件。
4. `remote.workspace`、`ctx.workspaces.list.subscribe` 与插槽 priority 规则为半公开契约；不可用时降级提示，不影响标记。
5. 同一 Host 混用旧版窗口：旧客户端写入会丢失 `tags`、`pinDisabled`；升级后刷新所有窗口。
6. 上限 10000 条；视图层基准（Node，10000 条）：`buildRows` ~1.8ms、`collectTags` ~1.6ms、单次 `filterRows` ~0.2–1.8ms，不含 React 渲染；真实浏览器大列表、深色主题、极窄窗口未实机压测。

## 8. 失败模式总表

| 场景 | 处理与结果 |
|---|---|
| 首次打开无数据 | `normalizeState(undefined)` → 空态 |
| 数据损坏 / 版本未知 / 非法字段 | Host 不激活、原文件不动；客户端错误态无空态文案 |
| 写盘失败 | 内存保持旧值，RPC `ok:false`，客户端旧状态保留 + 失败提示 |
| 并发写 | `writeChain` 串行；同会话 `pending` 阻止重复提交 |
| Host Remote 未挂载 | `remoteAttached === false` → 错误态；无 api 时不显示「重试」；菜单 / 按钮禁用 |
| Host 的 `getState` 缺少或低于 `api` 版本 | `remoteApi.getState` 抛 `hostOutdated` → 错误态提示重载插件；Host 重载后重试 / focus 自愈 |
| 运行中读失败 | 保留 ready 列表，设 `lastError`；下次成功刷新清除 |
| locale 重复注册 / 热重载 | 私有命名空间回退；`DICT` 兜底；按 `active` 选语言 |
| 置顶占位器 / watcher 失败 | 提示一次兼容性问题，不崩溃；`pinnedSessionIds` 不可读时提示不可用 |
| `unpinSession` 失败 / 部分失败 | 保留置顶；失败项本轮不重试；提示失败并显示重试按钮 |
| 撤销期间出现新置顶 | `activePinned` 识别新增 id → `unpinAgain` 回扫并提示 |
| 撤销中途关闭开关 / 卸载 | 代数失效；不再发后续 RPC；blocker 恢复；可再次开启 |
| 会话列表 `pending/loading/error` | 视为未知，不标失效 |
| 归档 / 失效行 | 保留、排后、可聚焦、点击解释；失效只能移出 |
| 标签非法 / 超限 / 未标记会话 | 客户端即时校验 + Host 校验拒绝；不写盘、不改旧标签 |
| 批量加标签有选中会话达上限 | 整批不执行并提示数量；逐条 `setTags` 失败各自报错 |
| 单个插槽缺失 / 改名 | `console.warn`，其余插槽、菜单、置顶与 Remote 继续注册 |
| 标签编辑中行被移除 | 面板 effect 自动收起编辑区；陈旧筛选 / 管理状态自动清理 |

## 9. DSH 依赖契约

### 9.1 运行时与存储

| 依赖 | 用途 / 关键契约 | 证据 |
|---|---|---|
| `@deepseek-ai/cordis@4.3.0` | `Service`、`static inject`、`Service.init`、`ctx.effect`、`ctx.plugin`、`ctx.get` | `test/host-service.test.ts` 真实 Cordis 上下文 |
| `@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2` | `TypertRemoteService`、`Remote` 标记、`createTypertRemoteInfo`（`./remote-info`）、descriptor 形状 | `TYPERT` 6 个方法断言 + 实机 Remote |
| `zod@4.6.6` | Host schema（`src/typert.ts`） | 构建与 Host 测试 |
| React（DSH 客户端提供） | `h = React.createElement`；bundle 只 external `react` | `test/artifacts.test.ts`、jsdom |
| `storage` / `storage.backend.json` | `static inject`；`ctx.storage.backend.get('json')` 返回带 `kv` 的后端 | Host 测试 + 实机 |
| JSON KV | `kv.open({ name:'session_later', version:1, tables:[], hasGlobal:true })`、`loadAll()`、`setGlobal(value)`、`close()` | Host 测试 + `<DSH_HOME>/storages/session_later.json` |

### 9.2 Client 插槽、hooks 与服务

| 依赖 | 关键契约 |
|---|---|
| `ctx.slots.inject(slot, fn)` / `register({ name, id/key, order, priority, label? }, component)` | 注册全部 UI 面；单个槽位不可用只 warn；卸载时 dispose |
| `sidebar.workspaces.session.row.action`（list） | owner props `{ sessionId, displayTitle }`；原生 `pin` 为 `order 200, priority 0`（`dsh-client-ui-workspace`）；list 同 id 同 priority 抛错、最低 priority 渲染 |
| `sidebar.session.row.trailing`（list） | owner props `{ sessionId }`；非交互 |
| `sidebar.panellist` / `.trailing` | owner props `{ size, active }` / `{ wide, active }`；trailing 在入口按钮内部，不放交互元素 |
| `main` / `contextMenu.icon`（keyed） | key `session-later` / `session-later.bookmark` |
| 标准 hooks | `useSessions` / `useWorkspaces` / `useSessionStatus`；字段形状见下方说明 |
| `ctx.contextMenus.register` / `notify` | `target: 'session'`，`resolve({ sessionId }, signal)` 返回 `{ id, label, failureLabel?, icon: { key }, run, disabled? }[]`；`notify(text, ok)` 弹 toast |
| 原生会话菜单 `session.pin` | 由 `dsh-client-ui-workspace` 注册，第三方无法移除；开关开启期间靠监听撤销，无法隐藏菜单项（无 CSS/DOM hack） |
| `ctx.uiWorkspace.openSession(sessionId)` | 打开会话并切回主面板；在 `inject` 中 |
| `ctx.workspaces.list.getSnapshot()` / `subscribe(listener)` | 读取 `pinnedSessionIds`、`phase`；监听新置顶（仅开关开启时） |
| `remote.workspace.unpinSession({ sessionId })` | 可选依赖：`ctx.get('remote.workspace') ?? ctx.remote.workspace`；返回 `{ ok, value: { pinnedSessionIds } }` / `{ ok:false, error }`；成功会更新 `pinnedSessionIds` |
| `ctx.locale.register(ns, { zh, en })` / `bind(ns)` | 返回 disposer；重复 `ns + locale` 抛错；未命中返回 key；用私有命名空间回退 |
| `ctx.locale.getLocale?.()` / `getSnapshot?.()` | 返回 `{ active, locales, revision }`；回退语言依据 `active` |
| `ctx.remote.$mount({ package, descriptors })` | descriptors 6 个，`namespace`/`service` 均为 `sessionLater`；卸载函数可释放；`remote.sessionLater` 方法表由 Client 的 descriptor 安装 |
| 主题 token | `--dsw-alias-bg-base`、`-bg-layer-1/2`、`-border-l1/l2`、`-brand-primary`、`-label-primary/secondary`、`-state-error/success/warn-primary` |
| 模块加载 | `window.__ModuleLoader__.load({ id, factory })`；factory 仅 require `react` |
| `package.json` | `exports`（`.`、`./client`、`./typert`、`./locale/*.json`、`./icon`、`./package.json`）；`dsh.bundle.patch`；`dsh.client`（`platform: 'web'`、`immediately: true`、`inject` 列表）；`files` 白名单；`engines` |
| 清理语义 | `ctx.effect` / `ctx.slots.inject` / 返回 disposer；卸载、HMR 后全部释放，重新 `apply` 不报重复注册 |

**标准 hooks 字段（DSH 0.4.0-rc.2）**

- `useSessions(s => s)`：`{ phase, byId }`；`byId[id]` 含 `displayTitle`（必有）、`title?`、`cwd?`、`updatedAt`、`blank?` 等；仅 `phase === 'ready'` 时判失效。
- `useWorkspaces(s => s)`：`items[{ workspaceId, title, path, sessionIds }]`、`archivedSessionIds`、`pinnedSessionIds`、`phase`。
- `useSessionStatus(s => s)`：`Map<sessionId, { running, pendingInteraction?: object, completionUnread? }>`；`pendingInteraction` 是对象或 `undefined`。

### 9.3 版本锁定

- 运行时依赖精确锁定：`@deepseek-ai/cordis@4.3.0`、`@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6`；`pnpm-lock.yaml` 为唯一锁文件。
- 构建：Host 由 `tsc` 输出 ESM（未打包）；Client 由 esbuild 打包进 `dist/client.js`；`dist/` 不入库。
- React 由 DSH 客户端提供，不得打进 bundle。

## 10. 版本与兼容

三条独立版本轴：

1. **KV 单元版本**（`DESCRIPTOR.version = 1`）：变更需 DSH 支持的迁移或 `compatibleVersions`；默认不动。
2. **载荷版本**（`LaterState.version = 1`）：`normalizeState` 对非 1 拒绝并保留原数据。`getState` 的 `api` 是运行时握手字段，不属于持久化载荷。
3. **插件 / 接口版本**（`package.json` `version`、`engines.dsh`、`HOST_API_VERSION`）：Remote 端点、插槽 id、存储单元名为兼容契约，改名按破坏性变更处理。

演进规则：

- **version 1 内可加可选字段**（如 `pinDisabled`、`tags`）：旧数据缺字段可读；有值才写入；所有读取方容忍缺失。但旧版窗口写入会丢掉不认识的新字段，升级后须刷新所有窗口。
- **破坏性变更**：bump `LaterState.version`，在 `store.open` 做显式迁移或保持旧字段兼容；同步 `shared.ts`、`typert.ts`、Client schema、`store.ts`、测试与本文。
- **新增 Remote 方法**：同步更新 `index.ts`、`typert.ts`、`shared.ts`（bump `HOST_API_VERSION`）、`client.ts`（descriptors / `remoteApi`）、`later-client-store.ts`、Host 与 client-apply 测试、升级清单；发布后需重载 Host。
- **DSH 升级**：先核对依赖契约，再跑全量测试与实机回归，通过后才更新 `engines.dsh` 与精确依赖版本。
- **混用版本**：Host 写入串行、操作是增量（`setLater`/`setTags` 等基于 Host 当前状态），后写者覆盖；客户端以 Host 返回为准，`BroadcastChannel` + focus 收敛。不要长期共存不同版本的窗口。

## 11. 测试与 CI

| 文件 | 主要覆盖 |
|---|---|
| `test/store.test.ts`（22） | 损坏拒绝、标签规范化 / 上限 / 去重、`setTags`/`renameTag`/`deleteTag` 原子性与幂等、并发串行、写失败保留旧状态、`pinDisabled`、关闭 / 重开 |
| `test/host-service.test.ts`（5） | 真实 Cordis Host：激活、六个方法、标签持久化、重启读取、损坏拒绝、`getState().api` |
| `test/view.test.ts`（16） | 排序、搜索、标签计数 / AND / 未加标签、归档 / 失效、各 phase、字段降级、相对时间 |
| `test/client-store.test.ts`（13） | 队列、pending、失败回滚、刷新清错、`setPinDisabled` / `setTags` / `renameTag` / `deleteTag` |
| `test/client-apply.test.ts`（20） | jsdom 加载真实 bundle：插槽 / 菜单、错误 / 空态、Host 握手、locale 回退、置顶开关与重试、标签编辑 / 联想 / 筛选 / 批量 / 管理 / 输入法 |
| `test/artifacts.test.ts`（5） | 包导出、bundle 仅 external `react`、6 个 descriptor、文件白名单、locale 元数据 |

- 测试通过标准：6 个文件 / 81 项。根目录 `pnpm test`、包内 `pnpm typecheck` / `pnpm test` 都先构建 `dist/`，避免测到旧产物。
- CI：`.github/workflows/ci.yml` 在 push `main` 与 PR 时执行 `pnpm install --frozen-lockfile`、`pnpm typecheck`、`pnpm build`、`pnpm test`、`npm pack --dry-run`。
- 视图层 10000 条基准见第 7 节；真实浏览器渲染未压测。

## 12. 升级与排查

1. 读 DSH 升级说明与变更；记录旧 / 新版本、插件版本与 profile 安装方式，保留可回退版本。
2. 对照第 9 节检查依赖契约（`static inject`、Typert / KV API、插槽名与原生 `pin` 的 order/priority、hooks 字段、locale、contextMenus、`remote.workspace`、主题 token、manifest）。
3. 执行 `pnpm install --frozen-lockfile && pnpm typecheck && pnpm test`；在 `packages/dsh-session-later` 执行 `npm pack --dry-run`。
4. 按 [UPGRADE-CHECKLIST.md](./UPGRADE-CHECKLIST.md) 做加载检查与实机回归。
5. 通过后更新 `engines.dsh`、依赖版本、本文基线与测试计数；在 `CHANGELOG.md` 记录升级适配。

常见症状（入口消失、错误态、置顶按钮仍在、标签异常等）见 [UPGRADE-CHECKLIST.md 第 6 节](./UPGRADE-CHECKLIST.md#6-常见故障速查)。

## 13. 变更检查清单

- [ ] 是否触碰第 3.2 节不变量？触碰时同步 README / GUIDE「隐私与数据」、locale 描述、`CHANGELOG.md` 与本文。
- [ ] 存储字段变化：`shared.ts`、`store.ts`、`typert.ts`、Client schema、测试与迁移策略同步。
- [ ] Remote 变化：Host / Client descriptor、`HOST_API_VERSION`、测试、升级清单；提醒重载 Host。
- [ ] UI / 置顶策略变化：jsdom 测试覆盖正常、失败、竞态、清理；检查键盘可达性与 `aria-*`。
- [ ] 依赖 / DSH 版本变化：更新 `package.json`、`engines`、第 9 节与清单基线，并实机回归。
- [ ] 运行 `pnpm typecheck`、`pnpm test`、`npm pack --dry-run`、`git diff --check`；更新本文测试计数（当前 6 个文件 / 81 项）。
