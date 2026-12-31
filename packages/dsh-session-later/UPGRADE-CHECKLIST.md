# DSH 升级检查清单 · dsh-session-later

每次升级 DSH 或插件后按此回归，约 5 分钟。操作说明见 [GUIDE.md](./GUIDE.md)，设计与依赖契约见 [ARCHITECTURE.md](./ARCHITECTURE.md)。

- 基线：DSH `0.4.0-rc.2`，插件 `0.8.4`（`engines.dsh: ^0.4.0-rc.2`）；Node.js 22+、pnpm 11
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
- [ ] 全部 Vitest 通过
- [ ] 构建产物包含关键标识（应输出非零）：

  ```bash
  grep -c "session-later.bookmark" dist/client.js   # 书签菜单图标
  grep -c "uiWorkspace" dist/client.js              # 打开会话
  grep -c "setTags\|renameTag\|deleteTag" dist/client.js
  grep -c "setPinDisabled" dist/client.js                # 应为 0（旧版已移除）
  grep -c "dsl-tag-editor\|dsl-bulk-bar" dist/client.js
  grep -c "session_later" dist/store.js             # 存储单元
  ```

- [ ] `npm pack --dry-run`（包目录）含 `dist/`、README、GUIDE、ARCHITECTURE、UPGRADE-CHECKLIST、CHANGELOG、locale、icon、LICENSE；无 `.tgz`、缓存或调试残留

## 2. 加载与插槽

