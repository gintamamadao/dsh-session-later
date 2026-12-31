# DSH 升级检查清单 · dsh-session-later

每次升级 **DSH**（或本插件）后，按这份清单快速回归。
目标：约 5 分钟内确认「稍后」的标记、计数、行尾徽标、专属面板、打开会话与持久化都仍然可靠。

- 适用基线：DSH `0.4.0-rc.2`，插件 `0.4.1`（`engines.dsh: ^0.4.0-rc.2`）
- 环境要求：Node.js 22+、pnpm 11
- 升级前先记录：旧 DSH 版本 → 新 DSH 版本；插件版本 / 提交哈希；本机 profile 使用本地 `link:` 还是 npm 版本
- 升级前建议先读 DSH 的升级说明，并保留上一个可用的插件版本，方便回退
- 面向用户的操作步骤与常见问题见 [GUIDE.md](./GUIDE.md)；设计不变量、失败模式与完整 DSH 依赖契约见 [ARCHITECTURE.md](./ARCHITECTURE.md)；本清单用于逐项回归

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
- [ ] 全部 Vitest 测试通过（当前 6 个测试文件 / 81 项：存储与校验、真实 Cordis 宿主服务、视图模型、客户端状态、真实 Client bundle 的 jsdom 应用（含 React DOM 驱动置顶开关与重试、标签编辑/联想/筛选/批量/管理/输入法、Host 版本探测、Remote 未挂载错误态、英文 locale 回退、置顶失败/竞态/中途关闭/降级提示）、构建与打包契约）
- [ ] 构建产物包含当前实现的关键标识（以下命令应输出非零计数）：

  ```bash
  grep -c "session-later.bookmark" dist/client.js   # 书签菜单图标 key（若改回其它 key 请同步本清单）
  grep -c "uiWorkspace" dist/client.js              # 打开会话所需的注入
  grep -c "session_later" dist/store.js             # 持久化单元
  grep -c "setPinDisabled" dist/client.js           # 关闭置顶开关的 Remote
  grep -c "setTags" dist/client.js                  # 标签编辑的 Remote
  grep -c "dsl-tag-editor" dist/client.js           # 标签编辑区
  grep -c "renameTag" dist/client.js                # 标签全局重命名 Remote
  grep -c "deleteTag" dist/client.js                # 标签全局删除 Remote
  grep -c "dsl-bulk-bar" dist/client.js             # 批量操作栏
  ```

- [ ] 没有遗留未跟踪的 `.tgz`、缓存或调试文件

## 2. DSH 加载检查（约 1 分钟）

在 DSH 中（或让 Agent 通过插件管理器 / `cordis_inspect` 只读检查）：

- [ ] 插件管理器中 `include:dsh-session-later`（`dsh-session-later`）为 `enabled: true`、`fiberPhase: "active"`
- [ ] 插件重载 / 重新安装的结果为 `applied`，且没有与 `dsh-session-later` 相关的 warning
- [ ] **插件** 页显示 **稍后**，版本为 `0.4.1`（或本次升级后的版本），图标是书签（不是时钟），描述与 README 一致
- [ ] 侧栏「全局面板」列表中有「**稍后**」（书签图标，位于「插件市场」之后、「自动化任务」之前）；它不再与「自动化任务」的时钟图标重复
- [ ] 实时 Client Slots 检查（`cordis_inspect` `Slots.listSubTree`）：
  - `sidebar.workspaces.session.row.action`：`session-later` 处于 `archive`(100) 与 `pin`(200) 之间，`order: 150`，`active: true`；**默认（开关关闭）** 时原生 `pin`(order 200, priority 0) 仍是生效项，没有我们的 `pin` 影子项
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

### 3.5 标签（0.3.0 新增）

先标记至少两个会话（例如「整理发布清单」「另一个会话」）。测试后移出临时标签或恢复原状。

