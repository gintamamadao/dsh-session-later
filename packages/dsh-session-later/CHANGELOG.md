# Changelog

## 0.4.1 — 2026-12-31

- 审计修复：Host 版本握手改为真实有效的 `getState.api` 标记（`HOST_API_VERSION = 2`）。此前检查 `remote.sessionLater` 对象上是否有新方法在真实 DSH 中无效——该命名空间的方法由 Client 自己的 descriptor 安装，旧 Host 同样会通过；现在旧 Host 的 `getState` 缺少足够 `api` 时，`refresh()` 进入错误态并显示「Host 服务版本过旧，请重载插件以更新 Host 服务」，Host 重载后「重试」/focus 刷新自愈。`api` 为运行时字段，不落盘，老 Client 忽略它，新 Host 兼容老 Client。
- 置顶协程加固：`activePinned` 使自身 `unpinSession` 触发的 `workspaces.list` 快照更新不再被误判为新置顶（避免多余回扫与误提示「已自动取消置顶」）；`failedInPass` 使同一轮内失败项不被立即重复尝试、剩余项全部失败即停，减少重复失败 Toast 与无效 RPC。
- 鲁棒性：单个插槽缺失/改名只 `console.warn`，不再中断其余插槽、菜单、置顶策略与 Remote 注册；`chip` 与标签筛选 chip 的 React key 去重（避免与用户标签重名冲突）；「未加标签」/已选标签在对应桶消失后自动从状态中清理，避免重新出现时静默恢复旧筛选；清除按钮在仅「未加标签」筛选时文案正确。
- 测试仍为 6 个测试文件 / 81 项（更新 Host 握手相关断言与用例，覆盖旧 Host 错误态及恢复后重试自愈）；同步更新 README、GUIDE、ARCHITECTURE、UPGRADE-CHECKLIST、AGENTS 与版本号。

## 0.4.0 — 2026-12-31

- 标签增强：编辑区新增已有标签联想（按输入过滤、点击添加）；新增「未加标签」筛选（与具体标签互斥）；支持多选批量添加标签（逐条原子写入、5 个上限预检、整批不执行并提示）与二次确认批量移出。
- 新增标签全局管理：标签栏末尾「管理标签」可重命名或删除某个标签；新增 Remote `sessionLater/renameTag(from, to)`、`sessionLater/deleteTag(tag)`，Host 单次提交原子遍历所有条目（不区分大小写、重名合并去重、源不存在为 no-op）；Remote 总数 6 个。
- 健壮性：Client 启动时探测 Host 是否具备全部 6 个 Remote 方法，缺失时显示「Host 服务版本过旧，请重载插件以更新 Host 服务」，不再等到逐次调用失败；Host 重载后自动恢复。置顶取消失败后，开关下方显示「仍有 N 个置顶未取消」与「重试取消置顶」按钮，无需反复开关。
- 工程化：Client 拆分为 `client.ts`（入口/Remote/置顶策略）、`client-panel.ts`（面板与行组件）、`client-glyphs.ts`、`client-styles.ts`、`client-dict.ts`；包内 `pnpm test` 与 `test:watch` 自动先构建 `dist/`；新增 GitHub Actions CI（install、typecheck、build、test、`npm pack --dry-run`）；`engines.dsh` 收紧为 `^0.4.0-rc.2`（仅在 0.4.0-rc.2 实测）。
- 测试增至 6 个测试文件 / 81 项：新增 `renameTag`/`deleteTag` 原子性与合并去重、Host 版本探测、标签联想、未加标签筛选、批量加标签/二次确认移出、管理标签重命名/删除、置顶重试等用例。
- 更新 README、GUIDE、ARCHITECTURE、UPGRADE-CHECKLIST、AGENTS、locale 元数据与市场条目。

## 0.3.0 — 2026-12-31

- 新增「标签」：可给每个「稍后」会话添加标签，用「稍后 + 标签」整理工作。每会话最多 5 个标签、每个 1–24 个字符；自动去首尾空白与开头 `#`、合并连续空白（NFC）、同一会话内不区分大小写去重并保留首次写法；非法输入与超限会提示且不保存。
- 标签随「稍后」标记保存（`LaterItem.tags?: string[]`，空数组不落盘；`LaterState.version` 仍为 `1`，旧数据无 `tags` 正常读取）；移出稍后时标签一并删除，重新标记从空开始；切换置顶开关、重复标记与多窗口刷新都保留标签。
- 新增 Remote `sessionLater/setTags(sessionId, tags)`：仅允许已标记会话，Host 用现有串行写队列原子替换该会话的完整标签数组，并做规范化、去重与上限校验；幂等提交不写盘。
- 「稍后」面板：行内显示 `#标签`；行尾新增标签按钮，点击在行下方展开编辑区（已有标签芯片带 ×、输入框回车 / 中英文逗号提交、粘贴多个逗号分隔标签一次处理、`2/5` 计数、满 5 个禁用输入、Esc 或「完成」收起并恢复焦点、中文输入法组合期间不提交）。
- 搜索框匹配标题、工作区或标签文本；新增标签筛选栏：每个标签显示使用数量（数量多的在前），支持多选（同时包含，AND）、超过 20 个时可展开 / 收起、与搜索叠加、一键「清除筛选」。
- 测试增至 6 个测试文件 / 72 项：新增存储规范化与上限、`setTags` 原子性/幂等/失败保留、Host 真实 Cordis 链路、视图标签计数与 AND 筛选、客户端队列、jsdom 真实 bundle 的标签编辑/筛选/输入法用例。
- 文档同步：更新 README、GUIDE（新增「标签」章与 FAQ）、ARCHITECTURE（数据模型、Remote、校验与失败模式、测试矩阵）、UPGRADE-CHECKLIST（3.5 标签回归项与契约）、AGENTS、locale 元数据与市场条目；版本升至 `0.3.0`。

