/**
 * dsh-session-later · Client half
 *
 * Surfaces one plugin-owned "Later" mark in four places. The bookmark metaphor
 * follows "save for later" (read-later) and deliberately avoids the clock
 * already used by the Schedules panel:
 *   - the Session row hover strip (a bookmark toggle),
 *   - the Session context menu,
 *   - the non-interactive row badge (amber bookmark),
 *   - a global sidebar panel with a count and a dedicated list.
 *
 * The Host owns the state; this bundle only mirrors it over `ctx.remote.sessionLater`.
 */
import React from 'react'
import {
  MAX_TAG_LENGTH,
  MAX_TAGS_PER_SESSION,
  PANEL_ID,
  PACKAGE_NAME,
  REMOTE_NAMESPACE,
  normalizeTagList,
  normalizeState,
  normalizeTagText,
  type LaterState,
} from './shared.js'
import {
  LaterClientStore,
  errorMessage,
  type LaterApi,
  type LaterClientSnapshot,
} from './later-client-store.js'
import {
  buildRows,
  collectTags,
  filterRows,
  formatRelative,
  type LaterRow,
} from './view.js'

const h = React.createElement
const NS = REMOTE_NAMESPACE
const BOOKMARK_MENU_ICON_KEY = 'session-later.bookmark'

type Translate = (key: string) => string | undefined
type Lang = 'zh' | 'en'

const DICT: Record<Lang, Record<string, string>> = {
  zh: {
    __lang: 'zh',
    navTitle: '稍后',
    panelTitle: '稍后',
    panelSubtitle: '手动留到以后再看的会话会一直在这里，只有移出才会消失。',
    countUnit: '{count} 个稍后的会话',
    loading: '正在读取稍后的会话…',
    loadError: '稍后的标记暂时不可用',
    retry: '重试',
    emptyTitle: '还没有稍后的会话',
    emptyHint: '在侧栏会话行悬停点击书签，或在会话菜单选择「标记为稍后」。',
    searchPlaceholder: '搜索标题、工作区或标签…',
    searchLabel: '搜索稍后的会话',
    noMatches: '没有匹配的会话',
    clearSearch: '清除搜索',
    markLater: '标记为稍后',
    unmarkLater: '移出稍后',
    markedToast: '已标记为稍后',
    unmarkedToast: '已移出稍后',
    operationFailed: '稍后标记更新失败',
    unavailable: '稍后标记暂时不可用',
    saving: '正在更新…',
    laterBadge: '已标记为稍后',
    running: '运行中',
    waiting: '等待交互',
    unread: '有新动态',
    archived: '已归档',
    missing: '已失效',
    archivedHint: '该会话已归档；在侧栏恢复归档后可打开',
    missingHint: '对应的会话已不在 DSH 中',
    removeFromLater: '移出稍后',
    workspaceUnknown: '未归入工作区',
    untitled: '未命名会话',
    activityPrefix: '最近活动',
    markedPrefix: '标记于',
    pinToggleTitle: '关闭置顶功能',
    pinToggleHint: '开启后隐藏会话行的置顶按钮，并自动取消已有置顶。会话菜单里的「置顶会话」仍会显示，但点击后会被立即取消。',
    pinToggleAria: '关闭置顶功能',
    pinDisableToast: '已关闭置顶功能',
    pinEnableToast: '已恢复置顶功能',
    pinBlockedToast: '置顶已关闭，已自动取消置顶',
    pinUnpinFailed: '取消置顶失败',
    pinUnavailable: '置顶服务暂时不可用',
    pinPolicyUnavailable: '置顶策略未能完全生效，请检查 DSH 版本兼容性',
    editTags: '编辑标签',
    tagInputLabel: '给该会话添加标签',
    tagAddPlaceholder: '输入标签，回车或逗号确认',
    tagLimitPlaceholder: '最多 {max} 个标签',
    tagDone: '完成',
    tagInvalid: '标签需为 1–{max} 个字符，且不能包含控制字符',
    tagTooMany: '每个会话最多 {max} 个标签',
    tagRemoveLabel: '移除标签：{tag}',
    tagsFilterLabel: '按标签筛选',
    clearFilters: '清除筛选',
    showAllTags: '展开全部',
    hideAllTags: '收起',
    footerNote: '标记只保存在本机 DSH 数据目录，不写入对话内容和会话日志。',
    dismiss: '关闭',
    openLabel: '打开会话：{title}',
    removeLabel: '{action}：{title}',
  },
  en: {
    __lang: 'en',
    navTitle: 'Later',
    panelTitle: 'Later',
    panelSubtitle: 'Sessions you set aside stay here until you remove them.',
    countUnit: '{count} sessions marked Later',
    loading: 'Reading your Later sessions…',
    loadError: 'Later marks are temporarily unavailable',
    retry: 'Retry',
    emptyTitle: 'Nothing marked Later yet',
    emptyHint: 'Hover a sidebar session and click the bookmark, or choose “Mark as Later” from its menu.',
    searchPlaceholder: 'Search title, workspace, or tag…',
    searchLabel: 'Search Later sessions',
    noMatches: 'No matching sessions',
    clearSearch: 'Clear search',
    markLater: 'Mark as Later',
    unmarkLater: 'Remove from Later',
    markedToast: 'Marked as Later',
    unmarkedToast: 'Removed from Later',
    operationFailed: 'Could not update the Later mark',
    unavailable: 'Later marks are temporarily unavailable',
    saving: 'Updating…',
    laterBadge: 'Marked as Later',
    running: 'Running',
    waiting: 'Waiting for input',
    unread: 'New activity',
    archived: 'Archived',
    missing: 'Unavailable',
    archivedHint: 'This session is archived. Unarchive it from the sidebar to open it.',
    missingHint: 'This session no longer exists in DSH.',
    removeFromLater: 'Remove from Later',
    workspaceUnknown: 'No workspace',
    untitled: 'Untitled session',
    activityPrefix: 'Last active',
    markedPrefix: 'Marked',
    pinToggleTitle: 'Turn off pinning',
    pinToggleHint: 'Hides the pin button on session rows and unpins existing pinned sessions. “Pin session” in the session menu still appears, but choosing it is undone immediately.',
    pinToggleAria: 'Turn off pinning',
    pinDisableToast: 'Pinning turned off',
    pinEnableToast: 'Pinning restored',
    pinBlockedToast: 'Pinning is off — the pin was undone automatically',
    pinUnpinFailed: 'Could not unpin the session',
    pinUnavailable: 'Pinning is temporarily unavailable',
    pinPolicyUnavailable: 'The pinning policy did not fully apply; check DSH version compatibility',
    editTags: 'Edit tags',
    tagInputLabel: 'Add a tag to this session',
    tagAddPlaceholder: 'Add a tag, press Enter or comma',
    tagLimitPlaceholder: 'Up to {max} tags',
    tagDone: 'Done',
    tagInvalid: 'Tags must be 1–{max} characters with no control characters',
    tagTooMany: 'Up to {max} tags per session',
    tagRemoveLabel: 'Remove tag: {tag}',
    tagsFilterLabel: 'Filter by tag',
    clearFilters: 'Clear filters',
    showAllTags: 'Show all',
    hideAllTags: 'Show less',
    footerNote: 'Marks live only in this machine’s DSH data directory. Conversation content and session logs are not touched.',
    dismiss: 'Dismiss',
    openLabel: 'Open session: {title}',
    removeLabel: '{action}: {title}',
  },
}

