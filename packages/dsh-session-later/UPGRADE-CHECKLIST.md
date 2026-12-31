# DSH 升级检查清单 · dsh-session-later

每次升级 DSH 或插件后按此回归，约 5 分钟。操作说明见 [GUIDE.md](./GUIDE.md)，设计与依赖契约见 [ARCHITECTURE.md](./ARCHITECTURE.md)。

- 基线：DSH `0.4.0-rc.2`，插件 `0.4.1`（`engines.dsh: ^0.4.0-rc.2`）；Node.js 22+、pnpm 11
- 升级前记录：旧 / 新 DSH 版本、插件版本 / 提交、profile 安装方式（本地 `link:` 或 npm）；保留可回退版本

## 1. 自动检查

```bash
cd /path/to/dsh-session-later
git status --short && git log -1 --oneline
pnpm install --frozen-lockfile
pnpm typecheck     # 自动构建 dist
pnpm test
```

- [ ] 工作区只有预期改动（或干净）；类型检查通过
- [ ] 全部 Vitest 通过：6 个文件 / 81 项
- [ ] 构建产物包含关键标识（应输出非零）：

  ```bash
  grep -c "session-later.bookmark" dist/client.js   # 书签菜单图标
  grep -c "uiWorkspace" dist/client.js              # 打开会话
  grep -c "setPinDisabled\|setTags\|renameTag\|deleteTag" dist/client.js
  grep -c "dsl-tag-editor\|dsl-bulk-bar" dist/client.js
  grep -c "session_later" dist/store.js             # 存储单元
  ```

- [ ] `npm pack --dry-run`（包目录）含 `dist/`、README、GUIDE、ARCHITECTURE、UPGRADE-CHECKLIST、CHANGELOG、locale、icon、LICENSE；无 `.tgz`、缓存或调试残留

## 2. 加载与插槽

- [ ] 插件管理器：`include:dsh-session-later` 为 `enabled: true`、`fiberPhase: "active"`；重载 / 安装结果为 `applied`，无相关 warning
- [ ] **插件** 页显示「稍后」、版本 `0.4.1`、书签图标；侧栏「全局面板」有「稍后」入口（位于「插件市场」之后、「自动化任务」之前）
- [ ] `cordis_inspect` 的 `Slots.listSubTree`：
  - `sidebar.workspaces.session.row.action`：`session-later`（order 150）active；开关关闭时只有原生 `pin`（order 200, priority 0），没有我们的 `pin` 影子项
  - `sidebar.session.row.trailing`：`session-later-marker`（35）active
  - `sidebar.panellist`：`session-later`（5）active；`sidebar.panellist.trailing`：`session-later` active
  - `main`：key `session-later` active；`contextMenu.icon`：key `session-later.bookmark` active
  - `contextMenus`：target `session`、id `session-later.toggle` 存在
- [ ] 入口缺失：先刷新或完全重启 DSH；确认 profile 的 `link:` 指向本仓库 `packages/dsh-session-later`（或已安装目标 npm 版本）

## 3. 核心回归

先记录当前「稍后」标记并尽量保持为空；测试后恢复原状。

### 3.1 空态与入口

- [ ] 侧栏「稍后」打开面板：标题、说明、空态书签图标与提示、页脚隐私提示；无「时钟」「稍后处理」等旧文案
- [ ] 空列表不显示数量角标；悬停到侧栏「稍后」行时出现原生 unpin 图标属正常

### 3.2 标记、打开与移出

- [ ] 悬停会话行：归档与置顶之间出现书签按钮（未标记灰色空心；`title`/`aria-label` 为「标记为稍后」）
- [ ] 会话右键 / ⋯ 菜单有「标记为稍后」（位于「置顶会话」之后），不遮挡原生动作
- [ ] 点击行内书签或菜单：变琥珀色实心，提示「已标记为稍后」，计数 +1，行尾出现非交互琥珀色书签
- [ ] 重复标记幂等：不重复计数、不改变 `markedAt`
- [ ] 面板行显示标题、工作区、`最近活动 … 前` / `标记于 …`、状态标签；标题使用 `displayTitle`，空标题回退到目录名或会话 id
- [ ] 面板搜索按标题 / 工作区 / 标签过滤（不区分大小写）；无匹配显示「没有匹配的会话」与清除按钮
- [ ] 排序：活跃 → 已归档 → 已失效，同组按最近活动倒序
- [ ] 点击行（或 Enter / Space）打开会话；**标记保留**；归档 / 失效行不可打开并提示原因，仍可键盘聚焦（`aria-disabled="true"`）
- [ ] 行内书签 / 菜单 / 面板 × 可移出，提示「已移出稍后」；最后一项移出后回到空态，计数消失
- [ ] 重复移出未知标记是 no-op

