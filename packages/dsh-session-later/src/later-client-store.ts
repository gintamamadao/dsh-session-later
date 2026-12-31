import { normalizeState, sameState, type LaterItem, type LaterState } from './shared.js'

export type LaterPhase = 'loading' | 'ready' | 'error'

export interface LaterClientSnapshot {
  readonly phase: LaterPhase
  readonly items: readonly LaterItem[]
  /** Host-persisted switch: when true the plugin disables native pinning. */
  readonly pinDisabled: boolean
  /** A setPinDisabled call is in flight. */
  readonly pinPending: boolean
  /** A renameTag/deleteTag call is in flight. */
  readonly tagPending: boolean
  /** Initial load failure; the panel offers a retry. */
  readonly error: string | null
  /** Last mutation failure; the panel shows a dismissible notice. */
  readonly lastError: string | null
  readonly pending: ReadonlySet<string>
}

export interface LaterApi {
  getState(): Promise<unknown>
  setLater(sessionId: string, later: boolean): Promise<unknown>
  setPinDisabled(disabled: boolean): Promise<unknown>
  setTags(sessionId: string, tags: readonly string[]): Promise<unknown>
  renameTag(from: string, to: string): Promise<unknown>
  deleteTag(tag: string): Promise<unknown>
}

export type LaterNotifier = (message: string, ok: boolean) => void

export function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error
  if (error && typeof error === 'object') {
    const candidate = error as { message?: unknown; error?: unknown }
    if (typeof candidate.message === 'string' && candidate.message.length > 0) return candidate.message
    if (typeof candidate.error === 'string' && candidate.error.length > 0) return candidate.error
  }
  return String(error ?? 'Unknown error')
}

/**
 * Client-side mirror of the host-owned Later state. All Remote calls run
 * through one serial queue, so a refresh started before a toggle can never
 * overwrite the toggle's newer answer. The host remains the source of truth.
 */
