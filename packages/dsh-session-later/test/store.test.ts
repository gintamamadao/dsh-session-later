import { describe, expect, it } from 'vitest'
import {
  DESCRIPTOR,
  SessionLaterStore,
  type JsonKvBackend,
  type KvUnit,
} from '../src/store.js'
import { MAX_LATER_SESSIONS, normalizeState, sameState } from '../src/shared.js'

class MemoryKv {
  global: unknown = undefined
  closed = false
  failWrites = false
  writeCount = 0
  openCount = 0
  private readonly backend: MemoryBackend

  constructor(backend: MemoryBackend) {
    this.backend = backend
  }

  async loadAll() {
    return { tables: {}, global: this.backend.saved === undefined ? undefined : structuredClone(this.backend.saved) }
  }

  async setGlobal(value: unknown) {
    if (this.failWrites) throw new Error('disk full')
    this.writeCount += 1
    this.backend.saved = structuredClone(value)
  }

  async close() {
    this.closed = true
  }
}

class MemoryBackend implements JsonKvBackend {
  saved: unknown = undefined
  units: MemoryKv[] = []
  kv = {
    open: async (descriptor: typeof DESCRIPTOR) => {
      expect(descriptor).toBe(DESCRIPTOR)
      const unit = new MemoryKv(this)
      this.units.push(unit)
      return unit as unknown as KvUnit
    },
  }
}

async function openStore(): Promise<{ backend: MemoryBackend; store: SessionLaterStore }> {
  const backend = new MemoryBackend()
  const store = await SessionLaterStore.open(backend)
  return { backend, store }
}

describe('normalizeState', () => {
  it('treats a missing record as empty', () => {
    expect(normalizeState(undefined)).toEqual({ version: 1, items: [] })
    expect(normalizeState(null)).toEqual({ version: 1, items: [] })
  })

  it('keeps a valid state and rejects unknown versions', () => {
    const state = { version: 1, items: [{ sessionId: 's1', markedAt: 10 }] }
    expect(normalizeState(state)).toEqual(state)
    expect(() => normalizeState({ version: 2, items: [] })).toThrow(/版本不兼容|已损坏/)
  })

  it('rejects corrupted items instead of dropping user marks', () => {
    expect(() => normalizeState({ version: 1, items: [{ sessionId: '', markedAt: 1 }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: -1 }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1.5 }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: NaN }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1 }, { sessionId: 'a', markedAt: 2 }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: 'nope' })).toThrow()
    expect(() => normalizeState([])).toThrow()
  })

  it('rejects a state beyond the documented safety cap', () => {
    const items = Array.from({ length: MAX_LATER_SESSIONS + 1 }, (_, index) => ({ sessionId: `s${index}`, markedAt: index }))
    expect(() => normalizeState({ version: 1, items })).toThrow()
  })

  it('accepts the optional pinDisabled switch and rejects non-boolean values', () => {
    expect(normalizeState({ version: 1, items: [], pinDisabled: true })).toEqual({ version: 1, items: [], pinDisabled: true })
    expect(normalizeState({ version: 1, items: [], pinDisabled: false })).toEqual({ version: 1, items: [] })
    expect(() => normalizeState({ version: 1, items: [], pinDisabled: 'yes' })).toThrow()
    expect(sameState({ version: 1, items: [], pinDisabled: true }, { version: 1, items: [] })).toBe(false)
  })

  it('compares states by value', () => {
    const a = { version: 1 as const, items: [{ sessionId: 'a', markedAt: 1 }] }
    expect(sameState(a, { version: 1, items: [{ sessionId: 'a', markedAt: 1 }] })).toBe(true)
    expect(sameState(a, { version: 1, items: [{ sessionId: 'a', markedAt: 2 }] })).toBe(false)
    expect(sameState(a, { version: 1, items: [] })).toBe(false)
  })
})