### 3.3 标签

先标记至少两个会话（如「整理发布清单」「另一个会话」）。

- [ ] 每行右侧（× 左侧）标签按钮 `title`/`aria-label` 为「编辑标签」；点击展开编辑区（已有 `#标签`、`0/5` 计数），不打开会话
- [ ] 输入「  #工作  」回车（或输入「工作」按逗号）：行内出现 `#工作`，`session_later.json` 对应条目出现 `"tags": ["工作"]`
- [ ] 输入「Work」「work」只保留首次写法；粘贴「个人,  项目 」两个标签一起加入；点击 × 立即移除
- [ ] 加满 5 个后：输入框禁用并显示「最多 5 个标签」；尝试超限提示「每个会话最多 5 个标签」，只保留已接受项；移除一个后可继续
- [ ] 超 24 字符 / 纯空白 / 只有 `#`：提示「标签需为 1–24 个字符，且不能包含控制字符」，不写盘；中文输入法选词回车不提交，组合结束后才提交
- [ ] Esc /「完成」收起编辑区并还原焦点到标签按钮；再次点击标签按钮可切换展开
- [ ] 编辑区下方显示已有标签联想（排除已用、随输入过滤）；点击即添加，已用标签从联想消失
- [ ] 标签栏：显示使用数量（多的在前）；点击筛选，再点取消；多选为 AND；与搜索词 AND；无匹配显示「清除筛选」，点击清空搜索 / 标签 / 未加标签
- [ ] 搜索标签文本可匹配；标签超过 20 个时可「展开全部 / 收起」
- [ ] 「未加标签」只显示无标签会话，与具体标签互斥
- [ ] 批量：勾选多行 → 批量栏「已选 N 项」；输入标签回车，所选会话都加上（已含跳过；任一选中会话满 5 个则整批不执行并提示数量）
- [ ] 批量移出：点「移出所选」先进入确认态（「确认移出 N 项」/「取消」），确认后才移出并提示「已移出 N 项」；「清除选择」清空勾选
- [ ] 管理标签：管理区可重命名（回车 / 保存；全局更新，目标已存在则合并）与删除（删除 → 确认删除）；在途禁用，失败保留原状
- [ ] 归档 / 失效行也可编辑标签；移出后标签消失、重新标记为空；切换置顶开关、重复标记、多窗口刷新后标签保留
- [ ] 两个窗口同时打开面板：一个窗口添加 / 移除标签，另一个在通知或聚焦后同步（旧版窗口除外）

### 3.4 归档、失效与错误态

- [ ] 归档一个已标记会话：仍在列表、带「已归档」、排在活跃之后；点击不打开并提示「该会话已归档；在侧栏恢复归档后可打开」；恢复归档后可正常打开
- [ ] 手工制造失效项（仅在 DSH 停止时备份并向 `session_later.json` 的 `items` 加不存在的 `sessionId`）：显示「已失效」、排最后、点击提示「对应的会话已不在 DSH 中」、可 × 移出；测完恢复备份
- [ ] Host 未挂载（服务未激活）：面板显示错误横幅；不显示空态 / 加载文案；无「重试」按钮；菜单项禁用；行内书签禁用；服务出现后自动恢复
- [ ] Host 的 `getState` 缺少 `api` 或低于 `HOST_API_VERSION`（当前 2）：面板显示「Host 服务版本过旧，请重载插件以更新 Host 服务」；菜单禁用；Host 重载后「重试」/ focus 刷新即恢复
- [ ] 已连接但某次读取 / 写入失败：横幅显示错误可关闭；之后一次成功刷新自动清除

### 3.5 多窗口与热重载