export class LaterClientStore {
  private snapshot: LaterClientSnapshot = Object.freeze({
    phase: 'loading' as LaterPhase,
    items: Object.freeze([]) as readonly LaterItem[],
    pinDisabled: false,
    pinPending: false,
    tagPending: false,
    error: null,
    lastError: null,
    pending: new Set<string>() as ReadonlySet<string>,
  })
  private readonly listeners = new Set<() => void>()
  private readonly pendingCounts = new Map<string, number>()
  private api: LaterApi | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly notify: LaterNotifier = () => {},
    private readonly onMutated: () => void = () => {},
  ) {}

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getSnapshot = (): LaterClientSnapshot => this.snapshot

  attach(api: LaterApi): void {
    this.api = api
  }

  isMarked(sessionId: string): boolean {
    return this.snapshot.items.some((item) => item.sessionId === sessionId)
  }

  /** Retry only makes sense once a Remote API is attached. */
  canRetry(): boolean {
    return this.api !== null
  }

  private emit(): void {
    for (const listener of [...this.listeners]) listener()
  }

  private publish(patch: Partial<LaterClientSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch }
    this.emit()
  }

  private changePending(sessionId: string, delta: 1 | -1): void {
    const next = (this.pendingCounts.get(sessionId) ?? 0) + delta
    if (next <= 0) this.pendingCounts.delete(sessionId)
    else this.pendingCounts.set(sessionId, next)
    const pending = new Set(this.pendingCounts.keys())
    this.publish({ pending })
  }

  private accept(state: LaterState, clearLastError: boolean): void {
    const previous = this.snapshot
    const changed = !sameState({
      version: 1,
      items: previous.items,
      ...(previous.pinDisabled ? { pinDisabled: true } : {}),
    }, state)
    if (!changed && previous.phase === 'ready' && previous.error === null && (!clearLastError || previous.lastError === null)) return
    this.publish({
      phase: 'ready',
      items: state.items,
      pinDisabled: state.pinDisabled === true,
      error: null,
      lastError: clearLastError ? null : previous.lastError,
    })
  }

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task)
    this.queue = run.catch(() => undefined)
    return run
  }

  /** Pull the authoritative state; serialized behind any queued mutation. */
  refresh(): Promise<void> {
    return this.enqueue(async () => {
      const api = this.api
      if (api === null) return
      try {
        // A successful read proves the Host is reachable again, so any older
        // read/write error banner is stale and must not linger.
        this.accept(normalizeState(await api.getState()), true)
      } catch (error) {
        const message = errorMessage(error)
        if (this.snapshot.phase === 'ready') this.publish({ lastError: message })
        else this.publish({ phase: 'error', error: message })
      }
    })
  }

  /** Mark or unmark one Session. Resolves to whether the host accepted it. */
  setLater(sessionId: string, later: boolean): Promise<boolean> {
    if (typeof sessionId !== 'string' || sessionId.trim().length === 0) return Promise.resolve(false)
    if (this.api === null) return Promise.resolve(false)
    if (this.pendingCounts.has(sessionId)) return Promise.resolve(false)
    const api = this.api
    this.changePending(sessionId, 1)
    return this.enqueue(async () => {
      try {
        const state = normalizeState(await api.setLater(sessionId, later))
        this.accept(state, true)
        this.onMutated()
        return true
      } catch (error) {
        const message = errorMessage(error)
        this.publish({ lastError: message })
        this.notify(message, false)
        return false
      } finally {
        this.changePending(sessionId, -1)
      }
    })
  }

  clearError(): void {
    if (this.snapshot.lastError === null) return
    this.publish({ lastError: null })
  }

  private tagOperation(run: (api: LaterApi) => Promise<unknown>): Promise<boolean> {
    if (this.api === null || this.snapshot.tagPending) return Promise.resolve(false)
    const api = this.api
    this.publish({ tagPending: true })
    return this.enqueue(async () => {
      try {
        const state = normalizeState(await run(api))
        this.accept(state, true)
        this.onMutated()
        return true
      } catch (error) {
        const message = errorMessage(error)
        this.publish({ lastError: message })
        this.notify(message, false)
        return false
      } finally {
        this.publish({ tagPending: false })
      }
    })
  }

  /** Rename one tag in every marked Session. */
  renameTag(from: string, to: string): Promise<boolean> {
    if (typeof from !== 'string' || typeof to !== 'string') return Promise.resolve(false)
    if (from.trim().length === 0 || to.trim().length === 0) return Promise.resolve(false)
    return this.tagOperation((api) => api.renameTag(from, to))
  }

  /** Remove one tag from every marked Session. */
  deleteTag(tag: string): Promise<boolean> {
    if (typeof tag !== 'string' || tag.trim().length === 0) return Promise.resolve(false)
    return this.tagOperation((api) => api.deleteTag(tag))
  }

  /** Replace one marked Session's tag list; resolves to whether the Host accepted it. */
  setTags(sessionId: string, tags: readonly string[]): Promise<boolean> {
    if (typeof sessionId !== 'string' || sessionId.trim().length === 0) return Promise.resolve(false)
    if (!Array.isArray(tags)) return Promise.resolve(false)
    if (this.api === null) return Promise.resolve(false)
    if (this.pendingCounts.has(sessionId)) return Promise.resolve(false)
    const api = this.api
    this.changePending(sessionId, 1)
    return this.enqueue(async () => {
      try {
        const state = normalizeState(await api.setTags(sessionId, tags))
        this.accept(state, true)
        this.onMutated()
        return true
      } catch (error) {
        const message = errorMessage(error)
        this.publish({ lastError: message })
        this.notify(message, false)
        return false
      } finally {
        this.changePending(sessionId, -1)
      }
    })
  }

  /** Turn native pinning off or back on; persists through the Host. */
  setPinDisabled(disabled: boolean): Promise<boolean> {
    if (typeof disabled !== 'boolean') return Promise.resolve(false)
    if (this.api === null) return Promise.resolve(false)
    if (this.snapshot.pinPending) return Promise.resolve(false)
    const api = this.api
    this.publish({ pinPending: true })
    return this.enqueue(async () => {
      try {
        const state = normalizeState(await api.setPinDisabled(disabled))
        this.accept(state, true)
        this.onMutated()
        return true
      } catch (error) {
        const message = errorMessage(error)
        this.publish({ lastError: message })
        this.notify(message, false)
        return false
      } finally {
        this.publish({ pinPending: false })
      }
    })
  }

  /** The Client half could not mount or reach the Host Remote at all. */
  fail(error: unknown): void {
    this.publish({ phase: 'error', error: errorMessage(error) })
  }
}