- [ ] 打开「稍后」面板：每行右侧（× 左侧）出现标签按钮，`title` / `aria-label` 为「编辑标签」；点击后在行下方展开编辑区，已有标签以 `#标签` 显示，输入框右侧显示 `0/5`；点击标签按钮不会打开该会话
- [ ] 输入「  #工作  」后回车（或输入「工作」后按逗号）：行内出现 `#工作`，`session_later.json` 对应条目出现 `"tags": ["工作"]`；提示与数量角标不变
- [ ] 先后输入「Work」「work」：只保留第一次写法（不区分大小写去重），不产生重复标签；一次粘贴「个人,  项目 」：两个标签一起加入；点击标签上的 × 立即移除
- [ ] 连续加到 5 个后再尝试添加第 6 个：出现「每个会话最多 5 个标签」，只保留已接受的标签，输入框禁用并显示「最多 5 个标签」；移除一个后可继续添加
- [ ] 输入超过 24 个字符、纯空白或只有 `#` 的标签：提示「标签需为 1–24 个字符，且不能包含控制字符」，不写盘；中文输入法选词时按回车不提交，组合结束后回车才提交
- [ ] 按 Esc 或点「完成」：编辑区收起，焦点回到该行的标签按钮；再次点击标签按钮可切换展开 / 收起
- [ ] 标签栏：位于搜索框下方，显示 `#工作 2` 等使用数量（数量多的在前）；点击标签筛选，再点取消；多选两个标签时只显示同时包含二者的会话（AND）；与搜索词叠加也是 AND；无匹配时显示「没有匹配的会话」+「清除筛选」，点击后清空搜索与标签选择
- [ ] 搜索框输入标签文本（如「个人」）可匹配带该标签的会话；标签栏超过 20 个标签时出现「展开全部」，展开后可「收起」
- [ ] 归档 / 失效行也可编辑标签；移出该会话后标签随条目一起消失，重新标记后为无标签状态；切换置顶开关、重复标记、多窗口刷新后标签保留
- [ ] 两个窗口同时打开面板：在一个窗口添加 / 移除标签，另一个窗口在通知或重新聚焦后同步（旧版窗口除外）
- [ ] 标签联想：编辑区下方显示当前已有且该会话尚未使用的标签；输入文字时按内容过滤；点击联想标签即添加，已应用的标签从联想中消失
- [ ] 「未加标签」：标签栏开头出现「未加标签 N」；点击后只显示没有任何标签的会话；再点一个具体标签会取消「未加标签」（互斥）；与搜索框叠加为 AND；「清除筛选」同时清空搜索、标签与未加标签
- [ ] 批量加标签：勾选多行 → 批量栏显示「已选 N 项」；输入标签回车后，所选会话都加上该标签（已含的跳过）；若所选中有会话已达 5 个标签，整批不执行并提示「有 N 个所选会话已达 5 个标签上限」；「清除选择」清空勾选
- [ ] 批量移出：点「移出所选」只进入确认态（按钮变「确认移出 N 项」、出现「取消」），此时会话仍在；再次确认后才移出，提示「已移出 N 项」并清空选择
- [ ] 管理标签：点标签栏末尾「管理标签」展开；「重命名」输入新名称并保存 / 回车后，所有会话中的该标签一起更新（不区分大小写；目标已存在时自动合并去重）；「删除」需二次确认（删除 → 确认删除），确认前不改动；在途按钮禁用，失败保留原状并提示

### 3.6 归档与失效（准备一个可安全归档的测试会话）

- [ ] 归档一个已标记会话后：它仍在「稍后」列表中，带「已归档」标签，且排在同组活跃会话之后；点击该行不打开会话，而是提示「该会话已归档；在侧栏恢复归档后可打开」；该行仍可键盘聚焦（`aria-disabled="true"`，不是原生 `disabled`）
- [ ] 在侧栏恢复归档后，该行可正常点击打开（标记未丢失）
- [ ] 手工制造失效项（仅在 DSH 停止时，备份后向 `session_later.json` 的 `items` 加一条不存在的 `sessionId`，再启动 DSH）：显示「已失效」、排最后、点击提示「对应的会话已不在 DSH 中」；可用 × 移出；测试后恢复备份 / 删除该测试项
- [ ] 面板对加载中、Host 不可用有明确提示；Host 不可用（Remote 尚未挂载）时不显示无效的「重试」按钮
- [ ] Remote 一直未挂载（Host 服务未激活）时，面板显示「稍后的标记暂时不可用」错误横幅（带原因），不显示「还没有稍后的会话」空态、不显示「正在读取稍后的会话」加载文案；会话菜单项为禁用态「稍后标记暂时不可用」，行内书签按钮禁用；面板没有「重试」按钮（无 api 时重试无效）。若之后服务出现，面板应自动恢复（无需刷新页面）
- [ ] Host 的 `getState` 结果缺少 `api`，或 `api` 低于 `HOST_API_VERSION`（当前 `2`）时，面板显示「Host 服务版本过旧，请重载插件以更新 Host 服务」；菜单项禁用；Host 重载后「重试」或 focus 刷新成功即恢复（无需刷新页面）。注意：不要在 Client 上检查 Host 对象是否某个方法是函数——Client 的 `remote.sessionLater` 方法表由 Client 自己的 descriptor 安装，旧 Host 也会通过
- [ ] Host 已连接但某次读取/写入失败：横幅显示错误可关闭；随后一次成功刷新（切回窗口 / 另一窗口变更通知）后旧错误横幅消失