- [ ] 第二窗口 / 页面：一个窗口标记或移出后，另一个的计数、行尾书签与列表在通知或聚焦后同步
- [ ] 重建后经 HMR 重载：入口与插槽仍在、状态不丢、无旧文案、重复应用不报重复注册 / 重复 id

### 3.6 关闭置顶功能

先记录当前置顶会话（侧栏图钉或 `workspace.json` 的 `pinnedSessionIds`），测完恢复。

- [ ] 面板顶部开关：`role="switch"`、`aria-checked`、`aria-describedby`；空态 / 非空态均可见
- [ ] 关闭时：行内置顶按钮与菜单置顶正常，已有置顶保持
- [ ] 开启：开关变蓝、提示「已关闭置顶功能」、`pinDisabled: true` 落盘；行内置顶按钮消失（归档、书签仍在）；已有置顶被取消，`pinnedSessionIds` 清空；稍后标记不受影响
- [ ] 开启期间通过会话菜单置顶：短暂生效后自动撤销并提示「置顶已关闭，已自动取消置顶」；最终 `pinnedSessionIds` 为空
- [ ] 刷新 / 重启后开关保持开启、按钮保持隐藏、置顶不恢复
- [ ] 关闭开关：恢复按钮与提示「已恢复置顶功能」；`pinDisabled` 移除；旧置顶不自动恢复（测后手动恢复）
- [ ] 多窗口同步开关、行内置顶按钮与置顶列表
- [ ] 限制确认（非回归）：开启期间会话菜单里的「置顶会话」仍显示（DSH 无公开移除 API），点击后由监听器撤销
- [ ] 失败路径（故障注入 / 临时让 `unpinSession` 失败）：开关保持开启、置顶保留、不热循环、提示「取消置顶失败: …」；有残留时显示「仍有 N 个置顶未取消」+「重试取消置顶」；恢复后点重试成功并消失
- [ ] 竞态：撤销未返回时出现新置顶，放行后新置顶也被撤销并提示；撤销中关闭开关后不再发后续 `unpinSession`（已发出的单次请求可能仍完成）；再次开启可重新隐藏并撤销
- [ ] 降级：占位器注册或 watcher 失败只提示一次「置顶策略未能完全生效…」不崩溃；`pinnedSessionIds` 不可读提示「置顶服务暂时不可用」
- [ ] 英文界面 + 热重载：字典被旧命名空间占用、当前语言为英文时入口显示 `Later`，面板与开关文案为英文
- [ ] 用 × 移出面板行后，焦点回到面板标题而不是 `<body>`

## 4. 数据、隐私与边界

- [ ] 首次标记后出现 `<DSH_HOME>/storages/session_later.json`，结构如下；只含 `sessionId`、`markedAt` 及可选 `tags`、`pinDisabled`，不含标题 / 正文 / 路径：

  ```json
  {
    "unit": { "name": "session_later", "version": 1 },
    "global": { "version": 1, "items": [{ "sessionId": "…", "markedAt": 1798679440820 }] },
    "tables": {}
  }
  ```

- [ ] 重启 DSH 后标记与标签仍在；测试后恢复
- [ ] 标记 / 移出不写会话日志、不改会话内容；开关关闭时不调用 `pinSession` / `unpinSession`；任何情况下不调用 `archiveSession` / `unarchiveSession` / `sessionStatus`；唯一例外是开启置顶开关时的官方 `unpinSession`
- [ ] 开启置顶开关时只读 `pinnedSessionIds` 并调用 `remote.workspace.unpinSession({ sessionId })`；不改写 `workspace.json`，不修改共享服务，不注入 CSS 隐藏菜单
- [ ] 不发起网络请求、无遥测；跨窗口只发同源 `BroadcastChannel` 的 `'changed'`，状态以 Host 为准
- [ ] 损坏保护：停止 DSH，备份后把文件改为非法 JSON / 未知 `version` / 重复 `sessionId` / 负数 `markedAt` / 非法 `tags`（非数组、空串、超长、超 5 个、大小写不敏感重复）再启动：Host 不激活，文件保持原样；恢复备份重启
- [ ] 写入失败 / 并发提交（故障注入或连点）：保留旧状态并提示，不崩溃、不热循环；同一会话在途时不可重复提交
- [ ] `unpinSession` 失败：开关状态仍按 Host 为准，提示失败原因并可重试
- [ ] 旧数据兼容：不含 `tags` 的旧文件可正常读取并加标签；升级后刷新所有窗口（旧客户端写入会丢失 `tags` / `pinDisabled`）
- [ ] 禁用 / 卸载插件：入口、菜单、徽标消失，会话不受影响，`session_later.json` 保留，重新启用后恢复；若开关曾开启，行内置顶按钮恢复，已取消的置顶不自动恢复

