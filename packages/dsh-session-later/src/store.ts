import {
  MAX_LATER_SESSIONS,
  STORAGE_UNIT,
  emptyState,
  normalizeTagList,
  normalizeTagText,
  normalizeState,
  sameTags,
  sameState,
  type LaterState,
} from './shared.js'

/**
 * DSH JSON KV unit owned by this plugin. A bump of `version` must keep older
 * versions readable through `compatibleVersions` or ship an explicit migration.
 */
export const DESCRIPTOR = Object.freeze({
  name: STORAGE_UNIT,
  version: 1,
  tables: [],
  hasGlobal: true,
})

export interface KvUnit {
  loadAll(): Promise<{ tables: Record<string, Record<string, unknown>>; global: unknown }>
  setGlobal(value: unknown): Promise<void>
  close(): Promise<void>
}

export interface JsonKvBackend {
  kv?: {
    open(descriptor: typeof DESCRIPTOR): Promise<KvUnit>
  }
}

export class SessionLaterStore {
  private readonly backend: JsonKvBackend
  private unit: KvUnit | null = null
  private state: LaterState = emptyState()
  private writeChain: Promise<unknown> = Promise.resolve()
  private closing = false
  private closePromise: Promise<void> | null = null

  constructor(backend: JsonKvBackend) {
    this.backend = backend
  }

  static async open(backend: JsonKvBackend): Promise<SessionLaterStore> {
    const store = new SessionLaterStore(backend)
    await store.open()
    return store
  }

  async open(): Promise<void> {
    const kv = this.backend?.kv
    if (kv === undefined) throw new Error('会话「稍后」存储不可用：缺少 JSON KV 后端')
    const unit = await kv.open(DESCRIPTOR)
    try {
      const { global } = await unit.loadAll()
      this.state = normalizeState(global)
    } catch (error) {
      await unit.close()
      throw error
    }
    this.unit = unit
  }

  snapshot(): LaterState {
    return {
      version: 1,
      items: this.state.items.map((item) => ({
        ...item,
        ...(item.tags !== undefined ? { tags: [...item.tags] } : {}),
      })),
      ...(this.state.pinDisabled === true ? { pinDisabled: true } : {}),
    }
  }

  private commit(action: (current: LaterState) => LaterState): Promise<LaterState> {
    if (this.closing) return Promise.reject(new Error('会话「稍后」存储正在关闭或已关闭'))
    if (this.unit === null) return Promise.reject(new Error('会话「稍后」存储尚未就绪'))
    const unit = this.unit
    const operation = this.writeChain.then(async () => {
      const current = this.snapshot()
      const next = action(current)
      // Idempotent operations (re-marking, unmarking an unknown id) stay no-ops.
      if (sameState(current, next)) return current
      await unit.setGlobal(next)
      this.state = next
      return this.snapshot()
    })
    this.writeChain = operation.catch(() => undefined)
    return operation
  }

  setLater(sessionId: string, later: boolean, now: number = Date.now()): Promise<LaterState> {
    if (typeof sessionId !== 'string' || sessionId.trim().length === 0) {
      return Promise.reject(new Error('会话 ID 无效'))
    }
    if (typeof later !== 'boolean') {
      return Promise.reject(new Error('稍后标记必须是布尔值'))
    }
    if (!Number.isFinite(now) || !Number.isInteger(now) || now < 0) {
      return Promise.reject(new Error('标记时间无效'))
    }
    return this.commit((state) => {
      const exists = state.items.some((item) => item.sessionId === sessionId)
      if (later) {
        // Marking an already marked Session is idempotent: keep its original time and position.
        if (exists) return state
        if (state.items.length >= MAX_LATER_SESSIONS) throw new Error('稍后会话数量已达上限')
        return {
          version: 1,
          items: [{ sessionId, markedAt: now }, ...state.items],
          ...(state.pinDisabled === true ? { pinDisabled: true } : {}),
        }
      }
      if (!exists) return state
      return {
        version: 1,
        items: state.items.filter((item) => item.sessionId !== sessionId),
        ...(state.pinDisabled === true ? { pinDisabled: true } : {}),
      }
    })
  }