- [ ] 插件管理器：`include:dsh-session-later` 为 `enabled: true`、`fiberPhase: "active"`；重载 / 安装结果为 `applied`，无相关 warning
- [ ] **插件** 页显示「稍后」、版本 `0.8.4`、书签图标；侧栏「全局面板」有「稍后」入口（位于「插件市场」之后、「自动化任务」之前）
- [ ] `cordis_inspect` 的 `Slots.listSubTree`：
  - `sidebar.workspaces.session.row.action`：`session-later`（order 150）active；原生 `pin`（order 200, priority 0）之上有我们的 `pin` 占位器（order 200, priority −1，渲染 `null`）；无开关，始终生效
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
- [ ] 面板搜索按标题 / 工作区 / 标签 / 简介过滤（不区分大小写）；无匹配显示「没有匹配的会话」与清除按钮
- [ ] 排序：活跃 → 已归档 → 已失效，同组按最近活动倒序
- [ ] 点击行（或 Enter / Space）打开会话；**标记保留**；归档 / 失效行不可打开并提示原因，仍可键盘聚焦（`aria-disabled="true"`）
- [ ] 行内书签 / 菜单 / 面板 × 可移出，提示「已移出稍后，可在「最近移出」中恢复」；最后一项移出后回到空态，计数消失
- [ ] 重复移出未知标记是 no-op
- [ ] 移出后在「最近移出（N）」展开可见该行（标题、移出时间、标签、简介），条目仍在 `session_later.json` 的 `removed` 中且带 `removedAt`；点「恢复」回到活跃列表，标签 / 简介 / 原 `markedAt` 一并带回，出现「已恢复到稍后」
- [ ] 重新标记一个在「最近移出」中的会话：同样恢复原状态；超过 30 天后打开 / 写入时自动从 `removed` 清理
- [ ] 每行有「生成简介」按钮；本页首次点击先变为「确认发送给当前模型」（不调用模型），再次点击后显示「正在生成简介…」，成功后行内出现简介、按钮变「重新生成简介」并提示「已生成简介」；同一页面后续生成不再询问；再次点击覆盖旧简介；失败保留旧简介并提示原因
- [ ] 「编辑简介」展开行内编辑框：保存新简介（1–2000 字）、超 2000 字报错不改、清除简介后行内简介消失并提示「已清除简介」；失效行的「生成简介」按钮禁用
- [ ] 生成一条超过约 120 字的简介：行内默认折叠 3 行并显示「展开」；点「展开」显示全文、按钮变「收起」，再点收起；展开 / 收起不改变存储内容，简介文本可选中复制
- [ ] 保存一条 301–2000 字的简介（自动生成或「编辑简介」手动保存）应成功写入并在重启后保留，不再出现 `sessionLater/setSummary` / `wire field "summary"` / `boundary validation` 错误；2001 字及以上仍被界面和 Host 拒绝
- [ ] 生成一条新简介：应为 2–3 句、约 150–200 字、无 Markdown 标题 / 列表 / 加粗 / 代码块；不出现“上下文压缩检查点”“时间提醒”“技能目录”等注入内容，不写过时阶段报告；长简介仍可折叠 / 展开查看全文
- [ ] 单条移出后出现「已移出「标题」」提示，点「撤销」恢复且标签 / 简介仍在；「关闭」只收起提示
- [ ] 「最近移出」内「永久删除」与「清空最近移出」均需二次确认（确认文案含数量）；确认后条目从 `removed` 中消失且不再显示；搜索与标签筛选作用于最近移出
- [ ] 最近移出可多选：勾选两行点「恢复所选」两行回到活跃列表；再勾选剩余行点「永久删除所选」→「确认永久删除 1 项」后删除；提示文案与数量一致
- [ ] 未配置可用模型 / 会话无文本内容时生成失败给出提示，不写空简介；生成期间仅该行按钮禁用，其它操作可用；对未标记会话调用 `summarize` 被拒绝
- [ ] 面板底部「导出 JSON」下载文件，包含 `version`、`items` 与可选 `removed`，不再包含 `pinDisabled`；「导入 JSON」选择文件后先显示「新增 X 条 / 跳过 Y 条」预览；「合并导入」只新增本机不存在的会话并提示新增条数；「替换现有数据」需二次确认「确认替换全部（N 条）」，确认后活跃与最近移出被替换；非法 JSON / 未知版本 / 超过 5 MB 被拒绝且不改状态；旧版导出文件里的 `pinDisabled` 被忽略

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
- [ ] 批量移出：批量栏的「移出所选」为 DSH 风格的中性描边按钮（不是纯文字）；点「移出所选」先进入确认态（变为柔和红色边框 / 浅红底的「确认移出 N 项」，「取消」为文字按钮），确认后才移出并提示「已移出 N 项」；「清除选择」清空勾选
- [ ] 管理标签：管理区可重命名（回车 / 保存；全局更新，目标已存在则合并）与删除（删除 → 确认删除）；在途禁用，失败保留原状；每个标签显示「活跃 N · 最近移出 M」
- [ ] 归档 / 失效行也可编辑标签；移出后标签随条目进入 `removed` 保留 30 天，重新标记恢复；重复标记、多窗口刷新后标签保留
- [ ] 管理区「重命名 / 删除」同时影响最近移出条目的标签（恢复后看到新名称 / 已删除）
- [ ] 只有最近移出条目才有的标签（活跃列表为空时）仍出现在管理区，计数为「活跃 0 · 最近移出 1」，可重命名 / 删除
- [ ] 两个窗口同时打开面板：一个窗口添加 / 移除标签，另一个在通知或聚焦后同步（旧版窗口除外）

### 3.4 归档、失效与错误态

