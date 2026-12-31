# 架构与 DSH 兼容性指南 · dsh-session-later

本文记录插件的设计不变量、失败模式、DSH 依赖契约与升级策略。逐项回归见 [UPGRADE-CHECKLIST.md](./UPGRADE-CHECKLIST.md)。

- 基线：DSH `0.4.0-rc.2`（Desktop/macOS 实测），插件 `0.8.4`
- 声明范围：`engines.dsh: ^0.4.0-rc.2`、`engines.node: ^22.19.0 || >=24.0.0`

## 1. 目标与边界

- **手动清单**：标记一直保留，只有手动移出才离开活跃列表；移出是软删除，保留 30 天供恢复，随后自动清理；没有定时唤醒或提醒。
- **本机、最小数据**：活跃条目存 `sessionId`、`markedAt`、用户标签 `tags` 与可选简介 `summary`；移出条目额外存 `removedAt`。不保存完整对话、标题、路径或备注。
- **默认不联网、不调用模型**：唯一例外是用户点击「生成简介」时，读取该会话真实用户 / 助手对话（过滤压缩检查点、运行时上下文、技能目录、时间提醒、工作区规则等系统注入内容；每条最多 4000 字），选首个用户回合 + 最近 4 个用户回合及各自最后助手回复，经 DSH 当前默认模型生成 2–3 句、150–200 字纯文本摘要（输出上限 500 tokens；结果清理 Markdown 并按句号截断到 500 字安全上限；存储 / 手动编辑上限 2000 字）；不点击不读取、不调用，无遥测。
- **不破坏 DSH 状态**：不写会话日志，不调用归档 / 未读 / 置顶 / 取消置顶接口；生成简介只读会话表面。唯一相关 UI 行为是覆盖侧栏会话行的原生 `pin` 图标插槽使其不显示，不改置顶状态。
- **只用公开集成面**：DSH 插槽、标准 hooks、Remote、主题 token；不 require 其它 DSH 客户端包，不写宿主 DOM。

## 2. 架构与源码

```text
Host（Node / Cordis）
  SessionLaterService（TypertRemoteService，key "sessionLater"）
    ├─ getState / setLater / setTags / renameTag / deleteTag
    ├─ setSummary / summarize / importState / deleteRemoved / clearRemoved
    └─ SessionLaterStore ── 串行写队列 ──▶ JSON KV unit "session_later" v1
                                              └─ <DSH_HOME>/storages/session_later.json
    └─ summarize.ts ── sessionQuery.readSurface / sessions.deriveMessages ──▶ llm（默认模型）

Client（浏览器 / React）
  apply(ctx)
    ├─ locale：注册 sessionLater 字典（失败时用私有命名空间 / 内置 DICT）
    ├─ remote.$mount + remote.sessionLater → LaterClientStore（串行队列 + 状态镜像）
    ├─ 插槽：行内书签、行尾徽标、侧栏入口与角标、主面板
    ├─ contextMenus：菜单图标 + 「标记为稍后 / 移出稍后」
    ├─ BroadcastChannel + window focus → refresh
    └─ 隐藏行内置顶图标：固定注册影子占位 pin 单元格（渲染 null，不监听置顶状态）
```

| 文件 | 职责 |
|---|---|
| `src/shared.ts` | 常量（`HOST_API_VERSION`、标签上限、简介 / 摘要消息 / 保留期 / 导入大小上限）、`LaterState`/`LaterItem`、`normalizeState`、标签 / 简介规范化、`sameState`、`planImport` |
| `src/store.ts` | JSON KV 打开 / 部分恢复 / 备份 / 串行写入 / 关闭；`setLater`（软删除与恢复）、`setTags`、`setSummary`、`renameTag`、`deleteTag`、`importState`（合并 / 替换）、`deleteRemoved`、`clearRemoved`、`pruneExpired` |
| `src/index.ts` | `SessionLaterService`（`Service.init` 打开存储、十个 Remote 方法、每小时 `pruneExpired`、卸载时清理定时器并 `close`）与 `./typert` 标记 |
| `src/typert.ts` | Host Remote 描述符与 zod codec（`TYPERT`） |
| `src/summarize.ts` | Host 侧摘要：按 `source.kind` 过滤真实用户 / 助手对话；选首个 + 最近 4 个用户回合（每回合取用户消息和最后助手回复，每条上限 4000 码点）；构造纯文本摘要提示（关闭思考、500 tokens）；结果清理 Markdown 并按句子边界截断 |
| `src/later-client-store.ts` | `LaterClientSnapshot`、`LaterApi`、串行队列、`refresh` / `setLater` / `setTags` / `renameTag` / `deleteTag` / `setSummary` / `summarize` / `importState` |
| `src/view.ts` | 纯函数：`buildRows`（含简介与 `removedAt`）、`collectTags`、`filterRows`（搜索 + 标签 AND + 未加标签）、`formatRelative`、`basename` |
| `src/client.ts` | Client 入口：locale、Remote 挂载与版本握手、插槽与菜单（含隐藏行内置顶图标）、`apply` / 清理 |
| `src/client-panel.ts` | 面板主组件：标签编辑 / 联想 / 筛选 / 管理、批量栏、简介编辑 |
| `src/client-widgets.ts` | 行内书签按钮、行尾徽标、侧栏入口与数量角标 |
| `src/client-data-actions.ts` | 导出 JSON 与导入文件选择 / 预览 / 合并或替换 |
| `src/client-removed.ts` | 最近移出区：搜索筛选、恢复 / 永久删除 / 清空、多选批量操作 |
| `src/client-glyphs.ts` / `client-styles.ts` / `client-dict.ts` | 自绘图标与 chip、`PANEL_CSS`、中英文字典与 `fill` |
| `test/*.test.ts` | 见第 11 节 |

## 3. 数据模型与不变量

### 3.1 形状

```ts
interface LaterState {
  version: 1
  items: { sessionId: string; markedAt: number; tags?: string[]; summary?: string }[] // 新标记在前
  removed?: { sessionId: string; markedAt: number; tags?: string[]; summary?: string; removedAt: number }[]
}
```

