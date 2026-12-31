/**
 * Shared protocol and validation for the "Later" plugin.
 *
 * A Later mark is plugin-owned state keyed by Session id. It is deliberately
 * independent of DSH's native pin and archive sets and never writes to the
 * Session log.
 */
export const PACKAGE_NAME = 'dsh-session-later'
export const REMOTE_NAMESPACE = 'sessionLater'
export const PANEL_ID = 'session-later'
export const STORAGE_UNIT = 'session_later'

/**
 * Runtime capability level of the Host Remote surface, carried as the
 * non-persisted `api` field of `getState` results.
 *
 * Compatibility is negotiated as a range, not exact equality: the wire
 * `version` argument is the protocol level both sides agreed on. The Client
 * sends `min(HOST_API_VERSION, host.api)` it observed in getState, and the Host
 * accepts any level from `MIN_COMPATIBLE_CLIENT_API` through its own
 * `HOST_API_VERSION`. This lets pages opened before an update and linked
 * plugins reloaded with HMR keep working across compatible releases.
 *
 * DSH's typert-loader caches the generated `./typert` manifest per package for
 * the process lifetime, so a Client that depends on newly added Remote methods
 * or changed parameters needs a full DSH restart. Removing methods is safe for
 * hot updates only when the new Client no longer calls them. Keep the
 * descriptor surface stable; bump HOST_API_VERSION only when the Client starts
 * depending on a newer Host capability, and bump the minimums when old peers
 * truly break.
 */
export const HOST_API_VERSION = 5
/** Oldest Host API this Client build can still use (0.6.0 = 4). */
export const MIN_COMPATIBLE_HOST_API = 4
/** Oldest client protocol version this Host still accepts. */
export const MIN_COMPATIBLE_CLIENT_API = 4
/** Returned by Host write methods when the caller's protocol version is outside the compatible range. */
export const STALE_CLIENT_MESSAGE = '插件已更新，请刷新页面后再操作'

/** Upper bound grows with the product; it exists only to reject corrupt data. */
export const MAX_LATER_SESSIONS = 10_000

export const MAX_TAGS_PER_SESSION = 5
export const MAX_TAG_LENGTH = 24
export const MAX_SUMMARY_LENGTH = 2000
/** Recent user turns included alongside the first turn for context. */
export const SUMMARY_RECENT_TURNS = 4
/** Per-message code-point cap before the excerpt leaves the Host. */
export const SUMMARY_MESSAGE_CHARS = 4000
/** Output-token budget for one generated summary. */
export const SUMMARY_OUTPUT_MAX_TOKENS = 500
/** Safety cap for a generated summary; longer output is cut at a sentence boundary. */
export const SUMMARY_GENERATED_MAX_CHARS = 500
/** Summaries longer than this show a collapsed preview with an expand control. */
export const SUMMARY_PREVIEW_CHARS = 120
/** Client-side guard for imported JSON files. */
export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024
/** Soft-deleted marks (and their tags/summary) are kept this long for restore. */
export const REMOVED_RETENTION_DAYS = 30
export const REMOVED_RETENTION_MS = REMOVED_RETENTION_DAYS * 24 * 60 * 60 * 1000

export const TAG_INVALID_MESSAGE = `标签需为 1–${MAX_TAG_LENGTH} 个字符，且不能包含控制字符`
export const TAG_LIMIT_MESSAGE = `每个会话最多 ${MAX_TAGS_PER_SESSION} 个标签`
export const SUMMARY_INVALID_MESSAGE = `简介需为 1–${MAX_SUMMARY_LENGTH} 个字符`
const TAG_CONTROL_CHARS = /[\u0000-\u001F\u007F]/

export const CORRUPT_MESSAGE = '会话「稍后」数据版本不兼容或已损坏，未作修改'

export interface LaterItem {
  readonly sessionId: string
  /** Unix epoch milliseconds when the user marked the Session. */
  readonly markedAt: number
  /** User labels, absent when empty. Unique (case-insensitive) per item. */
  readonly tags?: readonly string[]
  /** Optional short summary, absent when empty. */
  readonly summary?: string
}