- [ ] 归档一个已标记会话：仍在列表、带「已归档」、排在活跃之后；点击不打开并提示「该会话已归档；在侧栏恢复归档后可打开」；恢复归档后可正常打开
- [ ] 手工制造失效项（仅在 DSH 停止时备份并向 `session_later.json` 的 `items` 加不存在的 `sessionId`）：显示「已失效」、排最后、点击提示「对应的会话已不在 DSH 中」、可 × 移出；测完恢复备份
- [ ] Host 未挂载（服务未激活）：面板显示错误横幅；不显示空态 / 加载文案；无「重试」按钮；菜单项禁用；行内书签禁用；服务出现后自动恢复
- [ ] Host 的 `getState` 缺少 `api` 或低于 `MIN_COMPATIBLE_HOST_API`（当前 4）：面板显示「Host 服务版本过旧，请重载插件以更新 Host 服务」；菜单禁用；Host 重载后「重试」/ focus 刷新即恢复；Host 返回 `api: 4` 时应正常进入面板并协商发送 `version: 4`
- [ ] 写入版本保护：手工调用写方法并传 `version: 3` / `version: 6` 或省略 `version`，Host 拒绝并提示「插件已更新，请刷新页面后再操作」，存储保持不变；传 `version: 4`（兼容旧页面）应成功
- [ ] 已连接但某次读取 / 写入失败：横幅显示错误可关闭；之后一次成功刷新自动清除
- [ ] 已知版本局部损坏恢复：停止 DSH，在 `session_later.json` 备份后把一条 `items` 条目的 `markedAt` 改为负数（或加重复 `sessionId`）再启动：好条目仍在；原数据进入同目录 `session_later_backup_*.json`；面板顶部提示「已跳过 N 处损坏数据；原文件已备份为 …」并可关闭；刷新不再重复提示；Host 重启后不再重复恢复
- [ ] 未知版本（`version: 2`）或顶层 `items` 非数组：Host 不激活并保持原文件不动；面板错误态
- [ ] 备份写入失败（故障注入 / 只读存储）：Host 不激活、主文件保持原样

### 3.5 多窗口与热重载

- [ ] 第二窗口 / 页面：一个窗口标记或移出后，另一个的计数、行尾书签与列表在通知或聚焦后同步
- [ ] 重建后经 HMR 重载：入口与插槽仍在、状态不丢、无旧文案、重复应用不报重复注册 / 重复 id

### 3.6 隐藏行内置顶图标

先记录当前置顶会话（侧栏或 `workspace.json` 的 `pinnedSessionIds`），测完恢复。

- [ ] 面板没有「关闭置顶功能」开关或重试按钮；`session_later.json` 没有 `pinDisabled` 字段
- [ ] 悬停任意会话行：原生置顶图标不显示（归档按钮与书签按钮仍在）；归档与书签紧凑相邻，中间不再留有偏大的空白
- [ ] 通过会话菜单「置顶会话」置顶：置顶成功并保持，行内仍不显示置顶图标，无自动取消或「置顶已关闭」提示
- [ ] 启用插件前已存在的置顶保持不变，`pinnedSessionIds` 不被清空
- [ ] 刷新 / 重启后行内置顶图标仍隐藏，置顶状态不变
- [ ] 禁用 / 卸载插件：行内置顶图标恢复显示，已有置顶保持不变
- [ ] 多窗口：各窗口都不显示行内置顶图标，置顶状态由 DSH 原生同步
- [ ] 降级：`pin` 占位器注册失败时只 `console.warn`，置顶图标照常显示，其余功能不受影响（可临时令插槽注册抛错验证）
- [ ] 英文界面 + 热重载：字典被旧命名空间占用、当前语言为英文时入口显示 `Later`，面板文案为英文且没有置顶开关文案
- [ ] 用 × 移出面板行后，焦点回到面板标题而不是 `<body>`

## 4. 数据、隐私与边界

- [ ] 首次标记后出现 `<DSH_HOME>/storages/session_later.json`，结构如下；活跃条目只含 `sessionId`、`markedAt` 及可选 `tags`、`summary`；移出条目在 `removed` 中另带 `removedAt`；不含 `pinDisabled`（旧文件中的该字段读取时忽略、下次写入丢弃）；不含完整对话 / 标题 / 路径：

  ```json
  {
    "unit": { "name": "session_later", "version": 1 },
    "global": {
      "version": 1,
      "items": [{ "sessionId": "…", "markedAt": 1798679440820, "tags": ["工作"], "summary": "一句简介" }],
      "removed": [{ "sessionId": "…", "markedAt": 1798679400000, "removedAt": 1798679500000 }]
    },
    "tables": {}
  }
  ```