  /** Persist the native-pinning switch. Setting it never touches Later marks. */
  setPinDisabled(disabled: boolean): Promise<LaterState> {
    if (typeof disabled !== 'boolean') {
      return Promise.reject(new Error('置顶开关必须是布尔值'))
    }
    return this.commit((state) => {
      if ((state.pinDisabled === true) === disabled) return state
      if (disabled) return { version: 1, items: state.items, pinDisabled: true }
      return { version: 1, items: state.items }
    })
  }

  /** Replace the tags of one marked Session; rejects unmarked sessions. */
  setTags(sessionId: string, tags: unknown): Promise<LaterState> {
    if (typeof sessionId !== 'string' || sessionId.trim().length === 0) {
      return Promise.reject(new Error('会话 ID 无效'))
    }
    let normalized: string[]
    try {
      normalized = normalizeTagList(tags)
    } catch (error) {
      return Promise.reject(error)
    }
    return this.commit((state) => {
      const index = state.items.findIndex((item) => item.sessionId === sessionId)
      if (index < 0) throw new Error('该会话未标记为稍后，无法编辑标签')
      const current = state.items[index]
      if (sameTags(current.tags, normalized)) return state
      const items = state.items.map((item, position) => {
        if (position !== index) return item
        return {
          sessionId: item.sessionId,
          markedAt: item.markedAt,
          ...(normalized.length > 0 ? { tags: normalized } : {}),
        }
      })
      return {
        version: 1,
        items,
        ...(state.pinDisabled === true ? { pinDisabled: true } : {}),
      }
    })
  }

  /** Rename one tag across every marked Session (case-insensitive match). */
  renameTag(from: unknown, to: unknown): Promise<LaterState> {
    let oldTag: string
    let newTag: string
    try {
      oldTag = normalizeTagText(from)
      newTag = normalizeTagText(to)
    } catch (error) {
      return Promise.reject(error)
    }
    if (oldTag === newTag) return Promise.resolve(this.snapshot())
    return this.commit((state) => {
      const oldKey = oldTag.toLowerCase()
      let changed = false
      const items = state.items.map((item) => {
        const tags = item.tags
        if (tags === undefined || !tags.some((tag) => tag.toLowerCase() === oldKey)) return item
        changed = true
        const next: string[] = []
        const seen = new Set<string>()
        for (const tag of tags) {
          const replacement = tag.toLowerCase() === oldKey ? newTag : tag
          const key = replacement.toLowerCase()
          if (seen.has(key)) continue
          seen.add(key)
          next.push(replacement)
        }
        return {
          sessionId: item.sessionId,
          markedAt: item.markedAt,
          ...(next.length > 0 ? { tags: next } : {}),
        }
      })
      if (!changed) return state
      return {
        version: 1,
        items,
        ...(state.pinDisabled === true ? { pinDisabled: true } : {}),
      }
    })
  }

  /** Remove one tag from every marked Session (case-insensitive match). */
  deleteTag(tag: unknown): Promise<LaterState> {
    let target: string
    try {
      target = normalizeTagText(tag)
    } catch (error) {
      return Promise.reject(error)
    }
    const key = target.toLowerCase()
    return this.commit((state) => {
      let changed = false
      const items = state.items.map((item) => {
        if (item.tags === undefined || !item.tags.some((candidate) => candidate.toLowerCase() === key)) return item
        changed = true
        const next = item.tags.filter((candidate) => candidate.toLowerCase() !== key)
        return {
          sessionId: item.sessionId,
          markedAt: item.markedAt,
          ...(next.length > 0 ? { tags: next } : {}),
        }
      })
      if (!changed) return state
      return {
        version: 1,
        items,
        ...(state.pinDisabled === true ? { pinDisabled: true } : {}),
      }
    })
  }

  close(): Promise<void> {
    if (this.closePromise !== null) return this.closePromise
    this.closing = true
    this.closePromise = (async () => {
      await this.writeChain
      const unit = this.unit
      this.unit = null
      if (unit !== null) await unit.close()
    })()
    return this.closePromise
  }
}