export interface RemovedLaterItem extends LaterItem {
  /** Unix epoch milliseconds when the user removed the mark. */
  readonly removedAt: number
}

export interface LaterState {
  readonly version: 1
  /** Newest mark first. */
  readonly items: readonly LaterItem[]
  /** Soft-deleted marks kept for restore; absent when empty. */
  readonly removed?: readonly RemovedLaterItem[]
}

/** Runtime-only report about a partial recovery performed when the Host opened its store. */
export interface LaterRecovery {
  /** Number of damaged entries/fields that were skipped. */
  readonly skipped: number
  /** Name of the KV unit that holds the untouched original data, when a backup was written. */
  readonly backup?: string
}

export function emptyState(): LaterState {
  return { version: 1, items: [] }
}

export function sameTags(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  const left = a ?? []
  const right = b ?? []
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] !== right[index]) return false
  }
  return true
}

/**
 * Canonical form of one user-entered tag: NFC, trim, drop leading #/＃,
 * collapse whitespace, 1..MAX_TAG_LENGTH code points, no control characters.
 */
export function normalizeTagText(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error(TAG_INVALID_MESSAGE)
  const text = raw.normalize('NFC').trim().replace(/^[#＃]+/, '').trim().replace(/\s+/g, ' ')
  if (TAG_CONTROL_CHARS.test(text)) throw new Error(TAG_INVALID_MESSAGE)
  const length = Array.from(text).length
  if (length === 0 || length > MAX_TAG_LENGTH) throw new Error(TAG_INVALID_MESSAGE)
  return text
}

/**
 * Validate and canonicalize a complete tag list sent by a client. Duplicates
 * (case-insensitive) collapse to their first spelling; the limit applies to
 * the deduplicated result.
 */
export function normalizeTagList(raw: unknown): string[] {
  if (!Array.isArray(raw)) throw new Error(TAG_INVALID_MESSAGE)
  // Bound the work before normalizing untrusted input.
  if (raw.length > 100) throw new Error(TAG_LIMIT_MESSAGE)
  const tags: string[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const tag = normalizeTagText(entry)
    const key = tag.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    tags.push(tag)
  }
  if (tags.length > MAX_TAGS_PER_SESSION) throw new Error(TAG_LIMIT_MESSAGE)
  return tags
}

/**
 * Canonical form of a stored/edited summary: NFC, whitespace collapsed to one
 * space, 1..MAX_SUMMARY_LENGTH code points, no control characters.
 */
export function normalizeSummaryText(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error(SUMMARY_INVALID_MESSAGE)
  const text = raw.normalize('NFC').replace(/\s+/g, ' ').trim()
  if (TAG_CONTROL_CHARS.test(text)) throw new Error(SUMMARY_INVALID_MESSAGE)
  const length = Array.from(text).length
  if (length === 0 || length > MAX_SUMMARY_LENGTH) throw new Error(SUMMARY_INVALID_MESSAGE)
  return text
}

/**
 * Make a model's draft safe to store: strip control characters, collapse
 * whitespace and truncate to the documented limit. May return an empty string.
 */
export function sanitizeSummaryDraft(raw: string): string {
  const cleaned = raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)、])\s+/gm, '')
    .replace(/\*\*|__/g, '')
    .replace(/^\s*(?:摘要|总结)\s*[:：]\s*/, '')
    .normalize('NFC')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  const chars = Array.from(cleaned)
  if (chars.length <= SUMMARY_GENERATED_MAX_CHARS) return cleaned
  const limit = chars.slice(0, SUMMARY_GENERATED_MAX_CHARS)
  const enders = new Set(['。', '！', '？', '!', '?', '；', ';'])
  const floor = Math.floor(limit.length / 2)
  for (let index = limit.length - 1; index >= floor; index -= 1) {
    if (enders.has(limit[index])) return limit.slice(0, index + 1).join('').trim()
  }
  return limit.join('').trim()
}