const PANEL_CSS = `
.dsl-panel { height: 100%; overflow-y: auto; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); }
.dsl-page { max-width: 860px; margin: 0 auto; padding: 36px 32px 48px; box-sizing: border-box; }
.dsl-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }
.dsl-title { margin: 0; font-size: 26px; line-height: 1.25; font-weight: 600; letter-spacing: -0.01em; }
.dsl-title:focus { outline: none; }
.dsl-title:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 4px; border-radius: 4px; }
.dsl-subtitle { margin: 8px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.6; }
.dsl-count { flex: none; display: inline-flex; align-items: center; height: 24px; padding: 0 10px; margin-top: 4px; border-radius: 999px; font-size: 12px; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); }
.dsl-toolbar { margin-top: 20px; display: flex; align-items: center; gap: 6px; }
.dsl-search-wrap { position: relative; flex: 1; min-width: 0; }
.dsl-search-icon { position: absolute; left: 11px; top: 50%; transform: translateY(-50%); color: var(--dsw-alias-label-secondary); pointer-events: none; display: inline-flex; }
.dsl-search { width: 100%; box-sizing: border-box; height: 36px; padding: 0 12px 0 34px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; outline: none; }
.dsl-search::placeholder { color: var(--dsw-alias-label-secondary); }
.dsl-search:focus { border-color: var(--dsw-alias-brand-primary); }
.dsl-tag-filters { margin-top: 12px; display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.dsl-tag-filter { display: inline-flex; align-items: center; gap: 6px; max-width: 220px; height: 26px; padding: 0 9px; box-sizing: border-box; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 1; cursor: pointer; }
.dsl-tag-filter:hover { border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.dsl-tag-filter[aria-pressed="true"] { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-bg-base); }
.dsl-tag-filter-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsl-tag-filter-count { flex: none; font-size: 11px; font-variant-numeric: tabular-nums; opacity: .8; }
.dsl-text-button { flex: none; height: 30px; padding: 0 8px; border: none; border-radius: 8px; background: transparent; color: var(--dsw-alias-brand-primary); font: inherit; font-size: 12px; cursor: pointer; }
.dsl-text-button:hover { background: var(--dsw-alias-bg-layer-2); }
.dsl-banner { margin-top: 16px; display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 1.5; }
.dsl-banner-error { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
.dsl-banner-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dsl-action { flex: none; height: 28px; padding: 0 10px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; }
.dsl-action:hover { background: var(--dsw-alias-bg-layer-2); }
.dsl-list { list-style: none; margin: 18px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.dsl-row { display: flex; flex-direction: column; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); transition: border-color .15s ease, background .15s ease; }
.dsl-row:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.dsl-row.is-editing { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.dsl-row-line { display: flex; align-items: stretch; min-width: 0; }
.dsl-row-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; padding: 12px 8px 12px 14px; border: none; border-radius: 12px; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; }
.dsl-row-main[aria-disabled="true"] { cursor: default; }
.dsl-row-main:focus-visible, .dsl-icon-button:focus-visible, .dsl-action:focus-visible, .dsl-text-button:focus-visible, .dsl-search:focus-visible, .dsl-tag-filter:focus-visible, .dsl-tag-remove:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dsl-row-glyph { flex: none; width: 34px; height: 34px; border-radius: 10px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-state-warn-primary); display: inline-flex; align-items: center; justify-content: center; }
.dsl-row.is-archived .dsl-row-glyph, .dsl-row.is-missing .dsl-row-glyph { color: var(--dsw-alias-label-secondary); }
.dsl-row-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 4px; }
.dsl-row-title { font-size: 14px; font-weight: 500; line-height: 1.4; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--dsw-alias-label-primary); }
.dsl-row.is-missing .dsl-row-title { color: var(--dsw-alias-label-secondary); }
.dsl-row-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 10px; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary); min-width: 0; }
.dsl-workspace { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 260px; }
.dsl-chip { display: inline-flex; align-items: center; gap: 4px; padding: 0 6px; height: 18px; border-radius: 5px; font-size: 11px; line-height: 1; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); white-space: nowrap; }
.dsl-row:hover .dsl-chip { background: var(--dsw-alias-bg-layer-2); }
.dsl-chip-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.dsl-chip.is-running { color: var(--dsw-alias-state-success-primary); }
.dsl-chip.is-waiting { color: var(--dsw-alias-state-warn-primary); }
.dsl-chip.is-unread { color: var(--dsw-alias-brand-primary); }
.dsl-chip.is-missing { color: var(--dsw-alias-state-error-primary); }
.dsl-row-tags { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 6px; }
.dsl-tag { display: inline-flex; align-items: center; gap: 2px; max-width: 180px; min-width: 0; height: 19px; padding: 0 6px; box-sizing: border-box; border-radius: 5px; border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-brand-primary); font-size: 11px; line-height: 1; white-space: nowrap; }
.dsl-row:hover .dsl-tag { background: var(--dsw-alias-bg-layer-1); }
.dsl-tag-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.dsl-tag-remove { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 16px; height: 16px; padding: 0; border: none; border-radius: 4px; background: transparent; color: inherit; font: inherit; font-size: 12px; line-height: 1; cursor: pointer; }
.dsl-tag-remove:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.dsl-tag-remove:disabled { opacity: .45; cursor: default; }
.dsl-tag-editor { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 8px 12px 12px 60px; border-top: 1px solid var(--dsw-alias-border-l1); cursor: default; }
.dsl-tag-editor-chips { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.dsl-tag-input-row { display: flex; align-items: center; gap: 6px; flex: 1; min-width: 200px; }
.dsl-tag-input { flex: 1; min-width: 0; height: 30px; box-sizing: border-box; padding: 0 9px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; outline: none; }
.dsl-tag-input::placeholder { color: var(--dsw-alias-label-secondary); }
.dsl-tag-input:focus { border-color: var(--dsw-alias-brand-primary); }
.dsl-tag-input:disabled { opacity: .55; cursor: default; }
.dsl-tag-count { flex: none; font-size: 11px; color: var(--dsw-alias-label-secondary); font-variant-numeric: tabular-nums; }
.dsl-tag-error { flex-basis: 100%; margin: 0; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-error-primary); }
.dsl-row-side { display: flex; align-items: center; padding-right: 8px; flex: none; }
.dsl-icon-button { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; padding: 0; border-radius: 8px; border: none; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dsl-icon-button:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); }
.dsl-icon-button.dsl-remove:hover:not(:disabled) { color: var(--dsw-alias-state-error-primary); }
.dsl-icon-button:disabled { opacity: .45; cursor: default; }
.dsl-empty { margin-top: 28px; display: flex; flex-direction: column; align-items: center; text-align: center; padding: 48px 24px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
.dsl-empty-icon { width: 48px; height: 48px; border-radius: 14px; display: flex; align-items: center; justify-content: center; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-state-warn-primary); margin-bottom: 14px; }
.dsl-empty-title { font-size: 15px; font-weight: 600; margin: 0; }
.dsl-empty-hint { margin: 6px 0 0; max-width: 420px; font-size: 13px; line-height: 1.65; color: var(--dsw-alias-label-secondary); }
.dsl-pin-switch-row { margin-top: 18px; display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); }
.dsl-pin-switch-text { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.dsl-pin-switch-title { font-size: 13px; font-weight: 500; line-height: 1.5; color: var(--dsw-alias-label-primary); }
.dsl-pin-switch-hint { font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary); }
.dsl-switch { flex: none; position: relative; width: 38px; height: 22px; padding: 0; box-sizing: border-box; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); cursor: pointer; transition: background .15s ease, border-color .15s ease; }
.dsl-switch:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsl-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.dsl-switch:disabled { opacity: .5; cursor: default; }
.dsl-switch-thumb { position: absolute; top: 2px; left: 2px; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-bg-base); box-shadow: 0 1px 2px rgba(0, 0, 0, .2); transition: transform .15s ease; }
.dsl-switch[aria-checked="true"] .dsl-switch-thumb { transform: translateX(16px); }
.dsl-footer { margin: 22px 0 0; font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary); }
.dsl-loading { margin-top: 28px; padding: 36px 24px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
.dsl-spinner { display: inline-block; width: 14px; height: 14px; margin-right: 8px; vertical-align: -2px; border: 2px solid var(--dsw-alias-border-l2); border-top-color: var(--dsw-alias-brand-primary); border-radius: 50%; animation: dsl-spin .8s linear infinite; }
@keyframes dsl-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .dsl-spinner { animation: none; } .dsl-switch, .dsl-switch-thumb { transition: none; } }
@media (max-width: 640px) { .dsl-page { padding: 22px 16px 36px; } .dsl-workspace { max-width: 160px; } .dsl-tag-editor { padding-left: 12px; } }
`