### 3.7 多窗口与热重载

- [ ] 打开同一 Host 的第二个页面 / 窗口：在一个窗口标记或移出后，另一个窗口的计数、行尾书签与列表在窗口获得焦点或收到 `BroadcastChannel` 通知后同步更新
- [ ] 修改源码并重新构建，经 HMR 重新加载后：入口与插槽仍在、状态不丢、旧文案不残留；卸载再重新应用不会报重复注册或重复 id

### 3.8 关闭置顶功能（0.2.0 新增，测试后恢复原置顶）

先记录当前的置顶会话（侧栏带图钉标记的行，或读取 `<DSH_HOME>/storages/workspace.json` 的 `pinnedSessionIds`），测试后按原样恢复。

- [ ] 打开「稍后」面板，顶部出现「**关闭置顶功能**」开关卡片（标题、说明与 `role="switch"` 开关；关闭时 `aria-checked="false"`）；它应显示在空态与非空态、加载完成后均可见
- [ ] 开关关闭时：会话行悬停仍显示原生置顶按钮；右键 / `⋯` 菜单「置顶会话」正常；已有的置顶会话说保持置顶
- [ ] 点击开关开启：开关变蓝（`aria-checked="true"`），提示「已关闭置顶功能」；`session_later.json` 的 `global` 写入 `"pinDisabled": true`；侧栏该会话行悬停时 **置顶按钮消失**（归档 + 书签仍在，顺序/布局紧凑）
- [ ] 已有置顶会话被自动取消置顶：`workspace.json` 的 `pinnedSessionIds` 清空，侧栏置顶图钉标记消失；`session_later.json` 里的稍后标记不受影响
- [ ] 开关开启期间在会话菜单里点击原生「置顶会话」：原生置顶会短暂生效，但客户端监听器应立即自动取消置顶并提示「置顶已关闭，已自动取消置顶」；最终 `pinnedSessionIds` 为空、被置顶会话不再停留在置顶区
- [ ] 刷新页面 / 重启 DSH 后开关仍为开启（`pinDisabled: true` 持久化），置顶按钮保持隐藏，已有置顶不恢复
- [ ] 再次点击开关关闭：开关变灰（`aria-checked="false"`），提示「已恢复置顶功能」；`pinDisabled` 从状态中移除；会话行悬停的置顶按钮恢复，菜单置顶可正常使用；之前被取消的置顶不会自动恢复（需手动重新置顶，测试后恢复原置顶）
- [ ] 多窗口：在一个窗口开启 / 关闭后，另一个窗口的开关状态、行内置顶按钮与置顶列表同步变化
- [ ] 已知限制确认（不是回归）：开关开启期间，会话菜单里的「置顶会话」项仍然可见（DSH 0.4.0-rc.2 没有公开 API 移除其它插件的原生菜单项）；点击后由监听器撤销。该限制已写入 README、locale 描述与本清单
- [ ] 置顶撤销失败路径（可用故障注入测试或临时让 `unpinSession` 失败）：开关仍保持开启并持久化、置顶保留、只尝试一轮（不出现短时间内反复调用/热循环），提示「取消置顶失败: …」；只要仍有置顶未取消，开关下方显示「仍有 N 个置顶未取消」与「重试取消置顶」；恢复服务后点该按钮应成功取消置顶，提示与按钮消失
- [ ] 置顶撤销竞态：开启开关时若 `unpinSession` 尚未返回就再次出现新置顶，放行后新置顶也应被撤销，并提示「置顶已关闭，已自动取消置顶」；撤销进行中关闭开关后，插件不得再为之后的置顶发送 `unpinSession`（已发出的单次请求可能仍完成，属预期）；再次开启可重新隐藏置顶按钮并撤销置顶
- [ ] 置顶策略降级：若 `pin` 占位器注册失败或 `workspaces.list.subscribe` 不可用，出现一次「置顶策略未能完全生效，请检查 DSH 版本兼容性」提示，面板/标记功能不崩溃；`pinnedSessionIds` 读不到时提示「置顶服务暂时不可用」而不是当作空列表
- [ ] Host 版本握手：让 Client 新于 Host（如新增 Remote 后只刷新 Client）时，面板显示「稍后的标记暂时不可用 — Host 服务版本过旧，请重载插件以更新 Host 服务」而非空态/逐次调用失败；重载 Host 后点「重试」（或窗口重新聚焦）恢复，无需刷新页面
- [ ] 可访问性：开关有 `role="switch"`、`aria-checked` 与 `aria-describedby`（指向说明文字 id）；在面板中用 × 移出某行后，键盘焦点回到面板标题而不是落到页面 `<body>`
- [ ] 英文界面热重载：若 locale 字典注册被旧命名空间占用，且 DSH 当前语言为英文，侧栏入口显示 `Later`、面板与开关文案为英文，不得回退成中文

