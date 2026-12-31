# 架构、健壮性与 DSH 兼容性指南 · dsh-session-later

本文记录「稍后 / Later」插件的设计、必须守住的不变量、失败模式，以及它对 DeepSeek Harness（DSH）运行时的全部依赖。目标是：**DSH 升级或本插件改动时，能快速判断哪里可能坏、为什么坏、怎么验证。**

- 适用基线：DSH `0.4.0-rc.2`（Desktop/macOS 实测），插件 `0.4.1`
- 声明范围：`engines.dsh: ^0.4.0-rc.2`、`engines.node: ^22.19.0 || >=24.0.0`
- 升级后的逐项回归见 [UPGRADE-CHECKLIST.md](./UPGRADE-CHECKLIST.md)；维护与发布约束见 [AGENTS.md](../../AGENTS.md)

---

## 1. 设计目标与非目标

**目标**

- 一个完全手动的「稍后」清单：标记后一直保留，只有手动移出才消失；打开会话不清除。
- 状态归本插件所有、只存本机：仅 `sessionId`、`markedAt` 与置顶开关 `pinDisabled`。
- 与 DSH 原生置顶/归档/未读解耦：默认不触碰它们；唯一例外是用户显式开启「关闭置顶功能」时，经官方 `remote.workspace.unpinSession` 取消置顶。
- 单机多窗口一致：窗口之间只做「有变化」通知，始终以 Host 状态为准。
- 只通过 DSH 公开的插槽、服务、Remote 与主题 token 集成，不 require 其它 DSH 客户端包，不直接写宿主 DOM。

**非目标**：时间型 snooze / 提醒、标签、备注、云同步、团队共享、批量操作、拖拽排序、优先级、模型调用、遥测。

---

## 2. 总览

```text
┌──────────────────────────── Host（Node / Cordis）───────────────────────────┐
│  SessionLaterService (TypertRemoteService, key "sessionLater")              │
│    static inject = ['storage', 'storage.backend.json', 'typert']            │
│      │ getState / setLater / setPinDisabled / setTags / renameTag / deleteTag │
│      ▼                                                                       │
│    SessionLaterStore  ── 串行写队列 ──▶  JSON KV unit "session_later" v1     │
│      validate: normalizeState（版本/重复/类型/上限 10000）                    │
│      file: <DSH_HOME>/storages/session_later.json                           │
└─────────────────────────────────────────────────────────────────────────────┘
                 ▲ Typert Remote: getState | setLater | setPinDisabled | setTags | renameTag | deleteTag
                 │ （每窗口独立镜像，串行请求队列）
┌──────────────────────────── Client（浏览器 / React）────────────────────────┐
│  apply(ctx)                                                                  │
│   ├─ locale：注册 sessionLater 字典；被旧命名空间占用时用私有命名空间         │
│   ├─ remote.$mount(contribution) → ctx.plugin(inject remote.sessionLater)    │
│   │     host → remoteApi（unwrap {ok,value|error}）→ store.attach + refresh  │
│   ├─ LaterClientStore：{phase, items, pinDisabled, pinPending, error, …}      │
│   ├─ Slots：行内书签、行尾徽标、侧栏入口/角标、主面板、菜单图标与菜单项        │
│   ├─ BroadcastChannel('dsh-session-later:sessionLater') + window focus → refresh
│   └─ pin policy：开关开启 → 影子覆盖行内置顶 + 监听 pinnedSessionIds → 撤销    │
└─────────────────────────────────────────────────────────────────────────────┘
```

### 源码职责

| 文件 | 职责 |
|---|---|
| `src/shared.ts` | 协议常量（包名、Remote 命名空间、存储单元）、`LaterState`/`LaterItem` 类型、`normalizeState`、`sameState`、数量上限、损坏文案 |
| `src/store.ts` | JSON KV 单元的打开/加载/写入/关闭；串行写队列；幂等 no-op；`setLater`/`setPinDisabled`/`setTags`；上限 |
| `src/index.ts` | Host `SessionLaterService`（`Service.init` 打开存储、六个 Remote 方法、卸载时 `close`）与 `./typert` 标记 |
| `src/typert.ts` | Host 侧 Remote 定义（zod codec、`TYPERT` 模型） |
| `src/client.ts` | Client 入口：locale、Remote 挂载与版本握手、插槽与菜单、置顶策略、apply/清理 |
| `src/client-panel.ts` | 面板与行组件（LaterPanel、行内标签编辑、标签栏/管理、批量栏、置顶重试、列表/搜索） |
| `src/client-glyphs.ts` | 自绘 SVG 图标、状态 chip、`BookmarkMenuIcon` |
| `src/client-styles.ts` | `PANEL_CSS`（只用 `--dsw-alias-*` 主题 token） |
| `src/client-dict.ts` | 中英文字典 `DICT`、`Lang`/`Translate` 类型、`fill` 模板替换 |
| `src/later-client-store.ts` | 客户端状态镜像 `LaterClientSnapshot`、串行队列、`attach`/`refresh`/`setLater`/`setPinDisabled`/`setTags`/`renameTag`/`deleteTag`/`fail`/`clearError` |
| `src/view.ts` | 纯函数：`buildRows`（状态、排序、归档/失效、标签）、`collectTags`、`filterRows`（搜索 + 标签 AND + 未加标签）、`formatRelative`、`basename` |
| `test/*.test.ts` | 见第 11 节测试矩阵 |
| `locale/zh.json`、`locale/en.json` | 插件管理页的标题与描述（与 `src/client.ts` 的 `DICT` 是两套，需同步） |

---

## 3. 数据模型与不变量

### 3.1 形状

```ts
interface LaterState {
  version: 1
  items: { sessionId: string; markedAt: number; tags?: string[] }[]   // 新标记在前；markedAt 为 epoch ms 非负整数；空标签省略
  pinDisabled?: true                                  // 仅开启时写入；false 不落盘
}
```

- KV 单元描述符：`{ name: 'session_later', version: 1, tables: [], hasGlobal: true }`（`src/store.ts` 的 `DESCRIPTOR`）。
- 本机文件 `<DSH_HOME>/storages/session_later.json`：`{ unit, global, tables }` 外层由 DSH JSON 后端维护，`global` 即 `LaterState`。
- `items` 上限 `MAX_LATER_SESSIONS = 10_000`；超过上限拒绝新增，不丢旧数据。
- 标签规则（`src/shared.ts`）：每会话最多 `MAX_TAGS_PER_SESSION = 5` 个，每个 1–24 个码点（`Array.from(text).length`）；`normalizeTagText` 做 NFC、trim、去掉开头 `#`/`＃`、合并空白并拒绝控制字符；`normalizeTagList` 大小写不敏感去重并保留首次写法；`normalizeStoredTags` 拒绝非数组、非法类型、超限、重复（大小写不敏感）的已存标签；空数组归一化为省略字段。

### 3.2 不变量（改动时不得破坏）

