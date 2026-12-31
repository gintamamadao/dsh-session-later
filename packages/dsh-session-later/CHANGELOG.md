# Changelog

## 0.8.4 — 2026-12-31

- 调整依赖声明：宿主提供的 `@deepseek-ai/cordis` 从 `dependencies` 移到 `peerDependencies`（`^4.3.0`）与 `devDependencies`（`4.3.0`）；运行时由 DSH 的 profile resolver 解析到宿主副本，本地精确副本只用于构建、类型检查和测试。`@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6` 仍保留在 `dependencies`。消除 dshmarket 的 `shared-host-package-dependency` 告警。
- 同步 AGENTS / ARCHITECTURE / UPGRADE-CHECKLIST 的依赖契约说明，并在 `artifacts.test.ts` 增加清单回归断言，防止 `cordis` 被写回 `dependencies`。
- 本版本未改变 Remote / 存储 / Typert schema（`HOST_API_VERSION` 仍为 5），不改变运行时行为；`pnpm-lock.yaml` 已同步；共 6 个测试文件 / 115 项。

## 0.8.3 — 2026-12-31

- 改善简介生成选材：不再按“前 20 条消息”取材，而是按 `source.kind` 只保留真实用户 / 助手对话（`user` / `im` 与 `model`），过滤用户角色中的压缩检查点、运行时上下文、技能目录、时间提醒、工作区规则等系统注入与工具结果；摘要不再给旧总结“再写总结”。
- 选材改为“首个用户回合 + 最近 4 个用户回合”，每回合取用户消息和该回合最后一条助手回复；送入模型前去掉 Markdown 标记，使摘要反映最新进展而非会话开头的中间快照。
- 收紧生成格式：系统提示要求 2–3 句、150–200 字纯文本，禁止 Markdown 标题 / 列表 / 编号 / 加粗 / 代码块；输出上限 1200 → 500 tokens，生成结果清理 Markdown 并在 500 字安全上限处按句号截断；存储 / 手动编辑上限仍为 2000 字，长简介折叠 / 展开保持不变。
- 测试：`host-service` 覆盖来源过滤、首尾回合选材与注入排除；`store` 覆盖生成稿清理与按句截断；共 6 个文件 / 114 项。
- 本版本没有改变 Remote / 存储 / Typert schema（HOST_API_VERSION 仍为 5），启用 HMR 时可热更新，无需重启 DSH。

## 0.8.2 — 2026-12-31

- 修复长简介无法保存：Host 的 Typert schema 仍把 `summary` 限制为 300 字（请求参数、`LaterState` / `getState` / `setSummary` 返回状态，以及 `summarize` 结果），而界面与存储已是 2000 字。现在这些 schema 统一从 `shared.ts` 读取 `MAX_SUMMARY_LENGTH`（标签限制也改读 `MAX_TAG_*` 常量），301–2000 字简介可正常保存，2001 字及以上仍拒绝。
- 测试：`artifacts.test.ts` 新增直接校验 `TYPERT` descriptor 的回归测试，覆盖 `setSummary` 参数与 `getState` / `setSummary` 状态接受 2000 字、拒绝 2001 字；共 6 个文件 / 113 项。
- 升级注意：本版本改变了 `./typert` schema，DSH 会按进程缓存该 manifest；从 0.8.1 更新后必须**完全退出并重开 DSH**，仅重载插件 / 刷新页面不能刷新 Host 校验规则。`HOST_API_VERSION` 仍为 5，Client / 存储格式无变化。

## 0.8.1 — 2026-12-31

- 批量操作栏的「移出所选」改为 DSH 风格的中性描边按钮（不再是纯文字），轮廓清晰但不抢眼；进入确认态后仅用柔和红色边框、浅红底色与红色文字强调「确认移出 N 项」，「取消」仍是文字按钮。
- 不改变 Remote / 存储契约，测试仍为 6 个文件 / 112 项；可热更新，无需重启 DSH。

## 0.8.0 — 2026-12-31