## 5. 升级后重点契约

完整依赖清单与字段形状见 [ARCHITECTURE.md 第 9 节](./ARCHITECTURE.md#9-dsh-依赖契约)。重点复核：

- [ ] `src/client.ts` 的 `inject` 为 `['slots', 'remote', 'locale', 'contextMenus', 'uiWorkspace', 'workspaces']`；`remote.workspace` 为可选依赖（不进 `inject`）
- [ ] `ctx.uiWorkspace.openSession(sessionId)` 可打开会话；`ctx.workspaces.list.getSnapshot().pinnedSessionIds` 与 `.subscribe(listener)` 仍可用
- [ ] Slot 名称、owner props（`sessionId`/`displayTitle`/`size`/`active`/`wide`）与 list 规则（同 id 同 priority 抛错、最低 priority 渲染）未变；原生 `pin` 仍为 `order 200, priority 0`
- [ ] 标准 hooks 形状不变：
  - `useSessions`：`phase` + `byId`；`displayTitle` 必有；仅 `phase === 'ready'` 判失效
  - `useWorkspaces`：`items` / `archivedSessionIds` / `pinnedSessionIds`
  - `useSessionStatus`：`Map`；`pendingInteraction` 为对象或 `undefined`
- [ ] `ctx.plugin({ inject: ['remote.sessionLater'] })` 在服务永不出现时 `fiber.await()` 仍 settle；否则 `remoteAttached` 检测需改为超时 / 探测
- [ ] `contextMenus.register` / `notify` 形状不变；原生 `session.pin` 仍无法由第三方移除（若未来提供官方 API，改用隐藏并删除限制说明）
- [ ] `locale.register`（重复抛错、返回 disposer）、`bind`、`getLocale()/getSnapshot().active` 形状不变
- [ ] `remote.$mount` 接受 `{ package, descriptors }`：
  - 6 个描述符 id 为 `sessionLater/getState|setLater|setPinDisabled|setTags|renameTag|deleteTag`
  - `getState` 返回 `{ ...LaterState, api: 2 }`；客户端校验 `api >= HOST_API_VERSION`
- [ ] Host：`exports['./typert']` 的 `TYPERT` 有 6 个 invocation；`SessionLaterService` 继承 `TypertRemoteService` 并注册 `Remote` 标记；`static inject = ['storage', 'storage.backend.json', 'typert']`
- [ ] 存储：`kv.open({ name:'session_later', version:1, tables:[], hasGlobal:true })`、`loadAll()`、`setGlobal()`、`close()` 可用；状态模型 `version:1`、可选 `tags`/`pinDisabled`
- [ ] 依赖精确版本与 DSH 匹配（`cordis@4.3.0`、`dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6`）；React 仍是 Client 唯一 external；`package.json` 的 `exports` / `dsh.bundle.patch` / `dsh.client` 字段仍被识别
- [ ] 主题 token 未更名；`ctx.effect` 等清理语义未变，卸载 / HMR 后插槽、菜单、Remote、监听与 locale 全部释放
- [ ] 新增 Remote 后需重载 Host（仅热重载 Client 会 404）；`engines.dsh` 与本文基线同步更新

## 6. 常见故障速查

| 现象 | 优先检查 |
|---|---|
| 没有「稍后」入口 / 行内书签 | 插件是否 `enabled + active`；Client 是否加载最新构建；插槽 occupant 是否存在；是否被其它插件占用同一 id |
| 入口显示 key、旧文案或英文混入 | locale 注册失败 / 热重载残留；刷新页面；检查私有命名空间回退与 `DICT` |
| 面板「稍后的标记暂时不可用」且无重试 | Host 服务未激活：查 `static inject`、`./typert` 导出、存储能否打开；无 api 时无重试属预期 |
| 面板提示 Host 服务版本过旧 | Client 新于 Host（`getState.api` 不足）；重载插件 / 重启 DSH，再点重试或聚焦窗口 |
| 面板一直加载 / 空态（Remote 未挂载） | `namespaceFiber.await()` 后是否正确检测 `remoteAttached` 并 `fail`；`phase === 'error'` 是否走仅错误横幅分支 |
| 点面板行不打开 | `uiWorkspace` 是否仍在 `inject`；`openSession` 是否存在；是否被误判归档 / 失效 |
| 按钮 / 菜单项置灰或一直不可用 | `store.phase` 是否 `ready`；是否 `pending`；Host Remote 是否挂载成功 |
| 标记重启后消失 | 是否写入 `~/.dsh/storages/session_later.json`；目录可写；是否多个 `DSH_HOME` / profile；文件 `items` 是否含该 id |
| 全部显示「未命名会话」/ 无状态 | `displayTitle`、`useSessionStatus` 字段是否变化；对照 DSH session controller 源码更新 `view.ts` 并补测 |
| 「等待交互」从不显示 | `pendingInteraction` 形状变化（对象或 `undefined`）；`useSessionStatus` 是否仍为 `Map` |
| 归档 / 失效标识错 | `byId` 是否仍含归档会话；`archivedSessionIds` 是否存在；`phase` 是否 `ready` |
| 通知 / 提示不出现 | `contextMenus.notify` 是否可用；失败提示由 store notifier 发出 |
| 数量角标偶见消失 | 悬停时原生 unpin 图标占用尾部空间，移开恢复；否则查 `panellist.trailing` 与 `wide` |
| 图标仍为时钟 | 旧 bundle / 缓存；确认含 `session-later.bookmark`，刷新或重装 |
| 存储损坏后不加载 | 有意的保护：停止 DSH，备份后修正或删除 `session_later.json` 再重启 |
| HMR 后消失 / 重复注册 | 页面同步错误；`ctx.effect` 清理器、locale 回退是否生效；必要时刷新 / 重启 |
| 开启后置顶按钮仍在 / 未取消 | 占位器 `id:'pin', order:200, priority:-1` 是否生效；`pinnedSessionIds` 与 `unpinSession` 是否可用；查「置顶策略未能完全生效」「取消置顶失败」提示 |
| 关闭置顶后按钮没恢复 | blocker 是否已 dispose；`sidebar.workspaces.session.row.action` 是否只剩原生 `pin`；必要时刷新 / 重载 |
| 菜单里仍有「置顶会话」 | 预期限制：DSH 无公开 API 移除；选择后由监听撤销 |
| 置顶失败后无重试按钮 | 仅在开关开启且 `pinnedSessionIds` 非空时显示；检查快照是否更新 |
| 标签按钮不可用 / 保存失败 | `phase` 是否 `ready`；是否 `pending`；Host 是否已重载含新 Remote；看 Toast（字符限制、上限、未标记会话）；确认会话仍在「稍后」 |
| 标签筛选结果不对 | 多选标签 AND、与搜索 AND；「未加标签」互斥；已不存在标签被忽略；是否被旧窗口写丢 `tags` |
| 批量加标签整批没生效 | 是否有选中会话已满 5 个（整批不执行）；逐条失败看各条提示 |
| 标签管理没反应 | 是否 `tagPending`；新名称是否合法；`renameTag` / `deleteTag` 与 Host 版本是否匹配 |
| 开关与其它窗口不一致 | `BroadcastChannel` / focus 是否触发 `refresh`；`pinDisabled` 是否落盘；`setPinDisabled` 是否成功 |

## 7. 回退方式

- 回退：切回上一个可用插件版本，重新构建后在 DSH 重载插件（必要时完全重启）。
- 临时停用：在 DSH 禁用 / 卸载插件；入口与菜单消失，`session_later.json` 保留，重新启用后恢复。若置顶开关曾开启，行内置顶按钮恢复，但已取消的置顶不自动恢复。
- 置顶异常：先在面板关闭开关，或禁用插件；不要手动改 `workspaces` 内部状态。
- 清空标记：优先逐项移出；或停止 DSH 后备份并删除 `session_later.json`（不要在运行时直接编辑）。DSH 降级不兼容时先禁用插件并保留数据。