1. **手动清单**：`getState` / 打开会话 / 刷新 / 窗口聚焦永远不删除标记；只有显式 `setLater(id, false)` 才移除。
2. **幂等**：重复标记保留原 `markedAt` 与位置；移出未知 id 是 no-op；`setPinDisabled` 同值 no-op；`setTags` 提交规范化后相同的列表（顺序、大小写一致）是 no-op；no-op 不触发写入。
3. **只存必要字段**：不存标题、正文、消息、路径、备注；标签只保存用户输入的文本标签；不写会话日志、不读聊天历史。
4. **默认不触碰原生状态**：开关关闭时，除「稍后」标记本身外不调用 `pinSession` / `unpinSession` / `archiveSession` / `unarchiveSession` / `sessionStatus`，也不改写 `workspace.json`。
5. **置顶开关只做两件事**：临时隐藏行内置顶按钮（影子覆盖插槽，不销毁原生注册）；通过官方 `unpinSession` 取消 `pinnedSessionIds` 中的置顶，并在开关开启期间持续撤销新置顶。不自动恢复旧置顶，不修改 `ctx.workspaces` / `ctx.remoteAccess` 等共享服务，不注入 CSS 隐藏 DOM。
6. **损坏即拒绝**：数据损坏或版本未知时 Host 拒绝激活并保留原文件，不静默清空；客户端显示错误而非空列表。
7. **Host 唯一状态源**：窗口之间不互传数据，只互相提醒刷新；每次写入结果以 Host 返回的状态为准。
8. **无网络**：不发起 HTTP 请求、无遥测/上报/模型调用；跨窗口唯一通道是同源 `BroadcastChannel`，只发 `'changed'` 通知。
9. **所有注册可释放**：插槽、菜单、Remote 挂载、locale 字典、监听器、定时器与 `BroadcastChannel` 均随 fiber 释放；同一页面可重复 `apply`（热重载）。
10. **标签属于标记**：未标记的会话不能有标签（`setTags` 拒绝）；移出稍后一并删除标签，重新标记从空开始；编辑标签、切换置顶开关、幂等重复标记互不破坏；标签不参与排序，只影响搜索与筛选。
11. **全局标签操作原子**：`renameTag(from, to)` 与 `deleteTag(tag)` 在一个 `commit` 中更新所有受影响条目；`from`/`to`/`tag` 经过同一 `normalizeTagText`；重命名到某条目已有标签时合并去重并保留位置；源标签不存在或结果不变时是 no-op 不写盘；不影响 `markedAt`、条目顺序与 `pinDisabled`。

### 3.3 校验与损坏边界（`normalizeState`）

| 输入 | 处理 |
|---|---|
| `undefined` / `null` | 视为空状态（首次打开） |
| 非对象、`version !== 1` | 抛 `CORRUPT_MESSAGE`，Host 拒绝激活 |
| `items` 非数组 / 超过 10000 | 拒绝 |
| 条目缺 `sessionId`、空白串、非字符串 | 拒绝 |
| `markedAt` 非有限数、非整数、负数 | 拒绝 |
| 重复 `sessionId` | 拒绝 |
| `pinDisabled` 存在但不是布尔 | 拒绝 |
| `pinDisabled: false` | 接受并归一化为省略字段 |
| `tags` 缺失 / `[]` | 接受；分别归一化为省略字段 |
| `tags` 非数组、某元素非字符串、空串、超长、控制字符、超过 5 个 | 拒绝（`CORRUPT_MESSAGE`） |
| 同一会话的 `tags` 大小写不敏感重复 | 拒绝（`CORRUPT_MESSAGE`）；规范化（去 `#`、合并空白）后重复也算重复 |
| 未知的额外顶层字段 | 读时忽略；**下一次写入会丢失**（见 10.3 混用版本注意） |

Host 侧 `src/typert.ts` 的 zod schema 对 `version`/`items`/`tags`/`pinDisabled` 做响应校验；Client 侧用 `normalizeState` 做同样校验（`localSchema`），不依赖 zod 打进 bundle。

---

## 4. Host 设计

- `SessionLaterService extends TypertRemoteService`，构造时 `super(ctx, 'sessionLater')` 并创建 `SessionLaterStore`；`ctx.effect` 托管 `store.close()`。
- `static inject = ['storage', 'storage.backend.json', 'typert']`：缺任一服务时 Cordis 不会激活本服务（面板会显示不可用）。
- `[Service.init]` 里 `await store.open()`：`kv.open(DESCRIPTOR)` → `unit.loadAll()` → `normalizeState(global)`。打开或校验失败时 `close()` 该 unit 并把错误抛给 Cordis（拒绝激活，文件保持原样，不改写）。
- `apply(ctx)` 只 `ctx.plugin(SessionLaterService)`。`Remote` 标记通过原型上的轻量 initializer 注册（Stage-3 装饰器兼容写法），不构造第二个 Service。

### 4.1 存储与并发（`src/store.ts`）

- `commit(action)`：所有写操作接到 `writeChain` 上串行执行；每次读取当前快照计算 `next`，`sameState` 相同则直接返回（不写盘）；否则 `await unit.setGlobal(next)`，**成功后才更新内存**（写失败时内存保持旧状态，错误抛给 Remote 调用方）。
- `writeChain` 自身吞掉错误继续排队（`operation.catch(() => undefined)`），一次失败不会毒化后续写入。
- `snapshot()` 返回深拷贝，调用方无法改到内部状态。
- `setLater(sessionId, later, now = Date.now())`：先校验参数（sessionId 非空、later 布尔、now 非负整数）；上限检查只在真正新增时；保留 `pinDisabled` 与其它条目的 `tags`；新标记不带标签；移出时标签随条目删除。
- `setPinDisabled(disabled)`：先校验布尔；只改开关，不触碰 `items`（标签随条目保留）。
- `setTags(sessionId, tags)`：校验 sessionId 与 `normalizeTagList(tags)`；仅允许已标记会话（否则抛「该会话未标记为稍后，无法编辑标签」）；替换该条目的标签并保留 `markedAt`、顺序、`pinDisabled`；空列表移除 `tags` 字段；规范化后与现有完全一致时 no-op。
- `renameTag(from, to)`：`normalizeTagText` 校验两端；不区分大小写匹配所有条目中的 `from` 并替换为 `to`；若某条目已含 `to`（不区分大小写）则合并去重；来源不存在/两端规范化后相同 → no-op；一次提交所有受影响条目。
- `deleteTag(tag)`：`normalizeTagText` 校验；不区分大小写从所有条目移除；没有匹配 → no-op；一次提交。
- `open()` 失败路径会关闭已打开的 unit，避免泄漏。
- `close()`：置 `closing` 后拒绝新写入（「存储正在关闭或已关闭」），等待已排队的写入完成，再关闭 unit；重复调用返回同一个 promise。

### 4.2 错误语义

| 场景 | 行为 |
|---|---|
| 数据损坏 / 版本未知 | 抛错 → Host 不激活；原文件不动；客户端 `phase: 'error'` |
| 写入失败（磁盘、权限） | `setGlobal` 抛错 → 本次 RPC 返回 `{ ok: false, error }` → 客户端保留旧状态并提示 `lastError` |
| 达到 10000 上限 | 新增被拒，提示「稍后会话数量已达上限」；已有标记可读可移出 |
| 关闭过程中写入 | 拒绝，提示「正在关闭或已关闭」 |
| 参数非法 | Remote 层或 store 层拒绝；不写盘 |

---

## 5. Remote 协议

- 命名空间 `sessionLater`；wire 端点：`sessionLater/getState`、`sessionLater/setLater`、`sessionLater/setPinDisabled`、`sessionLater/setTags`、`sessionLater/renameTag`、`sessionLater/deleteTag`。
- Host：`src/typert.ts` 导出 `TYPERT`（`package: 'dsh-session-later'`、`face: 'host'`、`invocations` 为六个方法描述符），`package.json` 的 `exports` 暴露 `./typert`。
- Client：`apply` 里 `ctx.remote.$mount({ package: 'dsh-session-later', descriptors })` 挂载匹配的描述符，再用 `ctx.plugin({ inject: ['remote.sessionLater'], … })` 等待服务出现；服务就绪后 `store.attach(remoteApi(host))` 并 `refresh()`。
- 返回值统一为 `{ ok: true, value: LaterState }` 或 `{ ok: false, error }`；Client `unwrap` 把 `ok !== true` 转成异常，错误文本取自 `error.message` 等常见形状。
- 参数 schema：`sessionId` 非空字符串、`later`/`disabled` 布尔、状态结果符合 `normalizeState`。
- **Remote 未挂载的判定**：`ctx.plugin` 的 `namespaceFiber.await()` 在 inject 永不满足时也会 settle；若期间 `apply` 回调从未执行（`remoteAttached === false`），主动 `store.fail(tr('unavailable'))`，让界面显示明确错误而不是永久 loading。之后服务若出现，`attach + refresh` 成功会清除该错误。
- **Host/Client 必须一起重载**：新增 Remote 方法后，只热重载 Client 会得到 404（Host 进程仍是旧定义）。修复方式是重载 Host 插件（如 `plugin_manager set_plugin` 重新启用同一条目或重启 DSH）。这是实机验证 0.2.0 时实际遇到的部署注意点。
- **Client 能力握手（`HOST_API_VERSION`）**：Client 的 `remote.sessionLater` 方法表是 `ctx.remote.$mount` 按 **Client 自己的 descriptor** 安装的（见 `dsh-api-gateway` 的 `RemoteNamespaceService.installDirect`），因此老 Host 的对象上仍然能取到新方法名——检查对象是否有某个函数无法识别旧 Host（0.4.0 初版曾这样实现，从 DSH 源码确认无效，0.4.1 修正）。真正的握手放在 `getState` 结果里：Host 的 `SessionLaterService.getState()` 返回 `{ ...snapshot(), api: HOST_API_VERSION }`（`api` 是运行时字段，不落盘，当前 `HOST_API_VERSION = 2`）；Client 的 `remoteApi.getState` 检查 `typeof api === 'number' && api >= HOST_API_VERSION`，否则抛 `hostOutdated`。于是旧 Host 会让 `store.refresh()` 进入 `error`：面板显示「稍后的标记暂时不可用 — Host 服务版本过旧，请重载插件以更新 Host 服务」，菜单项禁用；Host 重载后点「重试」或任意一次 focus/刷新成功即自愈。老 Client 会忽略 `api` 字段，新 Host 仍兼容老 Client。新增 Remote 方法或依赖新结果形状时同步 bump `HOST_API_VERSION`。