function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key: string) => String(params[key] ?? ''))
}

function useLater(store: LaterClientStore): LaterClientSnapshot {
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
}

function BookmarkGlyph({ size = 16, filled = false }: { size?: number; filled?: boolean }): React.ReactNode {
  // A bookmark ribbon: empty outline when not marked, solid amber when marked.
  // It reads as "save for later" and stays distinct from Schedules' clock,
  // pinning's thumbtack and the star used by favorite plugins.
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    'aria-hidden': 'true', focusable: 'false', style: { display: 'block', flex: 'none' },
  }, h('path', {
    d: 'M6.75 4.5h10.5c.69 0 1.25.56 1.25 1.25v13.75l-6.5-4.05-6.5 4.05V5.75c0-.69.56-1.25 1.25-1.25Z',
    stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round',
    fill: filled ? 'currentColor' : 'none', fillOpacity: filled ? 0.9 : 0,
  }))
}

function SearchGlyph({ size = 15 }: { size?: number }): React.ReactNode {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    'aria-hidden': 'true', focusable: 'false', style: { display: 'block' },
  },
  h('circle', { cx: 10.8, cy: 10.8, r: 6.6, stroke: 'currentColor', strokeWidth: 1.8 }),
  h('path', { d: 'M15.8 15.8l4.4 4.4', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' }))
}

function RemoveGlyph({ size = 14 }: { size?: number }): React.ReactNode {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    'aria-hidden': 'true', focusable: 'false', style: { display: 'block' },
  },
  h('path', {
    d: 'M7 7l10 10M17 7L7 17', stroke: 'currentColor', strokeWidth: 1.9,
    strokeLinecap: 'round',
  }))
}

function TagGlyph({ size = 15 }: { size?: number }): React.ReactNode {
  return h('svg', {
    width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
    'aria-hidden': 'true', focusable: 'false', style: { display: 'block' },
  },
  h('path', {
    d: 'M4.2 5.6v5.3l8.9 8.9 7.1-7.1-8.9-8.9H5.6a1.4 1.4 0 0 0-1.4 1.4Z',
    stroke: 'currentColor', strokeWidth: 1.8, strokeLinejoin: 'round',
  }),
  h('circle', { cx: 8.4, cy: 8.4, r: 1.25, fill: 'currentColor' }))
}

/* ------------------------------------------------------------------ */
/* Session row hover action and trailing badge                         */
/* ------------------------------------------------------------------ */

function LaterRowAction(props: any): React.ReactNode {
  const { store, tr, notify, sessionId, displayTitle } = props
  const snapshot = useLater(store)
  const marked = snapshot.items.some((item: any) => item.sessionId === sessionId)
  const busy = snapshot.pending.has(sessionId)
  const ready = snapshot.phase === 'ready'
  const label = tr(marked ? 'unmarkLater' : 'markLater') || ''
  const [hover, setHover] = React.useState(false)
  const [focused, setFocused] = React.useState(false)
  return h('button', {
    type: 'button',
    title: ready ? label : tr('unavailable'),
    'aria-label': displayTitle ? `${label}: ${displayTitle}` : label,
    'aria-pressed': marked ? 'true' : 'false',
    disabled: busy || !ready,
    onClick: (event: React.MouseEvent) => {
      event.preventDefault()
      event.stopPropagation()
      if (busy || !ready) return
      void store.setLater(sessionId, !marked).then((ok: boolean) => {
        if (ok) notify(tr(!marked ? 'markedToast' : 'unmarkedToast') || '', true)
      })
    },
    onMouseEnter: () => setHover(true),
    onMouseLeave: () => setHover(false),
    onFocus: () => setFocused(true),
    onBlur: () => setFocused(false),
    style: {
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: 24, height: 24, padding: 0, border: 'none', borderRadius: 6,
      background: hover && ready && !busy ? 'var(--dsw-alias-bg-layer-2)' : 'transparent',
      outline: focused ? '2px solid var(--dsw-alias-brand-primary)' : 'none',
      outlineOffset: -2,
      color: marked ? 'var(--dsw-alias-state-warn-primary)' : 'var(--dsw-alias-label-secondary)',
      opacity: busy ? 0.55 : 1,
      cursor: busy || !ready ? 'default' : 'pointer',
      flexShrink: 0, font: 'inherit',
    },
  }, h(BookmarkGlyph, { size: 16, filled: marked }))
}

function LaterTrailing(props: any): React.ReactNode {
  const { store, tr, sessionId } = props
  const snapshot = useLater(store)
  if (!snapshot.items.some((item: any) => item.sessionId === sessionId)) return null
  const label = tr('laterBadge')
  return h('span', {
    title: label, role: 'img', 'aria-label': label,
    style: {
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: 16, height: 16, flex: 'none', color: 'var(--dsw-alias-state-warn-primary)',
    },
  }, h(BookmarkGlyph, { size: 14 }))
}

/* ------------------------------------------------------------------ */
/* Global panel entry, count and the Later list                        */
/* ------------------------------------------------------------------ */

function LaterPanelIcon(props: any): React.ReactNode {
  const { size = 16, active = false } = props
  return h('span', {
    'aria-hidden': 'true',
    style: {
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: '100%', height: '100%',
      color: active ? 'var(--dsw-alias-brand-primary)' : 'currentColor',
    },
  }, h(BookmarkGlyph, { size: Math.min(20, Math.max(14, Number(size) || 16)) }))
}