- KV 单元：`{ name: 'session_later', version: 1, tables: [], hasGlobal: true }`；`<DSH_HOME>/storages/session_later.json` 的 `global` 即 `LaterState`。
- 上限 `MAX_LATER_SESSIONS = 10_000`；超限拒绝新增，不删旧数据。
- 软删除：`setLater(id, false)` 把条目从 `items` 移入 `removed` 并写入 `removedAt`；保留 `REMOVED_RETENTION_MS` = 30 天；每次打开 / 写入按当前时间清理过期条目；上限只计活跃 `items`。重新标记同 id 时从 `removed` 恢复并保留原标签、简介与 `markedAt`。
- 标签：每会话最多 `MAX_TAGS_PER_SESSION = 5` 个，每个 1–24 个码点（`MAX_TAG_LENGTH`）；`normalizeTagText` 做 NFC、trim、去掉开头 `#`/`＃`、合并空白、拒绝控制字符；`normalizeTagList` 大小写不敏感去重（保留首次写法）并检查上限；`normalizeStoredTags` 对已存数据严格校验，非法、重复或超限按损坏拒绝。
- 简介：可选，`normalizeSummaryText` 做 NFC、合并空白、长度 1–`MAX_SUMMARY_LENGTH`=2000 码点、拒绝控制字符；空字符串 / 纯空白表示清除；只允许编辑活跃条目。Host 的 `src/typert.ts` 请求 / 状态 / summarize 结果 schema 直接从 `shared.ts` 读取 `MAX_SUMMARY_LENGTH`，不得写死数字（0.8.1 的 300 字写死曾导致 301–2000 字保存被网关拒绝）。

### 3.2 不变量

1. **手动清单**：读取 / 打开 / 刷新 / 聚焦都不删除标记；只有 `setLater(id, false)` 才使其离开活跃列表（进入 `removed` 保留 30 天）。
2. **幂等**：重复标记保留原 `markedAt` 与位置；移出未知 id、规范化后相同的 `setTags`、无匹配的 `renameTag`/`deleteTag` 都是 no-op 且不写盘。
3. **标签属于标记**：未标记（活跃）会话不能有标签；移出时标签随条目进入 `removed` 保留 30 天；重新标记恢复原标签 / 简介 / `markedAt`；重复标记不丢标签。
4. **全局标签操作原子**：`renameTag(from, to)`、`deleteTag(tag)` 在一个 `commit` 内更新所有活跃与 `removed` 条目；不区分大小写匹配；重命名到已有标签时合并去重；保留 `markedAt`、`removedAt`、条目顺序与简介。
5. **默认不动原生状态**：不调用 `pinSession` / `unpinSession` / `archiveSession` / `unarchiveSession` / `sessionStatus`，不改写 `workspace.json`。
6. **只隐藏行内置顶图标**：固定注册 `pin` 占位器（`id: 'pin'`, `order: 200`, `priority: -1`，渲染 `null`）覆盖原生单元格；会话菜单的「置顶会话 / 取消置顶」仍可用且不会被撤销；不监听置顶列表、不读取 / 修改置顶状态、不修改 `ctx.workspaces` / `ctx.remoteAccess`，不注入 CSS / DOM hack。
7. **已知版本损坏可部分恢复，未知版本拒绝**：`recoverState` 对 version 1 逐条校验，跳过损坏条目 / 字段并计数；`store.open` 在写回修复状态前把原始 `global` 写入同后端的新 KV 单元 `session_later_backup_<time>_<rand>`；备份失败则拒绝激活、原文件保持不动。顶层结构不可识别或 `version !== 1` 时仍拒绝激活并保留原文件；客户端在 `ready` 时显示可关闭的恢复提示而不是空列表。
8. **Host 唯一状态源**：窗口之间只互发 `'changed'` 通知；每次写入结果以 Host 返回的 `LaterState` 为准。
9. **资源可释放**：插槽、菜单、Remote 挂载、locale、监听器、定时器与 `BroadcastChannel` 随 fiber 释放；同一页面可重复 `apply`。
10. **导入有合并 / 替换两种模式**：`importState(raw, mode)` 先按 `normalizeState` 校验传入的导出状态并清理过期 `removed`；`merge`（默认）只新增本机 `items` / `removed` 中都不存在的 `sessionId`，已有条目保留；`replace` 用导入的活跃 / 移出条目整体替换（同样受 10000 上限约束）；两种模式都忽略旧版导入状态里的 `pinDisabled` 字段。
11. **简介只读会话表面**：`summarize(sessionId)` 仅对活跃标记会话可用；通过 `sessionQuery.readSurface`（失败时回退到实时 `sessions.get(id).deriveMessages()`）读取 `user/message` / `assistant/message`。只保留真实用户（`source.kind` 为 `user` / `im`）和助手（`source.kind` 为 `model`）的 text block；`compact-checkpoint`、`runtime-context`、`skill-catalog`、`time-context`、`agent-instructions` 等用户角色注入与工具结果全部忽略。选材为首个用户回合 + 最近 `SUMMARY_RECENT_TURNS`=4 个用户回合，每回合取用户消息和该回合最后一条助手回复，每条截断 4000 码点；送入模型前去掉 Markdown 标记。不写会话日志。模型调用 60 秒超时、`maxTokens: 500`，并显式传 `reasoningEffort: 'off'` 关闭思考（不沿用默认模型的 High，避免思考占满输出额度导致没有可见正文）；提示要求 2–3 句、150–200 字纯文本并禁止 Markdown；生成结果经 `sanitizeSummaryDraft` 清理格式并按句号截断到 `SUMMARY_GENERATED_MAX_CHARS`=500 码点后由 Client 调用 `setSummary` 写入；也可由用户手动编辑或清除简介（手动 / 存储上限仍为 2000 码点）。长简介（>120 码点）在面板折叠 3 行，`SummaryText` 提供展开 / 收起，不改存储内容。
12. **兼容区间协商，不要求版本相等**：所有写操作与 `summarize` 的最后一个参数为 `clientVersion`。Client 在 `getState` 读到 Host 的 `api` 后取 `min(HOST_API_VERSION, api)` 作为协商版本；Host 接受 `MIN_COMPATIBLE_CLIENT_API`（4）到 `HOST_API_VERSION`（5）的整数，区间外或缺失时抛 `STALE_CLIENT_MESSAGE`「插件已更新，请刷新页面后再操作」。当前 Host 0.6+（api ≥ 4）与 Client 0.8 在共同方法上可互相工作；旧页面不会因为 Host 升了一个兼容版本就被整体拒绝写入。
13. **回收站可提前清理**：`deleteRemoved(id)` 永久删除单条，`clearRemoved()` 清空全部；`pruneExpired()` 在 Host 启动后每小时运行，加上打开 / 写入时的 `pruneRemoved` 共同执行 30 天保留期。