## 4. 数据、隐私与边界（约 2 分钟）

- [ ] 首次标记后出现 `<DSH_HOME>/storages/session_later.json`（当前机器上为 `~/.dsh/storages/session_later.json`），结构形如（带标签的条目会多出 `"tags": ["工作"]`）：

  ```json
  {
    "unit": { "name": "session_later", "version": 1 },
    "global": { "version": 1, "items": [{ "sessionId": "…", "markedAt": 1798679440820 }] },
    "tables": {}
  }
  ```

  只包含 `sessionId` 与 `markedAt`（以及可选的用户标签 `tags: string[]` 与置顶开关 `pinDisabled: true`）；不包含标题副本、会话正文、消息、DSH 侧标签/备注、工作区内容或路径。
- [ ] 重启 DSH 后，已标记会话仍在「稍后」列表中（测试后移出，恢复干净状态）
- [ ] 标记 / 移出不会写入会话日志，不改变会话内容；开关关闭时不调用 `pinSession` / `unpinSession`，任何情况下都不调用 `archiveSession` / `unarchiveSession` / `sessionStatus`；归档与未读状态保持原样。**唯一例外**：主动开启「关闭置顶功能」时，插件会经官方 `unpinSession` 取消置顶（并撤销开启期间的新置顶），关闭开关不会自动恢复
- [ ] 插件不发起网络请求、不加遥测；跨窗口只发同源 `BroadcastChannel` 的 `'changed'` 通知，数据始终以 Host 的 `getState` 为准
- [ ] 开启「关闭置顶功能」时，插件只读取客户端的 `pinnedSessionIds` 并调用官方 `remote.workspace.unpinSession({ sessionId })`；不会直接改写 `workspace.json`，不修改 `workspaces` / `remoteAccess` 等服务，也不注入 CSS 隐藏原生菜单
- [ ] 损坏保护：在 DSH 停止时备份 `session_later.json`，把文件改成非法 JSON、未知 `version`、重复 `sessionId` 或负数 `markedAt` 后启动 DSH：Host 的 `sessionLater` 服务不应激活，文件保持原样不被清空或覆盖；恢复备份并重启即可。若前端抢在 Host 之前渲染，应显示「稍后的标记暂时不可用」而不是空列表
- [ ] 存储写入失败（可在测试中用只读目录 / 故障注入模拟）：前端保留旧状态并提示错误，不崩溃、不重试死循环
- [ ] 若 `unpinSession` 调用失败（权限不足、服务缺失等）：开关状态仍按 Host 持久化结果为准，面板/Toast 显示「取消置顶失败」或「置顶服务暂时不可用」，不崩溃、不热循环重试；开关下方出现「仍有 N 个置顶未取消」与「重试取消置顶」，恢复后点重试可取消；日志中不应出现凭据或会话正文
- [ ] 标签写入失败或并发提交（可在测试中让 `setTags` 失败 / 连续点击）：保留修改前的标签，面板横幅 / Toast 显示原因，不崩溃；同一会话在途时不能重复提交（输入与 × 禁用）
- [ ] 标签损坏保护：在 DSH 停止时备份 `session_later.json`，把某条目的 `tags` 改成非数组、含空串/超长字符串、超过 5 个或大小写不敏感重复后启动 DSH：Host 不应激活，文件保持原样；恢复备份并重启即可
- [ ] 旧数据兼容：用不含 `tags` 字段的旧 `session_later.json` 启动，面板正常显示且可继续加标签；升级 0.3.0 后刷新所有窗口（旧客户端写入会丢失 `tags`）
- [ ] 禁用或卸载插件：入口、菜单、徽标消失，会话本身不受影响；`session_later.json` 不被自动删除；重新启用后恢复