function LaterPanelTrailing(props: any): React.ReactNode {
  const { store, tr, wide = false } = props
  const snapshot = useLater(store)
  const count = snapshot.items.length
  if (count === 0) return null
  const label = fill(tr('countUnit') || '{count}', { count })
  if (!wide) {
    return h('span', {
      'aria-hidden': 'true',
      style: {
        display: 'block', width: 6, height: 6, borderRadius: '50%',
        background: 'var(--dsw-alias-state-warn-primary)',
      },
    })
  }
  return h('span', {
    title: label,
    style: {
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      minWidth: 18, height: 18, padding: '0 5px', boxSizing: 'border-box',
      borderRadius: 999, background: 'var(--dsw-alias-bg-layer-2)',
      color: 'var(--dsw-alias-label-secondary)', fontSize: 11, lineHeight: '18px',
      fontWeight: 500, fontVariantNumeric: 'tabular-nums',
    },
  }, count > 99 ? '99+' : String(count))
}

function chip(kind: string, label: string, dot: boolean): React.ReactNode {
  return h('span', { className: `dsl-chip ${kind}` },
    dot ? h('span', { className: 'dsl-chip-dot', 'aria-hidden': 'true' }) : null,
    label)
}

function LaterPanel(props: any): React.ReactNode {
  const { store, tr, notify, openSession } = props
  const snapshot = useLater(store)
  // The slot contract supplies these snapshot hooks; staying tolerant here
  // keeps the panel usable if a Host revision omits one of them.
  const sessions = typeof props.useSessions === 'function' ? props.useSessions((value: any) => value) : undefined
  const workspaces = typeof props.useWorkspaces === 'function' ? props.useWorkspaces((value: any) => value) : undefined
  const statuses = typeof props.useSessionStatus === 'function' ? props.useSessionStatus((value: any) => value) : undefined
  const [query, setQuery] = React.useState('')
  const [selectedTags, setSelectedTags] = React.useState<string[]>([])
  const [editingSessionId, setEditingSessionId] = React.useState<string | null>(null)
  const [tagDraft, setTagDraft] = React.useState('')
  const [tagError, setTagError] = React.useState<string | null>(null)
  const [tagsExpanded, setTagsExpanded] = React.useState(false)
  const composingRef = React.useRef(false)
  const tagButtonsRef = React.useRef<Record<string, HTMLButtonElement | null>>({})
  const t = (key: string): string => tr(key) || key
  const allRows = React.useMemo<LaterRow[]>(
    () => buildRows(snapshot.items, sessions, workspaces, statuses),
    [snapshot.items, sessions, workspaces, statuses],
  )
  const tagStats = React.useMemo(() => collectTags(allRows), [allRows])
  const activeTagKeys = React.useMemo(() => {
    const available = new Set(tagStats.map((stat) => stat.key))
    return selectedTags.filter((key) => available.has(key))
  }, [selectedTags, tagStats])
  const rows = React.useMemo<LaterRow[]>(
    () => filterRows(allRows, query, activeTagKeys),
    [allRows, query, activeTagKeys],
  )
  const lang: Lang = tr('__lang') === 'en' ? 'en' : 'zh'
  // Keep relative times fresh while the panel stays open for a long time.
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [])
  const total = snapshot.items.length
  const filtersActive = query.trim().length > 0 || activeTagKeys.length > 0

  // Close the tag editor if its row disappears (removed here or in another window).
  React.useEffect(() => {
    if (editingSessionId === null) return
    if (!snapshot.items.some((item) => item.sessionId === editingSessionId)) {
      setEditingSessionId(null)
      setTagDraft('')
      setTagError(null)
    }
  }, [snapshot.items, editingSessionId])

  const closeTagEditor = (sessionId: string): void => {
    setEditingSessionId(null)
    setTagDraft('')
    setTagError(null)
    const button = tagButtonsRef.current[sessionId]
    if (button !== null && button !== undefined) {
      try { button.focus() } catch { /* not in a DOM */ }
    }
  }
  const addTags = (row: LaterRow, raw: string): void => {
    const parts = raw.split(/[,，]/).map((part) => part.trim()).filter((part) => part.length > 0)
    if (parts.length === 0) {
      setTagDraft('')
      return
    }
    const next = [...row.tags]
    let error: string | null = null
    for (const part of parts) {
      let normalized: string
      try {
        normalized = normalizeTagText(part)
      } catch {
        error = fill(t('tagInvalid'), { max: MAX_TAG_LENGTH })
        continue
      }
      const key = normalized.toLowerCase()
      if (next.some((tag) => tag.toLowerCase() === key)) continue
      if (next.length >= MAX_TAGS_PER_SESSION) {
        error = fill(t('tagTooMany'), { max: MAX_TAGS_PER_SESSION })
        break
      }
      next.push(normalized)
    }
    setTagDraft('')
    setTagError(error)
    if (next.length !== row.tags.length) void store.setTags(row.sessionId, next)
  }
  const removeTag = (row: LaterRow, tag: string): void => {
    setTagError(null)
    void store.setTags(row.sessionId, row.tags.filter((candidate) => candidate.toLowerCase() !== tag.toLowerCase()))
  }
  const toggleTag = (key: string): void => {
    setSelectedTags((previous) => {
      const current = previous.filter((candidate) => tagStats.some((stat) => stat.key === candidate))
      return current.includes(key) ? current.filter((candidate) => candidate !== key) : [...current, key]
    })
  }
  const clearFilters = (): void => {
    setQuery('')
    setSelectedTags([])
  }

  const errorNotice = snapshot.phase === 'error'
    ? h('div', { className: 'dsl-banner dsl-banner-error', role: 'alert' },
      h('span', { className: 'dsl-banner-text' },
        `${t('loadError')}${snapshot.error ? ` — ${snapshot.error}` : ''}`),
      // Without an attached Remote a retry cannot do anything; only offer it
      // once the Host connection exists.
      store.canRetry()
        ? h('button', {
          type: 'button', className: 'dsl-action',
          onClick: () => { void store.refresh() },
        }, t('retry'))
        : null)
    : snapshot.lastError
      ? h('div', { className: 'dsl-banner dsl-banner-error', role: 'alert' },
        h('span', { className: 'dsl-banner-text' }, snapshot.lastError),
        h('button', {
          type: 'button', className: 'dsl-action',
          onClick: () => store.clearError(),
        }, t('dismiss')))
      : null

  let body: React.ReactNode
  if (snapshot.phase === 'loading' && total === 0) {
    body = h('div', { className: 'dsl-loading', role: 'status' },
      h('span', { className: 'dsl-spinner', 'aria-hidden': 'true' }),
      t('loading'))
  } else if (snapshot.phase === 'error' && total === 0) {
    // The error banner above already explains the state; never claim that the
    // list is confirmed empty when the Host could not be read.
    body = null
  } else if (total === 0) {
    body = h('div', { className: 'dsl-empty' },
      h('div', { className: 'dsl-empty-icon', 'aria-hidden': 'true' }, h(BookmarkGlyph, { size: 26 })),
      h('p', { className: 'dsl-empty-title' }, t('emptyTitle')),
      h('p', { className: 'dsl-empty-hint' }, t('emptyHint')))
  } else if (rows.length === 0) {
    body = h('div', { className: 'dsl-empty' },
      h('p', { className: 'dsl-empty-title' }, t('noMatches')),
      h('button', {
        type: 'button', className: 'dsl-text-button', style: { marginTop: 10 },
        onClick: clearFilters,
      }, t(activeTagKeys.length > 0 ? 'clearFilters' : 'clearSearch')))
  } else {
    body = h('ul', { className: 'dsl-list' }, rows.map((row) => {
      const title = row.title || t('untitled')
      const pending = snapshot.pending.has(row.sessionId)
      const openable = !row.missing && !row.archived
      const hint = row.missing ? t('missingHint') : row.archived ? t('archivedHint') : undefined
      const openRow = (): void => {
        if (row.missing) { notify(t('missingHint'), false); return }
        if (row.archived) { notify(t('archivedHint'), false); return }
        openSession(row.sessionId)
      }
      const chips: React.ReactNode[] = []
      if (row.missing) {
        chips.push(chip('is-missing', t('missing'), false))
      } else {
        if (row.archived) chips.push(chip('is-archived', t('archived'), false))
        if (row.running) chips.push(chip('is-running', t('running'), true))
        if (row.waiting) chips.push(chip('is-waiting', t('waiting'), true))
        if (row.unread) chips.push(chip('is-unread', t('unread'), true))
      }
      const activityTime = row.updatedAt ?? row.markedAt
      const activityLabel = fill('{prefix} {time}', {
        prefix: t(row.updatedAt !== null ? 'activityPrefix' : 'markedPrefix'),
        time: formatRelative(activityTime, now, lang),
      })
      const editing = editingSessionId === row.sessionId
      const tagsFull = row.tags.length >= MAX_TAGS_PER_SESSION
      return h('li', {
        key: row.sessionId,
        className: `dsl-row${row.archived ? ' is-archived' : ''}${row.missing ? ' is-missing' : ''}${editing ? ' is-editing' : ''}`,
        title: hint || title,
      },
      h('div', { className: 'dsl-row-line' },
        h('button', {
          // Keep archived/missing rows focusable so keyboard and screen-reader
          // users can hear why the session cannot be opened; a click explains it.
          type: 'button', className: 'dsl-row-main', 'aria-disabled': openable ? undefined : 'true',
          title: hint || fill(t('openLabel'), { title }),
          onClick: openRow,
        },
        h('span', { className: 'dsl-row-glyph', 'aria-hidden': 'true' }, h(BookmarkGlyph, { size: 18 })),
        h('span', { className: 'dsl-row-body' },
          h('span', { className: 'dsl-row-title' }, title),
          h('span', { className: 'dsl-row-meta' },
            h('span', { className: 'dsl-workspace' }, row.workspace || t('workspaceUnknown')),
            h('span', { 'aria-hidden': 'true' }, '·'),
            h('span', { style: { whiteSpace: 'nowrap' } }, activityLabel),
            ...chips),
          row.tags.length > 0
            ? h('span', { className: 'dsl-row-tags' },
              row.tags.map((tag) => h('span', { key: tag, className: 'dsl-tag', title: `#${tag}` },
                h('span', { className: 'dsl-tag-text' }, `#${tag}`))))
            : null)),
        h('span', { className: 'dsl-row-side' },
          h('button', {
            type: 'button', className: 'dsl-icon-button dsl-tag-btn',
            ref: (element: HTMLButtonElement | null) => { tagButtonsRef.current[row.sessionId] = element },
            title: editing ? t('tagDone') : t('editTags'),
            'aria-label': fill(t('removeLabel'), { action: t('editTags'), title }),
            'aria-expanded': editing ? 'true' : 'false',
            disabled: pending || snapshot.phase !== 'ready',
            onClick: (event: React.MouseEvent) => {
              event.preventDefault()
              event.stopPropagation()
              if (editing) { closeTagEditor(row.sessionId); return }
              setEditingSessionId(row.sessionId)
              setTagDraft('')
              setTagError(null)
            },
          }, h(TagGlyph, { size: 15 })),
          h('button', {
            type: 'button', className: 'dsl-icon-button dsl-remove',
            title: pending ? t('saving') : t('removeFromLater'),
            'aria-label': fill(t('removeLabel'), { action: t('removeFromLater'), title }),
            disabled: pending || snapshot.phase !== 'ready',
            onClick: () => {
              void store.setLater(row.sessionId, false).then((ok: boolean) => {
                if (!ok) return
                notify(t('unmarkedToast'), true)
                // The removed row owned the focus; return it to a stable place
                // inside the panel instead of letting it fall to <body>.
                try { document.getElementById('dsl-panel-title')?.focus() } catch { /* not in a DOM */ }
              })
            },
          }, h(RemoveGlyph, { size: 14 })))),
      editing
        ? h('div', {
          className: 'dsl-tag-editor',
          onClick: (event: React.MouseEvent) => event.stopPropagation(),
        },
        row.tags.length > 0
          ? h('div', { className: 'dsl-tag-editor-chips' },
            row.tags.map((tag) => h('span', { key: tag, className: 'dsl-tag' },
              h('span', { className: 'dsl-tag-text' }, `#${tag}`),
              h('button', {
                type: 'button', className: 'dsl-tag-remove',
                title: fill(t('tagRemoveLabel'), { tag }),
                'aria-label': fill(t('tagRemoveLabel'), { tag }),
                disabled: pending,
                onClick: (event: React.MouseEvent) => {
                  event.preventDefault()
                  event.stopPropagation()
                  removeTag(row, tag)
                },
              }, '×'))))
          : null,
        h('div', { className: 'dsl-tag-input-row' },
          h('input', {
            className: 'dsl-tag-input', type: 'text', value: tagDraft,
            placeholder: tagsFull ? fill(t('tagLimitPlaceholder'), { max: MAX_TAGS_PER_SESSION }) : t('tagAddPlaceholder'),
            'aria-label': t('tagInputLabel'),
            disabled: pending || tagsFull,
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
              const value = event.target.value
              if (/[,，]/.test(value)) addTags(row, value)
              else { setTagDraft(value); setTagError(null) }
            },
            onCompositionStart: () => { composingRef.current = true },
            onCompositionEnd: () => { composingRef.current = false },
            onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
              if (composingRef.current || event.nativeEvent?.isComposing) return
              if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
                event.preventDefault()
                addTags(row, tagDraft)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                closeTagEditor(row.sessionId)
              }
            },
          }),
          h('span', { className: 'dsl-tag-count', 'aria-hidden': 'true' }, `${row.tags.length}/${MAX_TAGS_PER_SESSION}`)),
        h('button', {
          type: 'button', className: 'dsl-text-button',
          onClick: () => closeTagEditor(row.sessionId),
        }, t('tagDone')),
        tagError !== null
          ? h('p', { className: 'dsl-tag-error', role: 'alert' }, tagError)
          : null)
        : null)
    }))
  }

  const pinSwitch = h('div', { className: 'dsl-pin-switch-row' },
    h('div', { className: 'dsl-pin-switch-text' },
      h('span', { className: 'dsl-pin-switch-title' }, t('pinToggleTitle')),
      h('span', { className: 'dsl-pin-switch-hint', id: 'dsl-pin-switch-hint' }, t('pinToggleHint'))),
    h('button', {
      type: 'button',
      role: 'switch',
      className: 'dsl-switch',
      'aria-checked': snapshot.pinDisabled ? 'true' : 'false',
      'aria-label': t('pinToggleAria'),
      'aria-describedby': 'dsl-pin-switch-hint',
      title: t('pinToggleAria'),
      disabled: snapshot.pinPending || snapshot.phase !== 'ready',
      onClick: () => {
        const next = !snapshot.pinDisabled
        void store.setPinDisabled(next).then((ok: boolean) => {
          if (ok) notify(t(next ? 'pinDisableToast' : 'pinEnableToast'), true)
        })
      },
    }, h('span', { className: 'dsl-switch-thumb', 'aria-hidden': 'true' })))

  return h('div', { className: 'dsl-panel' },
    h('div', { className: 'dsl-page' },
      h('style', { dangerouslySetInnerHTML: { __html: PANEL_CSS } }),
      h('header', { className: 'dsl-header' },
        h('div', { style: { minWidth: 0 } },
          h('h1', { className: 'dsl-title', id: 'dsl-panel-title', tabIndex: -1 }, t('panelTitle')),
          h('p', { className: 'dsl-subtitle' }, t('panelSubtitle'))),
        total > 0
          ? h('span', { className: 'dsl-count', title: fill(t('countUnit'), { count: total }) },
            total > 99 ? '99+' : String(total))
          : null),
      pinSwitch,
      total > 0
        ? h('div', { className: 'dsl-toolbar' },
          h('div', { className: 'dsl-search-wrap' },
            h('span', { className: 'dsl-search-icon', 'aria-hidden': 'true' }, h(SearchGlyph, { size: 15 })),
            h('input', {
              className: 'dsl-search', type: 'search', value: query,
              placeholder: t('searchPlaceholder'), 'aria-label': t('searchLabel'),
              onChange: (event: React.ChangeEvent<HTMLInputElement>) => setQuery(event.target.value),
            })),
          filtersActive
            ? h('button', {
              type: 'button', className: 'dsl-text-button',
              onClick: clearFilters,
            }, t(activeTagKeys.length > 0 ? 'clearFilters' : 'clearSearch'))
            : null)
        : null,
      total > 0 && tagStats.length > 0
        ? h('div', { className: 'dsl-tag-filters', role: 'group', 'aria-label': t('tagsFilterLabel') },
          (tagsExpanded ? tagStats : tagStats.slice(0, 20)).map((stat) => h('button', {
            key: stat.key,
            type: 'button',
            className: 'dsl-tag-filter',
            'aria-pressed': activeTagKeys.includes(stat.key) ? 'true' : 'false',
            title: `#${stat.tag}`,
            onClick: () => toggleTag(stat.key),
          },
          h('span', { className: 'dsl-tag-filter-text' }, `#${stat.tag}`),
          h('span', { className: 'dsl-tag-filter-count' }, String(stat.count)))),
          tagStats.length > 20
            ? h('button', {
              type: 'button', className: 'dsl-text-button',
              onClick: () => setTagsExpanded((value) => !value),
            }, t(tagsExpanded ? 'hideAllTags' : 'showAllTags'))
            : null)
        : null,
      errorNotice,
      body,
      h('p', { className: 'dsl-footer' }, t('footerNote'))))
}