---

## 6. Client 设计

### 6.1 启动生命周期（`apply`）

1. 从 `ctx.locale` 绑定字典：优先基础命名空间 `sessionLater`；`register` 抛错（旧热重载占用同名命名空间）时退到私有命名空间 `sessionLater.<rev>`，两者都失败也不阻断激活。
2. 建立 `LaterClientStore` 与 `notify`（用 `ctx.contextMenus.notify(text, ok)` 弹 toast）。
3. 注册全部插槽与菜单（各自 try/catch，单个失败只 warning，不影响其余入口）。
4. 注册置顶策略（见第 7 节）。
5. 挂载 Remote；`namespaceFiber.await()` 后若未 attach 则 `store.fail`（见第 5 节）。
6. 建立 `BroadcastChannel`（如可用）、窗口 `focus` / `visibilitychange` 监听 → `store.refresh()`；提交成功后广播 `'changed'`。
7. `ctx.effect` 清理：置 `disposed`、使置顶代数失效、移除 blocker/watcher、释放 listeners、channel、locale、remote 挂载与 namespace fiber。

`ctx.slots.inject(slot, () => ctx.slots.register(...))` 用于每个插槽注册，确保槽位声明可用/重载时正确重新注册并返回 disposer；单个插槽缺失或改名只 `console.warn`，不会中断其余插槽、菜单、置顶策略与 Remote 的注册（0.4.1 加固）。

### 6.2 插槽面（当前注册）

| 插槽 | id / key | order | 用途 |
|---|---|---|---|
| `sidebar.workspaces.session.row.action` | `session-later` | 150 | 行内书签按钮（归档 100 与置顶 200 之间） |
| `sidebar.session.row.trailing` | `session-later-marker` | 35 | 行尾琥珀色书签徽标（非交互） |
| `sidebar.panellist` | `session-later` | 5 | 侧栏「稍后」入口（书签图标 + label） |
| `sidebar.panellist.trailing` | `session-later` | 0 | 入口右侧数量角标（折叠时小圆点） |
| `main` | key `session-later` | — | 主面板 |
| `contextMenu.icon` | key `session-later.bookmark` | — | 菜单项书签图标（自绘 SVG） |
| `sidebar.workspaces.session.row.action` | `pin`（priority −1） | 200 | **仅开关开启时**的影子占位器，渲染 `null` 隐藏原生置顶按钮 |
| `contextMenus.register` | `session-later.toggle`，target `session` | 170 | 会话菜单「标记为稍后 / 移出稍后」 |

样式只用 DSH 主题 token（`--dsw-alias-*`），不写死浅色/深色；动画尊重 `prefers-reduced-motion`。

### 6.3 客户端状态镜像（`LaterClientSnapshot`）

```ts
{
  phase: 'loading' | 'ready' | 'error'
  items: readonly LaterItem[]      // frozen
  pinDisabled: boolean
  pinPending: boolean              // setPinDisabled 调用在途
  tagPending: boolean              // renameTag/deleteTag 在途
  pending: ReadonlySet<string>     // 每个 sessionId 的在途 setLater/setTags 计数
  error: string | null             // 首次加载失败，驱动错误态与「重试」
  lastError: string | null         // 最近一次读/写失败，驱动可关闭的横幅
}
```

- `attach(api)` 只在有 api 后设置并通知；`refresh()` 读 Host 并 `accept(state, clearLastError = true)`：**成功刷新会清除 `lastError`**（此前失败不会永远挂横幅）。
- `refresh()` 失败：`phase === 'ready'` 时只设 `lastError`（保留旧列表）；否则进 `error`。
- `setLater` / `setPinDisabled` / `setTags` / `renameTag` / `deleteTag`：参数非法直接 `false`；api 为 null 直接 `false`（界面此时已是错误/加载态，不重复弹硬编码 toast）；返回任务串联到 `queue`，与 `refresh` 互斥；同一 sessionId 有在途写（`pendingCounts.has(sessionId)`）时 `setLater`/`setTags` 直接 `false`，由界面禁用控件避免重复提交。`renameTag`/`deleteTag` 用全局 `tagPending` 单飞，作用于所有条目。
- 写入成功：`accept(state, true)` + `onMutated()`（用于窗口广播），返回 `true`；失败：设置 `lastError` 并 `notify(message, false)`，返回 `false`，状态回滚为 Host 返回/之前的值。
- `pending` 按 sessionId 计数（`setLater` 与 `setTags` 共用，`insert` 与 `remove` 并发时正确加减）。批量添加标签/批量移出不是新的 Remote：客户端对每个选中的 session 调用各自的 `setTags`/`setLater`（`Promise.all`，Host 端仍串行）；因此是逐条原子而非整批原子，界面在全部成功后才清空选择/给出批量成功提示，部分失败由每条的 notifier 报错并显示 `operationFailed`。
- `clearError()` 只清横幅，不改变 phase/items。
- 视图模型 `buildRows` 对快照字段缺失/变化一律降级（空标题、无状态），不隐藏已标记会话；**只有 `sessions.phase === 'ready'` 且 `byId` 中确实没有该会话时才标 `missing`**（`pending`/`loading`/`error`/缺失快照都视为「未知」）。
- 排序：rank `活跃 0 → 已归档 1 → 已失效 2`，同 rank 按 `updatedAt ?? markedAt` 倒序，再按 `markedAt` 倒序，最后 `sessionId` 字典序（稳定确定）。

### 6.4 面板状态