- [ ] 重启 DSH 后标记与标签仍在；测试后恢复
- [ ] 标记 / 移出 / 导出导入不写会话日志、不改会话内容；任何情况下不调用 `pinSession` / `unpinSession` / `archiveSession` / `unarchiveSession` / `sessionStatus`，不改写 `workspace.json`
- [ ] 点击「生成简介」时只读取真实对话：`user/message` 且 `source.kind` 为 `user`/`im`，`assistant/message` 且 `source.kind` 为 `model`；压缩检查点、运行时上下文、技能目录、时间提醒、工作区规则等用户角色注入与工具结果都不得进入提示；选首个用户回合 + 最近 4 个用户回合（每回合取用户消息和最后助手回复，每条 ≤4000 字），模型调用传 `reasoningEffort: off` / `maxTokens: 500`
- [ ] 不点击「生成简介」时不读取会话内容、不调用模型；仍然无遥测、无其它网络请求；跨窗口只发同源 `BroadcastChannel` 的 `'changed'`
- [ ] 置顶相关只有一项 UI 行为：通过 `sidebar.workspaces.session.row.action` 的 `pin` 占位器隐藏行内置顶图标；不读取 / 修改 `pinnedSessionIds`，不调用 `remote.workspace`，不修改共享服务，不注入 CSS，不隐藏或改写会话菜单项
- [ ] 导出文件含会话 ID、标签、简介与回收站条目，界面与文档提示妥善保管；合并导入不覆盖已有条目
- [ ] 写入失败 / 并发提交（故障注入或连点）：保留旧状态并提示，不崩溃、不热循环；同一会话在途时不可重复提交
- [ ] 旧数据兼容：不含 `tags` / `summary` / `removed` 的旧文件可正常读取并继续使用；旧版的 `pinDisabled` 被忽略并在下一次写入时移除；升级后兼容区间内的旧页面仍可继续读写，只有低于下限 / 高于当前协议 / 缺少 `clientVersion` 的页面才被拒绝并提示刷新
- [ ] 禁用 / 卸载插件：入口、菜单、徽标消失，行内置顶图标恢复显示，会话与置顶状态不受影响；`session_later.json` 保留，重新启用后恢复

## 5. 升级后重点契约