## 5. 升级后重点检查的 DSH 契约

以下都是本插件依赖的点。升级后如出现异常，优先对照官方包源码 / README / `cordis_inspect` 检查：

- [ ] `src/client.ts` 的 `inject` 仍为 `['slots', 'remote', 'locale', 'contextMenus', 'uiWorkspace', 'workspaces']`；`ctx.uiWorkspace.openSession(sessionId)` 仍会打开会话并切回 `conversation` 主面板（缺少 `uiWorkspace` 时 apply 能成功，但点击面板行会抛错）；`ctx.workspaces.list.getSnapshot().pinnedSessionIds` 与 `.subscribe(listener)` 仍可用（置顶开关监听器依赖）。`remote.workspace` **不在** `inject` 中，只是可选依赖；缺失时 `unpinSession` 拿不到，插件提示「置顶服务暂时不可用」而不崩溃
- [ ] `ctx.plugin({ inject: ['remote.sessionLater'], apply })` 在服务永不出现时 `fiber.await()` 仍会 settle；插件必须能在此时检测到 `remoteAttached === false` 并进入 `error`（不能永久 loading）。若 DSH 改了 `fiber.await()` 语义（例如永不 settle），需改为额外超时/探测并同步本清单与 `ARCHITECTURE.md`
- [ ] 客户端状态镜像语义未变：一次成功的 `refresh()` 会清除旧的 `lastError`；`sessions.phase` 仅 `ready` 才参与「失效」判断（未来若新增 `error`/`loading` 等 phase 仍按未知处理）；`pendingInteraction` 是对象或 `undefined`
- [ ] Client Slots 仍存在且语义未变：`sidebar.workspaces.session.row.action`（list，root，owner props `{ sessionId, displayTitle }`，hoverless 设备隐藏）、`sidebar.session.row.trailing`（list，非交互，owner props `{ sessionId }`）、`sidebar.panellist`（owner props `{ size, active }`）、`sidebar.panellist.trailing`（owner props `{ wide, active }`，渲染在面板按钮内部、不可放交互元素）、`main`（keyed）、`contextMenu.icon`（keyed）
- [ ] Slot 列表的 id/priority 影子规则未变：同一 list slot 中相同 `id` + 相同 `priority` 的重复注册会抛错；同一 `(slot,id)` 可注册不同 priority，**priority 数值最低者渲染**；释放更高优先（更小数值）的注册后原生项恢复。置顶占位器依赖此规则：`id: 'pin', order: 200, priority: -1` 覆盖原生 `id: 'pin', order: 200, priority: 0` 并渲染 `null`，开关关闭时必须 dispose 才能恢复原生置顶按钮
- [ ] 这些插槽仍传入标准 props：`useSessions`、`useWorkspaces`、`useSessionStatus` 等 snapshot hooks。实际字段形状：
  - `useSessions(s => s)`：`{ phase, byId: { [id]: { id, displayTitle, title?, cwd?, updatedAt, running?, blank?, origin?, … } } }`。`displayTitle` 始终存在（标题 → 项目目录名 → 会话 id），`title` 可能缺失；空白会话 `blank` 时侧栏不一定显示行
  - `useWorkspaces(s => s)`：`{ items: [{ workspaceId, title, path, sessionIds, … }], archivedSessionIds, pinnedSessionIds, phase, … }`
  - `useSessionStatus(s => s)`：`Map<sessionId, { running: boolean, pendingInteraction?: object, completionUnread?: boolean, … }>`。DSH 0.4 的 `pendingInteraction` 是对象或 `undefined`（不是布尔值）；`view.ts` 用 truthy + 非 `false` 判断
  - 若其中字段变化：`src/view.ts` 的 `buildRows` 会降级（标题为空、状态不显示、归档/失效判断失效）；需按新契约更新并补 `test/view.test.ts`