| 条件 | 呈现 |
|---|---|
| `phase === 'loading'` 且为空 | 读取中（spinner + 文案） |
| `phase === 'error'` 且为空 | 仅错误横幅（`loadError — error`）；`canRetry()` 仅在有 api 时显示「重试」；**不显示空态/加载文案** |
| 空且 ready | 书签图标 + 空态标题/提示 |
| 有标记但筛选无匹配 | 「没有匹配的会话」+「清除搜索」（仅搜索）或「清除筛选」（选了标签） |
| 有行 | 列表：标题、工作区、最近活动/标记时间、状态 chip、`#标签`；归档/失效行 `aria-disabled="true"`（保持可聚焦，点击给解释），不是原生 `disabled` |
| 有标签 / 未加标签时 | 搜索框下方标签栏：「未加标签」伪标签（只显示无标签会话，与具体标签互斥）+ 标签（按使用数降序、大小写不敏感合并、显示数量、多选 AND）；超过 20 个可「展开全部」；末尾「管理标签」展开全局重命名/删除区（删除二次确认）；行尾标签按钮展开行内编辑区，编辑区下方列出尚未使用的已有标签联想（按输入过滤） |
| 多选与批量 | 每行左侧复选框（`selectRowLabel`）；勾选后出现批量栏：已选数量、批量加标签输入（回车/逗号，逐条 `setTags`，任一所选会话达 5 个上限则整批不执行并提示）、「移出所选」→「确认移出 N 项」二次确认（逐条 `setLater`）、「清除选择」；在途时禁用；选中但消失的行自动从选择中移除 |
| 行内标签编辑 | 已有标签 chip 带 × 立即移除；输入框回车 / `,` / `，` 提交，粘贴多个逗号标签一次处理；中英文输入法组合期间（`compositionstart/end` + `isComposing`）不提交；`2/5` 计数；满 5 个禁用输入并显示限制占位；Esc 或「完成」收起并恢复焦点到标签按钮；编辑区不是行主按钮的子元素，点击不打开会话；行被移除（本窗口或其它窗口）时自动收起 |
| 标签保存失败 | 由 `setTags` 保留旧标签、设置 `lastError` 并通过 notifier 提示（toast）；编辑区保留输入状态（草稿清空），可重试 |
| Host 的 `getState` 缺少/低于 `HOST_API_VERSION` 的 `api` 标记 | `remoteApi.getState` 抛 `hostOutdated` → `refresh()` 进入 error；面板提示重载；Host 重载后「重试」/focus 刷新自愈 |
| 置顶仍有残留 | 开关下方显示「仍有 N 个置顶未取消」+「重试取消置顶」；按钮调用 `pinRetryRef` → `reconcilePins(false)`，仍受开关/代数/无进展保护 |
| 顶部开关 | `role="switch"` + `aria-checked`；`loading`/`error` 或 `pinPending` 时禁用；`<p>` 说明用 `id="dsl-pin-switch-hint"` 与 `aria-describedby` 关联 |
| 成功移除行 | 焦点回到面板标题 `h1#dsl-panel-title`（`tabIndex: -1`，仅 `:focus-visible` 显示轮廓） |

### 6.5 locale 回退

- 字典 key 分 `zh` / `en`；`locale/zh.json`、`locale/en.json` 是插件管理页元数据，与 `DICT` 分开维护。
- `tr(key)`：先用 `ctx.locale.bind(localeNs)`；返回空串或 key 本身视为未命中，回退内置 `DICT`。
- 内置回退语言由 `ctx.locale.getLocale?.() ?? getSnapshot?.()` 的 `active` 决定（`zh*` → 中文，其余 → 英文）；读取失败则英文。避免英文用户看到中文硬编码。
- 热重载安全：基础命名空间被旧构建占用导致 `register` 抛错时，用带修订号的私有命名空间；两者都失败只 `console.warn`，界面仍用内置 `DICT`。

### 6.6 标签（0.3.0，0.4.0 扩展）

- **数据**：标签保存在每个 `LaterItem` 的可选 `tags?: string[]` 上，没有独立标签表；移出即消失，不产生孤儿标签。
- **规范化**：客户端在提交前用 `normalizeTagText` 做即时校验与规范化；Host 的 `normalizeTagList` 是权威校验（去重、上限、控制字符）。客户端错误文案走 `tagInvalid` / `tagTooMany`，Host 错误仍按现有失败路径 toast。
- **视图**：`collectTags(rows)` 大小写不敏感合并（key 为小写），显示写法取行顺序中首次出现的形式，按使用数降序、再按 `localeCompare`；`filterRows(rows, query, selectedTags)` 的搜索匹配标题 / 工作区 / 标签文本，选中标签按 AND 过滤；`selectedTags` 中已不存在的标签（例如最后一条带该标签的会话被移出）会在渲染时被过滤，避免「看不见却仍在生效」的筛选。排序不变。
- **UI 状态**：`query`、`selectedTags`、`showUntagged`、`editingSessionId`、`tagDraft`、`tagError`、`tagsExpanded`、`selectedIds`、`bulkDraft`、`bulkError`、`confirmBulkRemove`、`managingTags`、`renameDraft`、`managerError`、`deleteConfirmKey` 均为面板组件本地状态；不做乐观更新，以 Host 返回状态为准；长列表标签栏默认只显示前 20 个标签；选择与重命名提示会在目标消失时自动清理。
- **批量**：批量加标签在客户端聚合目标行的现有标签，计算要写入的完整数组后逐条调用 `setTags`；任何所选会话达到 5 个标签上限时整批不执行并提示数量；批量移出逐条 `setLater`，二次确认后执行。
- **管理**：`renameTag` / `deleteTag` 为 Host 原子全量操作；UI 在 `tagPending` 时禁用管理按钮；重命名会合并同条目上的重复目标标签。
- **兼容**：`LaterState.version` 仍为 `1`，旧数据无 `tags` 时正常读取；但 0.2.0 及更早客户端会忽略并在下次写入时丢掉 `tags`（与 `pinDisabled` 相同），升级后请刷新所有窗口。

### 6.7 置顶重试与 Host 版本探测

- `apply` 内的 `pinRetryRef` 把 `reconcilePins` 暴露给面板的 `retryPins` prop；面板在 `pinDisabled` 且 `workspaces.pinnedSessionIds.length > 0` 时显示「仍有 N 个置顶未取消」与「重试取消置顶」。按钮只是再次调用 `reconcilePins(false)`，仍受 `pinIsActive` 代数检查、无进展保护与 5 轮上限约束；卸载时 `pinRetryRef.current = null`。
- Host 能力握手在 `remoteApi.getState` 中执行（见第 5 节）；旧 Host 的 `getState` 结果缺少足够的 `api` 标记时，`refresh()` 会把 `store.error` 设为 `hostOutdated`，不会把旧 Host 当成空状态。

---

## 7. 置顶策略（「关闭置顶功能」）

### 7.1 行为

- 开关状态来自 Host 的 `pinDisabled`；`store.subscribe(syncPinPolicy)` 是唯一触发点（本窗口切换、其它窗口切换、启动恢复都汇合到同一路径）。
- **开启**：注册 `pin` 影子占位器（`id: 'pin', order: 200, priority: -1`，渲染 `null`）；订阅 `ctx.workspaces.list`；`pinGeneration += 1`；首次进入开启态时启动 `reconcilePins(false)`。
- **关闭**：`pinGeneration += 1`（使在途协程失效）、释放 blocker、取消 watcher、重置 `pinWasDisabled`；**不恢复**之前取消的置顶。
- **删除/卸载**：`pinPolicyAlive = false`、代数失效、释放 blocker/watcher。

### 7.2 影子覆盖规则（依赖 DSH 插槽实现）

- DSH 的 list 插槽：同一 `id` + 同一 `priority` 重复注册抛错；同一 `(slot, id)` 允许不同 `priority`，**数值最低者渲染**；释放该注册后恢复次低（原生）。
- 原生 `pin` 由 `dsh-client-ui-workspace` 以 `priority` 默认 0 注册；我们用 `priority: -1` 覆盖为 `null`。开关关闭或插件卸载时 dispose，原生按钮恢复。
- 这是对 DSH 插槽内部规则的依赖（`dsh-client-ui-slots/lib/client.js` 的 `register` 与 README），属于**半公开契约**，升级时必须用 `cordis_inspect` 或清单复核。

### 7.3 协调器 `reconcilePins(announceBlocked)`

