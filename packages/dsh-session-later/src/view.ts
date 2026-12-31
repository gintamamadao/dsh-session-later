import type { LaterItem } from './shared.js'

/**
 * Pure view-model helpers for the Later panel. They accept the loosely shaped
 * snapshots the DSH Client exposes and never mutate them; missing or unknown
 * fields degrade to an empty value instead of hiding a marked Session.
 */
export interface LaterRow {
  readonly sessionId: string
  readonly title: string
  readonly workspace: string
  readonly markedAt: number
  readonly tags: readonly string[]
  readonly summary: string
  readonly removedAt: number | null
  readonly updatedAt: number | null
  readonly archived: boolean
  readonly missing: boolean
  readonly running: boolean
  readonly waiting: boolean
  readonly unread: boolean
}

interface SessionSummary {
  id?: unknown
  title?: unknown
  /** Always present on DSH summaries: title, then the project directory name, then the session id. */
  displayTitle?: unknown
  cwd?: unknown
  updatedAt?: unknown
  createdAt?: unknown
  origin?: unknown
}

interface WorkspaceItem {
  workspaceId?: unknown
  title?: unknown
  path?: unknown
  sessionIds?: unknown
}

interface SessionsSnapshot {
  phase?: unknown
  byId?: Record<string, SessionSummary>
}

interface WorkspacesSnapshot {
  items?: WorkspaceItem[]
  archivedSessionIds?: unknown[]
}