function BookmarkMenuIcon(): React.ReactNode {
  return h('span', {
    style: { display: 'inline-flex', alignItems: 'center', justifyContent: 'center', color: 'currentColor' },
  }, h(BookmarkGlyph, { size: 16 }))
}

/* ------------------------------------------------------------------ */
/* Host Remote binding                                                 */
/* ------------------------------------------------------------------ */

function unwrap(result: any): unknown {
  if (!result || result.ok !== true) {
    throw new Error(errorMessage(result && result.error))
  }
  return result.value
}

function remoteApi(host: any): LaterApi {
  const call = async (method: string, ...args: unknown[]): Promise<unknown> => unwrap(await host[method](...args))
  return {
    getState: () => call('getState'),
    setLater: (sessionId: string, later: boolean) => call('setLater', sessionId, later),
    setPinDisabled: (disabled: boolean) => call('setPinDisabled', disabled),
    setTags: (sessionId: string, tags: readonly string[]) => call('setTags', sessionId, tags),
  }
}

const localSchema = (validate: (value: unknown) => boolean) => ({
  safeParse(value: unknown) {
    try {
      if (!validate(value)) throw new TypeError(`Invalid ${PACKAGE_NAME} Remote value`)
      return { success: true as const, data: value }
    } catch (error) {
      return { success: false as const, error }
    }
  },
})