- 单飞：`unpinRunning` 时新的调用只置 `unpinAgain = true`（以及 `pendingBlockedAnnounce`），不并发、不丢事件。`activePinned` 记录本轮处理的 id 集合：`workspaces.list` 监听器只对**不在 `activePinned` 中的新置顶**设置 `unpinAgain`/`pendingBlockedAnnounce`，自身 unpin 引起的快照更新（剩余 id 是本轮集合的子集）不会触发多余回扫或误报「已自动取消置顶」。
- 每轮从 `ctx.workspaces.list.getSnapshot().pinnedSessionIds` 取列表（`readPinnedSessionIds` 返回 `string[] | null`；`null` = 读不到，按「未知」提示 `pinUnavailable` 并停止，不当空列表）。
- 每轮对当前 pinned 列表逐个 `await remote.unpinSession({ sessionId })`；成功（`result.ok === true`）计数 `removed`；否则记录 `lastError` 并把该 id 加入本轮 `failedInPass`，循环结束后一次性提示 `取消置顶失败: <message>`。同一轮内失败过的 id 不会在后续迭代立即重试；当剩余 pinned 全部已在 `failedInPass` 中时停止，等待显式重试或新的置顶事件。
- 每次 `await` 前后检查 `pinIsActive(generation)`（`pinPolicyAlive && !disposed && generation === pinGeneration && store.pinDisabled === true`）：一旦开关关闭或卸载，本次协程不再发起后续 RPC。
- 无进展保护：本轮 pinned 的排序 key 与上一轮相同（失败或快照滞后）→ 停止，不热循环；失败后需等新事件或用户重新开关才会再试（见已知限制）。
- 最多 5 轮；若期间有新置顶（`unpinAgain`），在 `finally` 里用 `setTimeout(0)` 再启动一轮（带 `rerunBlocked` 标记），仍受代数与开关检查。
- `announceBlocked`：自动撤销了新置顶且至少成功一次时提示「置顶已关闭，已自动取消置顶」；切换开关本身成功由 UI 提示「已关闭置顶功能 / 已恢复置顶功能」。
- `getWorkspaceRemote()`：`ctx.get('remote.workspace') ?? ctx.remote.workspace`（`remote.workspace` 不在 `inject` 中，是 best-effort 可选依赖）；缺失或 `unpinSession` 不是函数时提示 `pinUnavailable` 并停止。
- `installPinBlocker` / watcher 订阅失败：`warnPinPolicy()` 只提示一次「置顶策略未能完全生效，请检查 DSH 版本兼容性」；不崩溃，其它功能继续。

### 7.4 已知限制与残余风险

1. **已发出的单次 `unpinSession` RPC 无法取消**：关闭开关只能阻止后续调用；在途请求可能仍完成并取消一条置顶。这是尽力而为的撤销，不接受新调用才由代数保证。
2. **快照短暂滞后**：`pinnedSessionIds` 由 `remote.workspace.unpinSession` 成功后更新；若 Host 推送慢或失败，协调器以「无进展即停」结束，不会无限重试。
3. **失败不自动重试**：`unpinSession` 失败后保留置顶与开关状态，提示错误；用户可关闭再开启开关重试，或手动取消置顶。
4. **原生菜单项仍在**：`contextMenus.register` 按 `target + id` 去重且不能释放其它插件的 `session.pin`，因此会话菜单的「置顶会话」仍显示；点击后由监听器立即撤销并提示。无 CSS/DOM hack。
5. **`remote.workspace` / `ctx.workspaces.list` / 插槽 priority 规则非稳定公开契约**：升级时需按清单核对；失效时降级为提示，不影响标记/面板。
6. **多窗口混用旧客户端**：旧版本客户端（0.1.x）不认识 `pinDisabled`，其写入会丢弃该字段；同一 Host 同时运行不同版本窗口时，置顶开关可能被旧窗口写回关闭。升级后刷新/重启所有窗口。
7. **大数据量**：上限 10000 条；面板渲染全量列表、搜索为线性过滤。0.4.0 在 Node 中测得 10000 条时视图层 `buildRows` ~1.8ms、`collectTags` ~1.6ms、单次 `filterRows` ~0.2–1.8ms（仅视图模型，不含 React 渲染）；真实浏览器渲染 10000 行仍未实测，若需要可再做虚拟列表或行级 memo。极端窄屏/深色主题仍未实机压测。

---

## 8. 健壮性与失败模式总表

| 场景 | 检测/机制 | 用户可见结果 | 测试 |
|---|---|---|---|
| 首次打开无数据 | `normalizeState(undefined)` → 空状态 | 空态 | `store.test.ts` |
| 数据损坏/未知版本/重复/负数/超限 | `normalizeState` 抛错；Host `Service.init` 失败；`close` unit | Host 不激活；面板错误、无空态、无重试 | `store.test.ts`、`host-service.test.ts`、`client-apply.test.ts` |
| 写入失败 | `setGlobal` 抛错；store 不更新内存；RPC `ok:false` | 保留旧状态 + 失败 toast/横幅 | `client-store.test.ts` |
| 并发写 | `writeChain` 串行；`pending` 计数 | 最后一次结果为准，不丢更新 | `store.test.ts`、`client-store.test.ts` |
| Host Remote 未挂载（首次） | `namespaceFiber.await()` 后 `remoteAttached === false` → `store.fail` | 错误态 + 重试仅在有 api 时出现；菜单项置灰不可点 | `client-apply.test.ts` |
| 服务稍后出现 | `apply` 回调再运行 → attach + refresh 成功 → `accept(..., true)` | 错误自动清除，恢复可用 | `client-apply.test.ts`（见升级清单手工项） |
| 运行中读失败 | 保留 ready 列表，设 `lastError` | 横幅可关闭；下次成功刷新清除 | `client-store.test.ts` |
| 忽略 pending 时点击菜单 | `pending.has(sessionId)` | 提示「正在更新…」，不重复提交 | 代码路径（见升级清单） |
| locale 重复注册/热重载 | 私有命名空间回退；`DICT` 兜底；`active` 决定语言 | 不阻断激活；中英文正确 | `client-apply.test.ts` |
| 置顶占位器注册失败 | `installPinBlocker` catch → `warnPinPolicy` 一次 | 提示兼容性；开关仍持久化；其余功能正常 | `client-apply.test.ts` |
| 置顶 `unpinSession` 失败 | 记录错误、保留置顶、无进展停止 | 失败 toast；不热循环；重新开关可重试 | `client-apply.test.ts` |
| 撤销途中有新置顶 | `unpinAgain` + 二轮；`pendingBlockedAnnounce` | 最终清空并提示已自动取消 | `client-apply.test.ts` |
| 撤销中途关闭开关 | `pinGeneration` 失效；每次 await 后检查 | 不再发后续 unpin；blocker 恢复；可再次开启 | `client-apply.test.ts` |
| `pinnedSessionIds` 不可读 | `readPinnedSessionIds() === null` | 提示「置顶服务暂时不可用」，不误判为空 | `client-apply.test.ts` |
| 置顶失败后仍有残留 | `.dsl-pin-retry` + `retryPins` | 显示未取消数量与「重试取消置顶」；成功且快照更新后消失 | `client-apply.test.ts` |
| Host 的 `getState` 缺少/低于 `HOST_API_VERSION` 的 `api` 标记 | `remoteApi.getState` 握手失败 → `refresh()` 进入 error | 面板「稍后的标记暂时不可用 — Host 服务版本过旧…」；菜单禁用；Host 重载后「重试」/focus 刷新自愈 | `client-apply.test.ts` |
| 批量添加标签 | 客户端聚合 + 逐条 `setTags`；上限预检 | 整批不执行并提示超限会话数量；逐条失败保留旧标签并报错 | `client-apply.test.ts` |
| 批量移出 | 逐条 `setLater` + 二次确认 | 首次点击只进入确认态；确认后全部成功才清空选择并提示「已移出 N 项」 | `client-apply.test.ts` |
| 标签重命名 / 删除 | Host 原子 `renameTag`/`deleteTag` + `tagPending` | 全局更新；重名合并；失败保留原状并提示；删除需二次确认 | `store.test.ts`、`host-service.test.ts`、`client-apply.test.ts` |
| 「未加标签」筛选 | `filterRows(..., untaggedOnly)`；与标签选择互斥 | 只显示无标签会话；与搜索 AND | `view.test.ts`、`client-apply.test.ts` |
| 标签非法/超限 | 客户端即时校验 + Host `normalizeTagList` | 指出字符限制或最多 5 个；不写盘、不改已有标签 | `store.test.ts`、`client-apply.test.ts` |
| 未标记会话调用 `setTags` | store 拒绝并抛错 | 失败提示，不产生条目 | `store.test.ts`、`host-service.test.ts` |
| 标签编辑失败 | `setTags` 保留旧状态、设 `lastError`、notify | 旧标签保留，toast/横幅报错 | `client-store.test.ts` |
| 标签编辑在途 | 同一会话 `pending` 阻止重复提交；控件禁用 | 不并发、不丢最后一次结果 | `client-store.test.ts` |
| 编辑期间行被移除 | 面板 effect 检测条目消失后收起编辑区 | 不留下悬空编辑区 | 代码路径 |
| 中文输入法组合回车 | `compositionstart/end` + `isComposing` 守卫 | 选词回车不提交标签 | `client-apply.test.ts` |
| 标签筛选无匹配 | `filterRows` 返回空 + 清除筛选 | 「没有匹配的会话」+「清除筛选」 | `view.test.ts`、`client-apply.test.ts` |
| 旧数据无 `tags` | `normalizeItem` 省略字段；`buildRows` 默认 `[]` | 正常显示、可继续加标签 | `store.test.ts`、`view.test.ts` |
| 会话列表 `pending/loading/error` | `sessionsLoaded = phase === 'ready'` | 不把未知当失效 | `view.test.ts` |
| 归档/失效行 | `archivedSessionIds` / `ready && !byId` | 标注、排后、可聚焦、点击解释 | `view.test.ts`、`client-apply.test.ts` |