- 移除「关闭置顶功能」：删除面板开关、自动取消 / 撤销置顶的监听与重试、`setPinDisabled` Remote 方法、`pinDisabled` 存储字段与相关样式 / 文案；置顶始终由 DSH 原生管理。
- 仅保留隐藏图标：固定注册 `sidebar.workspaces.session.row.action#pin` 占位器（`id: 'pin'`, `order: 200`, `priority: -1`），无条件渲染 `null`，只隐藏侧栏会话行的置顶图标；会话菜单里的「置顶会话 / 取消置顶」照常可用且不会被撤销；禁用 / 卸载插件后图标恢复。
- 行内排版：书签按钮对齐原生行内动作的 `-4px` 边距，并额外收紧左间距，隐藏置顶图标后归档与书签之间不再留下偏大的空白。
- 修复简介偶发失败：摘要请求显式传 `reasoningEffort: 'off'` 关闭思考，避免推理模型把输出上限耗在思考上、最终没有可见正文而报「模型没有返回可用的简介」；60 秒超时仍是独立上限。
- 放宽简介限制：输入从 6 条 × 1200 字放宽到 20 条 × 4000 字；输出上限 200 → 1200 tokens，提示改为建议 800 字以内；存储 / 手动编辑上限 300 → 2000 字。长简介在面板默认折叠 3 行，提供「展开 / 收起」切换，不裁剪存储内容。
- 契约变化：`HOST_API_VERSION` 4 → 5，Remote 共 10 个；旧版存储 / 导入文件里的 `pinDisabled` 读取时忽略，下一次写入时移除。
- 热更新友好：Client / Host 不再要求版本完全相等，改为兼容区间与按 Host `api` 协商的 `clientVersion`；`0.6.0` 起的旧 Host / 旧页面在共同方法上可继续工作，`0.7.0 → 0.8.0` 在启用 DSH HMR 的环境可直接热更新，无需重启 DSH。DSH `typert-loader` 仍按进程缓存 `./typert` manifest，未来若新增 / 移除双方依赖的 Remote 方法或改变参数形状仍需一次完整重启。
- 测试与文档：移除 6 项置顶策略测试，补充固定隐藏图标（含 Host 不可用与卸载恢复）、旧 `pinDisabled` 忽略 / 丢弃、兼容协议区间与旧 Host（api 4）协商、长简介折叠 / 展开与放宽后的简介上限测试；共 6 个文件 / 112 项。README、GUIDE、ARCHITECTURE、UPGRADE-CHECKLIST、AGENTS、locale 与市场描述同步更新。

## 0.7.0 — 2026-12-31

- 标签管理覆盖回收站：管理区合并活跃与「最近移出」中的标签，显示「活跃 N · 最近移出 M」计数；重命名 / 删除同样作用于回收站条目。
- 简介首次发送确认：本页首次点击「生成简介」先变为「确认发送给当前模型」，说明将读取前 6 条用户/助手消息文本片段；确认后本页后续生成不再询问。
- 回收站批量操作：可多选后「恢复所选」或「永久删除所选」（永久删除需二次确认）；保留清空全部与逐条操作。
- 面板拆分：新增 `client-widgets.ts`、`client-data-actions.ts`、`client-removed.ts`，`client-panel.ts` 从 1217 行降到 937 行，其余逻辑拆入三个新模块。
- 常量集中：30 天、6 条、1200 字、300 字、5 MB 等由 `shared.ts` 常量经占位符填充到 UI 文案；测试计数不再写死在文档。
- 测试与 CI：新增标签管理覆盖回收站、回收站批量操作、Client/Host descriptor 一致性测试；UI 测试的 40–120ms 固定等待改为事件循环 flush；CI 用 `npm pack --dry-run --json` 校验文件白名单。测试共 115 项。
- 本版本未改变 Remote / 存储契约（`HOST_API_VERSION` 仍为 4），0.6.0 用户只需刷新页面 / 重载插件即可使用新 UI。

## 0.6.0 — 2026-12-31

- 旧窗口写入保护：所有写操作与 `summarize` 携带 `clientVersion`；Host 拒绝缺少或低于当前 `HOST_API_VERSION = 4` 的调用并提示「插件已更新，请刷新页面后再操作」，避免旧客户端静默覆盖 `tags` / `summary` / `removed` / `pinDisabled`。
- 简介：支持行内手动编辑与清除（新增 Store `setSummary` 的手动路径）；摘要模型调用不再沿用默认模型的 `reasoningEffort`；失效会话的生成按钮禁用。
- 回收站：新增「永久删除」「清空最近移出」（Remote `deleteRemoved` / `clearRemoved`，Remote 共 11 个）；单条移出后显示可关闭的「撤销」提示；Host 每小时清理过期条目；空态提供「查看最近移出」入口；搜索与标签筛选同时适用于最近移出。
- 导入：选择文件后先显示「新增 / 跳过（已存在）」预览，可「合并导入」或经二次确认「替换现有数据」（`importState` 增加 `mode` 参数）；新增 5 MB 文件大小上限与更友好的非法文件提示；替换/合并均保留本机置顶开关。
- 其他：文档不再写死测试计数；新增旧客户端拒绝、导入替换、永久删除、简介编辑清除、行内撤销、导入预览替换、回收站清空等测试，共 109 项。
- 升级须知：本版本新增 Remote 方法并为写方法新增参数，DSH 会缓存进程内的 Typert 描述符，**需完全退出并重开 DSH** 才能生效；只重载插件会出现 `unexpected "version"` 或找不到新方法。

## 0.5.0 — 2026-12-31

