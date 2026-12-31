import React from 'react'
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_SUMMARY_LENGTH,
  MAX_TAG_LENGTH,
  MAX_TAGS_PER_SESSION,
  REMOVED_RETENTION_DAYS,
  normalizeState,
  normalizeSummaryText,
  normalizeTagText,
  planImport,
  pruneRemoved,
  type LaterState,
} from './shared.js'
import {
  LaterClientStore,
  errorMessage,
  type LaterClientSnapshot,
} from './later-client-store.js'
import {
  buildRows,
  collectTags,
  filterRows,
  formatRelative,
  type LaterRow,
} from './view.js'
import { type Lang, fill } from './client-dict.js'
import { PANEL_CSS } from './client-styles.js'
import { BookmarkGlyph, SearchGlyph, RemoveGlyph, TagGlyph, chip } from './client-glyphs.js'

const h = React.createElement

function useLater(store: LaterClientStore): LaterClientSnapshot {
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
}

/* ------------------------------------------------------------------ */
/* Session row hover action and trailing badge                         */
/* ------------------------------------------------------------------ */

export function LaterRowAction(props: any): React.ReactNode {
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

export function LaterTrailing(props: any): React.ReactNode {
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

export function LaterPanelIcon(props: any): React.ReactNode {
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

export function LaterPanelTrailing(props: any): React.ReactNode {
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

export function LaterPanel(props: any): React.ReactNode {
  const { store, tr, notify, openSession, retryPins } = props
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
  const [showUntagged, setShowUntagged] = React.useState(false)
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  const [bulkDraft, setBulkDraft] = React.useState('')
  const [bulkError, setBulkError] = React.useState<string | null>(null)
  const [confirmBulkRemove, setConfirmBulkRemove] = React.useState(false)
  const [managingTags, setManagingTags] = React.useState(false)
  const [renameDraft, setRenameDraft] = React.useState<{ key: string; value: string; label: string } | null>(null)
  const [managerError, setManagerError] = React.useState<string | null>(null)
  const [deleteConfirmKey, setDeleteConfirmKey] = React.useState<string | null>(null)
  const [showRemoved, setShowRemoved] = React.useState(false)
  const [editingSummaryId, setEditingSummaryId] = React.useState<string | null>(null)
  const [summaryDraft, setSummaryDraft] = React.useState('')
  const [summaryError, setSummaryError] = React.useState<string | null>(null)
  const [pendingImport, setPendingImport] = React.useState<{ incoming: LaterState; added: number; skipped: number; fileName: string } | null>(null)
  const [confirmReplaceImport, setConfirmReplaceImport] = React.useState(false)
  const [lastRemovedUndo, setLastRemovedUndo] = React.useState<{ sessionId: string; title: string } | null>(null)
  const [confirmDeleteRemovedId, setConfirmDeleteRemovedId] = React.useState<string | null>(null)
  const [confirmClearRemoved, setConfirmClearRemoved] = React.useState(false)
  const composingRef = React.useRef(false)
  const tagButtonsRef = React.useRef<Record<string, HTMLButtonElement | null>>({})
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)
  const t = (key: string): string => tr(key) || key
  const allRows = React.useMemo<LaterRow[]>(
    () => buildRows(snapshot.items, sessions, workspaces, statuses),
    [snapshot.items, sessions, workspaces, statuses],
  )
  const removedRows = React.useMemo<LaterRow[]>(
    () => buildRows(snapshot.removed, sessions, workspaces, statuses)
      .sort((left, right) => (right.removedAt ?? right.markedAt) - (left.removedAt ?? left.markedAt)),
    [snapshot.removed, sessions, workspaces, statuses],
  )
  const tagStats = React.useMemo(() => collectTags(allRows), [allRows])
  const untaggedCount = React.useMemo(() => allRows.filter((row) => row.tags.length === 0).length, [allRows])
  const activeUntagged = showUntagged && untaggedCount > 0
  const activeTagKeys = React.useMemo(() => {
    const available = new Set(tagStats.map((stat) => stat.key))
    return selectedTags.filter((key) => available.has(key))
  }, [selectedTags, tagStats])
  const rows = React.useMemo<LaterRow[]>(
    () => filterRows(allRows, query, activeTagKeys, activeUntagged),
    [allRows, query, activeTagKeys, activeUntagged],
  )
  const visibleRemovedRows = React.useMemo<LaterRow[]>(
    () => filterRows(removedRows, query, activeTagKeys, activeUntagged),
    [removedRows, query, activeTagKeys, activeUntagged],
  )
  const lang: Lang = tr('__lang') === 'en' ? 'en' : 'zh'
  // Keep relative times fresh while the panel stays open for a long time.
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (snapshot.items.length === 0 && snapshot.removed.length === 0) return
    const timer = setInterval(() => setNow(Date.now()), 60_000)
    return () => clearInterval(timer)
  }, [snapshot.items.length === 0 && snapshot.removed.length === 0])
  const total = snapshot.items.length
  const filtersActive = query.trim().length > 0 || activeTagKeys.length > 0 || activeUntagged
  const selectedSet = React.useMemo(() => new Set(selectedIds), [selectedIds])
  const selectedRows = React.useMemo(() => allRows.filter((row) => selectedSet.has(row.sessionId)), [allRows, selectedSet])
  const bulkBusy = snapshot.tagPending || selectedRows.some((row) => snapshot.pending.has(row.sessionId))
  const pinnedCount = Array.isArray(workspaces?.pinnedSessionIds) ? workspaces.pinnedSessionIds.length : 0

  // Close the tag editor if its row disappears (removed here or in another window).
  React.useEffect(() => {
    if (editingSessionId === null) return
    if (!snapshot.items.some((item) => item.sessionId === editingSessionId)) {
      setEditingSessionId(null)
      setTagDraft('')
      setTagError(null)
    }
  }, [snapshot.items, editingSessionId])

  // Close the summary editor if its row disappears (removed here or in another window).
  React.useEffect(() => {
    if (editingSummaryId === null) return
    if (!snapshot.items.some((item) => item.sessionId === editingSummaryId)) {
      setEditingSummaryId(null)
      setSummaryDraft('')
      setSummaryError(null)
    }
  }, [snapshot.items, editingSummaryId])

  // Drop the inline undo prompt once the session is neither active nor in the recycle bin.
  React.useEffect(() => {
    if (lastRemovedUndo === null) return
    const id = lastRemovedUndo.sessionId
    const present = snapshot.items.some((item) => item.sessionId === id)
      || snapshot.removed.some((item) => item.sessionId === id)
    if (!present) setLastRemovedUndo(null)
  }, [snapshot.items, snapshot.removed, lastRemovedUndo])

  // Drop selections for rows that disappeared (removed here or in another window).
  React.useEffect(() => {
    setSelectedIds((previous) => {
      const next = previous.filter((id) => snapshot.items.some((item) => item.sessionId === id))
      return next.length === previous.length ? previous : next
    })
  }, [snapshot.items])

  // Drop a rename/delete prompt when its tag no longer exists.
  React.useEffect(() => {
    if (renameDraft !== null && !tagStats.some((stat) => stat.key === renameDraft.key)) setRenameDraft(null)
    if (deleteConfirmKey !== null && !tagStats.some((stat) => stat.key === deleteConfirmKey)) setDeleteConfirmKey(null)
  }, [tagStats, renameDraft, deleteConfirmKey])

  // Never keep a filter active for a bucket that no longer exists; it would
  // silently re-apply later if an untagged row or a new tag appeared.
  React.useEffect(() => {
    if (showUntagged && untaggedCount === 0) setShowUntagged(false)
  }, [showUntagged, untaggedCount])

  // Drop selected tags that no longer exist, otherwise recreating a tag later
  // would silently re-activate an old filter.
  React.useEffect(() => {
    setSelectedTags((previous) => {
      const next = previous.filter((key) => tagStats.some((stat) => stat.key === key))
      return next.length === previous.length ? previous : next
    })
  }, [tagStats])

  React.useEffect(() => {
    if (managingTags && tagStats.length === 0) {
      setManagingTags(false)
      setRenameDraft(null)
      setDeleteConfirmKey(null)
    }
  }, [managingTags, tagStats])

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
    setShowUntagged(false)
    setSelectedTags((previous) => {
      const current = previous.filter((candidate) => tagStats.some((stat) => stat.key === candidate))
      return current.includes(key) ? current.filter((candidate) => candidate !== key) : [...current, key]
    })
  }
  const clearFilters = (): void => {
    setQuery('')
    setSelectedTags([])
    setShowUntagged(false)
  }
  const toggleUntagged = (): void => {
    setSelectedTags([])
    setShowUntagged((value) => !value)
  }
  const toggleSelect = (sessionId: string): void => {
    setConfirmBulkRemove(false)
    setSelectedIds((previous) => (
      previous.includes(sessionId)
        ? previous.filter((id) => id !== sessionId)
        : [...previous, sessionId]
    ))
  }
  const clearSelection = (): void => {
    setSelectedIds([])
    setBulkDraft('')
    setBulkError(null)
    setConfirmBulkRemove(false)
  }
  const addBulkTags = (raw: string): void => {
    const parts = raw.split(/[,，]/).map((part) => part.trim()).filter((part) => part.length > 0)
    if (parts.length === 0) {
      setBulkDraft('')
      return
    }
    const targets = allRows.filter((row) => selectedSet.has(row.sessionId))
    if (targets.length === 0) {
      setBulkDraft('')
      return
    }
    const normalizedTags: string[] = []
    let error: string | null = null
    for (const part of parts) {
      try {
        normalizedTags.push(normalizeTagText(part))
      } catch {
        error = fill(t('tagInvalid'), { max: MAX_TAG_LENGTH })
      }
    }
    if (normalizedTags.length === 0) {
      setBulkDraft('')
      setBulkError(error)
      return
    }
    const updates: Array<{ sessionId: string; tags: string[] }> = []
    let atLimit = 0
    for (const row of targets) {
      const next = [...row.tags]
      let changed = false
      for (const tag of normalizedTags) {
        const key = tag.toLowerCase()
        if (next.some((candidate) => candidate.toLowerCase() === key)) continue
        if (next.length >= MAX_TAGS_PER_SESSION) {
          atLimit += 1
          break
        }
        next.push(tag)
        changed = true
      }
      if (changed) updates.push({ sessionId: row.sessionId, tags: next })
    }
    setBulkDraft('')
    if (atLimit > 0) {
      setBulkError(fill(t('bulkTagLimit'), { count: atLimit, max: MAX_TAGS_PER_SESSION }))
      return
    }
    setBulkError(error)
    if (updates.length === 0) return
    void Promise.all(updates.map((update) => store.setTags(update.sessionId, update.tags))).then((results: boolean[]) => {
      if (results.some((ok) => !ok)) setBulkError(t('operationFailed'))
    })
  }
  const removeSelected = (): void => {
    if (selectedRows.length === 0) return
    if (!confirmBulkRemove) {
      setConfirmBulkRemove(true)
      return
    }
    const ids = selectedRows.map((row) => row.sessionId)
    setConfirmBulkRemove(false)
    void Promise.all(ids.map((id) => store.setLater(id, false))).then((results: boolean[]) => {
      if (results.every((ok) => ok)) {
        notify(fill(t('bulkRemovedToast'), { count: ids.length }), true)
        setSelectedIds([])
        setBulkDraft('')
        setBulkError(null)
        try { document.getElementById('dsl-panel-title')?.focus() } catch { /* not in a DOM */ }
      }
    })
  }
  const exportJson = (): void => {
    try {
      const data = store.exportState()
      const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: 'application/json' })
      const url = typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : ''
      const anchor = document.createElement('a')
      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
      anchor.href = url || `data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(data))}`
      anchor.download = `session-later-${stamp}.json`
      anchor.style.display = 'none'
      anchor.click()
      if (url.length > 0) {
        try { URL.revokeObjectURL(url) } catch { /* ignore */ }
      }
    } catch (error) {
      notify(errorMessage(error), false)
    }
  }
  const importFile = (event: React.ChangeEvent<HTMLInputElement>): void => {
    const input = event.target
    const file = input.files && input.files[0] ? input.files[0] : null
    if (file === null) return
    input.value = ''
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      notify(t('importTooLarge'), false)
      return
    }
    const readText = typeof file.text === 'function'
      ? file.text()
      : new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
        reader.onerror = () => reject(reader.error ?? new Error('读取文件失败'))
        reader.readAsText(file)
      })
    void readText.then((text) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch {
        notify(t('importInvalid'), false)
        return
      }
      let normalized: LaterState
      try {
        normalized = pruneRemoved(normalizeState(parsed), Date.now())
      } catch (error) {
        notify(errorMessage(error), false)
        return
      }
      const plan = planImport(store.exportState(), normalized)
      setConfirmReplaceImport(false)
      setPendingImport({ incoming: normalized, added: plan.added, skipped: plan.skipped, fileName: file.name })
    }, (error) => {
      notify(errorMessage(error), false)
    })
  }
  const confirmImport = (mode: 'merge' | 'replace'): void => {
    const pending = pendingImport
    if (pending === null) return
    if (mode === 'replace' && !confirmReplaceImport) {
      setConfirmReplaceImport(true)
      return
    }
    void store.importState(pending.incoming, mode).then((ok: boolean) => {
      if (!ok) return
      setPendingImport(null)
      setConfirmReplaceImport(false)
      if (mode === 'replace') {
        notify(fill(t('importReplacedToast'), { count: pending.added + pending.skipped }), true)
      } else {
        notify(fill(t('importDoneToast'), { added: pending.added }), true)
      }
    })
  }
  const openSummaryEditor = (row: LaterRow): void => {
    setEditingSessionId(null)
    setEditingSummaryId(row.sessionId)
    setSummaryDraft(row.summary)
    setSummaryError(null)
  }
  const closeSummaryEditor = (): void => {
    setEditingSummaryId(null)
    setSummaryDraft('')
    setSummaryError(null)
  }
  const saveSummary = (row: LaterRow): void => {
    let next: string
    try {
      next = normalizeSummaryText(summaryDraft)
    } catch {
      setSummaryError(fill(t('summaryInvalid'), { max: MAX_SUMMARY_LENGTH }))
      return
    }
    setSummaryError(null)
    void store.setSummary(row.sessionId, next).then((ok: boolean) => {
      if (ok) closeSummaryEditor()
    })
  }
  const clearSummary = (row: LaterRow): void => {
    setSummaryError(null)
    void store.setSummary(row.sessionId, '').then((ok: boolean) => {
      if (!ok) return
      closeSummaryEditor()
      notify(t('summaryClearedToast'), true)
    })
  }
  const undoRemove = (): void => {
    const pending = lastRemovedUndo
    if (pending === null) return
    void store.setLater(pending.sessionId, true).then((ok: boolean) => {
      if (!ok) return
      setLastRemovedUndo(null)
      notify(t('removedToast'), true)
    })
  }
  const saveTagRename = (): void => {
    if (renameDraft === null) return
    let next: string
    try {
      next = normalizeTagText(renameDraft.value)
    } catch {
      setManagerError(fill(t('tagInvalid'), { max: MAX_TAG_LENGTH }))
      return
    }
    setManagerError(null)
    void store.renameTag(renameDraft.label, next).then((ok: boolean) => {
      if (ok) {
        setRenameDraft(null)
        setDeleteConfirmKey(null)
      }
    })
  }
  const confirmDeleteTag = (stat: { key: string; tag: string }): void => {
    if (deleteConfirmKey !== stat.key) {
      setDeleteConfirmKey(stat.key)
      setRenameDraft(null)
      setManagerError(null)
      return
    }
    setDeleteConfirmKey(null)
    setManagerError(null)
    void store.deleteTag(stat.tag).then((ok: boolean) => {
      if (ok) setRenameDraft(null)
    })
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
      h('p', { className: 'dsl-empty-hint' }, t('emptyHint')),
      snapshot.removed.length > 0 && !showRemoved
        ? h('button', {
          type: 'button', className: 'dsl-text-button', style: { marginTop: 10 },
          onClick: () => setShowRemoved(true),
        }, fill(t('viewRemoved'), { count: snapshot.removed.length }))
        : null)
  } else if (rows.length === 0) {
    body = h('div', { className: 'dsl-empty' },
      h('p', { className: 'dsl-empty-title' }, t('noMatches')),
      h('button', {
        type: 'button', className: 'dsl-text-button', style: { marginTop: 10 },
        onClick: clearFilters,
      }, t(activeTagKeys.length > 0 || activeUntagged ? 'clearFilters' : 'clearSearch')))
  } else {
    body = h('ul', { className: 'dsl-list' }, rows.map((row) => {
      const title = row.title || t('untitled')
      const pending = snapshot.pending.has(row.sessionId)
      const summarizing = snapshot.summarizing.has(row.sessionId)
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
      const draftKey = tagDraft.trim().toLowerCase()
      const suggestions = tagsFull ? [] : tagStats.filter((stat) => (
        !row.tags.some((tag) => tag.toLowerCase() === stat.key)
        && (draftKey.length === 0 || stat.key.includes(draftKey))
      )).slice(0, 12)
      return h('li', {
        key: row.sessionId,
        className: `dsl-row${row.archived ? ' is-archived' : ''}${row.missing ? ' is-missing' : ''}${editing ? ' is-editing' : ''}`,
        title: hint || title,
      },
      h('div', { className: 'dsl-row-line' },
        h('span', { className: 'dsl-row-check' },
          h('input', {
            type: 'checkbox',
            checked: selectedSet.has(row.sessionId),
            'aria-label': fill(t('selectRowLabel'), { title }),
            disabled: snapshot.phase !== 'ready',
            onChange: () => toggleSelect(row.sessionId),
          })),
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
            : null,
          row.summary.length > 0
            ? h('span', { className: 'dsl-row-summary-row' },
              h('span', { className: 'dsl-row-summary', title: row.summary }, row.summary))
            : null)),
        h('span', { className: 'dsl-row-side' },
          h('button', {
            type: 'button',
            className: 'dsl-text-button dsl-summary-btn',
            title: t('summaryHint'),
            'aria-label': fill(t('removeLabel'), {
              action: t(row.summary.length > 0 ? 'regenerateSummary' : 'generateSummary'), title,
            }),
            disabled: summarizing || pending || row.missing || snapshot.phase !== 'ready',
            onClick: (event: React.MouseEvent) => {
              event.preventDefault()
              event.stopPropagation()
              if (summarizing || pending) return
              void store.summarize(row.sessionId).then((ok: boolean) => {
                if (ok) notify(t('summaryDoneToast'), true)
              })
            },
          }, summarizing ? t('summarizing') : t(row.summary.length > 0 ? 'regenerateSummary' : 'generateSummary')),
          h('button', {
            type: 'button',
            className: 'dsl-text-button dsl-edit-summary-btn',
            title: t('editSummary'),
            'aria-label': fill(t('removeLabel'), { action: t('editSummary'), title }),
            'aria-expanded': editingSummaryId === row.sessionId ? 'true' : 'false',
            disabled: pending || snapshot.phase !== 'ready',
            onClick: (event: React.MouseEvent) => {
              event.preventDefault()
              event.stopPropagation()
              if (editingSummaryId === row.sessionId) closeSummaryEditor()
              else openSummaryEditor(row)
            },
          }, t('editSummary')),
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
                setLastRemovedUndo({ sessionId: row.sessionId, title })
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
        suggestions.length > 0
          ? h('div', { className: 'dsl-tag-suggestions' },
            h('span', { className: 'dsl-tag-suggest-label' }, t('tagSuggestLabel')),
            suggestions.map((stat) => h('button', {
              key: stat.key,
              type: 'button',
              className: 'dsl-tag-suggest',
              disabled: pending,
              title: `#${stat.tag}`,
              onClick: (event: React.MouseEvent) => {
                event.preventDefault()
                event.stopPropagation()
                addTags(row, stat.tag)
              },
            }, `#${stat.tag}`)))
          : null,
        tagError !== null
          ? h('p', { className: 'dsl-tag-error', role: 'alert' }, tagError)
          : null)
        : null,
      editingSummaryId === row.sessionId
        ? h('div', {
          className: 'dsl-summary-editor',
          onClick: (event: React.MouseEvent) => event.stopPropagation(),
        },
        h('textarea', {
          className: 'dsl-summary-input', value: summaryDraft, rows: 2, maxLength: MAX_SUMMARY_LENGTH,
          'aria-label': t('summaryLabel'),
          disabled: pending || snapshot.phase !== 'ready',
          onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => {
            setSummaryDraft(event.target.value)
            setSummaryError(null)
          },
          onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              closeSummaryEditor()
            }
          },
        }),
        h('span', { className: 'dsl-tag-count', 'aria-hidden': 'true' }, `${Array.from(summaryDraft).length}/${MAX_SUMMARY_LENGTH}`),
        h('button', {
          type: 'button', className: 'dsl-text-button',
          disabled: pending || snapshot.phase !== 'ready',
          onClick: () => saveSummary(row),
        }, t('saveSummary')),
        h('button', {
          type: 'button', className: 'dsl-text-button',
          disabled: pending || snapshot.phase !== 'ready',
          onClick: () => clearSummary(row),
        }, t('clearSummary')),
        h('button', {
          type: 'button', className: 'dsl-text-button',
          onClick: closeSummaryEditor,
        }, t('cancelTagRename')),
        summaryError !== null
          ? h('p', { className: 'dsl-tag-error', role: 'alert' }, summaryError)
          : null)
        : null)
    }))
  }

  const pinSwitch = h('div', { className: 'dsl-pin-switch-row' },
    h('div', { className: 'dsl-pin-switch-text' },
      h('span', { className: 'dsl-pin-switch-title' }, t('pinToggleTitle')),
      h('span', { className: 'dsl-pin-switch-hint', id: 'dsl-pin-switch-hint' }, t('pinToggleHint')),
      snapshot.pinDisabled && pinnedCount > 0
        ? h('div', { className: 'dsl-pin-retry' },
          h('span', null, fill(t('pinRetryHint'), { count: pinnedCount })),
          h('button', {
            type: 'button', className: 'dsl-text-button',
            disabled: snapshot.pinPending || snapshot.phase !== 'ready',
            onClick: () => { try { retryPins?.() } catch (error) { console.warn('[session-later] pin retry unavailable:', error) } },
          }, t('pinRetry')))
        : null),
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

  const recoveryNotice = snapshot.recovery !== null
    ? h('div', { className: 'dsl-banner', role: 'status' },
      h('span', { className: 'dsl-banner-text' },
        snapshot.recovery.backup !== undefined
          ? fill(t('recoveredNotice'), { count: snapshot.recovery.skipped, backup: snapshot.recovery.backup })
          : fill(t('recoveredNoticeNoBackup'), { count: snapshot.recovery.skipped })),
      h('button', {
        type: 'button', className: 'dsl-action',
        onClick: () => store.clearRecovery(),
      }, t('dismiss')))
    : null

  const removedToggleRow = snapshot.removed.length > 0
    ? h('div', { className: 'dsl-removed-toggle-row' },
      h('button', {
        type: 'button', className: 'dsl-text-button',
        'aria-expanded': showRemoved ? 'true' : 'false',
        onClick: () => setShowRemoved((value) => !value),
      }, showRemoved ? t('removedHide') : fill(t('removedToggle'), { count: snapshot.removed.length })))
    : null

  const undoNotice = lastRemovedUndo !== null
    ? h('div', { className: 'dsl-banner', role: 'status' },
      h('span', { className: 'dsl-banner-text' }, fill(t('removedUndoNotice'), { title: lastRemovedUndo.title })),
      h('button', { type: 'button', className: 'dsl-action', onClick: undoRemove }, t('undoRemove')),
      h('button', { type: 'button', className: 'dsl-action', onClick: () => setLastRemovedUndo(null) }, t('dismiss')))
    : null

  const importPreview = pendingImport !== null
    ? h('div', { className: 'dsl-banner dsl-import-preview', role: 'status' },
      h('span', { className: 'dsl-banner-text' }, fill(t('importPreview'), {
        file: pendingImport.fileName, added: pendingImport.added, skipped: pendingImport.skipped,
      })),
      h('button', {
        type: 'button', className: 'dsl-action',
        disabled: snapshot.importPending || snapshot.phase !== 'ready',
        onClick: () => confirmImport('merge'),
      }, t('importMerge')),
      h('button', {
        type: 'button', className: 'dsl-action',
        disabled: snapshot.importPending || snapshot.phase !== 'ready',
        onClick: () => confirmImport('replace'),
      }, confirmReplaceImport
        ? fill(t('importReplaceConfirm'), { count: pendingImport.added + pendingImport.skipped })
        : t('importReplace')),
      h('button', {
        type: 'button', className: 'dsl-action',
        onClick: () => { setPendingImport(null); setConfirmReplaceImport(false) },
      }, t('bulkCancel')))
    : null

  const removedSection = (() => {
    if (!showRemoved || removedRows.length === 0) return null
    const clearButton = h('button', {
      type: 'button', className: 'dsl-text-button dsl-removed-clear',
      disabled: snapshot.removedPending || snapshot.phase !== 'ready',
      onClick: () => {
        if (!confirmClearRemoved) { setConfirmClearRemoved(true); return }
        void store.clearRemoved().then((ok: boolean) => {
          if (!ok) return
          setConfirmClearRemoved(false)
          setConfirmDeleteRemovedId(null)
          setLastRemovedUndo(null)
          notify(t('clearedRemovedToast'), true)
        })
      },
    }, confirmClearRemoved
      ? fill(t('confirmClearRemoved'), { count: snapshot.removed.length })
      : t('clearRemoved'))
    const head = h('div', { className: 'dsl-removed-head' },
      h('p', { className: 'dsl-removed-hint' }, fill(t('removedHint'), { days: REMOVED_RETENTION_DAYS })),
      clearButton)
    if (visibleRemovedRows.length === 0) {
      return h('section', { className: 'dsl-removed', 'aria-label': t('removedHint') },
        head, h('p', { className: 'dsl-empty-hint' }, t('noMatches')))
    }
    const rowsUi = visibleRemovedRows.map((row) => {
      const title = row.title || t('untitled')
      const busy = snapshot.pending.has(row.sessionId)
      const removedAt = row.removedAt ?? row.markedAt
      const confirmingDelete = confirmDeleteRemovedId === row.sessionId
      const restoreButton = h('button', {
        type: 'button', className: 'dsl-text-button dsl-restore-btn',
        title: t('restore'),
        'aria-label': fill(t('restoreLabel'), { title }),
        disabled: busy || snapshot.removedPending || snapshot.phase !== 'ready',
        onClick: (event: React.MouseEvent) => {
          event.preventDefault()
          event.stopPropagation()
          void store.setLater(row.sessionId, true).then((ok: boolean) => {
            if (!ok) return
            setConfirmDeleteRemovedId(null)
            if (lastRemovedUndo?.sessionId === row.sessionId) setLastRemovedUndo(null)
            notify(t('removedToast'), true)
          })
        },
      }, t('restore'))
      const deleteButton = h('button', {
        type: 'button', className: 'dsl-text-button dsl-delete-removed',
        title: confirmingDelete ? t('confirmDeleteRemoved') : t('deleteForever'),
        'aria-label': fill(t('removeLabel'), {
          action: t(confirmingDelete ? 'confirmDeleteRemoved' : 'deleteForever'), title,
        }),
        disabled: busy || snapshot.removedPending || snapshot.phase !== 'ready',
        onClick: (event: React.MouseEvent) => {
          event.preventDefault()
          event.stopPropagation()
          if (!confirmingDelete) { setConfirmDeleteRemovedId(row.sessionId); return }
          void store.deleteRemoved(row.sessionId).then((ok: boolean) => {
            if (!ok) return
            setConfirmDeleteRemovedId(null)
            notify(t('permanentlyDeletedToast'), true)
          })
        },
      }, confirmingDelete ? t('confirmDeleteRemoved') : t('deleteForever'))
      const side = h('span', { className: 'dsl-row-side' }, restoreButton, deleteButton)
      const body = h('span', { className: 'dsl-row-body' },
        h('span', { className: 'dsl-row-title' }, title),
        h('span', { className: 'dsl-row-meta' },
          h('span', { className: 'dsl-workspace' }, row.workspace || t('workspaceUnknown')),
          h('span', { 'aria-hidden': 'true' }, '·'),
          h('span', { style: { whiteSpace: 'nowrap' } }, fill('{prefix} {time}', {
            prefix: t('removedAtPrefix'), time: formatRelative(removedAt, now, lang),
          }))),
        row.tags.length > 0
          ? h('span', { className: 'dsl-row-tags' },
            row.tags.map((tag) => h('span', { key: tag, className: 'dsl-tag', title: `#${tag}` },
              h('span', { className: 'dsl-tag-text' }, `#${tag}`))))
          : null,
        row.summary.length > 0
          ? h('span', { className: 'dsl-row-summary', title: row.summary }, row.summary)
          : null)
      const line = h('div', { className: 'dsl-row-line' },
        h('span', { className: 'dsl-row-glyph', 'aria-hidden': 'true' }, h(BookmarkGlyph, { size: 18 })),
        body, side)
      return h('li', { key: row.sessionId, className: 'dsl-row dsl-removed-row' }, line)
    })
    return h('section', { className: 'dsl-removed', 'aria-label': t('removedHint') },
      head, h('ul', { className: 'dsl-list dsl-removed-list' }, rowsUi))
  })()

  const dataActions = h('div', { className: 'dsl-data-actions', role: 'group', 'aria-label': t('dataActionsLabel') },
    h('button', {
      type: 'button', className: 'dsl-text-button',
      disabled: snapshot.phase !== 'ready',
      onClick: exportJson,
    }, t('exportJson')),
    h('button', {
      type: 'button', className: 'dsl-text-button',
      disabled: snapshot.importPending || snapshot.phase !== 'ready',
      title: t('importHint'),
      onClick: () => {
        const input = fileInputRef.current
        if (input !== null) input.click()
      },
    }, t('importJson')),
    h('input', {
      ref: fileInputRef, type: 'file', accept: 'application/json,.json',
      'aria-label': t('importJson'), style: { display: 'none' }, onChange: importFile,
    }),
    h('span', { className: 'dsl-data-hint' }, t('importHint')))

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
      removedToggleRow,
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
            }, t(activeTagKeys.length > 0 || activeUntagged ? 'clearFilters' : 'clearSearch'))
            : null)
        : null,
      total > 0 && (tagStats.length > 0 || untaggedCount > 0)
        ? h('div', { className: 'dsl-tag-filters', role: 'group', 'aria-label': t('tagsFilterLabel') },
          untaggedCount > 0
            ? h('button', {
              key: 'untagged:', type: 'button', className: 'dsl-tag-filter',
              'aria-pressed': activeUntagged ? 'true' : 'false',
              onClick: toggleUntagged,
            },
            h('span', { className: 'dsl-tag-filter-text' }, t('untaggedFilter')),
            h('span', { className: 'dsl-tag-filter-count' }, String(untaggedCount)))
            : null,
          (tagsExpanded ? tagStats : tagStats.slice(0, 20)).map((stat) => h('button', {
            key: `tag:${stat.key}`,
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
            : null,
          tagStats.length > 0
            ? h('button', {
              type: 'button', className: 'dsl-text-button',
              onClick: () => {
                setManagingTags((value) => !value)
                setRenameDraft(null)
                setDeleteConfirmKey(null)
                setManagerError(null)
              },
            }, t(managingTags ? 'hideManageTags' : 'manageTags'))
            : null)
        : null,
      managingTags && tagStats.length > 0
        ? h('div', { className: 'dsl-tag-manager', role: 'group', 'aria-label': t('manageTagsLabel') },
          tagStats.map((stat) => {
            const renaming = renameDraft !== null && renameDraft.key === stat.key
            const confirming = deleteConfirmKey === stat.key
            return h('div', { key: stat.key, className: 'dsl-tag-manager-row' },
              renaming
                ? h(React.Fragment, null,
                  h('input', {
                    className: 'dsl-tag-manager-input', type: 'text', value: renameDraft.value,
                    'aria-label': fill(t('tagRenameLabel'), { tag: stat.tag }),
                    disabled: snapshot.tagPending, autoFocus: true,
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                      setRenameDraft({ key: stat.key, label: stat.tag, value: event.target.value })
                    },
                    onCompositionStart: () => { composingRef.current = true },
                    onCompositionEnd: () => { composingRef.current = false },
                    onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
                      if (composingRef.current || event.nativeEvent?.isComposing) return
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        saveTagRename()
                      } else if (event.key === 'Escape') {
                        event.preventDefault()
                        setRenameDraft(null)
                        setManagerError(null)
                      }
                    },
                  }),
                  h('button', { type: 'button', className: 'dsl-text-button', disabled: snapshot.tagPending, onClick: saveTagRename }, t('saveTagRename')),
                  h('button', { type: 'button', className: 'dsl-text-button', onClick: () => { setRenameDraft(null); setManagerError(null) } }, t('cancelTagRename')))
                : h(React.Fragment, null,
                  h('span', { className: 'dsl-tag-manager-name', title: `#${stat.tag}` }, `#${stat.tag}`),
                  h('span', { className: 'dsl-tag-manager-count' }, String(stat.count)),
                  h('button', {
                    type: 'button', className: 'dsl-text-button', disabled: snapshot.tagPending,
                    onClick: () => {
                      setRenameDraft({ key: stat.key, label: stat.tag, value: stat.tag })
                      setDeleteConfirmKey(null)
                      setManagerError(null)
                    },
                  }, t('renameTag')),
                  h('button', {
                    type: 'button', className: 'dsl-text-button',
                    disabled: snapshot.tagPending,
                    style: confirming ? { color: 'var(--dsw-alias-state-error-primary)' } : undefined,
                    onClick: () => confirmDeleteTag(stat),
                  }, t(confirming ? 'confirmDeleteTag' : 'deleteTag'))))
          }),
          managerError !== null ? h('p', { className: 'dsl-tag-error', role: 'alert' }, managerError) : null)
        : null,
      selectedIds.length > 0
        ? h('div', { className: 'dsl-bulk-bar', role: 'group', 'aria-label': t('bulkActionsLabel') },
          h('span', { className: 'dsl-bulk-count' }, fill(t('selectedCount'), { count: selectedIds.length })),
          h('button', {
            type: 'button', className: 'dsl-text-button',
            style: confirmBulkRemove ? { color: 'var(--dsw-alias-state-error-primary)' } : undefined,
            disabled: bulkBusy || snapshot.phase !== 'ready',
            onClick: removeSelected,
          }, confirmBulkRemove ? fill(t('bulkRemoveConfirm'), { count: selectedIds.length }) : t('bulkRemove')),
          confirmBulkRemove
            ? h('button', { type: 'button', className: 'dsl-text-button', onClick: () => setConfirmBulkRemove(false) }, t('bulkCancel'))
            : null,
          h('input', {
            className: 'dsl-tag-input dsl-bulk-input', type: 'text', value: bulkDraft,
            placeholder: t('bulkAddPlaceholder'), 'aria-label': t('bulkAddLabel'),
            disabled: bulkBusy || snapshot.phase !== 'ready',
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
              const value = event.target.value
              if (/[,，]/.test(value)) addBulkTags(value)
              else { setBulkDraft(value); setBulkError(null) }
            },
            onCompositionStart: () => { composingRef.current = true },
            onCompositionEnd: () => { composingRef.current = false },
            onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => {
              if (composingRef.current || event.nativeEvent?.isComposing) return
              if (event.key === 'Enter' || event.key === ',' || event.key === '，') {
                event.preventDefault()
                addBulkTags(bulkDraft)
              }
            },
          }),
          h('button', { type: 'button', className: 'dsl-text-button', onClick: clearSelection }, t('clearSelection')),
          bulkError !== null ? h('p', { className: 'dsl-tag-error', role: 'alert' }, bulkError) : null)
        : null,
      errorNotice,
      recoveryNotice,
      undoNotice,
      importPreview,
      body,
      removedSection,
      dataActions,
      h('p', { className: 'dsl-footer' }, t('footerNote'))))
}
