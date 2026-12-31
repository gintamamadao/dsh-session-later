# dsh-session-later（稍后 / Later）

DeepSeek Harness（DSH）的轻量“稍后”插件：把想以后再回的会话手动标记为「稍后」，在侧栏专属的「稍后」面板里集中找回。默认与置顶、归档、未读三种原生状态互相独立，不占有限的置顶位，也不改动会话内容；面板顶部另有一个可选的「关闭置顶功能」开关，只在你主动开启时通过官方接口取消原生置顶（见下文）。

## 安装与启用

当前为本地开发安装：在 DSH 的 **插件** 页点击「添加插件」，选择本包所在目录 `packages/dsh-session-later`；或在对话中让 Agent 通过插件管理器安装该目录。

发布到 npm 后（版本号以 `package.json` 为准）：

```bash
dsh plugin --profile <profile> add dsh-session-later
```

也可以在 **插件 → 添加插件** 中搜索 `dsh-session-later` 安装。安装后刷新页面或重启 DSH 即可：侧栏会话行悬停出现书签按钮，左侧「全局面板」列表出现「**稍后**」入口（书签图标，与「自动化任务」的时钟图标不同）。

## 使用说明

### 标记为稍后

- **悬停会话行**：在侧栏任意会话行悬停时，归档与置顶按钮之间出现书签按钮；未标记为灰色空心，点击后变为琥珀色实心，并提示「已标记为稍后」。
- **会话菜单**：右键会话（或会话行的 `⋯` 菜单），在「置顶会话」之后选择「**标记为稍后**」。
- 已标记的会话在行尾时间标签之后显示一枚非交互的琥珀色书签；侧栏「稍后」入口显示数量角标（折叠侧栏时显示小圆点）。
- 重复标记是幂等的：不会重复计数，也不会改变首次标记时间。

### 在「稍后」面板里找回

- 点击侧栏「**稍后**」打开专属面板。列表显示标题、工作区、最近活动时间（无活动时间时显示「标记于 …」）与状态标签：运行中、等待交互、有新动态、已归档、已失效。
- 默认排序：活跃会话在前、其次已归档、最后已失效；同组内按最近活动时间倒序。
- 支持按标题或工作区搜索（不区分大小写）；无匹配时可一键清除搜索。
- 点击某行打开该会话并切回对话视图；**标记仍然保留**，重新打开面板仍能看到。归档或失效行不可打开，点击会用提示说明原因（仍可键盘聚焦）。

### 移出稍后

- 点击行内书签按钮或菜单里的「**移出稍后**」，提示「已移出稍后」。
- 在面板每行尾部点击 × 也可移出；最后一项移出后回到空态，计数角标与行尾书签同步消失。

### 关闭置顶功能（可逆开关）

「稍后」面板顶部的「**关闭置顶功能**」开关可以暂时收起原生置顶：

- **开启后**：会话行悬停区的原生置顶按钮被隐藏（归档与书签按钮保留），已有的置顶会话会被自动取消置顶；此后任何置顶尝试（例如从会话右键 / ⋯ 菜单选择「置顶会话」）都会被立即取消，并提示「置顶已关闭，已自动取消置顶」。
- **关闭后**：原生置顶按钮恢复，之后可以正常置顶；之前被取消的置顶不会自动恢复，需要手动重新置顶。
- **持久化**：开关保存在同一份 `session_later` 状态中（开启时写入 `pinDisabled: true`），跨重启保留，并在同一 Host 的多个窗口间同步。
- **已知限制**：当前 DSH 没有公开 API 移除其它插件注册的会话菜单项，因此关闭期间会话菜单里的「置顶会话」仍会显示，但点击后会被立即撤销；会话行里的置顶按钮会被完全隐藏。

### 语义

- **手动清单，不是时间型 Snooze**：打开会话不会清除标记，不到点自动出现，也不发送提醒；只有手动移出才会消失。
- **不改变归档 / 未读；默认不改变置顶**：标记是插件自有状态，不会调用 DSH 的 `archiveSession` / `sessionStatus`，也不会改写会话日志。开关关闭时不会调用 `pinSession` / `unpinSession`；只有在你主动开启「关闭置顶功能」时，插件才会经官方 `remote.workspace.unpinSession` 取消置顶（并在开启期间撤销新的置顶），关闭开关不会自动恢复这些置顶。
- **归档与失效**：已归档的会话仍留在列表并标注「已归档」，在侧栏恢复归档后可打开；已从 DSH 消失的会话显示「已失效」，可手动移出。
- **多窗口**：同一桌面的多个窗口通过同源 `BroadcastChannel` 互相通知刷新（窗口重新获得焦点时也会刷新），每次状态仍以 Host 为准。

## 隐私与数据