### 3.3 校验边界（`normalizeState`）

| 输入 | 处理 |
|---|---|
| `undefined` / `null` | 空状态 |
| 非对象、`version !== 1` | 拒绝（`CORRUPT_MESSAGE`） |
| `items` 非数组或超过 10000、缺 `sessionId`、`markedAt` 非非负整数、重复 `sessionId` | 拒绝（严格 `normalizeState`）；`recoverState` 对 version 1 逐条跳过损坏项并计数 |
| `tags` 缺失 / `[]` | 接受，省略字段 |
| `tags` 非数组、非字符串元素、空串、超长、控制字符、超过 5 个、大小写不敏感重复 | 拒绝 |
| `summary` 缺失 / 空 | 接受，省略字段；非字符串、超长、控制字符、空串 | 拒绝 |
| `removed` 缺失 / `[]` | 接受，省略字段；数组项须带非负整数 `removedAt`、字段同 `LaterItem`；与 `items` 或彼此重复 `sessionId` | 拒绝（严格）/ 跳过（`recoverState`） |
| 额外顶层字段（如 `getState` 的运行时 `api`、旧版 `pinDisabled`） | 读取时忽略；写入时会丢失 |

Host zod codec 同样校验 `version`/`items`/`tags`/`api`；旧版 `pinDisabled` 会被静默忽略。Client `stateSchema` 用 `normalizeState` 校验，不把 zod 打进 bundle。

## 4. Host 与存储

- `SessionLaterService extends TypertRemoteService`，`super(ctx, 'sessionLater')`；`static inject = ['storage', 'storage.backend.json', 'typert']`；`Service.init` 中 `store.open()`；`ctx.effect` 托管 `store.close()`。
- `store.open()`：`kv.open(DESCRIPTOR)` → `loadAll()` → `recoverState(global)` → `pruneRemoved(..., Date.now())`。若 `skipped > 0`：先把原始 `global` 写入 `kv.open({ name: 'session_later_backup_<time>_<rand>', version: 1, tables: [], hasGlobal: true })` 的 `setGlobal` 并关闭该 unit，备份失败则关闭主 unit 并抛错、原文件不动；备份成功后把修复 / 清理后的状态写回主 unit。未知版本或顶层不可识别时关闭 unit 并抛错。`recovery` 只存在内存，经 `getState` 的运行时字段返回。
- `commit(action, now = Date.now())`：写入接到 `writeChain` 串行执行；先从快照 `pruneRemoved(before, now)` 得到当前状态，再应用 `action`；`sameState` 与写前快照相同则不写盘；`setGlobal(next)` **成功后才更新内存**；失败不污染后续队列。
- `snapshot()` 深拷贝（含标签数组）；`close()` 等待已排队写入后关闭 unit；关闭后拒绝新写入。
- 方法要点：
  - `setLater(id, later, now)`：校验参数；只新增时检查上限；`later=true` 时若活跃已有则 no-op，若 `removed` 中有同 id 则恢复（保留原 `markedAt`、标签、简介），否则新标记无标签；`later=false` 时把活跃条目移入 `removed` 并写 `removedAt = now`（标签 / 简介保留），未知 id 为 no-op。
  - `setTags(id, tags)`：仅允许活跃标记会话；规范化 / 去重 / 上限校验后替换该条目标签（保留简介），空列表移除字段。
  - `setSummary(id, summary)`：仅允许活跃标记会话；空白字符串清除简介，否则 `normalizeSummaryText` 严格校验后替换（保留标签）；同值 no-op。
  - `renameTag(from, to)` / `deleteTag(tag)`：规范化输入；遍历活跃与 `removed` 条目；源不存在为 no-op；一次提交。
  - `importState(raw, mode)`：`normalizeState` 校验 + 清理过期 `removed`；合并 / 替换规则见 §3.2 第 10 条；活跃与 `removed` 上限均为 10000。
  - `deleteRemoved(id)` / `clearRemoved()`：仅改 `removed`，不触碰活跃条目；对不存在的 id 是 no-op。
  - `pruneExpired()`：由 Host 每小时调用，等价于以当前时间执行一次空操作提交，仅清理过期的 `removed`。
  - `summarize(sessionId)`：见 §3.2 第 11 条；调用 `sessionQuery.readSurface` / 回退 `sessions.get().deriveMessages()`，读取 `agentDefaultModel.currentSelection()` 与 `ctx.llm.prepareCall/stream`（`reasoningEffort: 'off'` 关闭思考）；任何读取 / 模型错误经 RPC 返回 `ok:false`。
  - 写方法与 `summarize` 均先校验 `clientVersion` 为 `[MIN_COMPATIBLE_CLIENT_API, HOST_API_VERSION]` 内的整数（§3.2 第 12 条）；区间外 / 缺失时不触碰存储。
  - 错误语义：未知版本 / 顶层结构损坏 → Host 不激活；已知版本局部损坏 → 备份 + 部分恢复（§3.2 第 7 条）；写盘失败 → RPC `ok:false`，内存保持旧值；参数非法 / 超限 → 拒绝且不写盘。

