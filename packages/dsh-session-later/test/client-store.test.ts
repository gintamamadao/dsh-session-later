import { describe, expect, it, vi } from 'vitest'
import { LaterClientStore, errorMessage, type LaterApi } from '../src/later-client-store.js'

function deferred<T = unknown>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

const state = (...ids: string[]) => ({ version: 1, items: ids.map((sessionId, index) => ({ sessionId, markedAt: 1000 + index })) })

class FakeApi implements LaterApi {
  calls: string[] = []
  getStateImpl: () => Promise<unknown> = async () => state()
  setLaterImpl: (sessionId: string, later: boolean) => Promise<unknown> = async () => state()
  setPinDisabledImpl: (disabled: boolean) => Promise<unknown> = async (disabled) => ({ ...state(), ...(disabled ? { pinDisabled: true } : {}) })
  setTagsImpl: (sessionId: string, tags: readonly string[]) => Promise<unknown> = async (sessionId, tags) => ({
    version: 1,
    items: [{ sessionId, markedAt: 1000, ...(tags.length > 0 ? { tags: [...tags] } : {}) }],
  })
  renameTagImpl: (from: string, to: string) => Promise<unknown> = async (from, to) => ({
    version: 1,
    items: [{ sessionId: 'a', markedAt: 1000, tags: [to] }],
  })
  deleteTagImpl: (tag: string) => Promise<unknown> = async () => ({ version: 1, items: [{ sessionId: 'a', markedAt: 1000 }] })
  setSummaryImpl: (sessionId: string, summary: string) => Promise<unknown> = async (sessionId, summary) => ({
    version: 1,
    items: [{ sessionId, markedAt: 1000, ...(summary.length > 0 ? { summary } : {}) }],
  })
  summarizeImpl: (sessionId: string) => Promise<unknown> = async () => ({ summary: '一段会话摘要' })
  importStateImpl: (state: unknown, mode: 'merge' | 'replace') => Promise<unknown> = async (value) => value
  deleteRemovedImpl: (sessionId: string) => Promise<unknown> = async () => ({ version: 1, items: [] })
  clearRemovedImpl: () => Promise<unknown> = async () => ({ version: 1, items: [] })
  getState() { this.calls.push('getState'); return this.getStateImpl() }
  setLater(sessionId: string, later: boolean) { this.calls.push(`setLater:${sessionId}:${later}`); return this.setLaterImpl(sessionId, later) }
  setPinDisabled(disabled: boolean) { this.calls.push(`setPinDisabled:${disabled}`); return this.setPinDisabledImpl(disabled) }
  setTags(sessionId: string, tags: readonly string[]) { this.calls.push(`setTags:${sessionId}:${tags.join(',')}`); return this.setTagsImpl(sessionId, tags) }
  renameTag(from: string, to: string) { this.calls.push(`renameTag:${from}:${to}`); return this.renameTagImpl(from, to) }
  deleteTag(tag: string) { this.calls.push(`deleteTag:${tag}`); return this.deleteTagImpl(tag) }
  setSummary(sessionId: string, summary: string) { this.calls.push(`setSummary:${sessionId}:${summary}`); return this.setSummaryImpl(sessionId, summary) }
  summarize(sessionId: string) { this.calls.push(`summarize:${sessionId}`); return this.summarizeImpl(sessionId) }
  importState(state: unknown, mode: 'merge' | 'replace' = 'merge') { this.calls.push(`importState:${mode}`); return this.importStateImpl(state, mode) }
  deleteRemoved(sessionId: string) { this.calls.push(`deleteRemoved:${sessionId}`); return this.deleteRemovedImpl(sessionId) }
  clearRemoved() { this.calls.push('clearRemoved'); return this.clearRemovedImpl() }
}

