import React from 'react'
import { type LaterClientSnapshot, type LaterClientStore } from './later-client-store.js'
import { fill } from './client-dict.js'
import { SUMMARY_PREVIEW_CHARS } from './shared.js'
import { BookmarkGlyph } from './client-glyphs.js'

const h = React.createElement

function useLater(store: LaterClientStore): LaterClientSnapshot {
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
}

/* Session row hover action and trailing badge */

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
      // Match DSH's native row icon buttons (-4px margins) and pull the left
      // edge in further so the bookmark sits next to the archive icon instead
      // of leaving the full 12px row-action gap plus glyph padding.
      margin: '-4px -4px -4px -8px',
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

/** Collapsible summary text shared by active rows and the recycle bin. */
export function SummaryText(props: { summary: string; t: (key: string) => string; label?: string }): React.ReactNode {
  const { summary, t, label } = props
  const [expanded, setExpanded] = React.useState(false)
  const long = Array.from(summary).length > SUMMARY_PREVIEW_CHARS
  const action = t(expanded ? 'collapseSummary' : 'expandSummary')
  return h('span', { className: 'dsl-row-summary-row' },
    h('span', {
      className: `dsl-row-summary${long && !expanded ? ' is-collapsed' : ''}`,
      title: long && !expanded ? summary : undefined,
    }, summary),
    long
      ? h('button', {
        type: 'button', className: 'dsl-text-button dsl-summary-toggle',
        'aria-expanded': expanded ? 'true' : 'false',
        'aria-label': label ? `${action}: ${label}` : action,
        title: action,
        onClick: (event: React.MouseEvent) => {
          event.preventDefault()
          event.stopPropagation()
          setExpanded((value) => !value)
        },
      }, action)
      : null)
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

/* Sidebar panel entry and count */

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
