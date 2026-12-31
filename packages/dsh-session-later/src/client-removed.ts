import React from 'react'
import { REMOVED_RETENTION_DAYS } from './shared.js'
import { filterRows, formatRelative, type LaterRow } from './view.js'
import { fill, type Lang } from './client-dict.js'
import { BookmarkGlyph } from './client-glyphs.js'
import { SummaryText } from './client-widgets.js'

const h = React.createElement

export interface RemovedSectionProps {
  store: any
  snapshot: any
  rows: readonly LaterRow[]
  showRemoved: boolean
  query: string
  activeTagKeys: readonly string[]
  activeUntagged: boolean
  now: number
  lang: Lang
  t: (key: string) => string
  notify: (message: string, ok: boolean) => void
  onRestored: (sessionId: string) => void
  onPurged: (sessionIds: readonly string[]) => void
}

/**
 * The Recently removed section: search / tag aware list with restore,
 * permanent delete, clear-all and bulk restore / delete. All destructive
 * actions need an explicit second click.
 */
export function RemovedSection(props: RemovedSectionProps): React.ReactNode {
  const {
    store, snapshot, rows, showRemoved, query, activeTagKeys, activeUntagged,
    now, lang, t, notify, onRestored, onPurged,
  } = props
  const [selectedIds, setSelectedIds] = React.useState<string[]>([])
  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null)
  const [confirmClear, setConfirmClear] = React.useState(false)
  const [confirmDeleteSelected, setConfirmDeleteSelected] = React.useState(false)
  const [bulkBusy, setBulkBusy] = React.useState(false)
  const visibleRows = React.useMemo(
    () => filterRows(rows, query, activeTagKeys, activeUntagged),
    [rows, query, activeTagKeys, activeUntagged],
  )
  const ready = snapshot.phase === 'ready'

  React.useEffect(() => {
    setSelectedIds((previous) => {
      const next = previous.filter((id) => rows.some((row) => row.sessionId === id))
      return next.length === previous.length ? previous : next
    })
  }, [rows])

  React.useEffect(() => {
    if (rows.length === 0) {
      setConfirmClear(false)
      setConfirmDeleteId(null)
      setConfirmDeleteSelected(false)
    }
  }, [rows.length])

  if (!showRemoved || rows.length === 0) return null

  const clearAll = (): void => {
    if (!confirmClear) { setConfirmClear(true); return }
    void store.clearRemoved().then((ok: boolean) => {
      if (!ok) return
      setConfirmClear(false)
      setConfirmDeleteId(null)
      setSelectedIds([])
      onPurged(rows.map((row) => row.sessionId))
      notify(t('clearedRemovedToast'), true)
    })
  }

  const restoreOne = (row: LaterRow): void => {
    void store.setLater(row.sessionId, true).then((ok: boolean) => {
      if (!ok) return
      setConfirmDeleteId(null)
      onRestored(row.sessionId)
      notify(t('removedToast'), true)
    })
  }

  const deleteOne = (row: LaterRow): void => {
    if (confirmDeleteId !== row.sessionId) { setConfirmDeleteId(row.sessionId); return }
    void store.deleteRemoved(row.sessionId).then((ok: boolean) => {
      if (!ok) return
      setConfirmDeleteId(null)
      onPurged([row.sessionId])
      notify(t('permanentlyDeletedToast'), true)
    })
  }

  const restoreSelected = (): void => {
    const ids = selectedIds.filter((id) => rows.some((row) => row.sessionId === id))
    if (ids.length === 0) return
    setBulkBusy(true)
    void Promise.all(ids.map((id) => store.setLater(id, true))).then((results: boolean[]) => {
      setBulkBusy(false)
      const restored = ids.filter((_, index) => results[index])
      setSelectedIds(ids.filter((_, index) => !results[index]))
      for (const id of restored) onRestored(id)
      if (restored.length > 0) notify(fill(t('restoredSelectedToast'), { count: restored.length }), true)
    }, () => { setBulkBusy(false) })
  }

  const deleteSelected = (): void => {
    const ids = selectedIds.filter((id) => rows.some((row) => row.sessionId === id))
    if (ids.length === 0) return
    if (!confirmDeleteSelected) { setConfirmDeleteSelected(true); return }
    setConfirmDeleteSelected(false)
    setBulkBusy(true)
    void (async () => {
      const deleted: string[] = []
      const failed: string[] = []
      for (const id of ids) {
        const ok = await store.deleteRemoved(id)
        if (ok) deleted.push(id)
        else failed.push(id)
      }
      setBulkBusy(false)
      setSelectedIds(failed)
      onPurged(deleted)
      if (deleted.length > 0) notify(fill(t('deletedSelectedToast'), { count: deleted.length }), true)
    })()
  }

  const head = h('div', { className: 'dsl-removed-head' },
    h('p', { className: 'dsl-removed-hint' }, fill(t('removedHint'), { days: REMOVED_RETENTION_DAYS })),
    h('button', {
      type: 'button', className: 'dsl-text-button dsl-removed-clear',
      disabled: snapshot.removedPending || bulkBusy || !ready,
      onClick: clearAll,
    }, confirmClear
      ? fill(t('confirmClearRemoved'), { count: rows.length })
      : t('clearRemoved')))

  const selectedSet = new Set(selectedIds)
  const bulkBar = selectedIds.length > 0
    ? h('div', { className: 'dsl-bulk-bar', role: 'group', 'aria-label': t('bulkActionsLabel') },
      h('span', { className: 'dsl-bulk-count' }, fill(t('selectedRemovedCount'), { count: selectedIds.length })),
      h('button', {
        type: 'button', className: 'dsl-text-button',
        disabled: snapshot.pending.size > 0 || snapshot.removedPending || bulkBusy || !ready,
        onClick: restoreSelected,
      }, t('restoreSelected')),
      h('button', {
        type: 'button', className: 'dsl-text-button',
        style: confirmDeleteSelected ? { color: 'var(--dsw-alias-state-error-primary)' } : undefined,
        disabled: snapshot.removedPending || bulkBusy || !ready,
        onClick: deleteSelected,
      }, confirmDeleteSelected
        ? fill(t('confirmDeleteSelected'), { count: selectedIds.length })
        : t('deleteSelected')),
      h('button', {
        type: 'button', className: 'dsl-text-button',
        onClick: () => { setSelectedIds([]); setConfirmDeleteSelected(false) },
      }, t('clearSelection')))
    : null

  const rowsUi = visibleRows.length === 0
    ? h('p', { className: 'dsl-empty-hint' }, t('noMatches'))
    : h('ul', { className: 'dsl-list dsl-removed-list' }, visibleRows.map((row) => {
      const title = row.title || t('untitled')
      const busy = snapshot.pending.has(row.sessionId) || bulkBusy
      const removedAt = row.removedAt ?? row.markedAt
      const confirmingDelete = confirmDeleteId === row.sessionId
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
          ? h(SummaryText, { summary: row.summary, t, label: title })
          : null)
      const side = h('span', { className: 'dsl-row-side' },
        h('button', {
          type: 'button', className: 'dsl-text-button dsl-restore-btn',
          title: t('restore'),
          'aria-label': fill(t('restoreLabel'), { title }),
          disabled: busy || snapshot.removedPending || !ready,
          onClick: (event: React.MouseEvent) => { event.preventDefault(); event.stopPropagation(); restoreOne(row) },
        }, t('restore')),
        h('button', {
          type: 'button', className: 'dsl-text-button dsl-delete-removed',
          title: confirmingDelete ? t('confirmDeleteRemoved') : t('deleteForever'),
          'aria-label': fill(t('removeLabel'), {
            action: t(confirmingDelete ? 'confirmDeleteRemoved' : 'deleteForever'), title,
          }),
          disabled: busy || snapshot.removedPending || !ready,
          onClick: (event: React.MouseEvent) => { event.preventDefault(); event.stopPropagation(); deleteOne(row) },
        }, confirmingDelete ? t('confirmDeleteRemoved') : t('deleteForever')))
      const line = h('div', { className: 'dsl-row-line' },
        h('span', { className: 'dsl-row-check' },
          h('input', {
            type: 'checkbox',
            checked: selectedSet.has(row.sessionId),
            'aria-label': fill(t('selectRemovedLabel'), { title }),
            disabled: !ready,
            onChange: () => {
              setConfirmDeleteSelected(false)
              setSelectedIds((previous) => (
                previous.includes(row.sessionId)
                  ? previous.filter((id) => id !== row.sessionId)
                  : [...previous, row.sessionId]
              ))
            },
          })),
        h('span', { className: 'dsl-row-glyph', 'aria-hidden': 'true' }, h(BookmarkGlyph, { size: 18 })),
        body, side)
      return h('li', { key: row.sessionId, className: 'dsl-row dsl-removed-row' }, line)
    }))

  return h('section', { className: 'dsl-removed', 'aria-label': fill(t('removedToggle'), { count: rows.length }) },
    head, bulkBar, rowsUi)
}