describe('LaterClientStore', () => {
  it('starts loading and becomes ready after refresh', async () => {
    const api = new FakeApi()
    api.getStateImpl = async () => state('a', 'b')
    const store = new LaterClientStore()
    expect(store.getSnapshot()).toMatchObject({ phase: 'loading', items: [], error: null, lastError: null })
    store.attach(api)
    await store.refresh()
    expect(store.getSnapshot().phase).toBe('ready')
    expect(store.getSnapshot().items.map((item) => item.sessionId)).toEqual(['a', 'b'])
    expect(store.isMarked('a')).toBe(true)
    expect(store.isMarked('z')).toBe(false)
  })

  it('serializes a refresh behind a mutation and ignores stale results', async () => {
    const api = new FakeApi()
    const gate = deferred<unknown>()
    api.setLaterImpl = () => gate.promise
    api.getStateImpl = async () => state('a')
    const store = new LaterClientStore()
    store.attach(api)
    const toggling = store.setLater('a', true)
    const refreshing = store.refresh()
    await Promise.resolve()
    expect(api.calls).toEqual(['setLater:a:true'])
    expect(store.getSnapshot().pending.has('a')).toBe(true)
    expect(store.isMarked('a')).toBe(false)

    gate.resolve(state('a'))
    expect(await toggling).toBe(true)
    await refreshing
    expect(api.calls).toEqual(['setLater:a:true', 'getState'])
    expect(store.getSnapshot()).toMatchObject({ phase: 'ready', pending: new Set(), lastError: null })
    expect(store.isMarked('a')).toBe(true)
  })

  it('ignores duplicate clicks while a mutation is in flight', async () => {
    const api = new FakeApi()
    const gate = deferred<unknown>()
    api.setLaterImpl = () => gate.promise
    const store = new LaterClientStore()
    store.attach(api)
    const first = store.setLater('a', true)
    expect(await store.setLater('a', false)).toBe(false)
    await Promise.resolve()
    expect(api.calls).toEqual(['setLater:a:true'])
    gate.resolve(state('a'))
    expect(await first).toBe(true)
  })

  it('publishes pending changes and notifies on a failed mutation', async () => {
    const api = new FakeApi()
    api.setLaterImpl = async () => { throw new Error('permission denied') }
    const notify = vi.fn()
    const onMutated = vi.fn()
    const store = new LaterClientStore(notify, onMutated)
    store.attach(api)
    const changes = vi.fn()
    const unsubscribe = store.subscribe(changes)
    expect(await store.setLater('a', true)).toBe(false)
    expect(store.getSnapshot()).toMatchObject({ phase: 'loading', lastError: 'permission denied', pending: new Set() })
    expect(notify).toHaveBeenCalledWith('permission denied', false)
    expect(onMutated).not.toHaveBeenCalled()
    expect(changes).toHaveBeenCalled()
    store.clearError()
    expect(store.getSnapshot().lastError).toBeNull()
    unsubscribe()
  })

  it('calls onMutated only after a successful write and clears the last error', async () => {
    const api = new FakeApi()
    api.setLaterImpl = async (_id, later) => {
      if (later) return state('a')
      throw new Error('boom')
    }
    const onMutated = vi.fn()
    const notify = vi.fn()
    const store = new LaterClientStore(notify, onMutated)
    store.attach(api)
    await store.refresh()
    expect(await store.setLater('a', true)).toBe(true)
    expect(onMutated).toHaveBeenCalledTimes(1)
    await store.setLater('a', false)
    expect(store.getSnapshot().lastError).toBe('boom')
    expect(store.getSnapshot().phase).toBe('ready')
    // A later successful mutation clears the stale error.
    api.setLaterImpl = async () => state('a', 'b')
    await store.setLater('b', true)
    expect(store.getSnapshot().lastError).toBeNull()
    expect(store.getSnapshot().items.map((item) => item.sessionId)).toEqual(['a', 'b'])
  })

  it('distinguishes an initial load failure from a background refresh failure', async () => {
    const api = new FakeApi()
    api.getStateImpl = async () => { throw new Error('host offline') }
    const store = new LaterClientStore()
    store.attach(api)
    await store.refresh()
    expect(store.getSnapshot()).toMatchObject({ phase: 'error', error: 'host offline' })
    await store.refresh()
    expect(store.getSnapshot()).toMatchObject({ phase: 'error', error: 'host offline' })

    api.getStateImpl = async () => state('a')
    await store.refresh()
    expect(store.getSnapshot()).toMatchObject({ phase: 'ready', error: null, items: [{ sessionId: 'a', markedAt: 1000 }] })

    api.getStateImpl = async () => { throw new Error('transient') }
    await store.refresh()
    expect(store.getSnapshot()).toMatchObject({ phase: 'ready', error: null, lastError: 'transient' })
    expect(store.getSnapshot().items).toHaveLength(1)

    // A later successful refresh clears the stale error banner without a reload.
    api.getStateImpl = async () => state('a')
    await store.refresh()
    expect(store.getSnapshot()).toMatchObject({ phase: 'ready', error: null, lastError: null })
    expect(store.getSnapshot().items).toHaveLength(1)
  })

  it('rejects malformed host replies instead of corrupting the mirror', async () => {
    const api = new FakeApi()
    api.getStateImpl = async () => ({ version: 99, items: [] })
    const store = new LaterClientStore()
    store.attach(api)
    await store.refresh()
    expect(store.getSnapshot().phase).toBe('error')
    expect(store.getSnapshot().error).toMatch(/版本不兼容|已损坏/)
  })

  it('resolves false without side effects when no Remote is attached yet', async () => {
    const notify = vi.fn()
    const store = new LaterClientStore(notify)
    expect(await store.setLater('a', true)).toBe(false)
    expect(await store.setPinDisabled(true)).toBe(false)
    expect(notify).not.toHaveBeenCalled()
    await store.refresh()
    expect(store.getSnapshot().phase).toBe('loading')
    expect(await store.setLater('', true)).toBe(false)
  })

  it('records a fatal mount failure and notifies subscribers', () => {
    const store = new LaterClientStore()
    const changes = vi.fn()
    store.subscribe(changes)
    store.fail(new Error('remote missing'))
    expect(store.getSnapshot()).toMatchObject({ phase: 'error', error: 'remote missing' })
    expect(changes).toHaveBeenCalledTimes(1)
  })

  it('updates and persists the pin switch through the serial queue', async () => {
    const api = new FakeApi()
    const gate = deferred<unknown>()
    api.setPinDisabledImpl = () => gate.promise
    const store = new LaterClientStore()
    store.attach(api)
    await store.refresh()
    expect(store.getSnapshot().pinDisabled).toBe(false)
    expect(store.getSnapshot().pinPending).toBe(false)

    const toggling = store.setPinDisabled(true)
    expect(store.getSnapshot().pinPending).toBe(true)
    // A second toggle is ignored while the first is in flight.
    expect(await store.setPinDisabled(false)).toBe(false)
    await Promise.resolve()
    expect(api.calls).toEqual(['getState', 'setPinDisabled:true'])

    gate.resolve({ version: 1, items: [], pinDisabled: true })
    expect(await toggling).toBe(true)
    expect(store.getSnapshot()).toMatchObject({ phase: 'ready', pinDisabled: true, pinPending: false })

    // Another window changing the Host state is mirrored by a refresh.
    api.getStateImpl = async () => ({ version: 1, items: [], pinDisabled: true })
    await store.refresh()
    expect(store.getSnapshot().pinDisabled).toBe(true)
    api.getStateImpl = async () => ({ version: 1, items: [] })
    await store.refresh()
    expect(store.getSnapshot().pinDisabled).toBe(false)

    // Failures keep the previous switch value and report the reason.
    api.setPinDisabledImpl = async () => { throw new Error('pin unavailable') }
    expect(await store.setPinDisabled(true)).toBe(false)
    expect(store.getSnapshot()).toMatchObject({ pinDisabled: false, pinPending: false, lastError: 'pin unavailable' })
  })

  it('updates tags through the serial queue and keeps the old tags on failure', async () => {
    const api = new FakeApi()
    const gate = deferred<unknown>()
    api.getStateImpl = async () => ({ version: 1, items: [{ sessionId: 'a', markedAt: 1000 }] })
    api.setTagsImpl = () => gate.promise
    const notify = vi.fn()
    const mutated = vi.fn()
    const store = new LaterClientStore(notify, mutated)
    store.attach(api)
    await store.refresh()
    const updating = store.setTags('a', ['工作'])
    expect(store.getSnapshot().pending.has('a')).toBe(true)
    // A second mutation for the same session is ignored while the first is in flight.
    expect(await store.setLater('a', false)).toBe(false)
    expect(await store.setTags('a', ['x'])).toBe(false)
    gate.resolve({ version: 1, items: [{ sessionId: 'a', markedAt: 1000, tags: ['工作'] }] })
    expect(await updating).toBe(true)
    expect(store.getSnapshot().items[0].tags).toEqual(['工作'])
    expect(store.getSnapshot().pending.size).toBe(0)
    expect(mutated).toHaveBeenCalledTimes(1)

    api.getStateImpl = async () => ({ version: 1, items: [{ sessionId: 'a', markedAt: 1000, tags: ['工作'] }] })
    api.setTagsImpl = async () => { throw new Error('tag write failed') }
    await store.refresh()
    expect(await store.setTags('a', ['x'])).toBe(false)
    expect(store.getSnapshot().items[0].tags).toEqual(['工作'])
    expect(store.getSnapshot().lastError).toBe('tag write failed')
    expect(notify).toHaveBeenCalledWith('tag write failed', false)
  })

  it('renames and deletes tags through the serial queue and reports failures', async () => {
    const api = new FakeApi()
    api.getStateImpl = async () => ({ version: 1, items: [{ sessionId: 'a', markedAt: 1000, tags: ['工作'] }] })
    const store = new LaterClientStore()
    store.attach(api)
    await store.refresh()
    expect(await store.renameTag('工作', '项目')).toBe(true)
    expect(store.getSnapshot().items[0].tags).toEqual(['项目'])
    expect(store.getSnapshot().tagPending).toBe(false)
    expect(await store.deleteTag('项目')).toBe(true)
    expect(store.getSnapshot().items[0].tags).toBeUndefined()
    expect(api.calls).toEqual(['getState', 'renameTag:工作:项目', 'deleteTag:项目'])
    // Invalid input and a missing Remote are rejected without a call.
    expect(await store.renameTag('', 'x')).toBe(false)
    expect(await store.deleteTag('')).toBe(false)
    const detached = new LaterClientStore()
    expect(await detached.renameTag('a', 'b')).toBe(false)
    // A failure keeps the old state and reports through the notifier.
    const notify = vi.fn()
    const failing = new LaterClientStore(notify)
    failing.attach(api)
    api.getStateImpl = async () => ({ version: 1, items: [{ sessionId: 'a', markedAt: 1000, tags: ['工作'] }] })
    await failing.refresh()
    api.renameTagImpl = async () => { throw new Error('rename failed') }
    expect(await failing.renameTag('工作', '项目')).toBe(false)
    expect(failing.getSnapshot().items[0].tags).toEqual(['工作'])
    expect(failing.getSnapshot().tagPending).toBe(false)
    expect(notify).toHaveBeenCalledWith('rename failed', false)
  })

  it('unwraps typical error shapes', () => {
    expect(errorMessage('text')).toBe('text')
    expect(errorMessage(new Error('message'))).toBe('message')
    expect(errorMessage({ error: 'remote failure' })).toBe('remote failure')
    expect(errorMessage(undefined)).toBe('Unknown error')
  })

  it('summarizes through the host and stores a normalized summary via setSummary', async () => {
    const api = new FakeApi()
    api.getStateImpl = async () => ({ version: 1, items: [{ sessionId: 'a', markedAt: 1000 }] })
    api.summarizeImpl = async () => ({ summary: '  第一段\n第二段  ' })
    const notify = vi.fn()
    const mutated = vi.fn()
    const store = new LaterClientStore(notify, mutated)
    store.attach(api)
    await store.refresh()
    expect(await store.summarize('a')).toBe(true)
    expect(store.getSnapshot().items[0].summary).toBe('第一段 第二段')
    expect(api.calls).toEqual(['getState', 'summarize:a', 'setSummary:a:第一段 第二段'])
    expect(store.getSnapshot().summarizing.size).toBe(0)
    expect(mutated).toHaveBeenCalledTimes(1)

    api.summarizeImpl = async () => { throw new Error('summary denied') }
    expect(await store.summarize('a')).toBe(false)
    expect(store.getSnapshot().lastError).toBe('summary denied')
    expect(store.getSnapshot().summarizing.size).toBe(0)
    expect(notify).toHaveBeenCalledWith('summary denied', false)
  })

  it('merges imported state, rejects malformed imports, and exports soft-deleted marks', async () => {
    const api = new FakeApi()
    api.getStateImpl = async () => ({
      version: 1,
      items: [{ sessionId: 'a', markedAt: 1000, summary: '已有摘要' }],
      removed: [{ sessionId: 'gone', markedAt: 900, removedAt: 950, tags: ['旧标签'] }],
    })
    const store = new LaterClientStore()
    store.attach(api)
    await store.refresh()
    expect(store.exportState()).toEqual({
      version: 1,
      items: [{ sessionId: 'a', markedAt: 1000, summary: '已有摘要' }],
      removed: [{ sessionId: 'gone', markedAt: 900, removedAt: 950, tags: ['旧标签'] }],
    })
    const incoming = {
      version: 1,
      items: [
        { sessionId: 'a', markedAt: 1, summary: '导入摘要' },
        { sessionId: 'b', markedAt: 2000, tags: ['导入'] },
      ],
      removed: [{ sessionId: 'old', markedAt: 800, removedAt: 9000 }],
      pinDisabled: true,
    }
    api.importStateImpl = async (canonical) => {
      expect(canonical).toEqual({
        version: 1,
        items: [
          { sessionId: 'a', markedAt: 1, summary: '导入摘要' },
          { sessionId: 'b', markedAt: 2000, tags: ['导入'] },
        ],
        removed: [{ sessionId: 'old', markedAt: 800, removedAt: 9000 }],
        pinDisabled: true,
      })
      return {
        version: 1,
        items: [
          { sessionId: 'a', markedAt: 1000, summary: '已有摘要' },
          { sessionId: 'b', markedAt: 2000, tags: ['导入'] },
        ],
        removed: [
          { sessionId: 'gone', markedAt: 900, removedAt: 950, tags: ['旧标签'] },
          { sessionId: 'old', markedAt: 800, removedAt: 9000 },
        ],
      }
    }
    expect(await store.importState(incoming)).toBe(true)
    expect(store.getSnapshot().items.map((item) => item.sessionId)).toEqual(['a', 'b'])
    expect(store.getSnapshot().items[0].summary).toBe('已有摘要')
    expect(store.getSnapshot().removed.map((item) => item.sessionId)).toEqual(['gone', 'old'])
    expect(store.getSnapshot().pinDisabled).toBe(false)
    expect(api.calls).toContain('importState:merge')

    expect(await store.importState({ version: 2, items: [] })).toBe(false)
    expect(store.getSnapshot().lastError).toMatch(/版本不兼容|已损坏/)
  })

  it('surfaces a recovery notice once and dismisses it until a different recovery arrives', async () => {
    const api = new FakeApi()
    api.getStateImpl = async () => ({
      version: 1, items: [], api: 3,
      recovery: { skipped: 2, backup: 'session_later_backup_x' },
    })
    const store = new LaterClientStore()
    store.attach(api)
    await store.refresh()
    expect(store.getSnapshot().recovery).toEqual({ skipped: 2, backup: 'session_later_backup_x' })
    store.clearRecovery()
    expect(store.getSnapshot().recovery).toBeNull()
    await store.refresh()
    expect(store.getSnapshot().recovery).toBeNull()
    api.getStateImpl = async () => ({
      version: 1, items: [], api: 3,
      recovery: { skipped: 3, backup: 'session_later_backup_y' },
    })
    await store.refresh()
    expect(store.getSnapshot().recovery).toEqual({ skipped: 3, backup: 'session_later_backup_y' })
  })

  it('edits and clears summaries through the serial queue', async () => {
    const api = new FakeApi()
    api.getStateImpl = async () => ({ version: 1, items: [{ sessionId: 'a', markedAt: 1000, tags: ['工作'] }] })
    const store = new LaterClientStore()
    store.attach(api)
    await store.refresh()
    expect(await store.setSummary('a', '手写简介')).toBe(true)
    expect(store.getSnapshot().items[0]).toMatchObject({ summary: '手写简介' })
    expect(await store.setSummary('a', '')).toBe(true)
    expect(store.getSnapshot().items[0].summary).toBeUndefined()
    expect(api.calls).toEqual(['getState', 'setSummary:a:手写简介', 'setSummary:a:'])
    api.setSummaryImpl = async () => { throw new Error('summary write failed') }
    expect(await store.setSummary('a', 'x')).toBe(false)
    expect(store.getSnapshot().lastError).toBe('summary write failed')
  })

  it('permanently deletes recycle-bin entries and passes the import mode', async () => {
    const api = new FakeApi()
    api.getStateImpl = async () => ({
      version: 1,
      items: [],
      removed: [{ sessionId: 'r1', markedAt: 1, removedAt: 2 }],
    })
    const store = new LaterClientStore()
    store.attach(api)
    await store.refresh()
    api.deleteRemovedImpl = async () => ({ version: 1, items: [] })
    expect(await store.deleteRemoved('r1')).toBe(true)
    expect(store.getSnapshot().removed).toEqual([])
    expect(api.calls).toContain('deleteRemoved:r1')
    api.clearRemovedImpl = async () => ({ version: 1, items: [] })
    expect(await store.clearRemoved()).toBe(true)
    expect(api.calls).toContain('clearRemoved')
    api.importStateImpl = async (_state, mode) => { expect(mode).toBe('replace'); return { version: 1, items: [] } }
    expect(await store.importState({ version: 1, items: [] }, 'replace')).toBe(true)
    expect(api.calls).toContain('importState:replace')
  })
})