---

## 9. DSH 依赖契约

### 9.1 运行时与框架

| 依赖 | 用途 | 代码位置 | 当前证据（0.4.0-rc.2） | 风险 | 升级动作 |
|---|---|---|---|---|---|
| `@deepseek-ai/cordis@4.3.0` | `Service` 基类、`static inject`、`Service.init`、`ctx.effect`、`ctx.plugin`、`ctx.get` | `src/index.ts`、`src/client.ts` | 真实 Cordis 上下文测试通过（`host-service.test.ts`） | 大版本/注入语义变化 | 核对 Cordis 变更日志；重跑 Host 测试与实机激活 |
| `@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2` | `TypertRemoteService`、`Remote` 标记、`createTypertRemoteInfo`（`./remote-info`） | `src/index.ts`、`src/typert.ts`、`src/client.ts`（descriptor 形状） | Host 测试校验 `TYPERT` 六方法；实机 Remote 调用成功 | Typert 描述符字段/挂载协议变化 | 用新 DSH 生成物对照 descriptor 字段；重跑 `artifacts.test.ts`、`host-service.test.ts`、实机 |
| `zod@4.6.6` | Host Remote codec schema（`z.object(...).strict()`） | `src/typert.ts` | 测试导入实际 `dist/typert.js` | 与 DSH 内置 zod 实例不一致可能校验互操作 | 保持与 DSH 运行时同线版本；不要随意升级 |
| 浏览器/React（DSH 客户端提供） | `h = React.createElement`；`inject` 只 require `react` | `src/client.ts`、构建脚本 | `artifacts.test.ts` 断言 bundle 只 external `react`；jsdom 用 React 18 渲染 | React 版本/JSX 运行时变化 | 确认 `dist/client.js` 仍只 require `react`；实机面板渲染 |

### 9.2 存储

| 依赖 | 用途 | 代码位置 | 证据 | 风险 | 升级动作 |
|---|---|---|---|---|---|
| `storage` 服务 + `static inject` | 获取后端 | `src/index.ts` | `host-service.test.ts` 用真实路径 | 注入 key 改名/顺序变化 | 清单第 2 节核对 service 激活 |
| `storage.backend.json` → `ctx.storage.backend.get('json')` | 取 JSON KV 后端 | `src/index.ts`、`src/store.ts` | 同上 | 注入名/后端 key 变化 | 同步 `static inject` |
| `kv.open({ name, version, tables, hasGlobal })` | 打开单元 `session_later` v1 | `src/store.ts` `DESCRIPTOR` | 同上；实机生成 `<DSH_HOME>/storages/session_later.json` | 描述符字段/版本语义变化；`compatibleVersions` 迁移机制 | 读 DSH 存储文档；版本不匹配时加迁移或 bump 单元版本 |
| `unit.loadAll()` → `{ tables, global }` | 首次加载 | `src/store.ts` `open` | 同上 | 返回形状变化 | 更新 `KvUnit` 接口与测试 fake |
| `unit.setGlobal(value)` | 每次写盘 | `src/store.ts` `commit` | 同上 | 失败语义/异步确认变化 | 保持「先写盘成功再改内存」 |
| `unit.close()` | 失败路径与卸载 | `src/store.ts` `open`/`close` | 同上 | 资源泄漏 | 升级清单查关闭后无泄漏 |
| 文件位置 `<DSH_HOME>/storages/<unit>.json` | 用户可见、损坏恢复说明 | README、清单 | 实机确认 | `DSH_HOME` 或文件名规则变化 | 更新文档与回退说明 |

### 9.3 Client 服务与插槽

| 依赖 | 用途 | 代码位置 | 证据 | 风险 | 升级动作 |
|---|---|---|---|---|---|
| `ctx.slots.inject(slot, fn)` / `ctx.slots.register(options, component)` | 注册所有 UI 面 | `src/client.ts` `addSlot` | jsdom fake + 实机 `cordis_inspect` | 插槽名/参数/清理语义变化 | 用 `Slots.listSubTree` 核对 occupants；清单第 5 节 |
| list 插槽 `id/order/priority` 规则 | 行内排序与 `pin` 影子覆盖 | `src/client.ts` | `dsh-client-ui-slots` 源码：同 id 同 priority 抛错、数值最低渲染；实机确认开关前后 occupant | priority 语义或原生 pin 的 priority/order 变化 | 核对原生 `pin` 的 `order`/`priority`；必要时调整 −1；实机回归 |
| 插槽 owner props：`sidebar.workspaces.session.row.action` 的 `sessionId`/`displayTitle`；`sidebar.session.row.trailing` 的 `sessionId`；`sidebar.panellist` 的 `size`/`active`；`sidebar.panellist.trailing` 的 `wide`/`active` | 渲染各行/入口 | `src/client.ts` | jsdom 以 DSH 形状 props 渲染；实机 | props 改名/缺省 | 更新组件签名与测试 |
| 标准 hooks：`useSessions`、`useWorkspaces`、`useSessionStatus` | 标题/状态/归档/置顶来源 | `src/view.ts`、`src/client.ts` 置顶策略 | 测试固定快照；源码核对字段 | 快照字段变化 | 更新 `view.ts` 与 `view.test.ts`；清单第 5 节 |
| `useSessions` 快照 `{ phase, byId }` | 失效判断 | `src/view.ts` | 0.4 客户端 `pending → ready`；`error` 未定义但现在按 `ready` 才判定 | 引入其它 phase | 保持「非 ready 即未知」 |
| `byId[id]`：`displayTitle`（必有）、`title?`、`cwd?`、`updatedAt`、`createdAt?`、`origin?` | 标题/工作区/活动时间 | `src/view.ts` | 源码 `displayTitleOf`；view 测试 | 字段更名/为空 | 更新回退链 |
| `useWorkspaces`：`items[{ workspaceId, title, path, sessionIds }]`、`archivedSessionIds`、`pinnedSessionIds`、`phase` | 工作区名、归档、置顶 | `src/view.ts`、`src/client.ts` | 测试 + 实机 | 字段变化 | 同步 `WorkspaceItem`/`WorkspacesSnapshot` |
| `useSessionStatus`（`Map<sessionId, status>`）：`running`、`pendingInteraction?`（对象或 undefined）、`completionUnread?` | 状态 chip | `src/view.ts` | 0.4 源码与测试 | 形状变化 | 更新 `statusOf`/`waiting` |
| `ctx.locale.register(ns, {zh,en}) → disposer`；重复 `ns+locale` 抛错；`bind(ns)` 未命中返回 key/空串 | 文案 | `src/client.ts` | 实机热重载 + jsdom 模拟重复抛错 | 注册/绑定语义变化 | 保留私有命名空间回退与 `DICT` 兜底 |
| `ctx.locale.getLocale?.()` / `getSnapshot?.()` → `{ active, locales, revision }` | 回退语言选择 | `src/client.ts` `fallbackLang` | 0.4 源码 `getLocale(){return this.snapshot}`；测试 fake | 字段改名 | 更新 `fallbackLang`；无快照时英文 |
| `ctx.contextMenus.register({ id, target: 'session', order, resolve })` | 会话菜单项 | `src/client.ts` | jsdom fake + 实机 | 签名/返回形状变化 | 按 0.4 形状更新并测试 |
| `resolve(sessionId, signal)` → `{ id, label, failureLabel?, icon: { key }, disabled?, run }[]` | 菜单项渲染/执行 | `src/client.ts` | 同上前提 | 字段变化 | 同步返回对象 |
| `ctx.contextMenus.notify(text, ok)` | 所有 toast | `src/client.ts` | jsdom 记录调用；实机提示 | 签名/可用性 | 更新 `notify` 封装 |
| `contextMenu.icon` 插槽 + key `session-later.bookmark` | 菜单图标 | `src/client.ts` | jsdom + 实机 | keyed 插槽语义变化 | 保留自绘 SVG |
| 原生 `session.pin` 菜单项（`dsh-client-ui-workspace`，target `session`） | 无法移除，只能监听撤销 | `src/client.ts` 注释与策略 | 实机确认菜单项仍显示；`contextMenus.register` 无法释放他人项 | 若未来提供官方卸载 API | 改用官方 API 隐藏并在 README 移除限制说明 |
| `ctx.uiWorkspace.openSession(sessionId)` | 打开面板行 | `src/client.ts` | 实机点击打开会话；jsdom 断言调用 | 方法改名/改为返回 Promise | 更新调用与测试 |
| `ctx.workspaces.list.getSnapshot()` 的 `pinnedSessionIds`、`subscribe(listener)` | 置顶监听与撤销 | `src/client.ts` 置顶策略 | jsdom fake + 实机 | 字段/订阅语义变化 | 更新 `readPinnedSessionIds` 与清单 |
| `ctx.get('remote.workspace') ?? ctx.remote.workspace` → `unpinSession({ sessionId })` → `{ ok, value: { pinnedSessionIds } }` | 取消置顶 | `src/client.ts` | jsdom fake + 实机确认 pinned 清空 | 非 inject 的可选依赖；协议变化 | 缺失时降级提示；按 Remote 契约更新 |
| `ctx.effect` 清理 | 卸载/HMR | `src/index.ts`、`src/client.ts` | 测试 dispose 后插槽恢复原生 pin；实机 HMR | 清理语义变化 | 每次注册都返回 disposer |
| 主题 `--dsw-alias-*` token（bg-base/layer-1/layer-2、border-l1/l2、brand-primary、label-primary/secondary、state-error/success/warn-primary） | 浅/深色样式 | `src/client.ts` `PANEL_CSS` | 无自动化视觉测试；浅色桌面实机 | token 改名 → 外观降级 | 按新 token 替换；补深色/窄屏回归 |
| 模块加载：`window.__ModuleLoader__.load({ id, factory })`、factory 只 require `react` | 打包与加载 | `scripts/build-package.mjs`、`dist/client.js` | `artifacts.test.ts` 与 jsdom 加载真实 bundle | 加载器协议变化 | 更新构建脚本与 `artifacts.test.ts` |
| `package.json`：`exports`（`.`、`./client`、`./typert`、`./locale/*.json`、`./icon`、`./package.json`）、`dsh.bundle.patch`、`dsh.client{platform, immediately, inject}`、`files`、`engines` | DSH 识别、加载顺序、发布内容 | `package.json`、`cordis.patch.yml` | 实机安装/激活；`npm pack --dry-run` | manifest 字段变化 | 对照 DSH 插件文档更新并重装验证 |
| `dsh.client.inject` 列表（remotes、session-controller、workspace-controller、locale、ui-context-menu、ui-session、ui-session-status、ui-workspace） | 客户端模块加载顺序 | `package.json` | 实机加载 | 包名变化/新依赖 | 同步列表并重装 |

