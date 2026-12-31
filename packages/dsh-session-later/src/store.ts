import {
  MAX_LATER_SESSIONS,
  STORAGE_UNIT,
  emptyState,
  normalizeSummaryText,
  normalizeTagList,
  normalizeTagText,
  normalizeState,
  pruneRemoved,
  recoverState,
  sameTags,
  sameState,
  type LaterItem,
  type LaterState,
  type LaterRecovery,
  type RemovedLaterItem,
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

export interface KvUnitOpenDescriptor {
  readonly name: string
  readonly version: number
  readonly tables: readonly string[]
  readonly hasGlobal: boolean
}

export interface JsonKvBackend {
  kv?: {
    open(descriptor: KvUnitOpenDescriptor): Promise<KvUnit>
  }
}

export class SessionLaterStore {
  private readonly backend: JsonKvBackend
  private unit: KvUnit | null = null
  private state: LaterState = emptyState()
  private recovery: LaterRecovery | null = null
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
      const { state: recovered, skipped } = recoverState(global)
      const pruned = pruneRemoved(recovered, Date.now())
      if (skipped > 0) {
        // Preserve the untouched original under a sibling KV unit before any
        // repaired state is written back to the main unit.
        const backup = `session_later_backup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`
        try {
          const backupUnit = await kv.open({ name: backup, version: 1, tables: [], hasGlobal: true })
          try {
            await backupUnit.setGlobal(global)
          } finally {
            await backupUnit.close()
          }
        } catch (error) {
          throw new Error(`会话「稍后」数据部分损坏，备份失败，未作修改：${error instanceof Error ? error.message : String(error)}`)
        }
        await unit.setGlobal(pruned)
        this.recovery = { skipped, backup }
      } else if (!sameState(recovered, pruned)) {
        await unit.setGlobal(pruned)
      }
      this.state = pruned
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
      ...(this.state.removed !== undefined && this.state.removed.length > 0
        ? {
          removed: this.state.removed.map((item) => ({
            ...item,
            ...(item.tags !== undefined ? { tags: [...item.tags] } : {}),
          })),
        }
        : {}),
      ...(this.state.pinDisabled === true ? { pinDisabled: true } : {}),
    }
  }

  /** Report from a partial recovery performed at open time; runtime only. */
  getRecovery(): LaterRecovery | null {
    return this.recovery === null ? null : { ...this.recovery }
  }

  private commit(action: (current: LaterState) => LaterState, now: number = Date.now()): Promise<LaterState> {
    if (this.closing) return Promise.reject(new Error('会话「稍后」存储正在关闭或已关闭'))
    if (this.unit === null) return Promise.reject(new Error('会话「稍后」存储尚未就绪'))
    const unit = this.unit
    const operation = this.writeChain.then(async () => {
      const before = this.snapshot()
      // Expired soft-deleted marks are purged on every write.
      const current = pruneRemoved(before, now)
      const next = action(current)
      // Idempotent operations (re-marking, unmarking an unknown id) stay no-ops.
      if (sameState(before, next)) return before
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
      const active = state.items.find((item) => item.sessionId === sessionId)
      const removedList = state.removed ?? []
      const inRemoved = removedList.find((item) => item.sessionId === sessionId)
      const withSwitch = (items: readonly LaterItem[], removed: readonly RemovedLaterItem[]): LaterState => ({
        version: 1,
        items,
        ...(removed.length > 0 ? { removed } : {}),
        ...(state.pinDisabled === true ? { pinDisabled: true } : {}),
      })
      if (later) {
        // Marking an already marked Session is idempotent: keep its original time and position.
        if (active !== undefined) return state
        if (state.items.length >= MAX_LATER_SESSIONS) throw new Error('稍后会话数量已达上限')
        if (inRemoved !== undefined) {
          // Re-marking a soft-deleted Session restores its tags, summary and
          // original markedAt from the recycle bin.
          const { removedAt: _removedAt, ...restored } = inRemoved
          return withSwitch([restored, ...state.items], removedList.filter((item) => item.sessionId !== sessionId))
        }
        return withSwitch([{ sessionId, markedAt: now }, ...state.items], removedList)
      }
      if (active === undefined) return state
      const tombstone: RemovedLaterItem = { ...active, removedAt: now }
      return withSwitch(
        state.items.filter((item) => item.sessionId !== sessionId),
        [tombstone, ...removedList.filter((item) => item.sessionId !== sessionId)],
      )
    }, now)
  }

  /** Persist the native-pinning switch. Setting it never touches Later marks. */
  setPinDisabled(disabled: boolean): Promise<LaterState> {
    if (typeof disabled !== 'boolean') {
      return Promise.reject(new Error('置顶开关必须是布尔值'))
    }
    return this.commit((state) => {
      if ((state.pinDisabled === true) === disabled) return state
      return {
        version: 1,
        items: state.items,
        ...(state.removed !== undefined ? { removed: state.removed } : {}),
        ...(disabled ? { pinDisabled: true } : {}),
      }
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
          ...(item.summary !== undefined ? { summary: item.summary } : {}),
          ...(normalized.length > 0 ? { tags: normalized } : {}),
        }
      })
      return { ...state, items }
    })
  }

  /** Replace (or clear) one marked Session's summary; rejects unmarked sessions. */
  setSummary(sessionId: string, summary: unknown): Promise<LaterState> {
    if (typeof sessionId !== 'string' || sessionId.trim().length === 0) {
      return Promise.reject(new Error('会话 ID 无效'))
    }
    let normalized: string | undefined
    if (typeof summary === 'string' && summary.trim().length === 0) normalized = undefined
    else {
      try {
        normalized = normalizeSummaryText(summary)
      } catch (error) {
        return Promise.reject(error)
      }
    }
    return this.commit((state) => {
      const index = state.items.findIndex((item) => item.sessionId === sessionId)
      if (index < 0) throw new Error('该会话未标记为稍后，无法编辑简介')
      const current = state.items[index]
      if (current.summary === normalized) return state
      const items = state.items.map((item, position) => {
        if (position !== index) return item
        const { summary: _old, ...rest } = item
        return { ...rest, ...(normalized !== undefined ? { summary: normalized } : {}) }
      })
      return { ...state, items }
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
      const rewrite = <T extends LaterItem>(item: T): T => {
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
        const { tags: _old, ...rest } = item
        return {
          ...rest,
          ...(next.length > 0 ? { tags: next } : {}),
        } as T
      }
      const items = state.items.map(rewrite)
      const removed = (state.removed ?? []).map(rewrite)
      if (!changed) return state
      return {
        ...state,
        items,
        ...(removed.length > 0 ? { removed } : {}),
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
      const rewrite = <T extends LaterItem>(item: T): T => {
        if (item.tags === undefined || !item.tags.some((candidate) => candidate.toLowerCase() === key)) return item
        changed = true
        const next = item.tags.filter((candidate) => candidate.toLowerCase() !== key)
        const { tags: _old, ...rest } = item
        return {
          ...rest,
          ...(next.length > 0 ? { tags: next } : {}),
        } as T
      }
      const items = state.items.map(rewrite)
      const removed = (state.removed ?? []).map(rewrite)
      if (!changed) return state
      return {
        ...state,
        items,
        ...(removed.length > 0 ? { removed } : {}),
      }
    })
  }

  /**
   * Merge an exported state into the current one. Existing session ids (active
   * or soft-deleted) win; imported entries that collide are skipped. The
   * imported pin switch is intentionally ignored. Returns the merged state.
   */
  importState(raw: unknown, mode: 'merge' | 'replace' = 'merge'): Promise<LaterState> {
    if (mode !== 'merge' && mode !== 'replace') return Promise.reject(new Error('导入模式无效'))
    let incoming: LaterState
    try {
      incoming = pruneRemoved(normalizeState(raw), Date.now())
    } catch (error) {
      return Promise.reject(error)
    }
    return this.commit((state) => {
      if (mode === 'replace') {
        const next: LaterState = {
          version: 1,
          items: incoming.items,
          ...(incoming.removed !== undefined && incoming.removed.length > 0 ? { removed: incoming.removed } : {}),
          ...(state.pinDisabled === true ? { pinDisabled: true } : {}),
        }
        return sameState(state, next) ? state : next
      }
      const ids = new Set<string>([
        ...state.items.map((item) => item.sessionId),
        ...(state.removed ?? []).map((item) => item.sessionId),
      ])
      const items = [...state.items]
      for (const item of incoming.items) {
        if (ids.has(item.sessionId)) continue
        ids.add(item.sessionId)
        items.push(item)
      }
      if (items.length > MAX_LATER_SESSIONS) throw new Error('稍后会话数量已达上限')
      const removed = [...(state.removed ?? [])]
      for (const item of incoming.removed ?? []) {
        if (ids.has(item.sessionId)) continue
        ids.add(item.sessionId)
        removed.push(item)
        if (removed.length > MAX_LATER_SESSIONS) throw new Error('稍后会话数量已达上限')
      }
      if (items.length === state.items.length && removed.length === (state.removed ?? []).length) return state
      return {
        ...state,
        items,
        ...(removed.length > 0 ? { removed } : {}),
      }
    })
  }

  /** Permanently delete one soft-deleted entry. */
  deleteRemoved(sessionId: string): Promise<LaterState> {
    if (typeof sessionId !== 'string' || sessionId.trim().length === 0) {
      return Promise.reject(new Error('会话 ID 无效'))
    }
    return this.commit((state) => {
      const removed = state.removed ?? []
      if (!removed.some((item) => item.sessionId === sessionId)) return state
      const kept = removed.filter((item) => item.sessionId !== sessionId)
      const { removed: _old, ...rest } = state
      return { ...rest, ...(kept.length > 0 ? { removed: kept } : {}) }
    })
  }

  /** Permanently delete every soft-deleted entry. */
  clearRemoved(): Promise<LaterState> {
    return this.commit((state) => {
      if (state.removed === undefined || state.removed.length === 0) return state
      const { removed: _old, ...rest } = state
      return rest
    })
  }

  /** Purge soft-deleted entries whose 30-day retention window has elapsed. */
  pruneExpired(): Promise<LaterState> {
    return this.commit((state) => state)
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
