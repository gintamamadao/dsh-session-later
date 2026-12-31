// @vitest-environment jsdom
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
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

function createHarness(initialItems: Array<{ sessionId: string; markedAt: number }>, options: { archived?: string[]; pinned?: string[]; pinDisabled?: boolean; neverAttachRemote?: boolean; pinBlockerFails?: boolean; workspaceUnreadable?: boolean } = {}) {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  let hostState: any = { version: 1, items: initialItems, ...(options.pinDisabled ? { pinDisabled: true } : {}) }
  const calls: string[] = []
  const host: any = {
    async getState() { calls.push('getState'); return { ok: true, value: structuredClone(hostState) } },
    async setLater(sessionId: string, later: boolean) {
      calls.push(`setLater:${sessionId}:${later}`)
      const exists = hostState.items.some((item: any) => item.sessionId === sessionId)
      if (later && !exists) hostState = { ...hostState, items: [{ sessionId, markedAt: 1_700_000_000_000 }, ...hostState.items] }
      if (!later) hostState = { ...hostState, items: hostState.items.filter((item: any) => item.sessionId !== sessionId) }
      return { ok: true, value: structuredClone(hostState) }
    },
    async setPinDisabled(disabled: boolean) {
      calls.push(`setPinDisabled:${disabled}`)
      const { pinDisabled: _ignored, ...rest } = hostState
      hostState = disabled ? { ...rest, pinDisabled: true } : rest
      return { ok: true, value: structuredClone(hostState) }
    },
  }
  const slots = new Map<string, Registered>()
  // Seed the shipped native pin cell so replacing/restoring it can be observed.
  const nativePinRender = () => React.createElement('button', { 'data-native-pin': 'true' }, 'pin')
  slots.set('sidebar.workspaces.session.row.action|pin', {
    options: { name: 'sidebar.workspaces.session.row.action', id: 'pin', order: 200 },
    render: nativePinRender,
  })
  const disposers: Array<() => any> = []
  const menus = new Map<string, any>()
  const notifications: Array<[string, boolean]> = []
  const localeDicts = new Map<string, any>()
  let boundNs: string | null = null
  let language: 'zh' | 'en' = 'zh'
  const pinBlockerFails = options.pinBlockerFails === true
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
      getLocale() { return { active: language === 'zh' ? 'zh-CN' : 'en', locales: ['zh-CN', 'en'], revision: 0 } },
      getSnapshot() { return this.getLocale() },
    },
    slots: {
      inject(_name: string, callback: () => any) {
        const result = callback()
        if (typeof result === 'function') disposers.push(result)
        return result
      },
      register(options: any, render: (owner: any) => React.ReactElement) {
        if (pinBlockerFails && options.id === 'pin' && options.priority === -1) throw new Error('slot registration rejected')
        const key = `${options.name}|${options.id ?? options.key}`
        const previous = slots.get(key)
        slots.set(key, { options, render })
        let done = false
        return () => {
          if (done) return
          done = true
          if (slots.get(key)?.render !== render) return
          if (previous === undefined) slots.delete(key)
          else slots.set(key, previous)
        }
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
          if (!disposed && !options.neverAttachRemote) await fiber.apply({ get: (name: string) => ctx.get(name) })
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
  let workspacesState: any = {
    items: [{ workspaceId: 'w1', title: '默认工作区', path: '/work/notes', sessionIds: ['s1'] }],
    archivedSessionIds: options.archived ?? [],
    pinnedSessionIds: [...(options.pinned ?? [])],
  }
  const workspaceListeners = new Set<() => void>()
  const publishWorkspaces = () => { for (const listener of [...workspaceListeners]) listener() }
  const unpinCalls: string[] = []
  let unpinShouldFail = false
  let unpinGate: Promise<void> | null = null
  const workspaceRemote = {
    async unpinSession({ sessionId }: { sessionId: string }) {
      unpinCalls.push(sessionId)
      const gate = unpinGate
      if (gate !== null) await gate
      if (unpinShouldFail) return { ok: false, error: { message: 'unpin denied' } }
      workspacesState = {
        ...workspacesState,
        pinnedSessionIds: workspacesState.pinnedSessionIds.filter((id: string) => id !== sessionId),
      }
      publishWorkspaces()
      return { ok: true, value: { pinnedSessionIds: workspacesState.pinnedSessionIds } }
    },
  }
  const statuses = new Map([['s1', { running: true }]])
  const standardProps = {
    useSessions: (select: (value: any) => any) => select(sessionsSnap),
    useWorkspaces: (select: (value: any) => any) => select(workspacesState),
    useSessionStatus: (select: (value: any) => any) => select(statuses),
  }
  ctx.get = (name: string) => {
    if (name === 'remote.sessionLater') return host
    if (name === 'remote.workspace') return workspaceRemote
    return undefined
  }
  ctx.remote.workspace = workspaceRemote
  ctx.workspaces = {
    list: {
      getSnapshot: () => {
        if (options.workspaceUnreadable) return { items: [] }
        return workspacesState
      },
      subscribe: (listener: () => void) => {
        workspaceListeners.add(listener)
        return () => { workspaceListeners.delete(listener) }
      },
    },
  }
  return {
    ctx, host, calls, slots, disposers, menus, notifications, standardProps,
    pinSession(sessionId: string) {
      workspacesState = {
        ...workspacesState,
        pinnedSessionIds: [sessionId, ...workspacesState.pinnedSessionIds.filter((id: string) => id !== sessionId)],
      }
      publishWorkspaces()
    },
    get workspacesState() { return workspacesState },
    get unpinCalls() { return unpinCalls },
    setUnpinShouldFail(value: boolean) { unpinShouldFail = value },
    setUnpinGate(gate: Promise<void> | null) { unpinGate = gate },
    get hostState() { return hostState },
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
      'sessionLater/getState', 'sessionLater/setLater', 'sessionLater/setPinDisabled',
    ])
    expect(harness.calls).toEqual(['getState'])
    expect([...harness.slots.keys()].sort()).toEqual([
      'contextMenu.icon|session-later.bookmark',
      'main|session-later',
      'sidebar.panellist.trailing|session-later',
      'sidebar.panellist|session-later',
      'sidebar.session.row.trailing|session-later-marker',
      'sidebar.workspaces.session.row.action|pin',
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
    expect(emptyHtml).toContain('role="switch"')
    expect(emptyHtml).toContain('aria-checked="false"')
    expect(emptyHtml).toContain('关闭置顶功能')
    expect(emptyHtml).toContain('aria-describedby="dsl-pin-switch-hint"')
    expect(emptyHtml).toContain('id="dsl-pin-switch-hint"')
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
    // Only the shipped native pin cell seeded by the harness remains.
    expect([...harness.slots.keys()]).toEqual(['sidebar.workspaces.session.row.action|pin'])
    expect(harness.slots.get('sidebar.workspaces.session.row.action|pin')!.render({})).not.toBeNull()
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
    // An unreadable Host must not be presented as a confirmed empty list.
    expect(html).not.toContain('还没有稍后的会话')
    expect(html).not.toContain('正在读取稍后的会话')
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

  it('turn-off-pinning switch hides the native pin cell, unpins existing pins, undoes new pins, and restores on disable', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([], { pinned: ['pinned-a', 'pinned-b'] })
    await exports.apply(harness.ctx)
    const pinKey = 'sidebar.workspaces.session.row.action|pin'
    expect(harness.slots.get(pinKey)!.render({})).not.toBeNull()

    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })
    const switchButton = container.querySelector('button[role="switch"]') as HTMLButtonElement
    expect(switchButton).toBeTruthy()
    expect(switchButton.getAttribute('aria-checked')).toBe('false')

    await act(async () => {
      switchButton.click()
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    expect(harness.calls).toContain('setPinDisabled:true')
    expect(container.querySelector('button[role="switch"]')!.getAttribute('aria-checked')).toBe('true')
    expect(harness.slots.get(pinKey)!.render({})).toBeNull()
    expect(harness.slots.get(pinKey)!.options.priority).toBe(-1)
    expect(harness.unpinCalls).toEqual(['pinned-a', 'pinned-b'])
    expect(harness.workspacesState.pinnedSessionIds).toEqual([])
    expect(harness.notifications).toContainEqual(['已关闭置顶功能', true])

    // The native session-menu pin action cannot be unregistered through the
    // public API; if it pins again while the switch is on, the watcher undoes it.
    await act(async () => {
      harness.pinSession('pinned-c')
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    expect(harness.unpinCalls).toContain('pinned-c')
    expect(harness.workspacesState.pinnedSessionIds).toEqual([])
    expect(harness.notifications).toContainEqual(['置顶已关闭，已自动取消置顶', true])
    expect(harness.slots.get(pinKey)!.render({})).toBeNull()

    // Turning the switch off restores the native pin cell and does not re-pin.
    const buttonOff = container.querySelector('button[role="switch"]') as HTMLButtonElement
    await act(async () => {
      buttonOff.click()
      await new Promise((resolve) => setTimeout(resolve, 40))
    })
    expect(harness.calls).toContain('setPinDisabled:false')
    expect(container.querySelector('button[role="switch"]')!.getAttribute('aria-checked')).toBe('false')
    expect(harness.slots.get(pinKey)!.render({})).not.toBeNull()
    expect(harness.workspacesState.pinnedSessionIds).toEqual([])
    expect(harness.notifications).toContainEqual(['已恢复置顶功能', true])
    expect(harness.hostState.pinDisabled).toBeUndefined()

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('reports an explicit error, not endless loading, when the Host Remote never attaches', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([], { neverAttachRemote: true })
    await expect(exports.apply(harness.ctx)).resolves.toBeUndefined()
    const html = renderToStaticMarkup(harness.slots.get('main|session-later')!.render({ ...harness.standardProps }))
    expect(html).toContain('稍后的标记暂时不可用')
    // Without an attached Remote a retry cannot do anything, so none is offered.
    expect(html).not.toContain('重试')
    expect(html).not.toContain('正在读取稍后的会话')
    expect(html).not.toContain('还没有稍后的会话')
    const rowHtml = renderToStaticMarkup(harness.slots.get('sidebar.workspaces.session.row.action|session-later')!.render({
      ...harness.standardProps, sessionId: 's1', displayTitle: '整理发布清单',
    }))
    expect(rowHtml).toContain('disabled')
    // The menu must not offer a clickable action that would silently do nothing.
    const toggle = harness.menus.get('session-later.toggle')
    const actions = await toggle.resolve({ sessionId: 's1' }, new AbortController().signal)
    expect(actions).toHaveLength(1)
    expect(actions[0].disabled).toBe(true)
    expect(actions[0].label).toBe('稍后标记暂时不可用')
    // Once the Host service appears the store recovers through the normal path.
    expect(harness.calls).toEqual([])
    await harness.disposeAll()
  })

  it('falls back to English when the locale dictionary is stale and the active language is not Chinese', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([])
    harness.setLanguage('en')
    harness.ctx.locale.register('sessionLater', { zh: {}, en: {} })
    await expect(exports.apply(harness.ctx)).resolves.toBeUndefined()
    expect(harness.slots.get('sidebar.panellist|session-later')!.options.label()).toBe('Later')
    const html = renderToStaticMarkup(harness.slots.get('main|session-later')!.render({ ...harness.standardProps }))
    expect(html).toMatch(/<h1[^>]*id="dsl-panel-title"[^>]*>Later<\/h1>/)
    expect(html).toContain('Turn off pinning')
    expect(html).not.toContain('关闭置顶功能')
    await harness.disposeAll()
  })

  it('reports a failed unpin once, keeps the switch on, and retries after re-enabling', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([], { pinned: ['pinned-a'] })
    harness.setUnpinShouldFail(true)
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })
    const click = async () => {
      await act(async () => {
        (container.querySelector('button[role="switch"]') as HTMLButtonElement).click()
        await new Promise((resolve) => setTimeout(resolve, 60))
      })
    }
    await click()
    expect(harness.hostState.pinDisabled).toBe(true)
    expect(harness.workspacesState.pinnedSessionIds).toEqual(['pinned-a'])
    expect(harness.unpinCalls).toEqual(['pinned-a'])
    expect(harness.notifications).toContainEqual(['取消置顶失败: unpin denied', false])
    // No hot loop: a pass that makes no progress stops and waits for a new event.
    await new Promise((resolve) => setTimeout(resolve, 80))
    expect(harness.unpinCalls).toEqual(['pinned-a'])

    harness.setUnpinShouldFail(false)
    await click() // off
    expect(harness.slots.get('sidebar.workspaces.session.row.action|pin')!.render({})).not.toBeNull()
    await click() // on again
    expect(harness.workspacesState.pinnedSessionIds).toEqual([])
    expect(harness.unpinCalls).toEqual(['pinned-a', 'pinned-a'])
    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('reconciles pins added while an unpin pass is running instead of dropping the event', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([], { pinned: ['pinned-a'] })
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })
    const gate = (() => { let resolve!: () => void; const promise = new Promise<void>((r) => { resolve = r }); return { promise, resolve } })()
    harness.setUnpinGate(gate.promise)
    await act(async () => {
      (container.querySelector('button[role="switch"]') as HTMLButtonElement).click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(harness.unpinCalls).toEqual(['pinned-a'])
    // A new pin arrives mid-pass (or the snapshot changes under us).
    await act(async () => {
      harness.pinSession('pinned-b')
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    harness.setUnpinGate(null)
    await act(async () => { gate.resolve(); await new Promise((resolve) => setTimeout(resolve, 80)) })
    expect(harness.unpinCalls).toEqual(['pinned-a', 'pinned-b'])
    expect(harness.workspacesState.pinnedSessionIds).toEqual([])
    expect(harness.notifications).toContainEqual(['置顶已关闭，已自动取消置顶', true])
    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('stops further unpin calls when the switch is turned off mid-pass, and can be re-enabled', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([], { pinned: ['pinned-a'] })
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })
    const gate = (() => { let resolve!: () => void; const promise = new Promise<void>((r) => { resolve = r }); return { promise, resolve } })()
    harness.setUnpinGate(gate.promise)
    await act(async () => {
      (container.querySelector('button[role="switch"]') as HTMLButtonElement).click()
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(harness.unpinCalls).toEqual(['pinned-a'])
    await act(async () => {
      (container.querySelector('button[role="switch"]') as HTMLButtonElement).click() // off while RPC in flight
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    expect(harness.hostState.pinDisabled).toBeUndefined()
    expect(harness.slots.get('sidebar.workspaces.session.row.action|pin')!.render({})).not.toBeNull()
    harness.setUnpinGate(null)
    await act(async () => { gate.resolve(); await new Promise((resolve) => setTimeout(resolve, 60)) })
    // The already-issued RPC may still complete, but no follow-up unpin is sent.
    await act(async () => {
      harness.pinSession('pinned-b')
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    expect(harness.unpinCalls).toEqual(['pinned-a'])
    expect(harness.workspacesState.pinnedSessionIds).toContain('pinned-b')

    // Second cycle: the blocker can be installed again and removed again.
    await act(async () => {
      (container.querySelector('button[role="switch"]') as HTMLButtonElement).click()
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    expect(harness.hostState.pinDisabled).toBe(true)
    expect(harness.slots.get('sidebar.workspaces.session.row.action|pin')!.render({})).toBeNull()
    expect(harness.workspacesState.pinnedSessionIds).toEqual([])
    await act(async () => {
      (container.querySelector('button[role="switch"]') as HTMLButtonElement).click()
      await new Promise((resolve) => setTimeout(resolve, 60))
    })
    expect(harness.slots.get('sidebar.workspaces.session.row.action|pin')!.render({})).not.toBeNull()
    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('degrades gracefully when the pin blocker cannot be registered or the pinned list is unreadable', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([], { pinned: ['pinned-a'], pinBlockerFails: true })
    await expect(exports.apply(harness.ctx)).resolves.toBeUndefined()
    // Enabling the switch warns once even though the native pin cell stays visible.
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })
    await act(async () => {
      (container.querySelector('button[role="switch"]') as HTMLButtonElement).click()
      await new Promise((resolve) => setTimeout(resolve, 80))
    })
    expect(harness.hostState.pinDisabled).toBe(true)
    expect(harness.notifications).toContainEqual(['置顶策略未能完全生效，请检查 DSH 版本兼容性', false])
    // The blocker failed, so the native pin cell was never shadowed.
    expect(harness.slots.get('sidebar.workspaces.session.row.action|pin')!.render({})).not.toBeNull()
    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()

    const unreadable = createHarness([], { pinDisabled: true, workspaceUnreadable: true })
    await expect(exports.apply(unreadable.ctx)).resolves.toBeUndefined()
    expect(unreadable.unpinCalls).toEqual([])
    expect(unreadable.notifications).toContainEqual(['置顶服务暂时不可用', false])
    await unreadable.disposeAll()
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
