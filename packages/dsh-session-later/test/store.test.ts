import { describe, expect, it } from 'vitest'
import {
  DESCRIPTOR,
  SessionLaterStore,
  type JsonKvBackend,
  type KvUnit,
} from '../src/store.js'
import { MAX_LATER_SESSIONS, normalizeState, normalizeTagList, normalizeTagText, sameState } from '../src/shared.js'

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
    expect(normalizeState({ version: 1, items: [], pinDisabled: true, api: 2 })).toEqual({ version: 1, items: [], pinDisabled: true })
    expect(normalizeState({ version: 1, items: [], pinDisabled: true })).toEqual({ version: 1, items: [], pinDisabled: true })
    expect(normalizeState({ version: 1, items: [], pinDisabled: false })).toEqual({ version: 1, items: [] })
    expect(() => normalizeState({ version: 1, items: [], pinDisabled: 'yes' })).toThrow()
    expect(sameState({ version: 1, items: [], pinDisabled: true }, { version: 1, items: [] })).toBe(false)
  })

  it('accepts canonical tags and rejects malformed stored tags', () => {
    expect(normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: ['工作', 'Deep Work'] }] }))
      .toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: ['工作', 'Deep Work'] }] })
    expect(normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: [] }] }))
      .toEqual({ version: 1, items: [{ sessionId: 'a', markedAt: 1 }] })
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: 'x' }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: [''] }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: [1] }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: ['a', 'A'] }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: ['a', 'b', 'c', 'd', 'e', 'f'] }] })).toThrow()
    expect(() => normalizeState({ version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: ['x'.repeat(25)] }] })).toThrow()
    expect(sameState(
      { version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: ['x'] }] },
      { version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: ['y'] }] },
    )).toBe(false)
  })

  it('normalizes user-entered tags and enforces the limits', () => {
    expect(normalizeTagText('  ＃＃工作  安排  ')).toBe('工作 安排')
    expect(normalizeTagText('Deep   Work')).toBe('Deep Work')
    expect(normalizeTagText('#工作')).toBe('工作')
    expect(normalizeTagText('😀'.repeat(24))).toBe('😀'.repeat(24))
    expect(() => normalizeTagText('😀'.repeat(25))).toThrow()
    expect(() => normalizeTagText('   ')).toThrow()
    expect(() => normalizeTagText('a\u0007b')).toThrow()
    expect(normalizeTagList([' 工作 ', '工作', 'Work', 'work', '个人'])).toEqual(['工作', 'Work', '个人'])
    expect(() => normalizeTagList(['1', '2', '3', '4', '5', '6'])).toThrow('最多 5 个标签')
    expect(() => normalizeTagList('not an array')).toThrow()
    expect(normalizeTagList(Array.from({ length: 6 }, (_, index) => `tag${index % 2}`))).toEqual(['tag0', 'tag1'])
  })

  it('compares states by value', () => {
    expect(sameState(
      { version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: ['x'] }] },
      { version: 1, items: [{ sessionId: 'a', markedAt: 1, tags: ['x'] }] },
    )).toBe(true)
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

  it('stores normalized tags on a marked session, preserves them across other writes, and removes them with the mark', async () => {
    const { backend, store } = await openStore()
    await store.setLater('a', true, 100)
    expect(await store.setTags('a', [' 工作 ', '工作', '#等待', 'Work'])).toEqual({
      version: 1,
      items: [{ sessionId: 'a', markedAt: 100, tags: ['工作', '等待', 'Work'] }],
    })
    expect(backend.saved).toEqual({
      version: 1,
      items: [{ sessionId: 'a', markedAt: 100, tags: ['工作', '等待', 'Work'] }],
    })
    // Idempotent (case-insensitive) re-submission is a no-op without a write.
    const writes = backend.units[0].writeCount
    expect(await store.setTags('a', ['工作', '等待', 'Work'])).toEqual(store.snapshot())
    expect(backend.units[0].writeCount).toBe(writes)
    // Other writes keep the tags.
    await store.setPinDisabled(true)
    expect(store.snapshot().items[0].tags).toEqual(['工作', '等待', 'Work'])
    await store.setLater('b', true, 200)
    expect(store.snapshot().items.find((item) => item.sessionId === 'a')?.tags).toEqual(['工作', '等待', 'Work'])
    // An empty list removes the tags field entirely.
    expect(await store.setTags('a', [])).toEqual({
      version: 1,
      items: [{ sessionId: 'b', markedAt: 200 }, { sessionId: 'a', markedAt: 100 }],
      pinDisabled: true,
    })
    expect(store.snapshot().items.find((item) => item.sessionId === 'a')?.tags).toBeUndefined()
    // Unmarking drops the tags; re-marking starts clean.
    await store.setTags('a', ['x'])
    await store.setLater('a', false)
    await store.setLater('a', true, 300)
    expect(store.snapshot().items[0]).toEqual({ sessionId: 'a', markedAt: 300 })
    // Snapshot copies are defensive for tag arrays too.
    await store.setTags('a', ['y'])
    const snapshot = store.snapshot() as unknown as { items: Array<{ tags?: string[] }> }
    snapshot.items[0].tags!.push('injected')
    expect(store.snapshot().items[0].tags).toEqual(['y'])
    await store.close()
    const reopened = await SessionLaterStore.open(backend)
    expect(reopened.snapshot().items.find((item) => item.sessionId === 'a')?.tags).toEqual(['y'])
    await reopened.close()
  })

  it('rejects tag edits for unknown sessions or invalid tag input', async () => {
    const { store } = await openStore()
    await expect(store.setTags('missing', ['x'])).rejects.toThrow('未标记为稍后')
    await store.setLater('a', true, 1)
    await expect(store.setTags('a', ['1', '2', '3', '4', '5', '6'])).rejects.toThrow('最多 5 个标签')
    await expect(store.setTags('a', ['   '])).rejects.toThrow(/标签/)
    await expect(store.setTags('a', 'nope')).rejects.toThrow(/标签/)
    await expect(store.setTags('', ['x'])).rejects.toThrow('会话 ID 无效')
    await store.close()
  })

  it('renames and deletes a tag across all marked sessions atomically', async () => {
    const { backend, store } = await openStore()
    await store.setLater('a', true, 100)
    await store.setLater('b', true, 200)
    await store.setTags('a', ['工作', '等待'])
    await store.setTags('b', ['工作', '个人'])
    expect(await store.renameTag('工作', ' 项目 ')).toEqual({
      version: 1,
      items: [
        { sessionId: 'b', markedAt: 200, tags: ['项目', '个人'] },
        { sessionId: 'a', markedAt: 100, tags: ['项目', '等待'] },
      ],
    })
    // Renaming onto an existing tag merges duplicates on that item.
    expect(await store.renameTag('等待', '个人')).toEqual({
      version: 1,
      items: [
        { sessionId: 'b', markedAt: 200, tags: ['项目', '个人'] },
        { sessionId: 'a', markedAt: 100, tags: ['项目', '个人'] },
      ],
    })
    // No-op submissions do not write.
    const writes = backend.units[0].writeCount
    await store.renameTag('项目', '项目')
    await store.renameTag('missing', 'x')
    await store.deleteTag('missing')
    expect(backend.units[0].writeCount).toBe(writes)
    expect(await store.deleteTag(' 个人 ')).toEqual({
      version: 1,
      items: [
        { sessionId: 'b', markedAt: 200, tags: ['项目'] },
        { sessionId: 'a', markedAt: 100, tags: ['项目'] },
      ],
    })
    await expect(store.renameTag('', 'x')).rejects.toThrow(/标签/)
    await expect(store.renameTag('工作', '')).rejects.toThrow(/标签/)
    await expect(store.deleteTag('  ')).rejects.toThrow(/标签/)
    await store.close()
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