describe('SessionLaterStore', () => {
  it('opens the dedicated JSON unit and starts empty', async () => {
    const backend = new MemoryBackend()
    const store = await SessionLaterStore.open(backend)
    expect(backend.units).toHaveLength(1)
    expect(store.snapshot()).toEqual({ version: 1, items: [] })
    await store.close()
    expect(backend.units[0].closed).toBe(true)
  })

  it('marks, re-marks idempotently, and unmarks', async () => {
    const { backend, store } = await openStore()
    expect(await store.setLater('a', true, 100)).toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 100 }] })
    expect(await store.setLater('b', true, 200)).toEqual({
      version: 1,
      items: [{ sessionId: 'b', markedAt: 200 }, { sessionId: 'a', markedAt: 100 }],
    })
    // Marking again keeps the original position and timestamp.
    expect(await store.setLater('a', true, 999)).toEqual(store.snapshot())
    expect(store.snapshot().items[1]).toEqual({ sessionId: 'a', markedAt: 100 })
    // Unmarking an unknown id is an idempotent no-op without a write.
    const writes = backend.units[0].writeCount
    await store.setLater('missing', false, 300)
    expect(backend.units[0].writeCount).toBe(writes)
    expect(await store.setLater('b', false, 300)).toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 100 }] })
    expect(backend.saved).toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 100 }] })
    await store.close()
  })

  it('returns defensive copies from snapshot', async () => {
    const { store } = await openStore()
    await store.setLater('a', true, 10)
    const snapshot = store.snapshot() as unknown as { items: Array<{ sessionId: string }> }
    snapshot.items.push({ sessionId: 'injected' })
    snapshot.items[0].sessionId = 'mutated'
    expect(store.snapshot()).toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 10 }] })
    await store.close()
  })

  it('persists the pin switch without touching Later marks', async () => {
    const backend = new MemoryBackend()
    const store = await SessionLaterStore.open(backend)
    await store.setLater('a', true, 100)
    expect(await store.setPinDisabled(true)).toEqual({
      version: 1,
      items: [{ sessionId: 'a', markedAt: 100 }],
      pinDisabled: true,
    })
    expect(backend.saved).toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 100 }], pinDisabled: true })
    // Idempotent: no extra write when the switch already holds its value.
    const writes = backend.units[0].writeCount
    await store.setPinDisabled(true)
    expect(backend.units[0].writeCount).toBe(writes)
    // Marks can still change while pinning is off.
    await store.setLater('b', true, 200)
    expect(store.snapshot().pinDisabled).toBe(true)
    expect(store.snapshot().items.map((item) => item.sessionId)).toEqual(['b', 'a'])
    await store.close()
    const reopened = await SessionLaterStore.open(backend)
    expect(reopened.snapshot()).toEqual({
      version: 1,
      items: [{ sessionId: 'b', markedAt: 200 }, { sessionId: 'a', markedAt: 100 }],
      pinDisabled: true,
    })
    expect(await reopened.setPinDisabled(false)).toEqual({
      version: 1,
      items: [{ sessionId: 'b', markedAt: 200 }, { sessionId: 'a', markedAt: 100 }],
    })
    expect(reopened.snapshot().pinDisabled).toBeUndefined()
    await expect(reopened.setPinDisabled('yes' as unknown as boolean)).rejects.toThrow('布尔值')
    await reopened.close()
  })

  it('serializes concurrent writes and persists across reopen', async () => {
    const backend = new MemoryBackend()
    const store = await SessionLaterStore.open(backend)
    const pending = [
      store.setLater('a', true, 1),
      store.setLater('b', true, 2),
      store.setLater('c', true, 3),
      store.setLater('b', false, 4),
    ]
    const results = await Promise.all(pending)
    expect(results.map((state) => state.items.map((item) => item.sessionId))).toEqual([
      ['a'], ['b', 'a'], ['c', 'b', 'a'], ['c', 'a'],
    ])
    await store.close()
    const reopened = await SessionLaterStore.open(backend)
    expect(reopened.snapshot()).toEqual({ version: 1, items: [{ sessionId: 'c', markedAt: 3 }, { sessionId: 'a', markedAt: 1 }] })
    await reopened.close()
  })

  it('refuses corrupted saved state without overwriting it', async () => {
    const backend = new MemoryBackend()
    backend.saved = { version: 1, items: [{ sessionId: 'a', markedAt: -5 }] }
    await expect(SessionLaterStore.open(backend)).rejects.toThrow(/版本不兼容|已损坏/)
    expect(backend.saved).toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: -5 }] })
    expect(backend.units[0].closed).toBe(true)
  })

  it('keeps the previous state when the storage write fails', async () => {
    const { backend, store } = await openStore()
    await store.setLater('a', true, 1)
    backend.units[0].failWrites = true
    await expect(store.setLater('b', true, 2)).rejects.toThrow('disk full')
    expect(store.snapshot()).toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 1 }] })
    backend.units[0].failWrites = false
    await expect(store.setLater('b', true, 3)).resolves.toEqual({
      version: 1,
      items: [{ sessionId: 'b', markedAt: 3 }, { sessionId: 'a', markedAt: 1 }],
    })
    await store.close()
  })

  it('rejects invalid requests', async () => {
    const { store } = await openStore()
    await expect(store.setLater('', true)).rejects.toThrow('会话 ID 无效')
    await expect(store.setLater('a', 'yes' as unknown as boolean)).rejects.toThrow('布尔值')
    await expect(store.setLater('a', true, 1.5)).rejects.toThrow('标记时间无效')
    await expect(store.setLater('a', true, -1)).rejects.toThrow('标记时间无效')
  })

  it('enforces the safety cap', async () => {
    const backend = new MemoryBackend()
    backend.saved = {
      version: 1,
      items: Array.from({ length: MAX_LATER_SESSIONS }, (_, index) => ({ sessionId: `s${index}`, markedAt: index })),
    }
    const store = await SessionLaterStore.open(backend)
    await expect(store.setLater('overflow', true, 1)).rejects.toThrow('上限')
    await store.close()
  })

  it('waits for queued writes before closing and rejects later writes', async () => {
    const { backend, store } = await openStore()
    const pending = store.setLater('a', true, 1)
    const closed = store.close()
    await expect(pending).resolves.toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 1 }] })
    await closed
    expect(backend.units[0].closed).toBe(true)
    expect(backend.saved).toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 1 }] })
    await expect(store.setLater('b', true, 2)).rejects.toThrow('关闭')
  })

  it('fails clearly when the JSON backend is missing', async () => {
    await expect(SessionLaterStore.open({})).rejects.toThrow('缺少 JSON KV 后端')
  })
})