## 5. Remote 协议

- 命名空间 `sessionLater`；10 个端点：`sessionLater/getState`、`setLater`、`setTags`、`renameTag`、`deleteTag`、`setSummary`、`summarize`、`importState`、`deleteRemoved`、`clearRemoved`。
- Host：`src/typert.ts` 导出 `TYPERT`（`package: 'dsh-session-later'`、`face: 'host'`、10 个 invocation），`exports['./typert']` 暴露。
- Client：`ctx.remote.$mount({ package, descriptors })` 后 `ctx.plugin({ inject: ['remote.sessionLater'], apply })` 等待服务；返回 `{ ok: true, value }` / `{ ok: false, error }`，`unwrap` 转为异常。
- 参数：`sessionId`/`from`/`to`/`tag` 为非空字符串，`later` 为布尔，`tags` 为最多 100 项原始字符串数组（Host 去重后 ≤5），`summary` 为长度 ≤300 的字符串（空串清除），`importState.state` 为 `LaterState` 形状（`normalizeState` 校验），`importState.mode` 为 `'merge' | 'replace'`；所有写方法与 `summarize` 末尾都必须带整数 `version`（Client 传与 Host 协商得到的协议级别 `min(HOST_API_VERSION, host.api)`）。
- **Host 版本握手（`HOST_API_VERSION = 5`，兼容下限 4）**：
  - DSH 的 `remote.sessionLater` 方法表由 Client 自己的 descriptor 安装，旧 Host 对象上也有新方法名，因此不能用“方法是否存在”识别旧 Host。
  - Host 的 `getState()` 返回 `{ ...LaterState, api: HOST_API_VERSION, recovery?: { skipped, backup? } }`（运行时字段，不落盘）；Client `remoteApi.getState` 要求 `api` 是整数且 `>= MIN_COMPATIBLE_HOST_API`（4），否则抛 `hostOutdated`，`refresh()` 进入错误态并提示重载插件。接受后取 `min(HOST_API_VERSION, api)` 作为后续写调用与 `summarize` 的协议版本。
  - 写保护是双向但按区间：旧页面（0.6+，wire version 4）写新 Host 仍被接受；新 Client 写旧 Host 时按旧 Host 的 `api` 发送，兼容旧 Host 的相等校验。只有低于兼容下限、高于当前 Host 或缺少 `clientVersion` 的调用才被拒绝并提示刷新。
  - Host 重载后「重试」/ focus 刷新自愈。`MIN_COMPATIBLE_HOST_API` / `MIN_COMPATIBLE_CLIENT_API` 只在真正放弃旧协议（缺少当前 Client 所需的方法 / 参数不兼容）时上调；普通的可选功能变化靠 `api` 能力判断，不再把整个面板拒之门外。
- **热更新友好策略**：保持 `./typert` 的 Remote 方法集合与参数形状稳定，是免重启更新的前提。Client 的 UI / 逻辑、Host 内部实现（含 `summarize` 参数、存储迁移）与 `getState` 的兼容读取都可以通过 DSH HMR 替换模块后生效；旧页面与新 Host 在兼容区间内继续工作。若未来必须新增 / 移除 Remote 方法或修改参数，需要一次完整 DSH 重启；DSH 不支持由插件失效进程内的清单缓存。
- **Typert 描述符缓存（实机确认）**：DSH 的 `typert-loader` 每个进程只 import 一次 `./typert` 并按包名缓存 manifest（决议与导出存在性永不过期）；`plugin_manager set_plugin` / HMR 重新启用同一包时复用旧 descriptor，但会替换变更的 Host 模块。因此**新增方法、改变已有方法的参数 / 结果形状，或移除仍在被调用的方法后必须完全退出并重开 DSH**，只重载插件不够；否则新 Client 的调用会被 gateway 以 `unexpected "field"` / 找不到方法拒绝。相反，只做实现 / UI 更新，或移除新 Client 不再调用的旧方法时，可以走 HMR：删掉的旧方法即使仍在旧清单里，新 Client 不再调用即可（旧页面若仍调用它，那一个动作会失败，刷新页面即可）；保留的 10 个方法在新旧 manifest 中都存在时可直接工作。文档与升级清单已同步此约束。

## 6. Client 设计

### 6.1 启动与清理（`apply`）

1. 注册 locale 字典（`sessionLater`；被旧 fiber 占用时用私有命名空间 `sessionLater.<rev>`，再失败回退内置 `DICT`）。
2. 注册插槽与菜单：单个插槽失败只 `console.warn`，不中断其余注册。
3. 注册固定的隐藏置顶图标占位器（`pin`，渲染 `null`）；不随存储状态启停。
4. `ctx.remote.$mount(contribution)`，再以 `inject: ['remote.sessionLater']` 挂载命名空间；`namespaceFiber.await()` 后若 `remoteAttached === false`（服务从未出现）则 `store.fail(unavailable)`，避免永久 loading。
5. 监听 `BroadcastChannel('dsh-session-later:sessionLater')` 与窗口 `focus` → `store.refresh()`。
6. 清理：置 `disposed`、释放插槽 / 菜单 / listeners / channel，dispose namespace fiber 与 Remote 挂载；`pin` 占位器释放后原生置顶图标恢复显示。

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
| `sidebar.workspaces.session.row.action` | `pin`（priority −1） | 200 | 固定注册（无条件）的占位器，渲染 `null`，覆盖原生 `pin`（priority 0）；不改置顶状态 |

### 6.3 状态镜像（`LaterClientSnapshot`）

```ts
{
  phase: 'loading' | 'ready' | 'error'
  items: readonly LaterItem[]
  removed: readonly RemovedLaterItem[]   // 最近移出（30 天回收站）
  tagPending: boolean      // renameTag / deleteTag 在途
  summarizing: ReadonlySet<string>  // summarize 在途的会话
  importPending: boolean   // importState 在途
  removedPending: boolean  // deleteRemoved / clearRemoved 在途
  recovery: LaterRecovery | null    // Host 部分恢复提示
  pending: ReadonlySet<string> // 每个 sessionId 的在途 setLater / setTags
  error: string | null     // 首次加载失败（驱动错误态与重试）
  lastError: string | null // 最近一次读写失败（可关闭横幅）
}
```

