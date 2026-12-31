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
  getState() { this.calls.push('getState'); return this.getStateImpl() }
  setLater(sessionId: string, later: boolean) { this.calls.push(`setLater:${sessionId}:${later}`); return this.setLaterImpl(sessionId, later) }
  setPinDisabled(disabled: boolean) { this.calls.push(`setPinDisabled:${disabled}`); return this.setPinDisabledImpl(disabled) }
  setTags(sessionId: string, tags: readonly string[]) { this.calls.push(`setTags:${sessionId}:${tags.join(',')}`); return this.setTagsImpl(sessionId, tags) }
  renameTag(from: string, to: string) { this.calls.push(`renameTag:${from}:${to}`); return this.renameTagImpl(from, to) }
  deleteTag(tag: string) { this.calls.push(`deleteTag:${tag}`); return this.deleteTagImpl(tag) }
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
})