- [ ] `ctx.contextMenus.register({ id, target: 'session', order, resolve })` 仍可用；`resolve({ sessionId }, signal)` 返回 `{ id, label, icon: { key }, run }` 数组；`ctx.contextMenus.notify(text, ok)` 仍弹出 toast；菜单项仍显示在置顶/重命名等原生动作之间
- [ ] 会话菜单的原生置顶项仍由 `dsh-client-ui-workspace` 以 `target: 'session', id: 'session.pin'` 注册，且 `ctx.contextMenus.register` 仍对同一 `target + id` 去重、没有删除其它 provider 的公开 API。若未来 DSH 提供官方移除/隐藏原生菜单项的能力，应将置顶开关改为隐藏该项，并移除“菜单仍显示”的限制说明
- [ ] `ctx.locale.register(ns, { zh, en })` 仍返回 disposer，并对重复的 `ns + locale` 抛错；`ctx.locale.bind(ns)` 返回的翻译函数未命中时返回 key。`apply` 在基础命名空间被旧热重载占用时会注册临时私有命名空间，`tr` 未命中时回退到内置 `DICT`
- [ ] 语言回退依赖 `ctx.locale.getLocale()`（或 `getSnapshot()`）返回 `{ active, locales, revision }`；`active` 为 `zh*` 时回退中文，其它回退英文。若 DSH 改了快照字段名或 `active` 不再是语言码，需更新 `src/client.ts` 的 `fallbackLang` 并在 jsdom fake 中同步（当前 fake 提供 `getLocale/getSnapshot`）
- [ ] `ctx.remote.$mount(contribution)` 仍接受 `{ package, descriptors }`；客户端描述符 id 为 `sessionLater/getState`、`sessionLater/setLater`、`sessionLater/setPinDisabled`、`sessionLater/setTags`、`sessionLater/renameTag`、`sessionLater/deleteTag`，`namespace`/`service` 均为 `sessionLater`；Host 方法返回 `{ ok: true, value }` / `{ ok: false, error }`；卸载函数可释放
- [ ] `sessionLater/setTags(sessionId, tags)` 仅允许已标记会话，替换该条目的完整标签数组并返回 `LaterState`；`tags` 为字符串数组、最多 5 个、每个 1–24 个码点；Host 负责规范化（NFC、trim、去 `#`、合并空白）与大小写不敏感去重；状态载荷中 `LaterItem.tags?: string[]` 可选、空列表省略，`LaterState.version` 仍为 `1`
- [ ] `sessionLater/renameTag(from, to)` 与 `sessionLater/deleteTag(tag)` 在所有条目上原子执行（不区分大小写匹配；重命名到已有标签时去重；来源不存在为 no-op）；返回完整 `LaterState`；任一失败不产生部分写入
- [ ] Host 的 `getState` 返回 `{ ...LaterState, api: 2 }`（`api` 为运行时字段，不落盘）；Client 的 `remoteApi.getState` 检查 `api >= HOST_API_VERSION`，否则抛 `hostOutdated` 让 `refresh()` 进入 error。老 Client 会忽略 `api`，新 Host 向后兼容
- [ ] 官方工作区 Remote 仍可通过 `ctx.get('remote.workspace')` / `ctx.remote.workspace` 访问：`unpinSession({ sessionId })` 返回 RemoteResult（`{ ok: true, value: { pinnedSessionIds } }` 或 `{ ok: false, error }`），成功后会更新 `ctx.workspaces.list` 的 `pinnedSessionIds`。注意它不是 `inject` 项，只是尽力获取的官方可选能力
- [ ] Host 侧仍通过 `exports['./typert']` 提供 `TYPERT`（`package: 'dsh-session-later'`、`face: 'host'`、`invocations` 为六个方法描述符），`SessionLaterService` 继承 `TypertRemoteService` 并在构造后由 `Remote(name)` 初始器在原型上注册标记
- [ ] Host 侧 `static inject = ['storage', 'storage.backend.json', 'typert']` 仍有效；`ctx.storage.backend.get('json')` 返回带 `kv.open()` 的后端；JSON KV 单元描述符 `{ name: 'session_later', version: 1, tables: [], hasGlobal: true }` 可打开；`unit.loadAll()` / `setGlobal()` / `close()` 存在；`Service.init` 仍会被 Cordis 调用；全局状态允许可选 `pinDisabled: boolean`（旧数据无此字段仍须可读）
- [ ] 依赖包版本与 DSH 运行时匹配：`@deepseek-ai/cordis@4.3.0`、`@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2`、`zod@4.6.6`（均为运行时依赖；Host 通过 `tsc` 输出 ESM，未打包进 bundle）；`react` 仍是 Client 的 external，不能打进 `dist/client.js`
- [ ] `package.json` 的 `exports` 仍包含 `.`、`./client`、`./typert`、`./locale/*.json`、`./icon`、`./package.json`；`dsh.bundle.patch` 与 `dsh.client`（`platform: 'web'`、`immediately: true`、`inject` 列表）仍被 DSH 识别
- [ ] `engines.dsh`（当前 `^0.4.0-rc.2`，仅在 0.4.0-rc.2 实测）仍覆盖新版本；DSH 进入新版本线（例如 0.5+）时更新范围并完整回归
- [ ] 主题 token 仍存在：`--dsw-alias-bg-base`、`-bg-layer-1`、`-bg-layer-2`、`-border-l1/-l2`、`-brand-primary`、`-label-primary/-secondary`、`-state-error/success/warn-primary`；若更名，外观会降级但不影响功能，需按新 token 修正
- [ ] `ctx.effect` / `ctx.slots.inject` / `ctx.on` 等清理语义未变：插件卸载、HMR 重载后所有插槽、context menu 项、Remote 挂载、`BroadcastChannel`、`window` 焦点监听与 locale 字典都被释放，重新 `apply` 不报重复注册；卸载还会使置顶协程的 `pinGeneration` 失效并释放 blocker/watcher，不留下悬挂的 `unpinSession` 后续调用
- [ ] 新增 Host Remote 方法后：仅热重载 Client 会得到 404（Host 仍是旧定义）；必须重新启用/重载插件条目（如 `plugin_manager set_plugin` 重新启用同一条目）或重启 DSH，再验证 Remote 调用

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
| 打开「关闭置顶功能」开关但会话行置顶按钮仍在 | 置顶占位器是否以 `id: 'pin'`、`priority: -1` 成功注册（`cordis_inspect` 查 `sidebar.workspaces.session.row.action` 的有效项）；若同优先级注册会抛重复错误；插件是否已加载最新构建；是否出现「置顶策略未能完全生效」提示 |
| 开关开启后已有置顶没有取消或只取消了一部分 | `ctx.workspaces.list.getSnapshot().pinnedSessionIds` 是否仍有值；`ctx.get('remote.workspace').unpinSession` 是否可用并返回 `ok: true`；查看「取消置顶失败」/「置顶服务暂时不可用」提示与宿主日志；`pinDisabled` 是否已写入 `session_later.json`。失败后无进展保护会停止重试：修复服务后关闭再开启开关以重试 |
| 开启后出现「置顶策略未能完全生效，请检查 DSH 版本兼容性」 | 置顶占位器或 `workspaces.list` 监听不可用：核对原生 `pin` 是否仍为 `order: 200, priority: 0`、插槽 list 的「同 id 同 priority 抛错 / 最低 priority 渲染」规则是否变化、`ctx.workspaces.list.subscribe` 是否存在；其它标记功能不受影响 |
| 面板错误横幅在 Host 恢复后仍不消失 | 一次成功的 `store.refresh()` 应清除 `lastError`；检查刷新是否真的发生（窗口 focus / BroadcastChannel / 重试）；若无 api 则不会刷新 |
| Remote 未挂载时面板一直显示加载或空态 | `namespaceFiber.await()` 后是否检查 `remoteAttached` 并 `store.fail`；`phase === 'error'` 且为空时是否走「仅错误横幅」分支；`canRetry()` 是否在无 api 时返回 false |
| 关闭开关后原生置顶按钮没有恢复 | 置顶占位器是否已释放（`pinDisabled` 变为移除 / false 时 `removePinBlocker`）；检查 `sidebar.workspaces.session.row.action` 是否只剩原生 `pin`；必要时刷新页面或重载插件 |
| 关闭置顶期间会话菜单里仍有「置顶会话」 | 预期限制：DSH 没有公开 API 移除原生会话菜单项；选择它会被监听器立即取消并提示「置顶已关闭，已自动取消置顶」。若未被取消，检查 `workspaces.list.subscribe` 与 `remote.workspace.unpinSession` |
| 开启置顶开关后之前被取消的置顶没回来 | 预期行为：关闭开关只恢复置顶能力，不恢复被取消的置顶；需要手动重新置顶 |
| 标签按钮点了没反应或一直不可用 | 面板 `phase` 是否 `ready`；该会话是否在 `pending`；Host 是否已重载含 `setTags` 的新版本（新增 Remote 后仅刷新 Client 会 404）；确认构建产物含 `setTags` 与 `dsl-tag-editor` |
| 标签保存失败或提示「未标记为稍后」 | 看 Toast / 横幅信息（字符限制、最多 5 个、未标记会话）；确认会话仍在「稍后」中（可能已在另一窗口被移出）；检查 Host 日志与 `session_later.json` 的 `tags` |
| 标签筛选结果不对 | 多选标签是 AND（需同时包含）；搜索词与标签也是 AND；「未加标签」与具体标签互斥；已不存在的标签会被忽略；确认没有被旧版窗口写丢 `tags` |
| 面板提示「Host 服务版本过旧，请重载插件以更新 Host 服务」 | Client 已更新而 Host 仍是旧代码（`getState` 结果没有足够的 `api` 标记）。在插件页重载本插件或重启 DSH；重载后点「重试」或重新聚焦窗口即恢复，不要把 Host 降级 |
| 批量加标签整批没生效 | 是否有选中的会话已达 5 个标签上限（会整批不执行并提示数量）；批量操作是逐条 `setTags`，部分失败看各条 Toast / 横幅；先减少所选或移除旧标签 |
| 标签重命名 / 删除没反应或报错 | 是否处于 `tagPending`（在途时禁用）；新名称是否合法（1–24 字符、无控制字符）；看 Toast/横幅原因；`renameTag`/`deleteTag` 与 Host 版本是否匹配 |
| 置顶失败后看不到「重试取消置顶」 | 仅当开关开启且 `workspaces.pinnedSessionIds` 仍有值时显示；检查 `useWorkspaces` 快照是否更新（窗口重新聚焦/通知）；必要时关闭再开启开关 |
| 开关状态与其它窗口不一致 | `BroadcastChannel` 或窗口 focus 刷新是否触发 `store.refresh()`；Host 的 `pinDisabled` 是否已持久化；检查 `setPinDisabled` Remote 是否成功返回 |

## 7. 回退方式

- 需要回退时，切回上一个可用的插件版本（Git 历史或 npm 版本），重新 `pnpm build` 后在 DSH 中重载插件（`set_plugin` 启用同一条目，或重新安装）；必要时完全退出并重启 DSH。
- 只想临时停用：在 DSH 中禁用 / 卸载插件即可移除全部入口与菜单；会话本身不受影响，`session_later.json` 不会被自动删除，重新启用后标记恢复。若「关闭置顶功能」曾开启，禁用/卸载插件后会恢复原生置顶按钮，但已被取消的置顶不会自动恢复（需重新置顶）。
- 若置顶开关本身出现异常：先在「稍后」面板把它关闭（或按上法禁用插件）即可恢复原生置顶按钮；不要手动改写 `workspaces` 的内部状态。
- 想清空所有「稍后」标记：优先在面板中逐项移出；或停止 DSH 后备份并删除 `<DSH_HOME>/storages/session_later.json`（下次写入会从空状态开始）。**不要在 DSH 运行时直接编辑该文件。**
- 若 DSH 降级后与本插件不兼容：先禁用 / 卸载本插件，保留数据文件；回退到兼容的插件版本后再启用。