- 状态变更类 Remote 调用与 `refresh` 走同一串行队列；`summarize`（只读模型生成，可能耗时数十秒）在队列外发起，生成完成后通过队列内的 `setSummary` 落盘，避免阻塞其它操作；同一 sessionId 有在途写或生成时 `setLater`/`setTags`/`setSummary`/`summarize` 直接返回 `false` 并禁用控件。`renameTag`/`deleteTag` 由全局 `tagPending` 单飞；`importState` 由 `importPending` 单飞；`deleteRemoved`/`clearRemoved` 由 `removedPending` 单飞。
- 成功刷新 / 写入会清除 `lastError`；刷新失败在 `ready` 时只设 `lastError`，否则进入 `error`；`clearError` 只清横幅。
- `refresh` 从 `getState` 读取运行时 `recovery`；`accept` 不保存它。用户关闭后记录 `dismissedRecoveryKey`，同一 `(skipped, backup)` 不再重复显示，新的恢复则再次提示。
- `attach(api)` 只设置 api，不自动 refresh；`canRetry()` 仅在有 api 时为真。
- 批量加标签 / 批量移出由客户端对每个选中会话逐条调用 `setTags` / `setLater`（`Promise.all`，Host 仍串行），因此逐条原子而非整批原子；全部成功才清空选择并提示。
- `exportState()` 从快照拼出 `LaterState`（活跃 + `removed`）；`importState(raw, mode)` 先 `normalizeState`，再调用 Host 并接受返回状态。`setSummary(id, text)` 走同一串行队列，供手动编辑 / 清除简介使用。

### 6.4 面板行为

| 状态 | 呈现 |
|---|---|
| 加载且为空 | 「正在读取稍后的会话…」 |
| 错误且为空 | 仅错误横幅（`loadError — error`）；有 api 时才显示「重试」；不显示空态 / 加载文案 |
| 空且 ready | 书签图标 + 空态提示 |
| 筛选无匹配 | 「没有匹配的会话」+「清除搜索」或「清除筛选」 |
| 行 | 标题、工作区、最近活动 / 标记时间、状态 chip、`#标签`、简介；行右侧「生成简介」/「重新生成简介」/「编辑简介」；失效行禁用生成；归档 / 失效行 `aria-disabled="true"`（仍可聚焦，点击解释），不是原生 `disabled` |
| 最近移出 | 面板上方「最近移出（N）」展开 / 收起；条目按移出时间倒序，带标签与简介；「恢复」调用 `setLater(id, true)`；「永久删除」「清空最近移出」均需二次确认；搜索与标签筛选同样作用于这里的条目 |
| 导出 / 导入 | 面板底部按钮；导出为浏览器 Blob 下载；选择文件后校验并显示「新增 / 跳过」预览，用户可选「合并导入」或经二次确认「替换现有数据」；文件 > 5 MB 直接拒绝 |
| 数据恢复提示 | 可关闭的信息横幅，显示跳过数量与备份单元名 |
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
- **简介**：本页首次点击行右侧按钮时先进入确认态「确认发送给当前模型」并说明将读取近期真实对话与关键结论（自动过滤系统注入）；再次点击才触发 `store.summarize(id)`（确认后本页后续生成不再询问）。请求期间 `summarizing` 集合包含该 id，按钮显示「正在生成简介…」并禁用；成功后显示简介并把按钮改为「重新生成简介」，失败保留旧简介并走 `lastError` / Toast；生成不改变标签，标签修改不改变简介。点「编辑简介」展开行内编辑框，可保存（1–2000 字）或清除；失效行禁用生成按钮。简介显示从行内主按钮移出为行下方的 `SummaryText`，超过 120 码点时默认折叠 3 行并显示「展开 / 收起」，文本可选中且不再嵌套在打开会话的按钮里。
- **标签管理**：`managerStats` 合并活跃与 `removed` 行的标签并显示「活跃 N · 最近移出 M」计数；管理区的重命名 / 删除同时影响回收站（Host 全局操作），筛选栏仍只统计活跃条目。
- **回收站批量**：`RemovedSection` 复选多行后可「恢复所选」（`Promise.all(setLater(id,true))`）或「永久删除所选」（逐条 `deleteRemoved`，需二次确认；Store 的 `removedPending` 单飞）；搜索 / 标签筛选同样作用于此处。
- **撤销与回收站**：单条移出成功后出现可关闭的「已移出「标题」」提示，点「撤销」调用 `setLater(id, true)`；回收站的永久删除 / 清空需二次确认，由 `removedPending` 单飞；空态在回收站非空时显示「查看最近移出（N）」入口。
- **搜索**：匹配标题、工作区、标签与简介。

### 6.5 locale 回退

- `tr(key)`：先用 `ctx.locale.bind(ns)`；空串或 key 本身视为未命中，回退内置 `DICT`。
- 回退语言按 `ctx.locale.getLocale?.() ?? getSnapshot?.()` 的 `active`：`zh*` → 中文，其余（或读取失败）→ 英文。
- 热重载：基础命名空间被占用注册失败时使用私有命名空间；都失败只 `console.warn`，界面仍用内置 `DICT`。

## 7. 隐藏行内置顶图标（无独立策略）