### 9.4 版本锁定与运行时匹配

- 运行时依赖精确锁定（无 `^`/`~`）：`@deepseek-ai/cordis@4.3.0`、`@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6`；`pnpm-lock.yaml` 是唯一锁文件。
- `react` 不列为依赖，由 DSH 客户端提供，构建时 external。
- Host 产物由 `tsc` 输出到 `dist/`（未打包），Client 由 esbuild 打包进 `dist/client.js`；`dist/` 不入库、不手改。
- 新增 DSH API 依赖前先确认它属于公开/稳定接口，并在本文件登记。

---

## 10. 版本与兼容策略

### 10.1 三条独立版本轴

1. **KV 单元描述符版本**（`DESCRIPTOR.version = 1`）：告诉 DSH JSON 后端这个单元的数据布局。改动它需要 DSH 支持的迁移/兼容机制（`store.ts` 注释要求：bump 时必须通过 `compatibleVersions` 或显式迁移让旧数据可读），默认不动。
2. **载荷版本**（`LaterState.version = 1`）：本插件自己校验。`normalizeState` 遇到非 1 直接拒绝并保留原数据。`getState` 结果额外附带运行时 `api`（`HOST_API_VERSION`）握手字段，不属于持久化载荷，读取方必须容忍并被 `normalizeState` 忽略。
3. **插件/接口版本**（`package.json` 的 `version`，当前 `0.4.1`；`engines.dsh`）。Remote 端点、插槽 id、存储单元名都是兼容契约（见 AGENTS.md），改名视为破坏性变更，需迁移方案或新单元/新命名空间。

### 10.2 演进规则

- **允许在 version 1 内新增可选字段**（0.2.0 的 `pinDisabled`、0.3.0 的 `tags` 即如此；0.4.0 只新增 Remote 与 UI，不改状态模型）：旧数据缺字段仍可读；新字段仅在有值时写入；所有读取方都必须容忍缺失。前提是运行中的窗口都已升级——旧版本写入会丢掉它不认识的新字段（见 10.3）。
- **破坏性变更**（删除/重命名字段、改变语义、新增必填字段）：bump `LaterState.version`，在 `store.open` 中读旧版本并显式迁移后写回新版本，或保持旧字段兼容；同步更新 `shared.ts`、`typert.ts` zod、Client `stateSchema`、`store.ts`、测试与本文件。
- **新增 Remote 方法**：同时更新 `src/index.ts`（方法与 `Remote` 标记）、`src/typert.ts`、`src/client.ts`（`HOST_API_VERSION`、`LaterApi`、`contribution.descriptors`、`remoteApi`）、[later-client-store.ts](src/later-client-store.ts)、测试（Host `TYPERT`、client-apply 期望 id 列表、outdated-host 用例）、`UPGRADE-CHECKLIST.md`；发布后需重载 Host（旧 Host 不认识新方法会 404）。0.4.0 新增 `renameTag`/`deleteTag` 时已把 `HOST_API_VERSION` 提到 2。
- **依赖升级**：先确认目标 DSH 运行时内置版本，再同步精确版本、重跑全量测试、实机回归；不要单独升级 `zod`/`cordis` 而不动 `engines.dsh`。
- **DSH 升级**：先更新 `engines.dsh` 仅当验证通过；否则保持旧范围并在清单记录不兼容点。

### 10.3 混用版本与并发注意

- **旧客户端 + 新 Host**：旧客户端能读带 `pinDisabled`/`tags` 的状态（忽略未知字段），但旧客户端一次 `setLater` 写回的是它自己的结构，**会丢掉 `pinDisabled` 与 `tags`**。因此升级后应刷新/重启所有窗口；不要长期让不同版本的窗口共用同一 Host。
- **写冲突**：多窗口并发写由 Host 串行队列裁决，后写者覆盖；每个窗口的 `accept` 以 Host 返回为准；`BroadcastChannel` + focus 刷新让其它窗口收敛。`pinDisabled` 是最后写入者胜出。
- **Host 与 Client 版本错配**：Client 描述符与 Host 方法必须一一对应；新增端点后必须重载 Host（只热重载 Client 会出现 404，实机已遇）。

---

## 11. 测试矩阵

