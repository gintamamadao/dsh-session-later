import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { apply } from '../src/index.js'
import { HOST_API_VERSION, MIN_COMPATIBLE_CLIENT_API } from '../src/shared.js'

const V = HOST_API_VERSION

/** A real Cordis root context with an in-memory stand-in for DSH's JSON KV backend. */
function createHost(initial: unknown = null, extraServices: Record<string, unknown> = {}, options: { failBackupWrite?: boolean } = {}) {
  let saved: unknown = initial
  const backups = new Map<string, unknown>()
  let openCount = 0
  let closeCount = 0
  let failNextWrite = false
  const jsonBackend = {
    kv: {
      async open(descriptor: any) {
        const main = descriptor.name === 'session_later'
        if (main) {
          expect(descriptor).toEqual({ name: 'session_later', version: 1, tables: [], hasGlobal: true })
          openCount += 1
        } else {
          expect(descriptor.name).toMatch(/^session_later_backup_/)
          expect(descriptor).toMatchObject({ version: 1, tables: [], hasGlobal: true })
        }
        return {
          async loadAll() {
            const value = main ? saved : backups.get(descriptor.name)
            return { tables: {}, global: value === null || value === undefined ? undefined : structuredClone(value) }
          },
          async setGlobal(value: unknown) {
            if (main && failNextWrite) { failNextWrite = false; throw new Error('disk full') }
            if (!main && options.failBackupWrite === true) throw new Error('backup disk full')
            if (main) saved = structuredClone(value)
            else backups.set(descriptor.name, structuredClone(value))
          },
          async close() { if (main) closeCount += 1 },
        }
      },
    },
  }
  const ctx = new Context()
  ctx.provide('storage', { backend: { get: (name: string) => { expect(name).toBe('json'); return jsonBackend } } })
  ctx.provide('storage.backend.json', jsonBackend)
  ctx.provide('typert', {})
  for (const [key, value] of Object.entries(extraServices)) ctx.provide(key as any, value)
  return {
    ctx,
    read: () => saved,
    backups,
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
    expect(service.setPinDisabled).toBeUndefined()
    expect(typeof service.setSummary).toBe('function')
    expect(typeof service.summarize).toBe('function')
    expect(typeof service.importState).toBe('function')
    expect(service.typertRemote).toMatchObject({ serviceKey: 'sessionLater', namespace: 'sessionLater' })
    expect(host.stats()).toEqual({ openCount: 1, closeCount: 0 })
    expect(service.getState()).toEqual({ version: 1, items: [], api: V })

    const marked = await service.setLater('session-alpha', true, V)
    expect(marked.items).toHaveLength(1)
    expect(marked.items[0].sessionId).toBe('session-alpha')
    expect(host.read()).toEqual(marked)

    // Idempotent re-mark keeps one entry.
    expect(await service.setLater('session-alpha', true, V)).toEqual(marked)

    // Removing is a soft delete: the entry moves to the recycle bin.
    const removed = await service.setLater('session-alpha', false, V)
    expect(removed.items).toEqual([])
    expect(removed.removed).toEqual([expect.objectContaining({ sessionId: 'session-alpha' })])
    expect(service.getState()).toMatchObject({ version: 1, items: [], api: V })

    // A storage failure rejects the method and leaves the visible state untouched.
    await service.setLater('session-beta', true, V)
    host.failNextWrite()
    await expect(service.setLater('session-gamma', true, V)).rejects.toThrow('disk full')
    expect(service.getState().items.map((item: any) => item.sessionId)).toEqual(['session-beta'])

    await fiber.dispose()
    await settle()
    expect(host.stats()).toEqual({ openCount: 1, closeCount: 1 })
  })

  it('loads legacy storage containing pinDisabled, hides it, and drops it on the next write', async () => {
    const first = createHost()
    const fiber = first.ctx.plugin({ name: 'host-test-pin-1', apply })
    await settle()
    const service = first.ctx.get('sessionLater') as any
    await service.setLater('marked', true, V)
    expect(service.getState()).not.toHaveProperty('pinDisabled')
    expect(service.getState().items.map((item: any) => item.sessionId)).toEqual(['marked'])
    await fiber.dispose()
    await settle()

    const second = createHost({
      version: 1,
      items: [{ sessionId: 'marked', markedAt: 1 }],
      pinDisabled: true,
    })
    const fiber2 = second.ctx.plugin({ name: 'host-test-pin-2', apply })
    await settle()
    const reopened = second.ctx.get('sessionLater') as any
    expect(reopened.getState()).toEqual({ version: 1, items: [{ sessionId: 'marked', markedAt: 1 }], api: V })
    await reopened.setLater('marked-2', true, V)
    expect(second.read()).not.toHaveProperty('pinDisabled')
    expect(reopened.getState().items).toHaveLength(2)
    expect((reopened as any).setPinDisabled).toBeUndefined()
    await fiber2.dispose()
  })

  it('exposes setTags and persists normalized tags on a marked session', async () => {
    const first = createHost()
    const fiber = first.ctx.plugin({ name: 'host-test-tags', apply })
    await settle()
    const service = first.ctx.get('sessionLater') as any
    expect(typeof service.setTags).toBe('function')
    await service.setLater('session-tags', true, V)
    const tagged = await service.setTags('session-tags', [' 工作 ', '#等待', '工作'], V)
    expect(tagged.items[0].tags).toEqual(['工作', '等待'])
    expect(first.read()).toMatchObject({ items: [{ sessionId: 'session-tags', tags: ['工作', '等待'] }] })
    await expect(service.setTags('unknown', ['x'], V)).rejects.toThrow('未标记为稍后')
    await expect(service.setTags('session-tags', ['1', '2', '3', '4', '5', '6'], V)).rejects.toThrow('最多 5 个标签')
    expect(typeof service.renameTag).toBe('function')
    expect(typeof service.deleteTag).toBe('function')
    await service.renameTag('工作', '项目', V)
    expect(service.getState().items[0].tags).toEqual(['项目', '等待'])
    await service.deleteTag('等待', V)
    expect(service.getState().items[0].tags).toEqual(['项目'])
    await fiber.dispose()
    await settle()
  })

  it('reads marks back after a Host restart', async () => {
    const first = createHost()
    const fiber = first.ctx.plugin({ name: 'host-test-1', apply })
    await settle()
    await (first.ctx.get('sessionLater') as any).setLater('persisted', true, V)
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

  it('recovers a damaged known-version state, backs it up, and reports the recovery', async () => {
    const corrupt = {
      version: 1,
      items: [
        { sessionId: 'good', markedAt: 10 },
        { sessionId: 'x', markedAt: -1 },
      ],
    }
    const host = createHost(corrupt)
    const fiber = host.ctx.plugin({ name: 'host-test-recover', apply })
    await settle()
    const service = host.ctx.get('sessionLater') as any
    expect(service).toBeTruthy()
    const state = service.getState()
    expect(state.items).toEqual([{ sessionId: 'good', markedAt: 10 }])
    expect(state.recovery).toMatchObject({ skipped: 1 })
    expect(state.recovery.backup).toMatch(/^session_later_backup_/)
    expect(host.backups.get(state.recovery.backup)).toEqual(corrupt)
    expect(host.read()).toEqual({ version: 1, items: [{ sessionId: 'good', markedAt: 10 }] })
    await fiber.dispose()
    await settle()
  })

  it('still refuses unknown data versions and keeps the stored value intact', async () => {
    const unknown = { version: 2, items: [] }
    const host = createHost(unknown)
    host.ctx.plugin({ name: 'host-test-unknown', apply })
    await settle()
    expect(host.ctx.get('sessionLater')).toBeUndefined()
    expect(host.read()).toEqual(unknown)
    expect(host.backups.size).toBe(0)
  })

  it('summarizes representative real dialogue and ignores system-injected user messages', async () => {
    const events: any[] = []
    const addUser = (text: string, kind = 'user') => events.push({
      type: 'user/message',
      data: { role: 'user', content: [{ type: 'text', text }], source: { kind } },
    })
    const addAssistant = (text: string, withTool = false) => {
      const content: any[] = [{ type: 'text', text }]
      if (withTool) content.push({ type: 'tool-call', id: 'tool', name: 'bash', arguments: '{}' })
      events.push({
        type: 'assistant/message',
        data: { role: 'assistant', message: { role: 'assistant', content, source: { kind: 'model' } } },
      })
    }
    // System-injected user-role payloads must never reach the prompt.
    addUser('上下文压缩检查点：旧的交接摘要'.repeat(500), 'compact-checkpoint')
    addUser('技能目录与说明', 'skill-catalog')
    addUser('时间提醒：现在是某个时间点', 'time-context')
    addUser('运行时上下文：工作区与权限', 'runtime-context')
    addUser('AGENTS.md 规则与身份注入', 'agent-instructions')

    addUser('最初目标：整理发布清单')
    addAssistant('我先看一下仓库', true)
    addAssistant('第一轮结论：已完成清单初稿')
    for (let index = 2; index <= 6; index += 1) {
      addUser(`中间诉求${index}`)
      addAssistant(`中间进度${index}`, true)
      addAssistant(`阶段结论${index}`)
    }
    addUser('最新诉求：把简介生成质量改好')
    addAssistant('最新进度：已定位到上下文注入问题', true)
    addAssistant('最新结论：已完成来源过滤与近期选材')
    addUser('时间提醒：对话之后的时间注入', 'time-context')
    events.push({ type: 'tool/result', data: { message: { role: 'tool', content: [{ type: 'text', text: '工具结果' }] } } })

    const captured: any[] = []
    const llm = {
      async prepareCall(config: any) {
        return {
          config,
          async *stream(options: any) {
            captured.push(options)
            yield { type: 'text-delta', text: ' 摘要' }
            yield { type: 'text-delta', text: '内容 ' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      },
      async stream() { throw new Error('not used') },
    }
    const sessionQuery = { async readSurface(id: string) { expect(id).toBe('session-s'); return { events } } }
    const agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek', model: 'chat', reasoningEffort: 'low' }) }
    const host = createHost(null, { sessionQuery, llm, agentDefaultModel })
    const fiber = host.ctx.plugin({ name: 'host-test-summary', apply })
    await settle()
    const service = host.ctx.get('sessionLater') as any
    await service.setLater('session-s', true, V)
    const result = await service.summarize('session-s', V)
    expect(result).toEqual({ summary: '摘要内容' })
    expect(captured).toHaveLength(1)
    expect(captured[0]).toMatchObject({ provider: 'deepseek', model: 'chat', reasoningEffort: 'off', maxTokens: 500 })
    expect(captured[0].system).toContain('禁止 Markdown')
    expect(captured[0].system).toContain('150–200')
    const prompt = captured[0].messages[0].content[0].text
    // First turn and the last four turns are kept, with each turn's final assistant reply.
    expect(prompt).toContain('最初目标：整理发布清单')
    expect(prompt).toContain('第一轮结论：已完成清单初稿')
    expect(prompt).not.toContain('我先看一下仓库')
    expect(prompt).toContain('中间诉求4')
    expect(prompt).toContain('阶段结论4')
    expect(prompt).not.toContain('中间诉求2')
    expect(prompt).not.toContain('中间诉求3')
    expect(prompt).not.toContain('阶段结论2')
    expect(prompt).toContain('最新诉求：把简介生成质量改好')
    expect(prompt).toContain('最新结论：已完成来源过滤与近期选材')
    // Injected user-role context and tool results are excluded.
    for (const injected of ['上下文压缩检查点', '技能目录与说明', '时间提醒', '运行时上下文', 'AGENTS.md 规则', '工具结果']) {
      expect(prompt).not.toContain(injected)
    }

    const saved = await service.setSummary('session-s', result.summary, V)
    expect(saved.items[0].summary).toBe('摘要内容')
    expect(host.read()).toMatchObject({ items: [{ sessionId: 'session-s', summary: '摘要内容' }] })
    await expect(service.summarize('not-marked', V)).rejects.toThrow('未标记为稍后')
    await fiber.dispose()
    await settle()
  })

  it('merges imported state without overwriting existing entries and ignores legacy pin fields', async () => {
    const host = createHost()
    const fiber = host.ctx.plugin({ name: 'host-test-import', apply })
    await settle()
    const service = host.ctx.get('sessionLater') as any
    await service.setLater('local', true, V)
    const merged = await service.importState({
      version: 1,
      items: [
        { sessionId: 'local', markedAt: 1, tags: ['导入'] },
        { sessionId: 'imported', markedAt: 5, tags: ['导入'] },
      ],
      pinDisabled: true,
    }, 'merge', V)
    expect(merged.items.map((item: any) => item.sessionId)).toEqual(['local', 'imported'])
    expect(merged.items[0].tags).toBeUndefined()
    expect(merged).not.toHaveProperty('pinDisabled')
    await fiber.dispose()
    await settle()
  })

  it('accepts clients across the compatible protocol range and rejects stale or newer-unversioned ones', async () => {
    const host = createHost()
    const fiber = host.ctx.plugin({ name: 'host-test-stale-client', apply })
    await settle()
    const service = host.ctx.get('sessionLater') as any
    // A compatible older page (e.g. 0.6/0.7 wire version 4) keeps working.
    expect(await service.setLater('s', true, V - 1)).toMatchObject({ items: [{ sessionId: 's' }] })
    expect(await service.setSummary('s', '兼容摘要', V - 1)).toMatchObject({
      items: [{ sessionId: 's', summary: '兼容摘要' }],
    })
    expect(await service.setLater('s', false, V - 1)).toMatchObject({ items: [], removed: [expect.objectContaining({ sessionId: 's' })] })
    const beforeStale = host.read()
    await expect(service.setLater('s', true, undefined)).rejects.toThrow('插件已更新')
    await expect(service.setLater('s', true, MIN_COMPATIBLE_CLIENT_API - 1)).rejects.toThrow('插件已更新')
    await expect(service.setLater('s', true, V + 1)).rejects.toThrow('插件已更新')
    await expect(service.setLater('s', true, 4.5)).rejects.toThrow('插件已更新')
    await expect(service.setSummary('s', 'x', V + 1)).rejects.toThrow('插件已更新')
    await expect(service.importState({ version: 1, items: [] }, 'merge', V + 1)).rejects.toThrow('插件已更新')
    expect(host.read()).toEqual(beforeStale)
    await fiber.dispose()
    await settle()
  })

  it('supports replace import and permanent recycle-bin deletions through the service', async () => {
    const host = createHost()
    const fiber = host.ctx.plugin({ name: 'host-test-removed', apply })
    await settle()
    const service = host.ctx.get('sessionLater') as any
    await service.setLater('a', true, V)
    await service.importState({
      version: 1,
      items: [{ sessionId: 'b', markedAt: 2 }],
      removed: [{ sessionId: 'c', markedAt: 3, removedAt: Date.now() }],
    }, 'replace', V)
    expect(service.getState()).toMatchObject({
      items: [{ sessionId: 'b', markedAt: 2 }],
      removed: [expect.objectContaining({ sessionId: 'c' })],
    })
    expect(service.getState()).not.toHaveProperty('pinDisabled')
    expect((await service.deleteRemoved('c', V)).removed).toBeUndefined()
    await service.setLater('b', false, V)
    const cleared = await service.clearRemoved(V)
    expect(cleared.removed).toBeUndefined()
    expect(cleared.items).toEqual([])
    await fiber.dispose()
    await settle()
  })

  it('refuses to activate when the recovery backup cannot be written, keeping the original intact', async () => {
    const corrupt = {
      version: 1,
      items: [
        { sessionId: 'good', markedAt: 10 },
        { sessionId: 'bad', markedAt: -1 },
      ],
    }
    const host = createHost(corrupt, {}, { failBackupWrite: true })
    host.ctx.plugin({ name: 'host-test-backup-fail', apply })
    await settle()
    expect(host.ctx.get('sessionLater')).toBeUndefined()
    expect(host.read()).toEqual(corrupt)
    expect(host.backups.size).toBe(0)
  })

  it('falls back to live deriveMessages when sessionQuery is unavailable', async () => {
    const captured: any[] = []
    const llm = {
      async prepareCall(config: any) {
        return {
          config,
          async *stream(options: any) {
            captured.push(options)
            yield { type: 'text-delta', text: '回退摘要' }
            yield { type: 'finish', reason: { kind: 'stop' } }
          },
        }
      },
      async stream() { throw new Error('not used') },
    }
    const sessions = {
      get(id: string) {
        expect(id).toBe('live-session')
        return {
          deriveMessages: () => [
            { role: 'user', content: [{ type: 'text', text: '回退消息一' }] },
            { role: 'assistant', content: [{ type: 'text', text: '回退消息二' }] },
          ],
        }
      },
    }
    const agentDefaultModel = { currentSelection: () => ({ provider: 'deepseek', model: 'chat' }) }
    const host = createHost(null, { sessions, llm, agentDefaultModel })
    const fiber = host.ctx.plugin({ name: 'host-test-derive-fallback', apply })
    await settle()
    const service = host.ctx.get('sessionLater') as any
    await service.setLater('live-session', true, V)
    expect(await service.summarize('live-session', V)).toEqual({ summary: '回退摘要' })
    const prompt = captured[0].messages[0].content[0].text
    expect(prompt).toContain('回退消息一')
    expect(prompt).toContain('回退消息二')
    await fiber.dispose()
    await settle()
  })

})