- **固定注册**：`apply` 内无条件调用 `addSlot('sidebar.workspaces.session.row.action', { id: 'pin', order: 200, priority: -1 }, () => null)`；不依赖 Host 状态、存储、locale 或 `ready`，没有开关、没有持久化字段。
- **行内间距**：书签按钮（`LaterRowAction`）使用原生行内动作相同的 `margin: -4px`，并把左间距收紧到 `-8px`，以抵消 DSH `.rowActions` 的 12px gap；隐藏置顶图标后归档与书签紧凑相邻，仍保留 24×24 点击区与悬停反馈。
- **影子规则**：DSH list 插槽同 `id` + 同 `priority` 重复注册抛错；同 `(slot, id)` 不同 priority 时**数值最低者渲染**；释放后次低（原生）恢复。原生 `pin` 为 `order 200, priority 0`；插件注册的 `priority: -1` 占位器只渲染 `null`，因此行内置顶图标隐藏；卸载 / 禁用插件或 `dispose` 后原生图标恢复。该规则属半公开契约，升级 DSH 时需复核。
- **不触碰置顶**：不订阅 `ctx.workspaces` / `workspaces.list`，不注入 `workspaces`，不使用 `remote.workspace`，不调用 `pinSession` / `unpinSession`；已有置顶、会话菜单置顶与新置顶都保持原生行为，没有监听器、撤销协程、提示或重试。
- **会话菜单**：菜单里的「置顶会话 / 取消置顶」由 DSH 原生提供，插件不注册、不覆盖、不撤销。
- **注册失败**：`addSlot` 捕获异常并 `console.warn`，置顶图标照常显示，其余插槽、菜单与 Remote 不受影响。

**残余风险**

1. 行内置顶图标隐藏依赖插槽 priority 规则（半公开契约）与原生 `pin` 的 id / order；DSH 调整后可能失效。失效时只 `console.warn`、置顶图标照常显示，不影响其它功能。
2. 同一 Host 混用旧版窗口：0.6+ 的旧 Client（wire version 4）可继续读写兼容方法；只有低于兼容下限、高于 Host 当前协议或缺少 `clientVersion` 的页面才会被拒绝并提示刷新。不再因为 Host 升了一个兼容版本就整体失效。
3. 上限 10000 条；视图层基准（Node，10000 条）：`buildRows` ~1.8ms、`collectTags` ~1.6ms、单次 `filterRows` ~0.2–1.8ms，不含 React 渲染；真实浏览器大列表、深色主题、极窄窗口未实机压测。
4. 「最近移出」默认保留 30 天，期间被移出的 `sessionId`、标签与简介仍留在本机存储与导出文件中；需要彻底清除时应在到期前删除该 KV 文件或等待自动清理。
5. 简介由当前默认模型生成；模型提供方可能位于远端，点击生成即把首个 + 最近 4 个用户回合与对应最后助手回复的文本片段（自动过滤系统注入，每条 ≤4000 码点）发送出去。模型输出可能不准确，插件不额外校验事实正确性；生成目标为 150–200 字纯文本，仍可能因模型输出异常而偏离。
6. 导出的 JSON 含会话 ID、标签、简介与回收站条目，不是脱敏文件；分享前应自行检查。

## 8. 失败模式总表

| 场景 | 处理与结果 |
|---|---|
| 首次打开无数据 | `normalizeState(undefined)` → 空态 |
| 数据局部损坏（已知 version 1） | 跳过损坏条目 / 字段并计数；原数据备份到 `session_later_backup_*` KV 单元后写回修复状态；面板显示可关闭提示；备份失败则不激活、原文件不动 |
| 数据版本未知 / 顶层结构不可识别 | Host 不激活、原文件不动；客户端错误态无空态文案 |
| 简介生成中 / 失败 | 该行按钮禁用显示「正在生成简介…」，不阻塞其它操作；失败保留旧简介并提示原因；清空 / 移除期间完成的生成若无法落盘则提示失败 |
| 模型不可用 / 会话无文本内容 / 未标记会话 | `summarize` 返回错误，客户端不写简介、保留旧值 |
| 旧 / 新客户端版本不一致但仍在兼容区间 | 继续工作；Client 按 `min(HOST_API_VERSION, host.api)` 发送，Host 接受 `[MIN_COMPATIBLE_CLIENT_API, HOST_API_VERSION]`。低于下限、高于 Host 或缺失 `clientVersion` 才拒绝并提示刷新，不写存储 |
| 导入预览后取消 / 非法文件 / 超过 5 MB | 不调用 Host；非法 JSON / 未知版本 / 超限由客户端先拒绝并提示，状态不变 |
| 导入替换 | 二次确认后以导入状态替换活跃与最近移出条目（忽略旧版导入的 `pinDisabled` 字段）；失败保持旧状态 |
| 软删除过期 | Host 在打开与每次写入时按 30 天清理；客户端刷新后不再显示；清理不产生用户提示 |
| 导入文件非法 / 版本未知 | 客户端 `normalizeState` 拒绝并提示；不改变本机状态 |
| 导入合并 | 新增本机不存在的活跃 / 未过期移出条目；已有 id 跳过；旧版导入的 `pinDisabled` 忽略；返回合并后状态 |
| 写盘失败 | 内存保持旧值，RPC `ok:false`，客户端旧状态保留 + 失败提示 |
| 并发写 | `writeChain` 串行；同会话 `pending` 阻止重复提交 |
| Host Remote 未挂载 | `remoteAttached === false` → 错误态；无 api 时不显示「重试」；菜单 / 按钮禁用 |
| Host 的 `getState` 缺少或低于 `api` 版本 | `remoteApi.getState` 抛 `hostOutdated` → 错误态提示重载插件；Host 重载后重试 / focus 自愈 |
| 运行中读失败 | 保留 ready 列表，设 `lastError`；下次成功刷新清除 |
| locale 重复注册 / 热重载 | 私有命名空间回退；`DICT` 兜底；按 `active` 选语言 |
| 会话列表 `pending/loading/error` | 视为未知，不标失效 |
| 归档 / 失效行 | 保留、排后、可聚焦、点击解释；失效只能移出 |
| 标签非法 / 超限 / 未标记会话 | 客户端即时校验 + Host 校验拒绝；不写盘、不改旧标签 |
| 批量加标签有选中会话达上限 | 整批不执行并提示数量；逐条 `setTags` 失败各自报错 |
| 单个插槽缺失 / 改名 | `console.warn`，其余插槽、菜单与 Remote 继续注册；`pin` 占位器不可用时原生置顶图标照常显示 |
| 标签编辑中行被移除 | 面板 effect 自动收起编辑区；陈旧筛选 / 管理状态自动清理 |