- 软删除与恢复：移出进入 `removed`，保留 30 天（含标签、简介与 `removedAt`）；重新标记自动恢复原标签、简介与首次标记时间；回收站过期在打开 / 写入时自动清理；全局重命名 / 删除标签同时作用于回收站。
- 简介：新增 Remote `setSummary`、`summarize`；面板每行新增「生成简介 / 重新生成简介」。只读取该会话前 6 条用户 / 助手消息的文本片段（系统 / 开发者 / 工具消息忽略，每条截断 1200 码点），经 DSH 当前默认模型生成不超过 300 字的摘要；仅在点击按钮时发生。
- 数据恢复：已知 `version: 1` 内逐条跳过损坏条目 / 字段并计数，先把原始数据备份到 `session_later_backup_*` KV 单元再写回修复状态；未知版本 / 顶层结构损坏仍拒绝激活并保留原文件；面板显示可关闭的恢复提示与备份名。
- 导出 / 导入 JSON：面板底部新增导出 / 导入按钮；导出包含活跃条目、最近移出与置顶开关；导入校验后按 `sessionId` 合并（已有条目保留、忽略导入的 `pinDisabled`、不导入过期移出条目），并提示新增条数。
- Host API 握手升级到 `HOST_API_VERSION = 3`；Remote 共 9 个（新增 `setSummary`、`summarize`、`importState`）；存储 version 1 追加可选 `summary` 与 `removed` 字段。
- 隐私边界更新：默认仍不联网、无遥测、不调用模型；唯一例外是点击「生成简介」时读取前 6 条消息片段并交给当前默认模型（可能经模型提供方网络处理）。README、GUIDE、ARCHITECTURE、locale、升级清单同步更新。
- 测试 6 个文件 / 98 项。

## 0.4.1 — 2026-12-31

- 修复 Host 版本握手：改用 `getState` 返回的运行时 `api` 标记（`HOST_API_VERSION = 2`）。旧 Host 缺少或低于该标记时，面板提示重载插件，Host 重载后重试 / 刷新即可恢复。
- 置顶协程：自身撤销触发的快照变化不再触发多余回扫；同轮失败项不再立即重试，剩余项全部失败即停止。
- 单个插槽注册失败只记录警告，不中断其余入口；清理陈旧筛选 / 管理状态与 React key 重复；修正「清除筛选」文案。
- 更新 Host 握手相关测试与文档；测试 6 个文件 / 81 项。

## 0.4.0 — 2026-12-31

- 标签增强：已有标签联想、「未加标签」筛选、多选批量添加标签、二次确认批量移出。
- 新增标签全局管理：重命名 / 删除标签；新增 Remote `sessionLater/renameTag`、`sessionLater/deleteTag`（共 6 个 Remote）。
- Host 版本探测与置顶失败后的「重试取消置顶」按钮。
- 拆分 Client 模块；包内 `test` / `typecheck` 自动构建 `dist/`；新增 GitHub Actions CI；`engines.dsh` 收紧为 `^0.4.0-rc.2`。
- 测试 6 个文件 / 81 项。

## 0.3.0 — 2026-12-31

- 新增标签：每会话最多 5 个、每个 1–24 个字符；规范化、大小写不敏感去重；随标记保存，移出时删除。
- 新增 Remote `sessionLater/setTags(sessionId, tags)`；面板支持行内标签编辑（联想、逗号粘贴、输入法保护、上限提示）。
- 搜索匹配标签；标签栏支持多选 AND、使用数量、20 个以上展开、清除筛选。
- 测试 6 个文件 / 72 项；新增 GUIDE、ARCHITECTURE 等文档。

## 0.2.0 — 2026-12-31

- 新增「关闭置顶功能」开关：开启后隐藏行内置顶按钮，经官方 `unpinSession` 取消已有置顶并撤销新置顶；关闭后恢复按钮，不恢复旧置顶。
- 开关以 `pinDisabled: true` 持久化；新增 Remote `sessionLater/setPinDisabled`；会话菜单的原生「置顶会话」仍显示的限制已写入文档。
- 审计加固：置顶撤销协调器（代数 / 脏标记 / 无进展保护）、Remote 未挂载错误态、刷新清除旧错误、`phase === 'ready'` 才算失效、英文 locale 回退、`error` 空态不显示空文案、可访问性改进；新增 `ARCHITECTURE.md`、`GUIDE.md` 并重写 README。
- 测试 6 个文件 / 60 项。

## 0.1.1 — 2026-12-31

- 图标改为书签（空心 / 琥珀色实心），避免与「自动化任务」的时钟重复。
- 热重载时若 locale 命名空间被占用，改用临时私有命名空间，避免旧文案残留。
- 补充发布检查清单、升级清单、市场条目与元数据。

## 0.1.0 — 2026-12-31

- 首个版本：Host JSON KV 持久化、Remote `getState` / `setLater`、行内书签、会话菜单、行尾徽标、侧栏「稍后」面板（排序、搜索、状态、打开与移出）、中英文案。