完整依赖清单与字段形状见 [ARCHITECTURE.md 第 9 节](./ARCHITECTURE.md#9-dsh-依赖契约)。重点复核：

- [ ] `src/client.ts` 的 `inject` 为 `['slots', 'remote', 'locale', 'contextMenus', 'uiWorkspace']`；不再注入 `workspaces`，不使用 `remote.workspace`
- [ ] `ctx.uiWorkspace.openSession(sessionId)` 可打开会话
- [ ] Slot 名称、owner props（`sessionId`/`displayTitle`/`size`/`active`/`wide`）与 list 规则（同 id 同 priority 抛错、最低 priority 渲染）未变；原生 `pin` 仍为 `order 200, priority 0`
- [ ] 标准 hooks 形状不变：
  - `useSessions`：`phase` + `byId`；`displayTitle` 必有；仅 `phase === 'ready'` 判失效
  - `useWorkspaces`：`items` / `archivedSessionIds` / `pinnedSessionIds`
  - `useSessionStatus`：`Map`；`pendingInteraction` 为对象或 `undefined`
- [ ] `ctx.plugin({ inject: ['remote.sessionLater'] })` 在服务永不出现时 `fiber.await()` 仍 settle；否则 `remoteAttached` 检测需改为超时 / 探测
- [ ] `contextMenus.register` / `notify` 形状不变；会话菜单里的原生 `session.pin` 不受插件影响，置顶 / 取消置顶始终可用
- [ ] `locale.register`（重复抛错、返回 disposer）、`bind`、`getLocale()/getSnapshot().active` 形状不变
- [ ] `remote.$mount` 接受 `{ package, descriptors }`：
  - 10 个描述符 id 为 `sessionLater/getState|setLater|setTags|renameTag|deleteTag|setSummary|summarize|importState|deleteRemoved|clearRemoved`；写方法与 `summarize` 均带末尾 `version` 参数，`importState` 带 `mode` 参数；不再有 `setPinDisabled`
  - `getState` 返回 `{ ...LaterState, api: 5, recovery? }`；客户端校验 `api >= MIN_COMPATIBLE_HOST_API`（4），并按 `min(HOST_API_VERSION, api)` 发送后续写调用的 `version`
- [ ] Host：`exports['./typert']` 的 `TYPERT` 有 10 个 invocation；`SessionLaterService` 继承 `TypertRemoteService` 并注册 `Remote` 标记；`static inject = ['storage', 'storage.backend.json', 'typert']`；Host 每小时执行一次 `pruneExpired`
- [ ] 存储：`kv.open({ name:'session_later', version:1, tables:[], hasGlobal:true })`、`loadAll()`、`setGlobal()`、`close()` 可用；`kv.open` 可再开 `session_later_backup_<time>_<rand>` 单元写备份；状态模型 `version:1`、可选 `tags`/`summary`/`removed`
- [ ] 摘要依赖（可选服务）：`ctx.get('sessionQuery').readSurface(sessionId)` 返回当前表面 `events`；`ctx.get('sessions').get(id).deriveMessages()` 可作回退；`ctx.get('agentDefaultModel').currentSelection()` 返回 `{ provider, model }`；`ctx.get('llm').prepareCall(config, signal)` 与 `call.stream(options)` 可用；缺失时仅简介功能报错，不影响其它入口
- [ ] 依赖声明边界：宿主提供的 `@deepseek-ai/cordis` 在 `peerDependencies`（`^4.3.0`）且不在 `dependencies`；运行时解析到宿主副本，`devDependencies` 锁定 `4.3.0` 只用于构建 / 类型检查 / 测试；`dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6` 仍精确锁定在 `dependencies`；React 仍是 Client 唯一 external；`package.json` 的 `exports` / `dsh.bundle.patch` / `dsh.client` 字段仍被识别
- [ ] 主题 token 未更名；`ctx.effect` 等清理语义未变，卸载 / HMR 后插槽、菜单、Remote、监听与 locale 全部释放
- [ ] 只有新增方法、改变已有方法的参数 / 结果形状、或移除仍在被调用的方法时才需要完全退出并重开 DSH 刷新 Typert 清单缓存；仅 Host 实现 / Client UI 更新、或移除新 Client 不再调用的旧方法（如 0.8.0）应在 HMR 下热更新生效；`engines.dsh` 与本文基线同步更新
- [ ] `0.5.0 → 0.6.0` 新增 Remote 与参数，仍需**完全退出并重开 DSH** 才能刷新 Typert 描述符。`0.6.0` 之后 Client / Host 改为兼容区间 + 协商 `version`：`0.7.0 → 0.8.0` 在启用 HMR 时可直接热更新（新 Client 不调用被删的 `setPinDisabled`，共同方法都保留），无需重启 DSH；旧页面在兼容方法上仍可工作。`0.8.1 → 0.8.2` 修正 Typert 的 summary schema（300 → 2000），虽然方法集合不变，但 schema 约束变化同样被进程内 manifest 缓存；更新后必须**完全退出并重开 DSH** 才能保存 301–2000 字简介

## 6. 常见故障速查

| 现象 | 优先检查 |
|---|---|
| 没有「稍后」入口 / 行内书签 | 插件是否 `enabled + active`；Client 是否加载最新构建；插槽 occupant 是否存在；是否被其它插件占用同一 id |
| 入口显示 key、旧文案或英文混入 | locale 注册失败 / 热重载残留；刷新页面；检查私有命名空间回退与 `DICT` |
| 面板「稍后的标记暂时不可用」且无重试 | Host 服务未激活：查 `static inject`、`./typert` 导出、存储能否打开；无 api 时无重试属预期 |
| 面板提示 Host 服务版本过旧 | Host 低于兼容下限（`getState.api < 4` 或缺失）；更新 / 重载 Host 插件，再点重试或聚焦窗口；`api: 4` 的兼容旧 Host 不应再报此错 |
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
| 行内置顶图标仍在 | 确认插件已启用且为 `0.8.4` 构建；查 `pin` 占位器（`id:'pin', order:200, priority:-1`）是否注册、原生 `pin` 是否仍为 priority 0；查看 console 是否 `slot unavailable` 警告；无开关 |
| 会话菜单置顶不生效 / 被撤销 | 插件不调用置顶接口；确认是否仍加载旧版（如 0.7.0）或其它插件行为，必要时完全重启 DSH |
| 标签按钮不可用 / 保存失败 | `phase` 是否 `ready`；是否 `pending`；Host 是否已重载含新 Remote；看 Toast（字符限制、上限、未标记会话）；确认会话仍在「稍后」 |
| 标签筛选结果不对 | 多选标签 AND、与搜索 AND；「未加标签」互斥；已不存在标签被忽略；是否被旧窗口写丢 `tags` |
| 批量加标签整批没生效 | 是否有选中会话已满 5 个（整批不执行）；逐条失败看各条提示 |
| 标签管理没反应 | 是否 `tagPending`；新名称是否合法；`renameTag` / `deleteTag` 与 Host 版本是否匹配 |
| 面板提示 Host 版本过旧（升级后） | Host 的 `getState.api` 低于 4 或缺失：Host 仍是 0.5 或更旧构建 / 未挂载；更新或重载 Host 插件 |
| 旧窗口操作后提示「插件已更新，请刷新页面后再操作」 | Client 的 `version` 低于兼容下限（4）、高于 Host 当前协议或缺失，被 Host 区间校验拒绝；刷新该窗口或更新 Host 插件；兼容区间内的旧页面不应再被拒绝 |
| 「生成简介」一直转 / 报错 | 该会话是否仍在活跃列表；Host 是否提供 `sessionQuery` / `llm` / `agentDefaultModel`；模型配置与网络是否可用；是否没有用户 / 助手文本消息；看 Toast / 横幅错误 |
| 「生成简介」内容不对 | 只取真实用户 / 助手对话的首个 + 最近 4 个用户回合（按来源过滤压缩检查点、上下文、技能目录、时间提醒等注入，每条 ≤4000 码点）；要求 2–3 句、150–200 字纯文本并限制 500 tokens；模型输出仍可能不准确，可重新生成；长简介默认折叠 3 行，可展开查看全文 |
| 移出后找不到 / 恢复不了 | 条目是否在 `removed` 中；是否已超过 30 天被清理；本机是否有更新的导入 / 旧窗口覆盖；`setLater(id, true)` 是否成功 |
| 导出 / 导入失败 | 导出是否被浏览器拦截下载；导入 JSON 是否被 `normalizeState` 拒绝（版本、字段、重复 id）；看 Toast 错误 |
| 启动后出现「已跳过 N 处损坏数据」 | 查看同目录 `session_later_backup_*.json`；坏条目被跳过，好条目已写回；未知版本仍需人工 / 升级处理 |

## 7. 回退方式

- 回退：切回上一个可用插件版本，重新构建后在 DSH 重载插件（必要时完全重启）。
- 临时停用：在 DSH 禁用 / 卸载插件；入口与菜单消失，行内置顶图标恢复显示，置顶状态不变；`session_later.json` 保留，重新启用后恢复。
- 置顶图标未隐藏：确认插件已启用且 Client 为最新构建；不要手动改 `workspaces` 内部状态。
- 清空标记：优先逐项移出；或停止 DSH 后备份并删除 `session_later.json`（不要在运行时直接编辑）。DSH 降级不兼容时先禁用插件并保留数据。