## 9. DSH 依赖契约

### 9.1 运行时与存储

| 依赖 | 用途 / 关键契约 | 证据 |
|---|---|---|
| `@deepseek-ai/cordis`（宿主提供，peer `^4.3.0`；dev `4.3.0`） | `Service`、`static inject`、`Service.init`、`ctx.effect`、`ctx.plugin`、`ctx.get` | `test/host-service.test.ts` 真实 Cordis 上下文 |
| `@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2` | `TypertRemoteService`、`Remote` 标记、`createTypertRemoteInfo`（`./remote-info`）、descriptor 形状 | `TYPERT` 10 个方法断言 + 实机 Remote |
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
| 原生会话菜单 `session.pin` | 由 `dsh-client-ui-workspace` 注册；插件不改菜单项，置顶 / 取消置顶始终原生可用 |
| `ctx.uiWorkspace.openSession(sessionId)` | 打开会话并切回主面板；在 `inject` 中 |
| `sessionQuery.readSurface(sessionId)` | Host 可选依赖：返回 `{ events, ... }`；`events` 中 `user/message` 的 data 为 `UserMessage`（`content` 为 blocks），`assistant/message` 的 `data.message` 为 `AssistantMessage`；只取 text block；失败回退到实时 `sessions.get(id).deriveMessages()` |
| `ctx.llm.prepareCall(config, signal)` / `call.stream(options)` | Host 可选依赖：`config` 含 `provider`/`model`/`reasoningEffort?`/`maxTokens`；`stream` 产生 `text-delta` 与 `finish` chunk；`error`/`aborted` finish 作为失败抛出 |
| `agentDefaultModel.currentSelection()` | Host 可选依赖：返回 `{ provider, model, reasoningEffort? }`；缺失或为空时 `summarize` 报「当前没有可用的默认模型」 |
| `ctx.locale.register(ns, { zh, en })` / `bind(ns)` | 返回 disposer；重复 `ns + locale` 抛错；未命中返回 key；用私有命名空间回退 |
| `ctx.locale.getLocale?.()` / `getSnapshot?.()` | 返回 `{ active, locales, revision }`；回退语言依据 `active` |
| `ctx.remote.$mount({ package, descriptors })` | descriptors 10 个，`namespace`/`service` 均为 `sessionLater`；卸载函数可释放；`remote.sessionLater` 方法表由 Client 的 descriptor 安装 |
| 主题 token | `--dsw-alias-bg-base`、`-bg-layer-1/2`、`-border-l1/l2`、`-brand-primary`、`-label-primary/secondary`、`-state-error/success/warn-primary` |
| 模块加载 | `window.__ModuleLoader__.load({ id, factory })`；factory 仅 require `react` |
| `package.json` | `exports`（`.`、`./client`、`./typert`、`./locale/*.json`、`./icon`、`./package.json`）；`dsh.bundle.patch`；`dsh.client`（`platform: 'web'`、`immediately: true`、`inject` 列表）；`files` 白名单；`engines` |
| 清理语义 | `ctx.effect` / `ctx.slots.inject` / 返回 disposer；卸载、HMR 后全部释放，重新 `apply` 不报重复注册 |

**标准 hooks 字段（DSH 0.4.0-rc.2）**

- `useSessions(s => s)`：`{ phase, byId }`；`byId[id]` 含 `displayTitle`（必有）、`title?`、`cwd?`、`updatedAt`、`blank?` 等；仅 `phase === 'ready'` 时判失效。
- `useWorkspaces(s => s)`：`items[{ workspaceId, title, path, sessionIds }]`、`archivedSessionIds`、`pinnedSessionIds`、`phase`。
- `useSessionStatus(s => s)`：`Map<sessionId, { running, pendingInteraction?: object, completionUnread? }>`；`pendingInteraction` 是对象或 `undefined`。

### 9.3 版本锁定

- 依赖边界：`@deepseek-ai/cordis` 只声明在 `peerDependencies`（`^4.3.0`），运行时由 DSH 的 profile resolver 路由到宿主副本；`devDependencies` 精确锁定 `4.3.0`，仅用于构建、类型检查和测试。`dependencies` 精确锁定 `@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6`；`pnpm-lock.yaml` 为唯一锁文件。
- 构建：Host 由 `tsc` 输出 ESM（未打包）；Client 由 esbuild 打包进 `dist/client.js`；`dist/` 不入库。
- React 由 DSH 客户端提供，不得打进 bundle。

## 10. 版本与兼容

三条独立版本轴：

1. **KV 单元版本**（`DESCRIPTOR.version = 1`）：变更需 DSH 支持的迁移或 `compatibleVersions`；默认不动。
2. **载荷版本**（`LaterState.version = 1`）：`normalizeState` 对非 1 拒绝并保留原数据。`getState` 的 `api` 是运行时握手字段，不属于持久化载荷。
3. **插件 / 接口版本**（`package.json` `version`、`engines.dsh`、`HOST_API_VERSION`）：Remote 端点、插槽 id、存储单元名为兼容契约，改名按破坏性变更处理。

演进规则：

