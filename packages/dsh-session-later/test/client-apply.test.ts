// @vitest-environment jsdom
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

const packageDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const bundlePath = path.join(packageDir, 'dist', 'client.js')

type Registered = { options: any; render: (owner: any) => React.ReactElement }

async function loadBundle() {
  const code = await readFile(bundlePath, 'utf8')
  let captured: any
  const jsdomWindow = window as any
  jsdomWindow.__ModuleLoader__ = { load(entry: any) { captured = entry } }
  new Function('window', code)(jsdomWindow)
  expect(captured?.id).toBe('dsh-session-later')
  const required: string[] = []
  const exports = captured.factory((name: string) => {
    required.push(name)
    if (name === 'react') return React
    throw new Error(`unexpected require: ${name}`)
  })
  return { exports, required, factoryId: captured.id }
}

function createHarness(initialItems: Array<{ sessionId: string; markedAt: number }>, options: { archived?: string[] } = {}) {
  let hostState: any = { version: 1, items: initialItems }
  const calls: string[] = []
  const host: any = {
    async getState() { calls.push('getState'); return { ok: true, value: structuredClone(hostState) } },
    async setLater(sessionId: string, later: boolean) {
      calls.push(`setLater:${sessionId}:${later}`)
      const exists = hostState.items.some((item: any) => item.sessionId === sessionId)
      if (later && !exists) hostState = { version: 1, items: [{ sessionId, markedAt: 1_700_000_000_000 }, ...hostState.items] }
      if (!later) hostState = { version: 1, items: hostState.items.filter((item: any) => item.sessionId !== sessionId) }
      return { ok: true, value: structuredClone(hostState) }
    },
  }
  const slots = new Map<string, Registered>()
  const disposers: Array<() => any> = []
  const menus = new Map<string, any>()
  const notifications: Array<[string, boolean]> = []
  const localeDicts = new Map<string, any>()
  let boundNs: string | null = null
  let language: 'zh' | 'en' = 'zh'
  let mounted: any = null
  const ctx: any = {
    effect(fn: () => any) {
      const result = fn()
      if (typeof result === 'function') disposers.push(result)
      return result
    },
    locale: {
      register(ns: string, dict: any) {
        // Mirrors DSH: an existing namespace rejects a second registration.
        if (localeDicts.has(ns)) throw new Error(`locale namespace "${ns}" already has locale "zh"`)
        localeDicts.set(ns, dict)
        return () => { if (localeDicts.get(ns) === dict) localeDicts.delete(ns) }
      },
      bind(ns: string) {
        boundNs = ns
        return (key: string) => localeDicts.get(ns)?.[language]?.[key] ?? ''
      },
    },
    slots: {
      inject(_name: string, callback: () => any) {
        const result = callback()
        if (typeof result === 'function') disposers.push(result)
        return result
      },
      register(options: any, render: (owner: any) => React.ReactElement) {
        const key = `${options.name}|${options.id ?? options.key}`
        slots.set(key, { options, render })
        return () => { slots.delete(key) }
      },
    },
    remote: {
      async $mount(contribution: any) {
        mounted = contribution
        return () => { mounted = null }
      },
    },
    plugin(fiber: any) {
      let disposed = false
      return {
        async await() {
          if (!disposed) await fiber.apply({ get: (name: string) => (name === 'remote.sessionLater' ? host : undefined) })
        },
        async dispose() { disposed = true },
      }
    },
    contextMenus: {
      register(definition: any) { menus.set(definition.id, definition); return () => { menus.delete(definition.id) } },
      notify(text: string, ok: boolean) { notifications.push([text, ok]) },
    },
    uiWorkspace: { openSession: vi.fn() },
  }
  const sessionsSnap = {
    phase: 'ready',
    byId: {
      s1: { id: 's1', title: '整理发布清单', displayTitle: '整理发布清单', cwd: '/work/notes', updatedAt: 1_700_000_100_000 },
      s2: { id: 's2', title: '另一个会话', displayTitle: '另一个会话', cwd: '/work/other', updatedAt: 1_700_000_050_000 },
    },
  }
  const workspacesSnap = {
    items: [{ workspaceId: 'w1', title: '默认工作区', path: '/work/notes', sessionIds: ['s1'] }],
    archivedSessionIds: options.archived ?? [],
  }
  const statuses = new Map([['s1', { running: true }]])
  const standardProps = {
    useSessions: (select: (value: any) => any) => select(sessionsSnap),
    useWorkspaces: (select: (value: any) => any) => select(workspacesSnap),
    useSessionStatus: (select: (value: any) => any) => select(statuses),
  }
  return {
    ctx, host, calls, slots, disposers, menus, notifications, standardProps,
    get mounted() { return mounted }, get localeDict() { return boundNs === null ? null : localeDicts.get(boundNs) }, setLanguage(next: 'zh' | 'en') { language = next },
    async disposeAll() { for (const dispose of disposers.splice(0).reverse()) await dispose() },
  }
}