- **只保存标记与一个开关**：按会话 ID 记录 `{ sessionId, markedAt }`，并可选保存置顶开关 `pinDisabled: true`（关闭时不写入）。它们保存在本机 DSH 数据目录的 JSON KV 存储单元 `session_later`（当前机器上对应 `<DSH_HOME>/storages/session_later.json`）。
- **不保存会话内容**：不保存正文、标题副本、消息、工作区路径、标签或备注；不读取聊天历史，不写会话日志。
- **不联网、无遥测、无模型调用**：不发起网络请求，不上报使用情况，不产生模型费用；跨窗口通信只限同源 `BroadcastChannel`，且只发送一个 `'changed'` 通知。开启「关闭置顶功能」时插件会读取 DSH 客户端已有的 `pinnedSessionIds`，并调用官方 `remote.workspace.unpinSession` 取消置顶；不会修改置顶之外的任何 DSH 状态。
- **本机范围**：标记只在当前机器的 DSH 数据目录中，不跨设备或账号同步；清空该文件或整个数据目录会丢失标记。插件被禁用/卸载时数据不会被自动删除，重新启用后恢复。
- **损坏保护**：存储数据损坏或版本未知时 Host 拒绝激活并保持原数据不动，不会静默清空；修复或删除数据文件需在 DSH 停止时进行。

## 已知限制

- 手动清单：没有定时自动出现、提醒、优先级、标签、备注、手动拖拽排序、撤销或批量操作；v1 只覆盖标记/取消、专属面板、搜索、状态展示、移出与「关闭置顶功能」开关。
- 「关闭置顶功能」开启时，会话菜单中的原生「置顶会话」项仍会显示（DSH 未提供移除其它插件菜单项的公开 API），选择后会被立即取消并提示；只有会话行的置顶按钮会被隐藏。关闭开关不会恢复之前已取消的置顶。
- 归档会话不能直接从「稍后」面板打开，需先在侧栏恢复归档；失效会话只能移出（参考升级清单中的归档/失效回归项）。
- 标题与状态（运行中 / 等待交互 / 有新动态 / 已归档 / 已失效）来自 DSH 客户端快照（`useSessions`、`useWorkspaces`、`useSessionStatus`）；若 DSH 升级改变这些字段，对应状态可能暂不显示，但标记与移出仍可用（见 `UPGRADE-CHECKLIST.md`）。
- 已按 DSH 主题 token 编写浅色/深色样式；实机验证以桌面宽度和浅色主题为主，深色主题、极窄窗口与超长列表滚动需回归确认。
- 需要 DSH `^0.4.0-rc.1`（当前在 0.4.0-rc.2 Desktop/macOS 上实测）；DSH 进入新版本线时需更新 `engines.dsh` 并完整回归。

## 开发

需要 Node.js 22+、pnpm 11；仓库只有一个根锁文件 `pnpm-lock.yaml`。

```bash
pnpm install --frozen-lockfile
pnpm typecheck
pnpm build
pnpm test            # 先构建 dist/，再跑全部 Vitest 测试
pnpm test:later      # 仅构建并测试本插件
```

`dist/` 由 `scripts/build-package.mjs` 生成（Host 用 `tsc`，Client 用 esbuild 并包装成 `window.__ModuleLoader__.load`），不入库；不要手改或提交。运行时依赖为 `@deepseek-ai/cordis@4.3.0`、`@deepseek-ai/dsh-typert-protocol@0.4.0-rc.2` 与 `zod@4.6.6`；React 由 DSH 客户端提供，不打进 bundle。

测试不依赖网络或真实会话：`test/store.test.ts` 覆盖存储与校验，`test/host-service.test.ts` 在真实 Cordis 上下文激活 Host 服务，`test/view.test.ts` 覆盖列表模型，`test/client-store.test.ts` 覆盖客户端状态队列，`test/client-apply.test.ts` 在 jsdom 中加载真实构建的 Client bundle，`test/artifacts.test.ts` 校验包与构建契约。

主要文件：

- `src/index.ts`：Host 服务（`SessionLaterService`），通过 DSH JSON KV 持久化并暴露 `sessionLater/getState`、`sessionLater/setLater` Remote。
- `src/store.ts`：JSON KV 单元、串行写入、损坏保护与数量上限。
- `src/typert.ts`：Host Remote 定义（`./typert` 导出）。
- `src/client.ts`：Client 入口（插槽、面板、书签按钮、右键/⋯ 菜单、徽标、Remote 挂载、locale 回退与「关闭置顶功能」策略）。
- `src/later-client-store.ts`：客户端状态镜像与串行请求队列。
- `src/view.ts`：面板纯视图模型（状态、排序、搜索、相对时间）。
- `src/shared.ts`：协议常量、状态类型与校验。

变更记录见 [CHANGELOG.md](./CHANGELOG.md)，架构、健壮性与 DSH 依赖/兼容策略见 [ARCHITECTURE.md](./ARCHITECTURE.md)，DSH/插件升级回归清单见 [UPGRADE-CHECKLIST.md](./UPGRADE-CHECKLIST.md)，仓库维护与发布流程见 [AGENTS.md](../../AGENTS.md)。

## License

MIT。详见 [LICENSE](./LICENSE)。