/** Stored tags are trusted only after checking shape, limits and uniqueness. */
function normalizeStoredTags(raw: unknown): readonly string[] | undefined {
  if (raw === undefined) return undefined
  if (!Array.isArray(raw) || raw.length > MAX_TAGS_PER_SESSION) throw new Error(CORRUPT_MESSAGE)
  const tags: string[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    if (typeof entry !== 'string') throw new Error(CORRUPT_MESSAGE)
    let tag: string
    try {
      tag = normalizeTagText(entry)
    } catch {
      throw new Error(CORRUPT_MESSAGE)
    }
    const key = tag.toLowerCase()
    if (seen.has(key)) throw new Error(CORRUPT_MESSAGE)
    seen.add(key)
    tags.push(tag)
  }
  return tags.length > 0 ? tags : undefined
}

export function sameState(a: LaterState, b: LaterState): boolean {
  if (a === b) return true
  if (!sameItemList(a.items, b.items)) return false
  if (!sameRemovedList(a.removed, b.removed)) return false
  return true
}

function sameItem(left: LaterItem, right: LaterItem): boolean {
  return left.sessionId === right.sessionId
    && left.markedAt === right.markedAt
    && left.summary === right.summary
    && sameTags(left.tags, right.tags)
}

function sameItemList(left: readonly LaterItem[], right: readonly LaterItem[]): boolean {
  if (left.length !== right.length) return false
  for (let index = 0; index < left.length; index += 1) {
    if (!sameItem(left[index], right[index])) return false
  }
  return true
}

