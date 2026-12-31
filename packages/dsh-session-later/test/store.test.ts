import { describe, expect, it } from 'vitest'
import {
  DESCRIPTOR,
  SessionLaterStore,
  type JsonKvBackend,
  type KvUnit,
  type KvUnitOpenDescriptor,
} from '../src/store.js'
import {
  MAX_LATER_SESSIONS,
  REMOVED_RETENTION_MS,
  normalizeState,
  normalizeSummaryText,
  normalizeTagList,
  normalizeTagText,
  planImport,
  recoverState,
  sameState,
} from '../src/shared.js'

class MemoryKv {
  global: unknown = undefined
  closed = false
  failWrites = false
  writeCount = 0
  openCount = 0
  private readonly backend: MemoryBackend
  private readonly name: string

  constructor(backend: MemoryBackend, name: string) {
    this.backend = backend
    this.name = name
  }

  async loadAll() {
    const saved = this.name === 'session_later' ? this.backend.saved : this.backend.backups.get(this.name)
    return { tables: {}, global: saved === undefined ? undefined : structuredClone(saved) }
  }

  async setGlobal(value: unknown) {
    if (this.failWrites) throw new Error('disk full')
    this.writeCount += 1
    if (this.name === 'session_later') this.backend.saved = structuredClone(value)
    else this.backend.backups.set(this.name, structuredClone(value))
  }

  async close() {
    this.closed = true
  }
}

