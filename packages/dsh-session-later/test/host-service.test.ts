import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.js'

/** A real Cordis root context with an in-memory stand-in for DSH's JSON KV backend. */
function createHost(initial: unknown = null) {
  let saved: unknown = initial
  let openCount = 0
  let closeCount = 0
  let failNextWrite = false
  const unit = {
    async loadAll() { return { tables: {}, global: saved === null ? undefined : structuredClone(saved) } },
    async setGlobal(value: unknown) {
      if (failNextWrite) { failNextWrite = false; throw new Error('disk full') }
      saved = structuredClone(value)
    },
    async close() { closeCount += 1 },
  }
  const jsonBackend = {
    kv: {
      async open(descriptor: any) {
        expect(descriptor).toEqual({ name: 'session_later', version: 1, tables: [], hasGlobal: true })
        openCount += 1
        return unit
      },
    },
  }
  const ctx = new Context()
  ctx.provide('storage', { backend: { get: (name: string) => { expect(name).toBe('json'); return jsonBackend } } })
  ctx.provide('storage.backend.json', jsonBackend)
  ctx.provide('typert', {})
  return {
    ctx,
    read: () => saved,
    failNextWrite() { failNextWrite = true },
    stats: () => ({ openCount, closeCount }),
  }
}

async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 25))
}

describe('Host service in a real Cordis context', () => {
  it('apply() activates sessionLater, opens the JSON unit, and Remote-visible methods persist through it', async () => {
    const host = createHost()
    const fiber = host.ctx.plugin({ name: 'host-test', apply })
    await settle()
    const service = host.ctx.get('sessionLater') as any
    expect(service).toBeTruthy()
    expect(typeof service.getState).toBe('function')
    expect(typeof service.setLater).toBe('function')
    expect(service.typertRemote).toMatchObject({ serviceKey: 'sessionLater', namespace: 'sessionLater' })
    expect(host.stats()).toEqual({ openCount: 1, closeCount: 0 })
    expect(service.getState()).toEqual({ version: 1, items: [], api: 2 })

    const marked = await service.setLater('session-alpha', true)
    expect(marked.items).toHaveLength(1)
    expect(marked.items[0].sessionId).toBe('session-alpha')
    expect(host.read()).toEqual(marked)

    // Idempotent and removable.
    expect(await service.setLater('session-alpha', true)).toEqual(marked)
    expect(await service.setLater('session-alpha', false)).toEqual({ version: 1, items: [] })
    expect(service.getState()).toEqual({ version: 1, items: [], api: 2 })

    // A storage failure rejects the method and leaves the visible state untouched.
    await service.setLater('session-beta', true)
    host.failNextWrite()
    await expect(service.setLater('session-gamma', true)).rejects.toThrow('disk full')
    expect(service.getState().items.map((item: any) => item.sessionId)).toEqual(['session-beta'])

    await fiber.dispose()
    await settle()
    expect(host.stats()).toEqual({ openCount: 1, closeCount: 1 })
  })

  it('exposes setPinDisabled through the same service and persists it', async () => {
    const first = createHost()
    const fiber = first.ctx.plugin({ name: 'host-test-pin-1', apply })
    await settle()
    const service = first.ctx.get('sessionLater') as any
    await service.setLater('marked', true)
    expect(await service.setPinDisabled(true)).toMatchObject({ version: 1, pinDisabled: true })
    expect(service.getState().pinDisabled).toBe(true)
    expect(service.getState().items.map((item: any) => item.sessionId)).toEqual(['marked'])
    expect(first.read()).toMatchObject({ version: 1, pinDisabled: true })
    const saved = first.read()
    await fiber.dispose()
    await settle()

    const second = createHost(saved)
    const fiber2 = second.ctx.plugin({ name: 'host-test-pin-2', apply })
    await settle()
    const reopened = second.ctx.get('sessionLater') as any
    expect(reopened.getState()).toMatchObject({ pinDisabled: true, items: [{ sessionId: 'marked' }] })
    expect(await reopened.setPinDisabled(false)).not.toHaveProperty('pinDisabled')
    expect(reopened.getState().items).toHaveLength(1)
    await expect(reopened.setPinDisabled(1)).rejects.toThrow('布尔值')
    await fiber2.dispose()
  })

  it('exposes setTags and persists normalized tags on a marked session', async () => {
    const first = createHost()
    const fiber = first.ctx.plugin({ name: 'host-test-tags', apply })
    await settle()
    const service = first.ctx.get('sessionLater') as any
    expect(typeof service.setTags).toBe('function')
    await service.setLater('session-tags', true)
    const tagged = await service.setTags('session-tags', [' 工作 ', '#等待', '工作'])
    expect(tagged.items[0].tags).toEqual(['工作', '等待'])
    expect(first.read()).toMatchObject({ items: [{ sessionId: 'session-tags', tags: ['工作', '等待'] }] })
    await expect(service.setTags('unknown', ['x'])).rejects.toThrow('未标记为稍后')
    await expect(service.setTags('session-tags', ['1', '2', '3', '4', '5', '6'])).rejects.toThrow('最多 5 个标签')
    expect(typeof service.renameTag).toBe('function')
    expect(typeof service.deleteTag).toBe('function')
    await service.renameTag('工作', '项目')
    expect(service.getState().items[0].tags).toEqual(['项目', '等待'])
    await service.deleteTag('等待')
    expect(service.getState().items[0].tags).toEqual(['项目'])
    await fiber.dispose()
    await settle()
  })

  it('reads marks back after a Host restart', async () => {
    const first = createHost()
    const fiber = first.ctx.plugin({ name: 'host-test-1', apply })
    await settle()
    await (first.ctx.get('sessionLater') as any).setLater('persisted', true)
    const saved = first.read()
    await fiber.dispose()
    await settle()

    const second = createHost(saved)
    const fiber2 = second.ctx.plugin({ name: 'host-test-2', apply })
    await settle()
    const state = (second.ctx.get('sessionLater') as any).getState()
    expect(state.items.map((item: any) => item.sessionId)).toEqual(['persisted'])
    await fiber2.dispose()
  })

  it('refuses to start with corrupted data and keeps the stored value intact', async () => {
    const corrupt = { version: 1, items: [{ sessionId: 'x', markedAt: -1 }] }
    const host = createHost(corrupt)
    host.ctx.plugin({ name: 'host-test-corrupt', apply })
    await settle()
    expect(host.ctx.get('sessionLater')).toBeUndefined()
    expect(host.read()).toEqual(corrupt)
    expect(host.stats().closeCount).toBe(1)
  })
})
