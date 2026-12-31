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

/** Upper bound grows with the product; it exists only to reject corrupt data. */
export const MAX_LATER_SESSIONS = 10_000

export const CORRUPT_MESSAGE = '会话「稍后」数据版本不兼容或已损坏，未作修改'

export interface LaterItem {
  readonly sessionId: string
  /** Unix epoch milliseconds when the user marked the Session. */
  readonly markedAt: number
}

export interface LaterState {
  readonly version: 1
  /** Newest mark first. */
  readonly items: readonly LaterItem[]
  /** When true, the plugin hides native pinning and keeps the pin set empty. Omitted while false. */
  readonly pinDisabled?: boolean
}

export function emptyState(): LaterState {
  return { version: 1, items: [] }
}

export function sameState(a: LaterState, b: LaterState): boolean {
  if (a === b) return true
  if ((a.pinDisabled === true) !== (b.pinDisabled === true)) return false
  if (a.items.length !== b.items.length) return false
  for (let index = 0; index < a.items.length; index += 1) {
    const left = a.items[index]
    const right = b.items[index]
    if (left.sessionId !== right.sessionId || left.markedAt !== right.markedAt) return false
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
  return { sessionId, markedAt }
}

/** Validate untrusted saved or incoming state; never silently drops user data. */
export function normalizeState(saved: unknown): LaterState {
  if (saved === undefined || saved === null) return emptyState()
  if (!isRecord(saved)) throw new Error(CORRUPT_MESSAGE)
  if (saved.version !== 1) throw new Error(CORRUPT_MESSAGE)
  if (!Array.isArray(saved.items)) throw new Error(CORRUPT_MESSAGE)
  if (saved.items.length > MAX_LATER_SESSIONS) throw new Error(CORRUPT_MESSAGE)
  const pinDisabled = saved.pinDisabled
  if (pinDisabled !== undefined && typeof pinDisabled !== 'boolean') throw new Error(CORRUPT_MESSAGE)
  const seen = new Set<string>()
  const items: LaterItem[] = []
  for (const raw of saved.items) {
    const item = normalizeItem(raw)
    if (seen.has(item.sessionId)) throw new Error(CORRUPT_MESSAGE)
    seen.add(item.sessionId)
    items.push(item)
  }
  return { version: 1, items, ...(pinDisabled === true ? { pinDisabled: true } : {}) }
}