function sameRemovedList(left: readonly RemovedLaterItem[] | undefined, right: readonly RemovedLaterItem[] | undefined): boolean {
  const a = left ?? []
  const b = right ?? []
  if (a.length !== b.length) return false
  for (let index = 0; index < a.length; index += 1) {
    if (a[index].removedAt !== b[index].removedAt || !sameItem(a[index], b[index])) return false
  }
  return true
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function normalizeItem(raw: unknown): LaterItem {
  if (!isRecord(raw)) throw new Error(CORRUPT_MESSAGE)
  const { sessionId, markedAt } = raw
  if (typeof sessionId !== 'string' || sessionId.trim().length === 0) throw new Error(CORRUPT_MESSAGE)
  if (typeof markedAt !== 'number' || !Number.isFinite(markedAt) || markedAt < 0) throw new Error(CORRUPT_MESSAGE)
  if (!Number.isInteger(markedAt)) throw new Error(CORRUPT_MESSAGE)
  const tags = normalizeStoredTags(raw.tags)
  let summary: string | undefined
  if (raw.summary !== undefined) {
    try {
      summary = normalizeSummaryText(raw.summary)
    } catch {
      throw new Error(CORRUPT_MESSAGE)
    }
  }
  return {
    sessionId,
    markedAt,
    ...(tags !== undefined ? { tags } : {}),
    ...(summary !== undefined ? { summary } : {}),
  }
}

function normalizeRemovedItem(raw: unknown): RemovedLaterItem {
  const item = normalizeItem(raw)
  const removedAt = (raw as Record<string, unknown>).removedAt
  if (typeof removedAt !== 'number' || !Number.isFinite(removedAt) || removedAt < 0 || !Number.isInteger(removedAt)) {
    throw new Error(CORRUPT_MESSAGE)
  }
  return { ...item, removedAt }
}

/** Validate untrusted saved or incoming state; never silently drops user data. */
export function normalizeState(saved: unknown): LaterState {
  if (saved === undefined || saved === null) return emptyState()
  if (!isRecord(saved)) throw new Error(CORRUPT_MESSAGE)
  if (saved.version !== 1) throw new Error(CORRUPT_MESSAGE)
  if (!Array.isArray(saved.items)) throw new Error(CORRUPT_MESSAGE)
  if (saved.items.length > MAX_LATER_SESSIONS) throw new Error(CORRUPT_MESSAGE)
  const seen = new Set<string>()
  const items: LaterItem[] = []
  for (const raw of saved.items) {
    const item = normalizeItem(raw)
    if (seen.has(item.sessionId)) throw new Error(CORRUPT_MESSAGE)
    seen.add(item.sessionId)
    items.push(item)
  }
  const removed: RemovedLaterItem[] = []
  if (saved.removed !== undefined) {
    if (!Array.isArray(saved.removed) || saved.removed.length > MAX_LATER_SESSIONS) throw new Error(CORRUPT_MESSAGE)
    for (const raw of saved.removed) {
      const item = normalizeRemovedItem(raw)
      if (seen.has(item.sessionId)) throw new Error(CORRUPT_MESSAGE)
      seen.add(item.sessionId)
      removed.push(item)
    }
  }
  return {
    version: 1,
    items,
    ...(removed.length > 0 ? { removed } : {}),
  }
}

export interface RecoveredState {
  readonly state: LaterState
  /** Damaged entries/fields skipped during recovery. */
  readonly skipped: number
}

/**
 * Lenient loader for stored data of a KNOWN version (1). Unknown versions and
 * an unreadable top-level shape still throw; individual damaged entries or
 * optional top-level fields are skipped and counted so good marks survive.
 * The caller must back up the untouched original before persisting the result.
 */
export function recoverState(saved: unknown): RecoveredState {
  if (saved === undefined || saved === null) return { state: emptyState(), skipped: 0 }
  if (!isRecord(saved)) throw new Error(CORRUPT_MESSAGE)
  if (saved.version !== 1) throw new Error(CORRUPT_MESSAGE)
  if (!Array.isArray(saved.items)) throw new Error(CORRUPT_MESSAGE)
  if (saved.items.length > MAX_LATER_SESSIONS) throw new Error(CORRUPT_MESSAGE)
  let skipped = 0
  const seen = new Set<string>()
  const items: LaterItem[] = []
  for (const raw of saved.items) {
    try {
      const item = normalizeItem(raw)
      if (seen.has(item.sessionId)) { skipped += 1; continue }
      seen.add(item.sessionId)
      items.push(item)
    } catch {
      skipped += 1
    }
  }
  const removed: RemovedLaterItem[] = []
  if (saved.removed !== undefined) {
    if (!Array.isArray(saved.removed) || saved.removed.length > MAX_LATER_SESSIONS) {
      skipped += 1
    } else {
      for (const raw of saved.removed) {
        try {
          const item = normalizeRemovedItem(raw)
          if (seen.has(item.sessionId)) { skipped += 1; continue }
          seen.add(item.sessionId)
          removed.push(item)
        } catch {
          skipped += 1
        }
      }
    }
  }
  return {
    state: {
      version: 1,
      items,
      ...(removed.length > 0 ? { removed } : {}),
    },
    skipped,
  }
}

/** Drop soft-deleted entries whose retention window has elapsed. */
export function pruneRemoved(state: LaterState, now: number): LaterState {
  if (state.removed === undefined || state.removed.length === 0) return state
  const kept = state.removed.filter((item) => item.removedAt > now - REMOVED_RETENTION_MS)
  if (kept.length === state.removed.length) return state
  const { removed: _removed, ...rest } = state
  return {
    ...rest,
    ...(kept.length > 0 ? { removed: kept } : {}),
  }
}

export interface ImportPlan {
  readonly added: number
  readonly skipped: number
}

/**
 * Count what a merge import would do without mutating anything: entries whose
 * sessionId already exists (active or soft-deleted) are skipped, the rest added.
 */
export function planImport(current: LaterState, incoming: LaterState): ImportPlan {
  const ids = new Set<string>([
    ...current.items.map((item) => item.sessionId),
    ...(current.removed ?? []).map((item) => item.sessionId),
  ])
  let added = 0
  let skipped = 0
  for (const item of [...incoming.items, ...(incoming.removed ?? [])]) {
    if (ids.has(item.sessionId)) skipped += 1
    else {
      ids.add(item.sessionId)
      added += 1
    }
  }
  return { added, skipped }
}