- **version 1 内可加 / 移除可选字段**（如 `tags`、`summary`、`removed`）：旧数据缺字段可读；有值才写入；移除字段（如 0.8.0 的 `pinDisabled`）时旧数据读取忽略该字段、下次写入丢弃，所有读取方容忍缺失。写操作与 `summarize` 携带协商后的 `clientVersion`；Host 接受兼容区间（见 §5），旧页面可继续使用，无需因为兼容性变化立即重启。
- **破坏性变更**：bump `LaterState.version`，在 `store.open` 做显式迁移或保持旧字段兼容；同步 `shared.ts`、`typert.ts`、Client schema、`store.ts`、测试与本文。
- **Remote 契约变化**：优先不改方法集合 / 参数；确需新增方法、改变参数 / 结果形状或移除仍在被调用的方法时，同步更新 `index.ts`、`typert.ts`、`shared.ts`（按需 bump `HOST_API_VERSION` 与兼容下限）、`client.ts`（descriptors / `remoteApi`）、`later-client-store.ts`、Host 与 client-apply 测试、升级清单；发布后必须完全退出并重开 DSH（见 §5 的 Typert 缓存说明）。仅 Host 实现 / Client UI 更新、或移除新 Client 不再调用的方法不需要重启。
- **DSH 升级**：先核对依赖契约，再跑全量测试与实机回归，通过后才更新 `engines.dsh` 与精确依赖版本。
- **混用版本**：Host 写入串行、操作是增量（`setLater`/`setTags` 等基于 Host 当前状态），后写者覆盖；客户端以 Host 返回为准，`BroadcastChannel` + focus 收敛。不要长期共存不同版本的窗口。

## 11. 测试与 CI

| 文件 | 主要覆盖 |
|---|---|
| `test/store.test.ts`（33） | 损坏部分恢复与备份、未知版本拒绝、软删除 / 恢复 / 30 天清理、简介规范化与读写、生成简介的纯文本清理与按句截断、导入合并 / 替换、回收站永久删除 / 清空、`planImport`、标签规范化 / 上限 / 去重、`setTags`/`renameTag`/`deleteTag` 原子性与幂等、并发串行、写失败保留旧状态、忽略 / 丢弃旧版 `pinDisabled`、关闭 / 重开 |
| `test/host-service.test.ts`（12） | 真实 Cordis Host：激活、十个方法（且不暴露 `setPinDisabled`）、标签 / 简介持久化、重启读取、已知版本部分恢复并备份、未知版本拒绝、真实对话选材（首个 + 最近 4 个用户回合、过滤注入与工具结果）、关闭思考 / 500 tokens 摘要生成、导入合并 / 替换、回收站删除、兼容区间内接受旧 Client / 区间外拒绝、`getState().api` / `recovery`、旧版 `pinDisabled` 忽略 |
| `test/view.test.ts`（16） | 排序、搜索、标签计数 / AND / 未加标签、归档 / 失效、各 phase、字段降级、相对时间 |
| `test/client-store.test.ts`（18） | 队列、pending、失败回滚、刷新清错、`setTags` / `renameTag` / `deleteTag` / `setSummary` / `summarize` / `importState`（含替换模式）、`deleteRemoved` / `clearRemoved`、恢复提示关闭、导出状态、旧版 `pinDisabled` 不进入快照 / 导出 |
| `test/client-apply.test.ts`（29） | jsdom 加载真实 bundle：插槽 / 菜单、错误 / 空态、Host 握手（含 api 4 旧 Host 与协商版本发送）、locale 回退、固定隐藏行内置顶图标（Host 不可用时也隐藏、卸载恢复）、标签编辑 / 联想 / 筛选 / 批量 / 管理 / 输入法、回收站标签管理、生成简介（首次确认）、简介编辑 / 清除、长简介折叠 / 展开、最近移出恢复 / 永久删除 / 清空 / 批量、行内撤销、恢复提示、导出 / 导入预览与合并 / 替换、>5 MB 拒绝、Client/Host descriptor 一致性 |
| `test/artifacts.test.ts`（7） | 包导出、宿主提供的 `cordis` 仅作为 peer / dev 依赖、bundle 仅 external `react`、10 个 descriptor（不含 `setPinDisabled`）、Typert 请求 / 状态 / summarize 结果接受 2000 字并拒绝 2001 字、文件白名单、locale 元数据 |

- 测试通过标准：全部 Vitest 通过（当前 6 个文件）。根目录 `pnpm test`、包内 `pnpm typecheck` / `pnpm test` 都先构建 `dist/`，避免测到旧产物。
- CI：`.github/workflows/ci.yml` 在 push `main` 与 PR 时执行 `pnpm install --frozen-lockfile`、`pnpm typecheck`、`pnpm build`、`pnpm test`，并用 `npm pack --dry-run --json` 校验 tarball 文件白名单。
- 视图层 10000 条基准见第 7 节；真实浏览器渲染未压测。

## 12. 升级与排查

1. 读 DSH 升级说明与变更；记录旧 / 新版本、插件版本与 profile 安装方式，保留可回退版本。
2. 对照第 9 节检查依赖契约（`static inject`、Typert / KV API、插槽名与原生 `pin` 的 order/priority、hooks 字段、locale、contextMenus、主题 token、manifest）。
3. 执行 `pnpm install --frozen-lockfile && pnpm typecheck && pnpm test`；在 `packages/dsh-session-later` 执行 `npm pack --dry-run`。
4. 按 [UPGRADE-CHECKLIST.md](./UPGRADE-CHECKLIST.md) 做加载检查与实机回归。
5. 通过后更新 `engines.dsh`、依赖版本、本文基线与测试计数；在 `CHANGELOG.md` 记录升级适配。

常见症状（入口消失、错误态、行内置顶图标未隐藏、标签异常等）见 [UPGRADE-CHECKLIST.md 第 6 节](./UPGRADE-CHECKLIST.md#6-常见故障速查)。

## 13. 变更检查清单

- [ ] 是否触碰第 3.2 节不变量？触碰时同步 README / GUIDE「隐私与数据」、locale 描述、`CHANGELOG.md` 与本文。
- [ ] 存储字段变化：`shared.ts`、`store.ts`、`typert.ts`、Client schema、测试与迁移策略同步。
- [ ] Remote 变化：Host / Client descriptor、`HOST_API_VERSION`、测试、升级清单；提醒重载 Host。
- [ ] UI / 插槽覆盖变化：jsdom 测试覆盖正常、插槽失败、清理与原生恢复；检查键盘可达性与 `aria-*`。
- [ ] 依赖 / DSH 版本变化：更新 `package.json`、`engines`、第 9 节与清单基线，并实机回归。
- [ ] 运行 `pnpm typecheck`、`pnpm test`、`npm pack --dry-run`、`git diff --check`。