interface SessionStatusLike {
  running?: unknown
  pendingInteraction?: unknown
  completionUnread?: unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finiteNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function cleanText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

/** Last non-empty path segment, accepting both POSIX and Windows separators. */
export function basename(path: unknown): string {
  const text = cleanText(path)
  if (text.length === 0) return ''
  const parts = text.split(/[\\/]+/).filter((part) => part.length > 0)
  return parts.length === 0 ? '' : parts[parts.length - 1]
}

function statusOf(statuses: unknown, sessionId: string): SessionStatusLike {
  if (statuses && typeof (statuses as { get?: unknown }).get === 'function') {
    const value = (statuses as { get(id: string): unknown }).get(sessionId)
    return isRecord(value) ? value : {}
  }
  if (isRecord(statuses)) {
    const value = statuses[sessionId]
    return isRecord(value) ? value : {}
  }
  return {}
}

export function buildRows(
  items: readonly LaterItem[],
  sessions: unknown,
  workspaces: unknown,
  statuses: unknown,
): LaterRow[] {
  const sessionSnapshot: SessionsSnapshot = isRecord(sessions) ? sessions : {}
  const workspaceSnapshot: WorkspacesSnapshot = isRecord(workspaces) ? workspaces : {}
  const byId: Record<string, SessionSummary> = isRecord(sessionSnapshot.byId) ? sessionSnapshot.byId : {}
  // DSH session lists are `pending` until their first baseline arrives (the
  // current client only ever reports pending → ready). Only an explicit ready
  // snapshot can prove that a marked Session no longer exists; a future error
  // or loading phase must degrade to "unknown", never to "unavailable".
  const sessionsLoaded = isRecord(sessions) && sessionSnapshot.phase === 'ready'
  const itemsList: WorkspaceItem[] = Array.isArray(workspaceSnapshot.items) ? workspaceSnapshot.items : []
  const archivedIds = new Set(
    (Array.isArray(workspaceSnapshot.archivedSessionIds) ? workspaceSnapshot.archivedSessionIds : [])
      .filter((id): id is string => typeof id === 'string'),
  )
  const workspaceOf = new Map<string, string>()
  for (const workspace of itemsList) {
    if (!isRecord(workspace)) continue
    const label = cleanText(workspace.title) || basename(workspace.path)
    if (label.length === 0 || !Array.isArray(workspace.sessionIds)) continue
    for (const sessionId of workspace.sessionIds) {
      if (typeof sessionId === 'string' && !workspaceOf.has(sessionId)) workspaceOf.set(sessionId, label)
    }
  }

  const rows = items.map((item): LaterRow => {
    const summary = isRecord(byId[item.sessionId]) ? byId[item.sessionId] : undefined
    const status = statusOf(statuses, item.sessionId)
    const workspace = workspaceOf.get(item.sessionId)
      || basename(summary?.cwd)
      || cleanText(summary?.cwd)
    return {
      sessionId: item.sessionId,
      // DSH always projects displayTitle (title → project directory name → id);
      // `title` itself is optional. Prefer the full display title when present.
        title: cleanText(summary?.displayTitle) || cleanText(summary?.title),
        workspace,
        markedAt: item.markedAt,
        tags: Array.isArray(item.tags) ? [...item.tags] : [],
        summary: cleanText(item.summary),
        removedAt: finiteNumber((item as { removedAt?: unknown }).removedAt),
        updatedAt: finiteNumber(summary?.updatedAt) ?? finiteNumber(summary?.createdAt),
      archived: archivedIds.has(item.sessionId),
      missing: sessionsLoaded && summary === undefined,
      running: status.running === true,
      // DSH 0.4 stores a pending-interaction descriptor object (or leaves it
      // undefined); older fixtures may use `true`, so test for presence.
      waiting: status.pendingInteraction !== undefined && status.pendingInteraction !== null && status.pendingInteraction !== false,
      unread: status.completionUnread === true,
    }
  })

  const rank = (row: LaterRow): number => (row.missing ? 2 : row.archived ? 1 : 0)
  const activity = (row: LaterRow): number => row.updatedAt ?? row.markedAt
  rows.sort((left, right) => {
    if (rank(left) !== rank(right)) return rank(left) - rank(right)
    if (activity(left) !== activity(right)) return activity(right) - activity(left)
    if (left.markedAt !== right.markedAt) return right.markedAt - left.markedAt
    return left.sessionId.localeCompare(right.sessionId)
  })
  return rows
}

export interface TagStat {
  /** Lower-cased identity used for matching and selection state. */
  readonly key: string
  /** Display spelling: the first form encountered in row order. */
  readonly tag: string
  readonly count: number
}

/**
 * Distinct tags across the rows with their usage counts, ordered by count
 * (descending) then name. Tags are compared case-insensitively.
 */
export function collectTags(rows: readonly LaterRow[]): TagStat[] {
  const stats = new Map<string, { tag: string; count: number }>()
  for (const row of rows) {
    for (const tag of row.tags) {
      const key = tag.toLowerCase()
      const existing = stats.get(key)
      if (existing) existing.count += 1
      else stats.set(key, { tag, count: 1 })
    }
  }
  return [...stats.entries()]
    .map(([key, value]) => ({ key, tag: value.tag, count: value.count }))
    .sort((left, right) => right.count - left.count || left.tag.localeCompare(right.tag) || left.key.localeCompare(right.key))
}

/**
 * Search matches title, workspace or tag text. Selected tags are a case-insensitive
 * AND filter: every selected tag must be present on the row.
 */
export function filterRows(
  rows: readonly LaterRow[],
  query: string,
  selectedTags: readonly string[] = [],
  untaggedOnly = false,
): LaterRow[] {
  const needle = query.trim().toLowerCase()
  const selected = [...new Set(selectedTags.map((tag) => tag.toLowerCase()))]
  return rows.filter((row) => {
    if (untaggedOnly && row.tags.length > 0) return false
    if (selected.length > 0) {
      const keys = new Set(row.tags.map((tag) => tag.toLowerCase()))
      if (!selected.every((tag) => keys.has(tag))) return false
    }
    if (needle.length === 0) return true
    return `${row.title}\n${row.workspace}\n${row.tags.join('\n')}\n${row.summary}`.toLowerCase().includes(needle)
  })
}

/** Compact relative time for a list row; deterministic for a supplied `now`. */
export function formatRelative(timestamp: number, now: number, lang: 'zh' | 'en' = 'zh'): string {
  const safe = Number.isFinite(timestamp) ? timestamp : now
  const diffSeconds = Math.max(0, Math.floor((now - safe) / 1000))
  if (diffSeconds < 45) return lang === 'en' ? 'just now' : '刚刚'
  const minutes = Math.floor(diffSeconds / 60)
  if (minutes < 60) return lang === 'en' ? `${Math.max(1, minutes)}m ago` : `${Math.max(1, minutes)} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return lang === 'en' ? `${hours}h ago` : `${hours} 小时前`
  const days = Math.floor(hours / 24)
  if (days < 7) return lang === 'en' ? `${days}d ago` : `${days} 天前`
  const then = new Date(safe)
  const current = new Date(now)
  if (lang === 'en') {
    const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' }
    if (then.getFullYear() !== current.getFullYear()) options.year = 'numeric'
    return then.toLocaleDateString('en-US', options)
  }
  const month = then.getMonth() + 1
  const day = then.getDate()
  if (then.getFullYear() !== current.getFullYear()) return `${then.getFullYear()}年${month}月${day}日`
  return `${month}月${day}日`
}