describe('built Client bundle against a DSH-shaped context', () => {
  it('mounts, registers every surface, marks through the session menu, renders the panel, then cleans up', async () => {
    const { exports, required } = await loadBundle()
    expect(typeof exports.apply).toBe('function')
    expect(required).toEqual(['react'])

    const harness = createHarness([])
    await exports.apply(harness.ctx)

    expect(harness.mounted?.package).toBe('dsh-session-later')
    expect(harness.mounted?.descriptors.map((descriptor: any) => descriptor.id)).toEqual([
      'sessionLater/getState', 'sessionLater/setLater',
    ])
    expect(harness.calls).toEqual(['getState'])
    expect([...harness.slots.keys()].sort()).toEqual([
      'contextMenu.icon|session-later.bookmark',
      'main|session-later',
      'sidebar.panellist.trailing|session-later',
      'sidebar.panellist|session-later',
      'sidebar.session.row.trailing|session-later-marker',
      'sidebar.workspaces.session.row.action|session-later',
    ])
    expect(harness.localeDict.zh.navTitle).toBe('稍后')
    expect(harness.slots.get('sidebar.panellist|session-later')!.options.label()).toBe('稍后')
    expect(harness.slots.get('sidebar.workspaces.session.row.action|session-later')!.options.order).toBe(150)

    // Empty panel state.
    const panelSlot = harness.slots.get('main|session-later')!
    const emptyHtml = renderToStaticMarkup(panelSlot.render({ ...harness.standardProps }))
    expect(emptyHtml).toContain('稍后')
    expect(emptyHtml).toContain('还没有稍后的会话')
    expect(emptyHtml).toContain('在侧栏会话行悬停点击书签')

    // Row action is ready and reports the unmarked state.
    const rowSlot = harness.slots.get('sidebar.workspaces.session.row.action|session-later')!
    const rowHtml = renderToStaticMarkup(rowSlot.render({ ...harness.standardProps, sessionId: 's1', displayTitle: '整理发布清单' }))
    expect(rowHtml).toContain('aria-pressed="false"')
    expect(rowHtml).toContain('aria-label="标记为稍后: 整理发布清单"')
    expect(renderToStaticMarkup(harness.slots.get('sidebar.session.row.trailing|session-later-marker')!.render({ sessionId: 's1' }))).toBe('')

    // Mark through the same operation the session context menu runs.
    const toggle = harness.menus.get('session-later.toggle')
    expect(toggle.target).toBe('session')
    const actions = await toggle.resolve({ sessionId: 's1' }, new AbortController().signal)
    expect(actions.map((action: any) => action.label)).toEqual(['标记为稍后'])
    await actions[0].run()
    expect(harness.calls).toEqual(['getState', 'setLater:s1:true'])
    expect(harness.notifications).toEqual([['已标记为稍后', true]])

    // Marked state: row action pressed, trailing bookmark present, panel lists the row.
    const markedRowHtml = renderToStaticMarkup(rowSlot.render({ ...harness.standardProps, sessionId: 's1', displayTitle: '整理发布清单' }))
    expect(markedRowHtml).toContain('aria-pressed="true"')
    expect(markedRowHtml).toContain('aria-label="移出稍后: 整理发布清单"')
    expect(renderToStaticMarkup(harness.slots.get('sidebar.session.row.trailing|session-later-marker')!.render({ sessionId: 's1' }))).toContain('role="img"')
    expect(renderToStaticMarkup(harness.slots.get('sidebar.panellist.trailing|session-later')!.render({ wide: true, active: false }))).toContain('>1<')

    const filledHtml = renderToStaticMarkup(panelSlot.render({ ...harness.standardProps }))
    expect(filledHtml).toContain('整理发布清单')
    expect(filledHtml).toContain('默认工作区')
    expect(filledHtml).toContain('运行中')
    expect(filledHtml).toContain('最近活动')
    expect(filledHtml).toContain('aria-label="移出稍后：整理发布清单"')
    expect(filledHtml).not.toContain('还没有稍后的会话')

    // The same menu entry now offers removal, and removal empties the panel again.
    const unmarkActions = await toggle.resolve({ sessionId: 's1' }, new AbortController().signal)
    expect(unmarkActions.map((action: any) => action.label)).toEqual(['移出稍后'])
    await unmarkActions[0].run()
    expect(harness.calls).toContain('setLater:s1:false')
    expect(harness.notifications).toContainEqual(['已移出稍后', true])
    expect(renderToStaticMarkup(panelSlot.render({ ...harness.standardProps }))).toContain('还没有稍后的会话')
    expect(renderToStaticMarkup(harness.slots.get('sidebar.panellist.trailing|session-later')!.render({ wide: true }))).toBe('')

    // English locale reaches the same dictionary through the locale service.
    harness.setLanguage('en')
    expect(harness.slots.get('sidebar.panellist|session-later')!.options.label()).toBe('Later')
    harness.setLanguage('zh')

    // Teardown releases every registration, and the module can be applied again
    // in the same page (the hot-reload path) without stale entries.
    await harness.disposeAll()
    expect(harness.slots.size).toBe(0)
    expect(harness.menus.size).toBe(0)
    expect(harness.mounted ?? null).toBeNull()
    await exports.apply(harness.ctx)
    expect(harness.slots.has('main|session-later')).toBe(true)
    expect(harness.slots.has('sidebar.panellist|session-later')).toBe(true)
    expect(harness.slots.get('sidebar.panellist|session-later')!.options.label()).toBe('稍后')
    await harness.disposeAll()
  })

  it('does not crash the panel while the Host refuses to answer', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([])
    harness.host.getState = async () => ({ ok: false, error: { message: 'host offline' } })
    await exports.apply(harness.ctx)
    const html = renderToStaticMarkup(harness.slots.get('main|session-later')!.render({ ...harness.standardProps }))
    expect(html).toContain('稍后的标记暂时不可用')
    expect(html).toContain('host offline')
    expect(html).toContain('重试')
    const rowHtml = renderToStaticMarkup(harness.slots.get('sidebar.workspaces.session.row.action|session-later')!.render({
      ...harness.standardProps, sessionId: 's1', displayTitle: '整理发布清单',
    }))
    expect(rowHtml).toContain('disabled')
    await harness.disposeAll()
  })

  it('labels archived and unavailable rows, keeps them focusable, and explains both states', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([
      { sessionId: 's1', markedAt: 300 },
      { sessionId: 's2', markedAt: 200 },
      { sessionId: 'gone', markedAt: 100 },
    ], { archived: ['s2'] })
    await exports.apply(harness.ctx)
    const html = renderToStaticMarkup(harness.slots.get('main|session-later')!.render({ ...harness.standardProps }))
    expect(html).toContain('已归档')
    expect(html).toContain('已失效')
    expect(html).toContain('该会话已归档；在侧栏恢复归档后可打开')
    expect(html).toContain('对应的会话已不在 DSH 中')
    // Archived and missing rows stay in the tab order and expose aria-disabled
    // instead of the native disabled attribute.
    expect((html.match(/<button[^>]*class="dsl-row-main" aria-disabled="true"/g) ?? []).length).toBe(2)
    expect(html).not.toMatch(/<button[^>]*class="dsl-row-main"[^>]*\bdisabled=""/)
    expect(html).toContain('整理发布清单')
    await harness.disposeAll()
  })

  it('still activates when a stale locale namespace rejects the dictionary registration', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([])
    // Simulate the namespace left behind by a previous hot-reload of an older build.
    harness.ctx.locale.register('sessionLater', { zh: {}, en: {} })
    await expect(exports.apply(harness.ctx)).resolves.toBeUndefined()
    expect(harness.slots.has('main|session-later')).toBe(true)
    expect(harness.slots.has('sidebar.workspaces.session.row.action|session-later')).toBe(true)
    // The bundled zh dictionary still wins when the locale service has no text.
    expect(harness.slots.get('sidebar.panellist|session-later')!.options.label()).toBe('稍后')
    await harness.disposeAll()
  })
})