class MemoryBackend implements JsonKvBackend {
  saved: unknown = undefined
  backups = new Map<string, unknown>()
  units: MemoryKv[] = []
  kv = {
    open: async (descriptor: KvUnitOpenDescriptor) => {
      if (descriptor.name === DESCRIPTOR.name) {
        expect(descriptor).toEqual(DESCRIPTOR)
      } else {
        expect(descriptor.name).toMatch(/^session_later_backup_/)
        expect(descriptor).toMatchObject({ version: 1, tables: [], hasGlobal: true })
      }
      const unit = new MemoryKv(this, descriptor.name)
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

  it('normalizes summaries and accepts soft-deleted entries with a timestamp', () => {
    expect(normalizeSummaryText('  第一行\n第二行  ')).toBe('第一行 第二行')
    expect(() => normalizeSummaryText('   ')).toThrow(/简介/)
    expect(() => normalizeSummaryText('x'.repeat(301))).toThrow(/简介/)
    const stored = {
      version: 1,
      items: [{ sessionId: 'a', markedAt: 1, tags: ['工作'], summary: '简介' }],
      removed: [{ sessionId: 'b', markedAt: 2, tags: ['旧'], summary: '旧简介', removedAt: 3 }],
    }
    expect(normalizeState(stored)).toEqual(stored)
    expect(() => normalizeState({
      version: 1,
      items: [{ sessionId: 'b', markedAt: 2 }],
      removed: [{ sessionId: 'b', markedAt: 2, removedAt: 3 }],
    })).toThrow()
    expect(() => normalizeState({
      version: 1,
      items: [],
      removed: [{ sessionId: 'b', markedAt: 2 }],
    })).toThrow()
  })

  it('recovers valid entries and fields from a damaged known-version state', () => {
    const damaged = {
      version: 1,
      items: [
        { sessionId: 'good', markedAt: 10, tags: ['ok'], summary: '摘要' },
        { sessionId: 'bad', markedAt: -1 },
        { sessionId: 'good', markedAt: 20 },
      ],
      removed: [
        { sessionId: 'old', markedAt: 5, removedAt: 6 },
        { sessionId: 'broken', markedAt: 5, removedAt: -1 },
      ],
      pinDisabled: 'yes',
    }
    const result = recoverState(damaged)
    expect(result.state).toEqual({
      version: 1,
      items: [{ sessionId: 'good', markedAt: 10, tags: ['ok'], summary: '摘要' }],
      removed: [{ sessionId: 'old', markedAt: 5, removedAt: 6 }],
    })
    expect(result.skipped).toBe(4)
    expect(() => recoverState({ version: 2, items: [] })).toThrow(/版本不兼容|已损坏/)
    expect(() => recoverState({ version: 1, items: 'nope' })).toThrow(/版本不兼容|已损坏/)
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
    // Unmarking is a soft delete: the entry moves to `removed` with its tags.
    expect(await store.setLater('b', false, 300)).toEqual({
      version: 1,
      items: [{ sessionId: 'a', markedAt: 100 }],
      removed: [{ sessionId: 'b', markedAt: 200, removedAt: 300 }],
    })
    expect(backend.saved).toEqual({
      version: 1,
      items: [{ sessionId: 'a', markedAt: 100 }],
      removed: [{ sessionId: 'b', markedAt: 200, removedAt: 300 }],
    })
    // Re-marking restores the soft-deleted entry with its original markedAt.
    expect(await store.setLater('b', true, 400)).toEqual({
      version: 1,
      items: [{ sessionId: 'b', markedAt: 200 }, { sessionId: 'a', markedAt: 100 }],
    })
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
    // Unmarking keeps a soft-deleted entry with its tags; re-marking restores them.
    await store.setTags('a', ['x'])
    const removedState = await store.setLater('a', false)
    expect(removedState.items.some((item) => item.sessionId === 'a')).toBe(false)
    expect(removedState.removed?.find((item) => item.sessionId === 'a')?.tags).toEqual(['x'])
    const restoredState = await store.setLater('a', true, 300)
    expect(restoredState.items.find((item) => item.sessionId === 'a')?.tags).toEqual(['x'])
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

  it('recovers valid entries from partially damaged known-version state and backs up the original', async () => {
    const backend = new MemoryBackend()
    const corrupt = {
      version: 1,
      items: [
        { sessionId: 'good', markedAt: 10 },
        { sessionId: 'bad', markedAt: -1 },
      ],
    }
    backend.saved = structuredClone(corrupt)
    const store = await SessionLaterStore.open(backend)
    expect(store.snapshot()).toEqual({ version: 1, items: [{ sessionId: 'good', markedAt: 10 }] })
    const recovery = store.getRecovery()
    expect(recovery).toMatchObject({ skipped: 1 })
    expect(recovery?.backup).toMatch(/^session_later_backup_/)
    expect(backend.backups.get(recovery!.backup!)).toEqual(corrupt)
    expect(backend.saved).toEqual({ version: 1, items: [{ sessionId: 'good', markedAt: 10 }] })
    await store.close()
  })

  it('still refuses unknown versions and keeps them intact', async () => {
    const backend = new MemoryBackend()
    const unknown = { version: 2, items: [{ sessionId: 'a', markedAt: 1 }] }
    backend.saved = unknown
    await expect(SessionLaterStore.open(backend)).rejects.toThrow(/版本不兼容|已损坏/)
    expect(backend.saved).toEqual(unknown)
    expect(backend.backups.size).toBe(0)
    expect(backend.units[0].closed).toBe(true)
  })

  it('keeps removed marks for the retention window, restores tags/summary, and purges expired entries', async () => {
    const backend = new MemoryBackend()
    const store = await SessionLaterStore.open(backend)
    const now = 2_000_000_000_000
    await store.setLater('a', true, now)
    await store.setTags('a', ['工作'])
    await store.setSummary('a', '一句简介')
    const removed = await store.setLater('a', false, now + 1000)
    expect(removed.items).toEqual([])
    expect(removed.removed).toEqual([
      { sessionId: 'a', markedAt: now, tags: ['工作'], summary: '一句简介', removedAt: now + 1000 },
    ])
    const restored = await store.setLater('a', true, now + 2000)
    expect(restored.items).toEqual([
      { sessionId: 'a', markedAt: now, tags: ['工作'], summary: '一句简介' },
    ])
    expect(restored.removed).toBeUndefined()
    // Remove again; a later write beyond the retention window purges it.
    await store.setLater('a', false, now + 3000)
    await store.setLater('b', true, now + 3000 + REMOVED_RETENTION_MS + 1)
    expect(store.snapshot().removed).toBeUndefined()
    await store.close()
  })

  it('sets and clears summaries without dropping tags, and rejects unmarked sessions', async () => {
    const { backend, store } = await openStore()
    await store.setLater('a', true, 100)
    await store.setTags('a', ['工作'])
    expect((await store.setSummary('a', '  一句\n摘要 ')).items[0]).toEqual({
      sessionId: 'a', markedAt: 100, tags: ['工作'], summary: '一句 摘要',
    })
    expect(backend.saved).toMatchObject({ items: [{ sessionId: 'a', summary: '一句 摘要', tags: ['工作'] }] })
    const writes = backend.units[0].writeCount
    await store.setSummary('a', '一句 摘要')
    expect(backend.units[0].writeCount).toBe(writes)
    expect((await store.setSummary('a', '  ')).items[0]).toEqual({
      sessionId: 'a', markedAt: 100, tags: ['工作'],
    })
    await expect(store.setSummary('missing', 'x')).rejects.toThrow('未标记为稍后')
    await expect(store.setSummary('a', 'x'.repeat(301))).rejects.toThrow(/简介/)
    await store.close()
  })

  it('merges an exported state without overwriting local entries or the pin switch', async () => {
    const { store } = await openStore()
    await store.setLater('a', true, 100)
    await store.setTags('a', ['本地'])
    await store.setSummary('a', '本地摘要')
    await store.setPinDisabled(true)
    const merged = await store.importState({
      version: 1,
      items: [
        { sessionId: 'a', markedAt: 1, tags: ['导入'], summary: '导入摘要' },
        { sessionId: 'b', markedAt: 2000, tags: ['导入'] },
      ],
      removed: [{ sessionId: 'old', markedAt: 1500, removedAt: Date.now() }],
      pinDisabled: false,
    })
    expect(merged.items.find((item) => item.sessionId === 'a')).toEqual({
      sessionId: 'a', markedAt: 100, tags: ['本地'], summary: '本地摘要',
    })
    expect(merged.items.find((item) => item.sessionId === 'b')).toEqual({
      sessionId: 'b', markedAt: 2000, tags: ['导入'],
    })
    expect(merged.removed?.map((item) => item.sessionId)).toEqual(['old'])
    expect(merged.pinDisabled).toBe(true)
    await expect(store.importState({ version: 9, items: [] })).rejects.toThrow(/版本不兼容|已损坏/)
    await store.close()
  })

  it('rejects an import that would push the removed-entry list past the safety cap', async () => {
    const backend = new MemoryBackend()
    const now = Date.now()
    backend.saved = {
      version: 1,
      items: [],
      removed: Array.from({ length: 6000 }, (_, index) => ({
        sessionId: `old-${index}`, markedAt: 1, removedAt: now,
      })),
    }
    const store = await SessionLaterStore.open(backend)
    const incoming = {
      version: 1,
      items: [],
      removed: Array.from({ length: 5000 }, (_, index) => ({
        sessionId: `new-${index}`, markedAt: 1, removedAt: now,
      })),
    }
    await expect(store.importState(incoming)).rejects.toThrow('上限')
    expect(store.snapshot().removed).toHaveLength(6000)
    await store.close()
  })

  it('replaces the imported state while keeping the local pin switch, and rejects an invalid mode', async () => {
    const { store } = await openStore()
    await store.setLater('keep', true, 100)
    await store.setPinDisabled(true)
    const replaced = await store.importState({
      version: 1,
      items: [{ sessionId: 'new', markedAt: 200, tags: ['导入'] }],
      removed: [{ sessionId: 'trash', markedAt: 1, removedAt: Date.now() }],
      pinDisabled: false,
    }, 'replace')
    expect(replaced).toMatchObject({
      items: [{ sessionId: 'new', markedAt: 200, tags: ['导入'] }],
      removed: [expect.objectContaining({ sessionId: 'trash' })],
      pinDisabled: true,
    })
    await expect(store.importState({ version: 1, items: [] }, 'bogus' as any)).rejects.toThrow('导入模式无效')
    await store.close()
  })

  it('permanently deletes recycle-bin entries individually or all at once, and prunes expired ones', async () => {
    const { store } = await openStore()
    const now = Date.now()
    await store.setLater('a', true, now)
    await store.setLater('b', true, now)
    await store.setLater('c', true, now)
    await store.setLater('a', false, now)
    await store.setLater('b', false, now)
    await store.setLater('c', false, now)
    expect(store.snapshot().removed?.map((item) => item.sessionId)).toEqual(['c', 'b', 'a'])
    const one = await store.deleteRemoved('b')
    expect(one.removed?.map((item) => item.sessionId)).toEqual(['c', 'a'])
    expect((await store.deleteRemoved('b')).removed?.map((item) => item.sessionId)).toEqual(['c', 'a'])
    const cleared = await store.clearRemoved()
    expect(cleared.removed).toBeUndefined()
    expect(cleared.items).toEqual([])
    // Expired entries: restore one manually aged entry, then pruneExpired.
    const backend = new MemoryBackend()
    backend.saved = {
      version: 1,
      items: [],
      removed: [{ sessionId: 'old', markedAt: 1, removedAt: now - REMOVED_RETENTION_MS - 1 }],
    }
    const aged = await SessionLaterStore.open(backend)
    expect(aged.snapshot().removed).toBeUndefined()
    await aged.close()
    await store.close()
  })

  it('plans a merge import without mutating state', () => {
    const current = {
      version: 1 as const,
      items: [{ sessionId: 'a', markedAt: 1 }],
      removed: [{ sessionId: 'gone', markedAt: 2, removedAt: 3 }],
    }
    const incoming = {
      version: 1 as const,
      items: [{ sessionId: 'a', markedAt: 9 }, { sessionId: 'b', markedAt: 9 }],
      removed: [{ sessionId: 'gone', markedAt: 9, removedAt: 9 }, { sessionId: 'c', markedAt: 9, removedAt: 9 }],
    }
    expect(planImport(current, incoming)).toEqual({ added: 2, skipped: 2 })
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