const stringSchema = () => localSchema((value) => typeof value === 'string' && value.length > 0)
const booleanSchema = () => localSchema((value) => typeof value === 'boolean')
const tagsSchema = () => localSchema((value) => {
  try {
    normalizeTagList(value)
    return true
  } catch {
    return false
  }
})
const stateSchema = () => localSchema((value) => {
  try {
    normalizeState(value)
    return true
  } catch {
    return false
  }
})

const strictCodec = (typeSymbol: string, create: () => { safeParse(value: unknown): { success: boolean } }, decode = false) => ({
  mode: 'strict' as const,
  typeSymbol,
  create,
  ...(decode ? {
    decode: (value: unknown) => {
      normalizeState(value)
      return value
    },
  } : {}),
})

const parameter = (method: string, name: string, schema: () => { safeParse(value: unknown): { success: boolean } }) => ({
  name,
  wire: name,
  source: 'json',
  codec: strictCodec(`${PACKAGE_NAME}#${REMOTE_NAMESPACE}/${method}:${name}`, schema),
})

const stateCodec = () => strictCodec(`${PACKAGE_NAME}#LaterState`, stateSchema, true)

const contribution = {
  package: PACKAGE_NAME,
  descriptors: [
    {
      id: `${REMOTE_NAMESPACE}/getState`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'getState',
      invocation: { kind: 'direct' },
      parameters: [],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/setLater`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'setLater',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('setLater', 'sessionId', stringSchema),
        parameter('setLater', 'later', booleanSchema),
      ],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/setPinDisabled`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'setPinDisabled',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('setPinDisabled', 'disabled', booleanSchema),
      ],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/setTags`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'setTags',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('setTags', 'sessionId', stringSchema),
        parameter('setTags', 'tags', tagsSchema),
      ],
      result: stateCodec(),
    },
  ],
}

/* ------------------------------------------------------------------ */
/* Plugin entry                                                        */
/* ------------------------------------------------------------------ */

export const inject = ['slots', 'remote', 'locale', 'contextMenus', 'uiWorkspace', 'workspaces']

export async function apply(ctx: any): Promise<void> {
  let disposed = false
  let remoteAttached = false
  let namespaceFiber: any
  let remoteDisposer: (() => Promise<void> | void) | undefined
  let channel: any
  const removeListeners: Array<() => void> = []

  // BroadcastChannel fans a commit out to other windows of the same origin;
  // each window still reads the authoritative state from the Host.
  const onMutated = (): void => {
    try { channel?.postMessage('changed') } catch { /* the channel may be closing */ }
  }
  const notify = (message: string, ok: boolean): void => {
    try { ctx.contextMenus.notify(message, ok) } catch { /* notification is best effort */ }
  }
  const store = new LaterClientStore(notify, onMutated)

  // Register the dictionary while the fiber is being set up, then let the fiber
  // own the returned disposer. A failed registration (for example a namespace
  // left behind by a hot-reload edge) must not block the plugin: `tr` below
  // already falls back to the bundled dictionaries.
  let localeNs = NS
  let disposeLocale: (() => void) | undefined
  try {
    disposeLocale = ctx.locale.register(localeNs, DICT)
  } catch (error) {
    // A namespace left behind by an earlier hot-reloaded build must not make
    // this activation show stale copy: register the same dictionaries under a
    // private namespace for the lifetime of this fiber.
    const fallbackNs = `${NS}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}`
    try {
      disposeLocale = ctx.locale.register(fallbackNs, DICT)
      localeNs = fallbackNs
    } catch (fallbackError) {
      console.warn('[session-later] locale namespace unavailable; using bundled dictionaries:', fallbackError)
    }
  }
  if (typeof disposeLocale === 'function') {
    ctx.effect(() => disposeLocale as () => void)
  }
  const bound = ctx.locale.bind(localeNs)
  // When the locale service cannot provide our dictionary (stale namespace on
  // hot reload, or a registration failure), fall back to the Host's active
  // language instead of always showing Chinese to English users.
  const fallbackLang = (): Lang => {
    try {
      const snapshot = ctx.locale.getLocale?.() ?? ctx.locale.getSnapshot?.()
      const active = typeof snapshot?.active === 'string' ? snapshot.active.toLowerCase() : ''
      return active.startsWith('zh') ? 'zh' : 'en'
    } catch {
      return 'en'
    }
  }
  const tr: Translate = (key) => {
    const value = bound(key)
    if (typeof value === 'string' && value.length > 0 && value !== key) return value
    const lang = fallbackLang()
    return DICT[lang][key] ?? DICT.en[key] ?? DICT.zh[key]
  }

  const disposers: Array<() => void> = []
  const addSlot = (slot: string, options: Record<string, unknown>, render: (owner: any) => React.ReactNode): void => {
    disposers.push(ctx.slots.inject(slot, () => ctx.slots.register({
      name: slot, locale: NS, ...options,
    }, render)))
  }

  addSlot('sidebar.workspaces.session.row.action',
    { id: 'session-later', order: 150, label: () => tr('markLater') },
    (owner) => h(LaterRowAction, { ...owner, store, tr, notify }))

  addSlot('sidebar.session.row.trailing',
    { id: 'session-later-marker', order: 35, label: () => tr('laterBadge') },
    (owner) => h(LaterTrailing, { ...owner, store, tr }))

  addSlot('sidebar.panellist',
    { id: PANEL_ID, order: 5, label: () => tr('navTitle') },
    (owner) => h(LaterPanelIcon, owner))

  addSlot('sidebar.panellist.trailing',
    { id: PANEL_ID, order: 0 },
    (owner) => h(LaterPanelTrailing, { ...owner, store, tr }))

  addSlot('main',
    { key: PANEL_ID },
    (owner) => h(LaterPanel, {
      ...owner,
      store,
      tr,
      notify,
      openSession: (sessionId: string) => ctx.uiWorkspace.openSession(sessionId),
    }))

  try {
    addSlot('contextMenu.icon', { key: BOOKMARK_MENU_ICON_KEY }, () => h(BookmarkMenuIcon))
  } catch (error) {
    console.warn('[session-later] context menu icon unavailable:', error)
  }

  try {
    disposers.push(ctx.contextMenus.register({
      id: 'session-later.toggle',
      target: 'session',
      order: 170,
      async resolve({ sessionId }: { sessionId?: string }, signal?: AbortSignal) {
        if (typeof sessionId !== 'string' || sessionId.length === 0) return []
        const snapshot = store.getSnapshot()
        if (snapshot.phase === 'loading') await store.refresh()
        if (signal?.aborted) return []
        // A missing Remote API stays `loading` forever (inject never satisfied)
        // or becomes `error`; neither allows the menu action to run.
        if (store.getSnapshot().phase !== 'ready') {
          return [{
            id: 'unavailable', label: tr('unavailable') || '', disabled: true,
            icon: { key: BOOKMARK_MENU_ICON_KEY },
          }]
        }
        const marked = store.isMarked(sessionId)
        return [{
          id: 'toggle',
          label: tr(marked ? 'unmarkLater' : 'markLater') || '',
          failureLabel: tr('operationFailed') || '',
          icon: { key: BOOKMARK_MENU_ICON_KEY },
          run: async () => {
            if (store.getSnapshot().pending.has(sessionId)) {
              notify(tr('saving') || '', false)
              return
            }
            const ok = await store.setLater(sessionId, !marked)
            if (ok) notify(tr(marked ? 'unmarkedToast' : 'markedToast') || '', true)
            // A failed write already reports itself through the store notifier;
            // returning keeps the menu framework from showing a second toast.
          },
        }]
      },
    }))
  } catch (error) {
    console.warn('[session-later] session context menu unavailable:', error)
  }

  /* ------------------------------------------------------------------ */
  /* Optional "turn off pinning" policy                                  */
  /* ------------------------------------------------------------------ */

  const getWorkspaceRemote = (): any => {
    try {
      const fromGet = typeof ctx.get === 'function' ? ctx.get('remote.workspace') : undefined
      return fromGet ?? ctx.remote?.workspace
    } catch {
      return ctx.remote?.workspace
    }
  }
  /** null means the pinned list could not be read (unknown), never "empty". */
  const readPinnedSessionIds = (): string[] | null => {
    try {
      const snapshot = ctx.workspaces?.list?.getSnapshot?.()
      if (snapshot === undefined || snapshot === null || !Array.isArray(snapshot.pinnedSessionIds)) return null
      return snapshot.pinnedSessionIds.filter((id: unknown): id is string => typeof id === 'string')
    } catch {
      return null
    }
  }

  let pinBlockerDisposer: (() => void) | undefined
  let stopPinWatch: (() => void) | undefined
  let pinWasDisabled = false
  let unpinRunning = false
  let unpinAgain = false
  let pendingBlockedAnnounce = false
  let pinGeneration = 0
  let pinPolicyAlive = true
  let pinPolicyWarned = false

  const warnPinPolicy = (): void => {
    if (pinPolicyWarned) return
    pinPolicyWarned = true
    notify(tr('pinPolicyUnavailable') || '', false)
  }
  const pinIsActive = (generation: number): boolean =>
    pinPolicyAlive && !disposed && generation === pinGeneration && store.getSnapshot().pinDisabled === true

  // DSH ships the native pin action in the `pin` cell of the row-action list.
  // Reusing that shipped id while the switch is on shadows the native button
  // with an empty cell; disposing the registration restores the native entry.
  const installPinBlocker = (): void => {
    if (pinBlockerDisposer !== undefined) return
    try {
      pinBlockerDisposer = ctx.slots.inject('sidebar.workspaces.session.row.action', () =>
        ctx.slots.register({
          name: 'sidebar.workspaces.session.row.action',
          id: 'pin',
          order: 200,
          // DSH renders the lowest priority for a list cell and rejects a
          // same-priority duplicate: -1 shadows the shipped pin (priority 0).
          priority: -1,
          locale: NS,
        }, () => null))
    } catch (error) {
      console.warn('[session-later] native pin action could not be hidden:', error)
      pinBlockerDisposer = undefined
      warnPinPolicy()
    }
  }
  const removePinBlocker = (): void => {
    const dispose = pinBlockerDisposer
    pinBlockerDisposer = undefined
    if (dispose !== undefined) {
      try { dispose() } catch (error) { console.warn('[session-later] native pin action could not be restored:', error) }
    }
  }

  // DSH has no public API to unregister another plugin's menu contribution, so
  // the native "Pin session" menu row stays visible. Calling it still works
  // for a moment; this reconciler immediately undoes it while pinning is off.
  //
  // Robustness rules:
  //  - every await is followed by a generation/disabled check, so turning the
  //    switch off (or disposing the plugin) stops all *subsequent* Remote calls;
  //  - events that arrive while a pass is running set a dirty flag and are
  //    reconciled in another bounded pass instead of being dropped;
  //  - a pass that makes no state progress (same pinned ids remain: failure or
  //    a lagging snapshot) stops instead of hot-looping.
  const reconcilePins = async (announceBlocked: boolean): Promise<void> => {
    if (!pinPolicyAlive || disposed || store.getSnapshot().pinDisabled !== true) return
    if (unpinRunning) {
      unpinAgain = true
      if (announceBlocked) pendingBlockedAnnounce = true
      return
    }
    unpinRunning = true
    let announce = announceBlocked
    try {
      let attempts = 0
      let lastKey = ''
      while (attempts < 5) {
        if (!pinPolicyAlive || disposed || store.getSnapshot().pinDisabled !== true) break
        const generation = pinGeneration
        const pinned = readPinnedSessionIds()
        if (pinned === null) { notify(tr('pinUnavailable') || '', false); break }
        if (pinned.length === 0) break
        const key = [...pinned].sort().join('\n')
        if (key === lastKey) break
        lastKey = key
        attempts += 1
        if (pendingBlockedAnnounce) { announce = true; pendingBlockedAnnounce = false }
        const remote = getWorkspaceRemote()
        if (remote === null || remote === undefined || typeof remote.unpinSession !== 'function') {
          notify(tr('pinUnavailable') || '', false)
          break
        }
        let removed = 0
        let lastError: unknown
        for (const sessionId of pinned) {
          if (!pinIsActive(generation)) break
          try {
            const result = await remote.unpinSession({ sessionId })
            if (result !== null && typeof result === 'object' && (result as any).ok === true) removed += 1
            else lastError = (result as any)?.error ?? new Error(tr('pinUnpinFailed') || '')
          } catch (error) {
            lastError = error
          }
          if (!pinIsActive(generation)) break
        }
        if (removed > 0 && announce) {
          notify(tr('pinBlockedToast') || '', true)
          announce = false
        }
        if (lastError !== undefined) notify(`${tr('pinUnpinFailed') || ''}: ${errorMessage(lastError)}`, false)
        if (!pinIsActive(generation)) break
        const remaining = readPinnedSessionIds()
        if (remaining === null) { notify(tr('pinUnavailable') || '', false); break }
        if (remaining.length === 0) break
        if (unpinAgain) continue
        const remainingKey = [...remaining].sort().join('\n')
        if (remainingKey === key) break
      }
    } finally {
      unpinRunning = false
      const rerun = unpinAgain
      const rerunBlocked = pendingBlockedAnnounce
      unpinAgain = false
      pendingBlockedAnnounce = false
      if (rerun && pinPolicyAlive && !disposed && store.getSnapshot().pinDisabled === true) {
        setTimeout(() => {
          if (pinPolicyAlive && !disposed && store.getSnapshot().pinDisabled === true) void reconcilePins(rerunBlocked)
        }, 0)
      }
    }
  }

  const syncPinPolicy = (): void => {
    if (disposed) return
    const disabled = store.getSnapshot().pinDisabled === true
    if (!disabled) {
      // Invalidate any in-flight unpin pass before restoring the native UI.
      pinGeneration += 1
      removePinBlocker()
      const stop = stopPinWatch
      stopPinWatch = undefined
      if (stop !== undefined) { try { stop() } catch { /* ignore */ } }
      pinWasDisabled = false
      return
    }
    installPinBlocker()
    if (stopPinWatch === undefined) {
      try {
        const source = ctx.workspaces?.list
        if (source !== undefined && typeof source.subscribe === 'function') {
          stopPinWatch = source.subscribe(() => {
            if (!pinPolicyAlive || disposed || store.getSnapshot().pinDisabled !== true) return
            const pinned = readPinnedSessionIds()
            if (pinned === null) { warnPinPolicy(); return }
            if (pinned.length > 0) void reconcilePins(true)
          })
        } else {
          warnPinPolicy()
        }
      } catch (error) {
        console.warn('[session-later] pin watcher unavailable:', error)
        warnPinPolicy()
      }
    }
    if (!pinWasDisabled) {
      pinWasDisabled = true
      pinGeneration += 1
      void reconcilePins(false)
    }
  }

  // The store is the single trigger: a toggle submitted here or synced from
  // another window both converge through the authoritative Host state.
  removeListeners.push(store.subscribe(syncPinPolicy))
  syncPinPolicy()

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(`dsh-session-later:${REMOTE_NAMESPACE}`)
      channel.onmessage = () => { if (!disposed) void store.refresh() }
    } catch (error) {
      console.warn('[session-later] BroadcastChannel unavailable:', error)
    }
  }
  if (typeof window !== 'undefined') {
    const onFocus = (): void => { if (!disposed) void store.refresh() }
    window.addEventListener('focus', onFocus)
    removeListeners.push(() => window.removeEventListener('focus', onFocus))
  }

  ctx.effect(() => async () => {
    disposed = true
    pinGeneration += 1
    pinPolicyAlive = false
    removePinBlocker()
    const stopPin = stopPinWatch
    stopPinWatch = undefined
    if (stopPin !== undefined) { try { stopPin() } catch { /* ignore */ } }
    for (const remove of removeListeners.splice(0).reverse()) { try { remove() } catch { /* ignore */ } }
    for (const dispose of disposers.splice(0).reverse()) { try { dispose() } catch { /* ignore */ } }
    try { channel?.close() } catch { /* ignore */ }
    channel = undefined
    const fiber = namespaceFiber
    namespaceFiber = undefined
    if (fiber !== undefined) { try { await fiber.dispose() } catch { /* ignore */ } }
    const unmount = remoteDisposer
    remoteDisposer = undefined
    if (unmount !== undefined) { try { await unmount() } catch { /* ignore */ } }
  }, 'session-later.presentation')

  try {
    const unmount = await ctx.remote.$mount(contribution)
    if (disposed) {
      await unmount()
      return
    }
    remoteDisposer = unmount
    namespaceFiber = ctx.plugin({
      name: 'session-later:remote',
      inject: [`remote.${REMOTE_NAMESPACE}`],
      apply(remoteCtx: any) {
        const host = remoteCtx.get(`remote.${REMOTE_NAMESPACE}`)
        store.attach(remoteApi(host))
        remoteAttached = true
        return store.refresh()
      },
    })
    await namespaceFiber.await()
    if (!disposed && !remoteAttached) {
      // Cordis settles fiber.await() even when an inject never becomes
      // available; surface that as an explicit error instead of an endless
      // loading state. If the service appears later, apply() still runs and
      // the successful refresh clears this error.
      store.fail(new Error(tr('unavailable') || 'Later marks are temporarily unavailable'))
    }
  } catch (error) {
    if (!disposed) {
      console.warn('[session-later] host Remote unavailable:', error)
      store.fail(error)
    }
  }
}