## 0.2.0 — 2026-12-31

- 新增「关闭置顶功能」开关（位于「稍后」面板顶部）：开启后隐藏会话行悬停区的原生置顶按钮，并通过官方 `remote.workspace.unpinSession` 自动取消已有的置顶会话；关闭后恢复原生置顶按钮，不自动恢复之前取消的置顶。
- 开关状态以 `pinDisabled: true` 持久化在同一个 `session_later` 状态中，新增 Remote `sessionLater/setPinDisabled`，同一 Host 的多个窗口会同步；状态读取兼容没有该字段的旧数据。
- 开启期间若仍通过会话菜单的原生「置顶会话」置顶，客户端会监听 `pinnedSessionIds` 变化并立即取消置顶且提示。由于 DSH 没有公开 API 移除其它插件的菜单项，该菜单项在关闭期间仍会显示（已知限制，已写入 README 与升级清单）。
- 新增存储校验、Host 服务、客户端状态与真实 bundle 交互（React DOM 开关点击）测试；更新 AGENTS.md、UPGRADE-CHECKLIST.md、README 与双语元数据。
- 审计加固：
  - 置顶撤销改为带代数（`pinGeneration`）与脏标记（`unpinAgain`）的协调器：途中有新置顶不丢事件；关闭开关/卸载后不再发后续 `unpinSession`；同一轮列表无进展或达到 5 轮上限即停止，失败只提示一次、不热循环；失败后重新开关可重试。
  - 置顶占位器注册失败、`workspaces.list` 监听不可用、`pinnedSessionIds` 不可读时给出明确提示并降级，不再静默。
  - Host Remote 永不挂载时显示明确的「稍后标记暂时不可用」错误态（不再永久 loading），菜单项禁用；之后服务出现会自动恢复。
  - 一次成功的后台刷新会清除旧的错误横幅；`error` 且列表为空时不再显示「还没有稍后的会话」空态或加载文案。
  - 会话列表仅在 `phase === 'ready'` 时才判定「已失效」，未来出现 `loading`/`error` 等阶段时按未知处理。
  - locale 回退语言按 DSH 当前 `active` 语言选择（英文用户不再看到硬编码中文）；并修正热重载回退相关文案。
  - 可访问性：开关说明通过 `aria-describedby` 关联；面板标题可接收焦点，移除一行后焦点回到标题；菜单在更新在途（`pending`）时给出「正在更新…」反馈而不是静默。
  - 新增 `ARCHITECTURE.md`：设计不变量、失败模式、DSH 依赖契约、版本/兼容策略与升级 playbook；同步修正 README/AGENTS/UPGRADE-CHECKLIST 中「不改变置顶」的绝对表述（默认不改变；仅在用户主动开启「关闭置顶功能」时经官方 `unpinSession` 取消置顶）。
  - 文档整理：重写 `README.md` 为简洁的介绍与快速上手；新增 `GUIDE.md`（使用指南：安装、三步上手、入口速查、状态说明、置顶开关、数据恢复、常见问题）；根 README、AGENTS、UPGRADE-CHECKLIST 与打包白名单同步加入指南。
  - 测试增至 6 个文件 / 60 项（新增 Remote 永久未挂载、英文回退、置顶失败重试、撤销途中有新置顶、撤销中途关闭、占位器/置顶列表降级等用例）。

## 0.1.1 — 2026-12-31

- 图标改为书签（未标记为空心，已标记为琥珀色实心），避免与「自动化任务」的时钟图标重复；文案中的“时钟”同步改为“书签”。
- 修复热重载后旧 locale 文案残留：命名空间被占用时改用临时私有命名空间注册字典。
- 打开会话后不再清除标记的行为保持不变。
- 工程化：补齐发布前检查清单、`UPGRADE-CHECKLIST.md`、市场条目与发布元数据；README 增加「隐私与数据」「已知限制」与升级回归指引。

## 0.1.0 — 2026-12-31

首个可用版本：

- Host 侧 JSON KV 持久化（单元 `session_later`），串行写入、损坏保护与数量上限。
- Typert Remote：`sessionLater/getState`、`sessionLater/setLater`。
- Client 侧：会话行悬停时钟按钮、会话右键 / ⋯ 菜单「稍后处理 / 移出稍后」、行尾琥珀色时钟徽标、侧栏「稍后」面板入口与数量徽标。
- 「稍后」面板：按最近活动排序、搜索、归档 / 失效标识、运行中 / 等待交互 / 有新动态状态、打开与移出。
- 中英文案与双语插件元数据。