| 文件 | 覆盖 | 关键不变量/失败模式 |
|---|---|---|
| `test/store.test.ts`（22 项） | `normalizeState`/`normalizeTagText`/`normalizeTagList`/`sameState`、`SessionLaterStore`（内存后端 fake） | 损坏拒绝、标签规范化/去重/上限/损坏数据拒绝、`tags` 在其它写入中保留、移出删除标签、`setTags` 原子性/幂等、`renameTag`/`deleteTag` 全局原子与合并去重、快照深拷贝、上限、并发串行、写入失败不更新内存、`pinDisabled` 持久化、关闭后拒绝写、重新打开恢复 |
| `test/host-service.test.ts`（5 项） | 真实 Cordis 上下文中的 `SessionLaterService` 与真实 JSON 后端 | `static inject`、`Service.init` 打开、六个方法（含 `setTags`、`renameTag`、`deleteTag` 持久化与未知会话拒绝）、`TYPERT` 导出与描述符、损坏时拒绝激活且保留原数据 |
| `test/view.test.ts`（16 项） | `buildRows` / `collectTags` / `filterRows` / `formatRelative` / `basename` | 排序规则、搜索（含标签文本）、标签 AND 筛选、未加标签筛选（与搜索叠加）、标签计数排序与大小写合并、旧条目默认空标签、归档/失效、`phase: pending/loading/error/undefined` 不算 missing、状态字段降级、标题回退 |
| `test/client-store.test.ts`（13 项） | `LaterClientStore` | 队列串行、pending 计数、`setTags` 串行/失败保留旧标签、`renameTag`/`deleteTag` 全局队列与失败保留、失败回滚与 notifier、api null 不通知、成功刷新清除 `lastError`、`setPinDisabled` 持久化/失败保留、no-op 不 notify |
| `test/client-apply.test.ts`（20 项） | jsdom + 真实构建 bundle + React DOM | 所有插槽/菜单注册与清理、空态/错误态（无空态文案）、列表/归档/失效、菜单标记/移出、**Remote 永不挂载 / Host 的 api 标记过旧 → 明确错误且菜单禁用（旧 Host 恢复后重试自愈）**、**英文 locale 回退**、**置顶开关**：影子覆盖 priority −1、已有置顶取消、新置顶撤销通知、失败只报告一次不热循环、途中有新置顶不丢事件、中途关闭不再发后续 unpin 且可再次开启、占位器注册失败提示、`pinnedSessionIds` 不可读提示、**置顶重试**（残留时显示提示与按钮、重试成功消失）、**标签**：React DOM 添加/规范化/去重/逗号粘贴/上限提示/移除/焦点回收/切换编辑/不打开会话、已有标签联想、标签筛选 AND + 未加标签互斥 + 搜索标签 + 清除筛选、中文输入法组合期间不提交、多选批量加标签与二次确认移出、管理标签全局重命名/删除 |
| `test/artifacts.test.ts`（5 项） | 构建与打包契约 | Host bundle 只 external `react`（拆分模块后可多次 require，但只能是 `react`）、六个 descriptor id、版本/文件白名单（含 GUIDE/ARCHITECTURE/UPGRADE-CHECKLIST）、TYPERT 描述符数量 |

测试通过标准：6 个测试文件 / 81 项（`pnpm test`）。根目录 `pnpm test` 先构建再运行；包内 `pnpm test` 也会先构建 `dist/`（0.4.0 起），避免测到旧 bundle。`pnpm typecheck` 覆盖 `tsconfig.json` 与 `tsconfig.test.json`。GitHub Actions（`.github/workflows/ci.yml`）在推送/PR 时执行安装、类型检查、构建、测试与 `npm pack --dry-run`。

---

## 12. DSH 升级 playbook

1. **读升级说明**：DSH 发布说明、插件 API/存储/插槽变更；记录旧/新 DSH 版本、插件版本与 profile 安装方式。
2. **静态对照**：按第 9 节逐项检查源码与类型；重点看 `static inject`、`TYPERT`/descriptor、KV `open/loadAll/setGlobal/close`、插槽名与原生 `pin` 的 `order`/`priority`、`useSessions`/`useWorkspaces`/`useSessionStatus` 字段、locale API、`contextMenus` 形状、`remote.workspace.unpinSession`。
3. **自动检查**：

   ```bash
   pnpm install --frozen-lockfile
   pnpm typecheck
   pnpm build
   pnpm test
   npm pack --dry-run   # 在 packages/dsh-session-later/
   ```

4. **实机加载检查**：插件页 `enabled + active`；`cordis_inspect` 检查 Slots occupants（默认只有原生 `pin`，开启后 ours `pin` priority −1 生效）与 context menu；刷新/重启。CI（`.github/workflows/ci.yml`）会执行同样的自动检查，但不替代实机回归。
5. **功能回归**：按 [UPGRADE-CHECKLIST.md](./UPGRADE-CHECKLIST.md) 第 3、4 节逐项（标记/移出/面板/打开/归档/失效/多窗口/开关/损坏保护/写入失败）。
6. **更新兼容声明**：通过后更新 `engines.dsh`、依赖精确版本、本文与清单的基线版本；若 DSH 提供更好的官方 API（如移除原生菜单项），简化置顶策略并同步文档。
7. **记录**：在 CHANGELOG 写明升级适配；提交本地 Git（不自动推送）。

---

## 13. 常见问题定位顺序

1. 面板显示「稍后的标记暂时不可用」→ 查 Host `sessionLater` 是否激活（`static inject`、存储打开失败原因、`./typert` 导出、Remote 挂载）。
2. 面板一直 loading → 查 `remote.sessionLater` 是否挂载、Client 是否加载了最新 bundle（新增 Remote 后 Host 是否重载）。
3. 行内书签/菜单不可点 → 看面板 `phase`；`loading`/`error` 时按设计禁用；`pending` 期间提示「正在更新…」。
4. 开关开启但置顶按钮仍在 → 看 `sidebar.workspaces.session.row.action` 有效 occupants 是否包含 ours `pin`（priority −1）；是否 DSH 改了原生 `pin` 的 priority/order 或插槽规则；`installPinBlocker` 是否失败并提示兼容性。
5. 置顶没被取消 → 看 `ctx.workspaces.list` 的 `pinnedSessionIds`、`remote.workspace.unpinSession` 返回与 `pinDisabled` 持久化；错误提示是「取消置顶失败: …」还是「置顶服务暂时不可用」。
6. 关闭后置顶按钮没恢复 → 是否 dispose 了 blocker（开关关闭 / 插件卸载 / HMR）；必要时刷新或重载插件。
7. 标记重启后消失 → 查 `~/.dsh/storages/session_later.json` 的 `items`、是否多 `DSH_HOME`/profile、目录是否可写。
8. 所有会话显示「未命名会话」或状态缺失 → `displayTitle`/`statusOf` 字段契约变化，按 `view.ts` 回退链与第 9.3 节更新并补测试。
9. 英文界面出现中文 → locale 注册是否失败/热重载残留；`fallbackLang` 的 `active` 是否可读；内置 `DICT` 是否补 key。
10. 标签输入无反应或报错 → 看面板内错误文案（字符限制 / 最多 5 个 / 未标记会话）；`setTags` Remote 是否随 Host 一起重载（新增方法只热重载 Client 会 404）；Host 日志是否有「未标记为稍后」；确认运行的是含 `setTags` 的最新 bundle。
11. 标签筛选选中后会话消失或筛选不生效 → 多个标签为 AND；搜索词与标签也是 AND；确认 `collectTags` 的 key（小写）与 `selectedTags` 一致；已不存在标签会在渲染时被过滤。

---

## 14. 变更检查清单（提交前）

- [ ] 改动是否触碰第 3.2 节任一不变量？触碰时是否更新 README「隐私与数据」、locale 描述、`CHANGELOG.md` 与本文件？
- [ ] 新增/修改存储字段：同步 `shared.ts`、`store.ts`、`typert.ts` zod、Client `stateSchema`/`normalizeState`、测试与迁移策略。
- [ ] 新增/修改 Remote：Host/Client descriptor、测试期望、清单回归项；提醒需要重载 Host。
- [ ] 新增/修改 UI 面或置顶策略：jsdom 测试覆盖正常/失败/竞态/清理；检查 `aria-*` 与键盘可达性。
- [ ] 依赖或 DSH 版本变化：更新 `package.json`、`engines`、第 9 节与清单基线，并实机回归。
- [ ] 跑完第 12 节自动检查；`npm pack --dry-run` 只包含白名单文件（见 AGENTS.md）。
- [ ] 更新维护文档中的测试计数（当前 6 个测试文件 / 81 项）。
