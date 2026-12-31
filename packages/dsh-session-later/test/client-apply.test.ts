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

function createHarness(initialItems: Array<{ sessionId: string; markedAt: number; tags?: string[]; summary?: string }>, options: {
  archived?: string[]; pinned?: string[]; pinDisabled?: boolean; neverAttachRemote?: boolean; pinBlockerFails?: boolean;
  workspaceUnreadable?: boolean;
  removed?: Array<{ sessionId: string; markedAt: number; tags?: string[]; summary?: string; removedAt: number }>;
  recovery?: { skipped: number; backup?: string };
} = {}) {
  ;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
  let hostState: any = {
    version: 1,
    items: initialItems,
    ...(options.removed !== undefined ? { removed: options.removed } : {}),
    ...(options.pinDisabled ? { pinDisabled: true } : {}),
  }
  const calls: string[] = []
  const host: any = {
    async getState() {
      calls.push('getState')
      return {
        ok: true,
        value: {
          ...structuredClone(hostState),
          api: 4,
          ...(options.recovery !== undefined ? { recovery: options.recovery } : {}),
        },
      }
    },
    async setLater(sessionId: string, later: boolean) {
      calls.push(`setLater:${sessionId}:${later}`)
      const active = hostState.items.find((item: any) => item.sessionId === sessionId)
      const removed: any[] = hostState.removed ?? []
      if (later && active === undefined) {
        const inRemoved = removed.find((item: any) => item.sessionId === sessionId)
        if (inRemoved !== undefined) {
          const { removedAt: _removedAt, ...restored } = inRemoved
          hostState = {
            ...hostState,
            items: [restored, ...hostState.items],
            removed: removed.filter((item: any) => item.sessionId !== sessionId),
          }
        } else {
          hostState = { ...hostState, items: [{ sessionId, markedAt: 1_700_000_000_000 }, ...hostState.items] }
        }
      }
      if (!later && active !== undefined) {
        hostState = {
          ...hostState,
          items: hostState.items.filter((item: any) => item.sessionId !== sessionId),
          removed: [{ ...active, removedAt: 1_700_000_200_000 }, ...removed],
        }
      }
      if (Array.isArray(hostState.removed) && hostState.removed.length === 0) delete hostState.removed
      return { ok: true, value: structuredClone(hostState) }
    },
    async setPinDisabled(disabled: boolean) {
      calls.push(`setPinDisabled:${disabled}`)
      const { pinDisabled: _ignored, ...rest } = hostState
      hostState = disabled ? { ...rest, pinDisabled: true } : rest
      return { ok: true, value: structuredClone(hostState) }
    },
    async setTags(sessionId: string, tags: string[]) {
      calls.push(`setTags:${sessionId}:${tags.join(',')}`)
      if (!hostState.items.some((item: any) => item.sessionId === sessionId)) {
        return { ok: false, error: { message: '该会话未标记为稍后，无法编辑标签' } }
      }
      hostState = {
        ...hostState,
        items: hostState.items.map((item: any) => {
          if (item.sessionId !== sessionId) return item
          const { tags: _old, ...rest } = item
          return tags.length > 0 ? { ...rest, tags: [...tags] } : rest
        }),
      }
      return { ok: true, value: structuredClone(hostState) }
    },
    async renameTag(from: string, to: string) {
      calls.push(`renameTag:${from}:${to}`)
      const key = from.trim().toLowerCase()
      const renameList = (list: any[]) => list.map((item: any) => {
        if (!Array.isArray(item.tags) || !item.tags.some((tag: string) => tag.toLowerCase() === key)) return item
        const next: string[] = []
        const seen = new Set<string>()
        for (const tag of item.tags) {
          const replacement = tag.toLowerCase() === key ? to.trim() : tag
          const lower = replacement.toLowerCase()
          if (seen.has(lower)) continue
          seen.add(lower)
          next.push(replacement)
        }
        const { tags: _old, ...rest } = item
        return next.length > 0 ? { ...rest, tags: next } : rest
      })
      hostState = {
        ...hostState,
        items: renameList(hostState.items),
        ...(hostState.removed ? { removed: renameList(hostState.removed) } : {}),
      }
      return { ok: true, value: structuredClone(hostState) }
    },
    async deleteTag(tag: string) {
      calls.push(`deleteTag:${tag}`)
      const key = tag.trim().toLowerCase()
      const deleteList = (list: any[]) => list.map((item: any) => {
        if (!Array.isArray(item.tags) || !item.tags.some((candidate: string) => candidate.toLowerCase() === key)) return item
        const next = item.tags.filter((candidate: string) => candidate.toLowerCase() !== key)
        const { tags: _old, ...rest } = item
        return next.length > 0 ? { ...rest, tags: next } : rest
      })
      hostState = {
        ...hostState,
        items: deleteList(hostState.items),
        ...(hostState.removed ? { removed: deleteList(hostState.removed) } : {}),
      }
      return { ok: true, value: structuredClone(hostState) }
    },
    async setSummary(sessionId: string, summary: string) {
      calls.push(`setSummary:${sessionId}:${summary}`)
      if (!hostState.items.some((item: any) => item.sessionId === sessionId)) {
        return { ok: false, error: { message: '该会话未标记为稍后，无法编辑简介' } }
      }
      hostState = {
        ...hostState,
        items: hostState.items.map((item: any) => {
          if (item.sessionId !== sessionId) return item
          const { summary: _old, ...rest } = item
          return summary.length > 0 ? { ...rest, summary } : rest
        }),
      }
      return { ok: true, value: structuredClone(hostState) }
    },
    async summarize(sessionId: string) {
      calls.push(`summarize:${sessionId}`)
      if (!hostState.items.some((item: any) => item.sessionId === sessionId)) {
        return { ok: false, error: { message: '该会话未标记为稍后，无法生成简介' } }
      }
      return { ok: true, value: { summary: '这是一段生成的简介' } }
    },
    async importState(incoming: any, mode: 'merge' | 'replace' = 'merge') {
      calls.push(`importState:${mode}`)
      if (mode === 'replace') {
        const { pinDisabled: _pin, ...rest } = hostState
        hostState = {
          version: 1,
          items: structuredClone(incoming.items ?? []),
          ...(incoming.removed !== undefined && incoming.removed.length > 0 ? { removed: structuredClone(incoming.removed) } : {}),
          ...(_pin ? { pinDisabled: true } : {}),
        }
        return { ok: true, value: structuredClone(hostState) }
      }
      const ids = new Set([
        ...hostState.items.map((item: any) => item.sessionId),
        ...(hostState.removed ?? []).map((item: any) => item.sessionId),
      ])
      const items = [...hostState.items]
      for (const item of incoming.items ?? []) {
        if (ids.has(item.sessionId)) continue
        ids.add(item.sessionId)
        items.push(item)
      }
      const removed = [...(hostState.removed ?? [])]
      for (const item of incoming.removed ?? []) {
        if (ids.has(item.sessionId)) continue
        ids.add(item.sessionId)
        removed.push(item)
      }
      hostState = {
        ...hostState,
        items,
        ...(removed.length > 0 ? { removed } : {}),
      }
      return { ok: true, value: structuredClone(hostState) }
    },
    async deleteRemoved(sessionId: string) {
      calls.push(`deleteRemoved:${sessionId}`)
      const removed = (hostState.removed ?? []).filter((item: any) => item.sessionId !== sessionId)
      const { removed: _old, ...rest } = hostState
      hostState = { ...rest, ...(removed.length > 0 ? { removed } : {}) }
      return { ok: true, value: structuredClone(hostState) }
    },
    async clearRemoved() {
      calls.push('clearRemoved')
      const { removed: _old, ...rest } = hostState
      hostState = rest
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


function setInputValue(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

function setTextAreaValue(input: HTMLTextAreaElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!
  setter.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

async function typeInto(input: HTMLInputElement, value: string): Promise<void> {
  await act(async () => { setInputValue(input, value) })
}

async function pressKey(target: HTMLElement, init: KeyboardEventInit): Promise<void> {
  await act(async () => {
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

async function clickElement(target: Element): Promise<void> {
  await act(async () => {
    ;(target as HTMLElement).click()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('built Client bundle against a DSH-shaped context', () => {
  it('mounts, registers every surface, marks through the session menu, renders the panel, then cleans up', async () => {
    const { exports, required } = await loadBundle()
    expect(typeof exports.apply).toBe('function')
    expect(required.length).toBeGreaterThan(0)
    expect(required.every((name) => name === 'react')).toBe(true)

    const harness = createHarness([])
    await exports.apply(harness.ctx)

    expect(harness.mounted?.package).toBe('dsh-session-later')
    expect(harness.mounted?.descriptors.map((descriptor: any) => descriptor.id)).toEqual([
      'sessionLater/getState', 'sessionLater/setLater', 'sessionLater/setPinDisabled', 'sessionLater/setTags',
      'sessionLater/renameTag', 'sessionLater/deleteTag',
      'sessionLater/setSummary', 'sessionLater/summarize', 'sessionLater/importState',
      'sessionLater/deleteRemoved', 'sessionLater/clearRemoved',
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
    expect(harness.notifications).toContainEqual(['已移出稍后，可在「最近移出」中恢复', true])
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
      await new Promise((resolve) => setTimeout(resolve, 0))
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
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(harness.unpinCalls).toContain('pinned-c')
    expect(harness.workspacesState.pinnedSessionIds).toEqual([])
    expect(harness.notifications).toContainEqual(['置顶已关闭，已自动取消置顶', true])
    expect(harness.slots.get(pinKey)!.render({})).toBeNull()

    // Turning the switch off restores the native pin cell and does not re-pin.
    const buttonOff = container.querySelector('button[role="switch"]') as HTMLButtonElement
    await act(async () => {
      buttonOff.click()
      await new Promise((resolve) => setTimeout(resolve, 0))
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
        await new Promise((resolve) => setTimeout(resolve, 0))
      })
    }
    await click()
    expect(harness.hostState.pinDisabled).toBe(true)
    expect(harness.workspacesState.pinnedSessionIds).toEqual(['pinned-a'])
    expect(harness.unpinCalls).toEqual(['pinned-a'])
    expect(harness.notifications).toContainEqual(['取消置顶失败: unpin denied', false])
    // No hot loop: a pass that makes no progress stops and waits for a new event.
    await new Promise((resolve) => setTimeout(resolve, 0))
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
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(harness.unpinCalls).toEqual(['pinned-a'])
    // A new pin arrives mid-pass (or the snapshot changes under us).
    await act(async () => {
      harness.pinSession('pinned-b')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    harness.setUnpinGate(null)
    await act(async () => { gate.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)) })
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
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(harness.unpinCalls).toEqual(['pinned-a'])
    await act(async () => {
      (container.querySelector('button[role="switch"]') as HTMLButtonElement).click() // off while RPC in flight
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(harness.hostState.pinDisabled).toBeUndefined()
    expect(harness.slots.get('sidebar.workspaces.session.row.action|pin')!.render({})).not.toBeNull()
    harness.setUnpinGate(null)
    await act(async () => { gate.resolve(); await new Promise((resolve) => setTimeout(resolve, 0)) })
    // The already-issued RPC may still complete, but no follow-up unpin is sent.
    await act(async () => {
      harness.pinSession('pinned-b')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(harness.unpinCalls).toEqual(['pinned-a'])
    expect(harness.workspacesState.pinnedSessionIds).toContain('pinned-b')

    // Second cycle: the blocker can be installed again and removed again.
    await act(async () => {
      (container.querySelector('button[role="switch"]') as HTMLButtonElement).click()
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(harness.hostState.pinDisabled).toBe(true)
    expect(harness.slots.get('sidebar.workspaces.session.row.action|pin')!.render({})).toBeNull()
    expect(harness.workspacesState.pinnedSessionIds).toEqual([])
    await act(async () => {
      (container.querySelector('button[role="switch"]') as HTMLButtonElement).click()
      await new Promise((resolve) => setTimeout(resolve, 0))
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
      await new Promise((resolve) => setTimeout(resolve, 0))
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

  it('adds, normalizes, limits and removes tags inline without opening the session', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([
      { sessionId: 's1', markedAt: 300, tags: ['工作'] },
      { sessionId: 's2', markedAt: 200 },
    ])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    expect(container.querySelectorAll('.dsl-row')).toHaveLength(2)
    expect(container.querySelector('.dsl-row-tags')!.textContent).toContain('#工作')
    expect(container.querySelectorAll('.dsl-tag-filter')).toHaveLength(2)
    const workChip = Array.from(container.querySelectorAll('.dsl-tag-filter'))
      .find((element) => element.textContent!.startsWith('#工作'))!
    expect(workChip.textContent).toContain('#工作')
    expect(workChip.textContent).toContain('1')
    expect(container.querySelector('.dsl-tag-filter')!.textContent).toContain('未加标签')

    const findTagButton = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('.dsl-tag-btn'))
      .find((button) => button.getAttribute('aria-label') === label)!
    const s2Button = findTagButton('编辑标签：另一个会话')
    await clickElement(s2Button)
    expect(harness.ctx.uiWorkspace.openSession).not.toHaveBeenCalled()
    expect(container.querySelector('.dsl-tag-editor')).toBeTruthy()
    expect(s2Button.getAttribute('aria-expanded')).toBe('true')

    let input = container.querySelector<HTMLInputElement>('.dsl-tag-input')!
    await typeInto(input, 'x'.repeat(25))
    await pressKey(input, { key: 'Enter' })
    expect(container.querySelector('.dsl-tag-error')!.textContent).toContain('1–24 个字符')
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's2').tags).toBeUndefined()

    await typeInto(input, '  #工作  ')
    await pressKey(input, { key: 'Enter' })
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's2').tags).toEqual(['工作'])
    expect(harness.calls).toContain('setTags:s2:工作')
    expect(container.querySelectorAll('.dsl-tag-error')).toHaveLength(0)

    input = container.querySelector<HTMLInputElement>('.dsl-tag-input')!
    await typeInto(input, 'work')
    await pressKey(input, { key: 'Enter' })
    const callsAfterWork = harness.calls.filter((call) => call.startsWith('setTags:s2:')).length
    // Case-insensitive duplicate is ignored without another write.
    await typeInto(input, 'WORK')
    await pressKey(input, { key: 'Enter' })
    expect(harness.calls.filter((call) => call.startsWith('setTags:s2:')).length).toBe(callsAfterWork)
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's2').tags).toEqual(['工作', 'work'])

    // A comma-separated paste commits each tag in one call.
    input = container.querySelector<HTMLInputElement>('.dsl-tag-input')!
    await typeInto(input, '个人,  项目 ')
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's2').tags).toEqual(['工作', 'work', '个人', '项目'])

    // Adding past the limit keeps the accepted tags and explains the limit.
    input = container.querySelector<HTMLInputElement>('.dsl-tag-input')!
    await typeInto(input, 'x,y')
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's2').tags).toEqual(['工作', 'work', '个人', '项目', 'x'])
    expect(container.querySelector('.dsl-tag-error')!.textContent).toBe('每个会话最多 5 个标签')
    input = container.querySelector<HTMLInputElement>('.dsl-tag-input')!
    expect(input.disabled).toBe(true)
    expect(input.placeholder).toBe('最多 5 个标签')

    // Removing a tag chip frees a slot again.
    const removeWork = Array.from(container.querySelectorAll<HTMLButtonElement>('.dsl-tag-remove'))
      .find((button) => button.getAttribute('aria-label') === '移除标签：work')!
    await clickElement(removeWork)
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's2').tags).toEqual(['工作', '个人', '项目', 'x'])
    input = container.querySelector<HTMLInputElement>('.dsl-tag-input')!
    expect(input.disabled).toBe(false)

    // Escape closes the editor and returns focus to the row's tag button.
    await pressKey(input, { key: 'Escape' })
    expect(container.querySelector('.dsl-tag-editor')).toBeNull()
    expect(container.querySelector('button[aria-expanded="true"].dsl-tag-btn')).toBeNull()
    expect(document.activeElement).toBe(findTagButton('编辑标签：另一个会话'))

    // The edit button toggles the editor without opening the session.
    await clickElement(findTagButton('编辑标签：另一个会话'))
    expect(container.querySelector('.dsl-tag-editor')).toBeTruthy()
    await clickElement(findTagButton('编辑标签：另一个会话'))
    expect(container.querySelector('.dsl-tag-editor')).toBeNull()
    expect(harness.ctx.uiWorkspace.openSession).not.toHaveBeenCalled()

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('filters by tag chips with AND semantics, searches tag text, and clears filters', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([
      { sessionId: 's1', markedAt: 300, tags: ['工作', 'Deep Work'] },
      { sessionId: 's2', markedAt: 200, tags: ['工作'] },
      { sessionId: 's3', markedAt: 100, tags: ['个人'] },
    ])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const rows = () => container.querySelectorAll('.dsl-row')
    const titles = () => Array.from(container.querySelectorAll('.dsl-row-title')).map((element) => element.textContent)
    const chip = (tag: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('.dsl-tag-filter'))
      .find((button) => button.textContent!.startsWith(`#${tag}`))!
    expect(rows()).toHaveLength(3)
    expect(chip('工作').textContent).toBe('#工作2')
    expect(chip('工作').getAttribute('aria-pressed')).toBe('false')

    await clickElement(chip('工作'))
    expect(chip('工作').getAttribute('aria-pressed')).toBe('true')
    expect(titles()).toEqual(['整理发布清单', '另一个会话'])

    // Selecting a second tag narrows with AND: no row has both 工作 and 个人.
    await clickElement(chip('个人'))
    expect(rows()).toHaveLength(0)
    expect(container.textContent).toContain('没有匹配的会话')
    await clickElement(Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '清除筛选')!)
    expect(rows()).toHaveLength(3)
    expect(container.querySelector('.dsl-tag-filter[aria-pressed="true"]')).toBeNull()

    // Typing a tag name in the search box matches the row's tags.
    const search = container.querySelector<HTMLInputElement>('.dsl-search')!
    await typeInto(search, 'Deep Work')
    expect(titles()).toEqual(['整理发布清单'])
    await clickElement(Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '清除搜索')!)
    expect(rows()).toHaveLength(3)

    // Search and selected tags combine with AND.
    await clickElement(chip('工作'))
    await typeInto(container.querySelector<HTMLInputElement>('.dsl-search')!, '另一个')
    expect(titles()).toEqual(['另一个会话'])
    await clickElement(Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '清除筛选')!)
    expect(rows()).toHaveLength(3)
    expect(container.querySelector<HTMLInputElement>('.dsl-search')!.value).toBe('')

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('does not commit a tag while an IME composition is active', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([{ sessionId: 's1', markedAt: 100 }])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    await clickElement(container.querySelector<HTMLButtonElement>('.dsl-tag-btn')!)
    const input = container.querySelector<HTMLInputElement>('.dsl-tag-input')!
    await typeInto(input, '草稿')
    await act(async () => { input.dispatchEvent(new Event('compositionstart', { bubbles: true })) })
    await pressKey(input, { key: 'Enter', isComposing: true })
    expect(harness.calls.some((call) => call.startsWith('setTags:'))).toBe(false)
    expect(harness.hostState.items[0].tags).toBeUndefined()

    await act(async () => { input.dispatchEvent(new Event('compositionend', { bubbles: true })) })
    await pressKey(input, { key: 'Enter' })
    expect(harness.hostState.items[0].tags).toEqual(['草稿'])
    expect(harness.calls).toContain('setTags:s1:草稿')

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })


  it('flags an outdated Host via the getState api marker and recovers after Host catches up', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([])
    const originalGetState = harness.host.getState
    // An old Host has no runtime `api` marker even though the Client-side
    // namespace still exposes every method from its own descriptors.
    harness.host.getState = async () => ({ ok: true, value: { version: 1, items: [] } })
    await exports.apply(harness.ctx)
    const html = renderToStaticMarkup(harness.slots.get('main|session-later')!.render({ ...harness.standardProps }))
    expect(html).toContain('Host 服务版本过旧')
    expect(html).not.toContain('还没有稍后的会话')
    expect(html).toContain('重试')
    const actions = await harness.menus.get('session-later.toggle').resolve({ sessionId: 's1' }, new AbortController().signal)
    expect(actions[0].disabled).toBe(true)

    // Once the Host is reloaded, a retry (or any refresh) recovers without a page reload.
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })
    expect(container.textContent).toContain('Host 服务版本过旧')
    harness.host.getState = originalGetState
    await clickElement(Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '重试')!)
    expect(container.textContent).not.toContain('Host 服务版本过旧')
    expect(container.textContent).toContain('还没有稍后的会话')
    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('filters untagged rows with a pseudo chip, exclusive with tag filters', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([
      { sessionId: 's1', markedAt: 300, tags: ['工作'] },
      { sessionId: 's2', markedAt: 200 },
    ])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const chipByText = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('.dsl-tag-filter'))
      .find((button) => button.textContent!.startsWith(text))!
    const titles = () => Array.from(container.querySelectorAll('.dsl-row-title')).map((element) => element.textContent)
    expect(chipByText('未加标签').textContent).toBe('未加标签1')

    await clickElement(chipByText('未加标签'))
    expect(chipByText('未加标签').getAttribute('aria-pressed')).toBe('true')
    expect(titles()).toEqual(['另一个会话'])

    await clickElement(chipByText('#工作'))
    expect(chipByText('未加标签').getAttribute('aria-pressed')).toBe('false')
    expect(chipByText('#工作').getAttribute('aria-pressed')).toBe('true')
    expect(titles()).toEqual(['整理发布清单'])

    await clickElement(chipByText('#工作'))
    expect(container.querySelectorAll('.dsl-row')).toHaveLength(2)

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('offers existing tags as suggestions while editing a session', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([
      { sessionId: 's1', markedAt: 300, tags: ['工作'] },
      { sessionId: 's2', markedAt: 200 },
    ])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const s2Button = Array.from(container.querySelectorAll<HTMLButtonElement>('.dsl-tag-btn'))
      .find((button) => button.getAttribute('aria-label') === '编辑标签：另一个会话')!
    await clickElement(s2Button)
    const suggestion = Array.from(container.querySelectorAll<HTMLButtonElement>('.dsl-tag-suggest'))
      .find((button) => button.textContent === '#工作')!
    expect(suggestion).toBeTruthy()
    await clickElement(suggestion)
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's2').tags).toEqual(['工作'])
    // A tag already applied to the row is no longer suggested.
    expect(Array.from(container.querySelectorAll('.dsl-tag-suggest')).some((button) => button.textContent === '#工作')).toBe(false)

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('adds a tag to selected rows in bulk and removes selected rows only after confirmation', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([
      { sessionId: 's1', markedAt: 300 },
      { sessionId: 's2', markedAt: 200 },
    ])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const boxes = Array.from(container.querySelectorAll<HTMLInputElement>('.dsl-row-check input'))
    expect(boxes).toHaveLength(2)
    await clickElement(boxes[0])
    await clickElement(boxes[1])
    expect(container.querySelector('.dsl-bulk-count')!.textContent).toBe('已选 2 项')

    const bulkInput = container.querySelector<HTMLInputElement>('.dsl-bulk-input')!
    await typeInto(bulkInput, '批量')
    await pressKey(bulkInput, { key: 'Enter' })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.hostState.items.map((item: any) => item.tags)).toEqual([['批量'], ['批量']])
    expect(container.querySelector('.dsl-bulk-count')!.textContent).toBe('已选 2 项')

    const buttonWithText = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === text)!
    await clickElement(buttonWithText('移出所选'))
    // First click only arms the confirmation; nothing is removed yet.
    expect(buttonWithText('确认移出 2 项')).toBeTruthy()
    expect(harness.hostState.items).toHaveLength(2)
    await clickElement(buttonWithText('确认移出 2 项'))
    expect(harness.hostState.items).toEqual([])
    expect(container.textContent).toContain('还没有稍后的会话')
    expect(container.querySelector('.dsl-bulk-bar')).toBeNull()
    expect(harness.notifications).toContainEqual(['已移出 2 项', true])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('renames and deletes a tag across all marked sessions from the tag manager', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([
      { sessionId: 's1', markedAt: 300, tags: ['工作', '等待'] },
      { sessionId: 's2', markedAt: 200, tags: ['工作'] },
    ])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const buttonWithText = (root: ParentNode, text: string) => Array.from(root.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === text)!
    const managerRow = (name: string) => Array.from(container.querySelectorAll('.dsl-tag-manager-row'))
      .find((row) => row.querySelector('.dsl-tag-manager-name')?.textContent === name)!

    await clickElement(buttonWithText(container, '管理标签'))
    expect(managerRow('#工作').textContent).toContain('2')
    expect(managerRow('#等待').textContent).toContain('1')

    await clickElement(buttonWithText(managerRow('#工作'), '重命名'))
    const renameInput = container.querySelector<HTMLInputElement>('.dsl-tag-manager-input')!
    await typeInto(renameInput, '项目')
    await pressKey(renameInput, { key: 'Enter' })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's1').tags).toEqual(['项目', '等待'])
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's2').tags).toEqual(['项目'])
    expect(harness.calls).toContain('renameTag:工作:项目')
    expect(Array.from(container.querySelectorAll('.dsl-tag-filter')).some((button) => button.textContent!.startsWith('#项目'))).toBe(true)

    await clickElement(buttonWithText(managerRow('#等待'), '删除'))
    expect(buttonWithText(managerRow('#等待'), '确认删除')).toBeTruthy()
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's1').tags).toEqual(['项目', '等待'])
    await clickElement(buttonWithText(managerRow('#等待'), '确认删除'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.hostState.items.find((item: any) => item.sessionId === 's1').tags).toEqual(['项目'])
    expect(harness.calls).toContain('deleteTag:等待')
    expect(Array.from(container.querySelectorAll('.dsl-tag-manager-name')).some((element) => element.textContent === '#等待')).toBe(false)

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('offers a retry action when pins remain after a failed unpin pass', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([], { pinned: ['pinned-a'] })
    harness.setUnpinShouldFail(true)
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })
    await clickElement(container.querySelector<HTMLButtonElement>('button[role="switch"]')!)
    expect(harness.hostState.pinDisabled).toBe(true)
    expect(harness.workspacesState.pinnedSessionIds).toEqual(['pinned-a'])

    const retry = container.querySelector<HTMLElement>('.dsl-pin-retry')
    expect(retry).toBeTruthy()
    expect(retry!.textContent).toContain('仍有 1 个置顶未取消')
    harness.setUnpinShouldFail(false)
    await clickElement(Array.from(container.querySelectorAll<HTMLButtonElement>('.dsl-pin-retry button'))
      .find((button) => button.textContent === '重试取消置顶')!)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.workspacesState.pinnedSessionIds).toEqual([])
    // The harness's useWorkspaces is not reactive, so force one more panel render.
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })
    expect(container.querySelector('.dsl-pin-retry')).toBeNull()
    expect(harness.unpinCalls).toEqual(['pinned-a', 'pinned-a'])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('soft-deletes removed rows, shows Recently removed, and restores tags from it', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([{ sessionId: 's1', markedAt: 300, tags: ['工作'] }])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    await clickElement(container.querySelector<HTMLButtonElement>('.dsl-remove')!)
    expect(harness.hostState.items).toEqual([])
    expect(harness.hostState.removed).toHaveLength(1)
    expect(harness.hostState.removed[0].tags).toEqual(['工作'])
    expect(harness.notifications).toContainEqual(['已移出稍后，可在「最近移出」中恢复', true])
    expect(container.textContent).toContain('最近移出（1）')

    const buttonWithText = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === text)!
    await clickElement(buttonWithText('最近移出（1）'))
    expect(container.textContent).toContain('移出的条目保留 30 天，可恢复或永久删除')
    const restore = container.querySelector<HTMLButtonElement>('.dsl-restore-btn')!
    expect(restore.getAttribute('aria-label')).toBe('恢复：整理发布清单')
    await clickElement(restore)
    expect(harness.hostState.items).toHaveLength(1)
    expect(harness.hostState.items[0].tags).toEqual(['工作'])
    expect(harness.hostState.removed ?? []).toHaveLength(0)
    expect(harness.notifications).toContainEqual(['已恢复到稍后', true])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('generates and displays a session summary, then offers regeneration', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([{ sessionId: 's1', markedAt: 300 }])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const summaryButton = container.querySelector<HTMLButtonElement>('.dsl-summary-btn')!
    expect(summaryButton.textContent).toBe('生成简介')
    await clickElement(summaryButton)
    expect(harness.calls).not.toContain('summarize:s1')
    expect(container.querySelector<HTMLButtonElement>('.dsl-summary-btn')!.textContent).toBe('确认发送给当前模型')
    await clickElement(container.querySelector<HTMLButtonElement>('.dsl-summary-btn')!)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.calls).toContain('summarize:s1')
    expect(harness.calls).toContain('setSummary:s1:这是一段生成的简介')
    expect(harness.hostState.items[0].summary).toBe('这是一段生成的简介')
    expect(container.querySelector('.dsl-row-summary')!.textContent).toBe('这是一段生成的简介')
    expect(container.querySelector<HTMLButtonElement>('.dsl-summary-btn')!.textContent).toBe('重新生成简介')
    expect(harness.notifications).toContainEqual(['已生成简介', true])
    // After the first confirmation, regenerating on the same page does not ask again.
    await clickElement(container.querySelector<HTMLButtonElement>('.dsl-summary-btn')!)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.calls.filter((call) => call === 'summarize:s1')).toHaveLength(2)

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('shows a partial-recovery notice with the backup name and keeps it dismissed on refresh', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([], { recovery: { skipped: 2, backup: 'session_later_backup_abc' } })
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })
    expect(container.textContent).toContain('已跳过 2 处损坏数据；原文件已备份为 session_later_backup_abc')

    const dismiss = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '关闭')!
    await clickElement(dismiss)
    expect(container.textContent).not.toContain('已跳过 2 处损坏数据')
    await act(async () => {
      window.dispatchEvent(new Event('focus'))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(container.textContent).not.toContain('已跳过 2 处损坏数据')

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('exports JSON and merges an imported JSON file without touching the pin switch', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([{ sessionId: 's1', markedAt: 300, tags: ['工作'] }], { pinDisabled: true })
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const blobs: Blob[] = []
    const clicked: Array<{ href: string | null; download: string | null }> = []
    const originalCreate = (URL as any).createObjectURL
    const originalRevoke = (URL as any).revokeObjectURL
    const originalClick = HTMLAnchorElement.prototype.click
    ;(URL as any).createObjectURL = (blob: Blob) => { blobs.push(blob); return 'blob:test' }
    ;(URL as any).revokeObjectURL = () => {}
    HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
      clicked.push({ href: this.getAttribute('href'), download: this.getAttribute('download') })
    }
    try {
      const buttonWithText = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
        .find((button) => button.textContent === text)!
      await clickElement(buttonWithText('导出 JSON'))
      expect(blobs).toHaveLength(1)
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result ?? ''))
        reader.onerror = () => reject(reader.error)
        reader.readAsText(blobs[0])
      })
      expect(JSON.parse(text)).toEqual({
        version: 1,
        items: [{ sessionId: 's1', markedAt: 300, tags: ['工作'] }],
        pinDisabled: true,
      })
      expect(clicked).toHaveLength(1)
      expect(clicked[0].download).toMatch(/^session-later-.*\.json$/)
      expect(clicked[0].href).toBe('blob:test')
    } finally {
      ;(URL as any).createObjectURL = originalCreate
      ;(URL as any).revokeObjectURL = originalRevoke
      HTMLAnchorElement.prototype.click = originalClick
    }

    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const file = new File([JSON.stringify({
      version: 1,
      items: [{ sessionId: 's2', markedAt: 200, tags: ['导入'] }],
      pinDisabled: false,
    })], 'later.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(container.textContent).toContain('将导入「later.json」：新增 1 条，跳过 0 条（已存在）')
    expect(harness.hostState.items.map((item: any) => item.sessionId)).toEqual(['s1'])
    const mergeButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '合并导入')!
    expect(mergeButton).toBeTruthy()
    await clickElement(mergeButton)
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.hostState.items.map((item: any) => item.sessionId)).toEqual(['s1', 's2'])
    expect(harness.hostState.pinDisabled).toBe(true)
    expect(harness.notifications).toContainEqual(['已导入（新增 1 条）', true])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('edits and clears a summary inline', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([{ sessionId: 's1', markedAt: 300, summary: '旧简介' }])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    expect(container.querySelector('.dsl-row-summary')!.textContent).toBe('旧简介')
    await clickElement(container.querySelector<HTMLButtonElement>('.dsl-edit-summary-btn')!)
    let textarea = container.querySelector<HTMLTextAreaElement>('.dsl-summary-input')!
    expect(textarea.value).toBe('旧简介')
    await act(async () => { setTextAreaValue(textarea, 'x'.repeat(301)) })
    await clickElement(Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '保存简介')!)
    expect(container.querySelector('.dsl-tag-error')!.textContent).toContain('1–300 个字符')
    await act(async () => { setTextAreaValue(textarea, '新简介') })
    await clickElement(Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '保存简介')!)
    expect(harness.hostState.items[0].summary).toBe('新简介')
    expect(container.querySelector('.dsl-summary-editor')).toBeNull()

    await clickElement(container.querySelector<HTMLButtonElement>('.dsl-edit-summary-btn')!)
    await clickElement(Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === '清除简介')!)
    expect(harness.hostState.items[0].summary).toBeUndefined()
    expect(harness.notifications).toContainEqual(['已清除简介', true])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('offers inline undo after removal and permanent deletion in Recently removed', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([{ sessionId: 's1', markedAt: 300, tags: ['工作'] }])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const buttonWithText = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === text)!
    await clickElement(container.querySelector<HTMLButtonElement>('.dsl-remove')!)
    expect(container.textContent).toContain('已移出「整理发布清单」')
    await clickElement(buttonWithText('撤销'))
    expect(harness.hostState.items).toHaveLength(1)
    expect(harness.hostState.items[0].tags).toEqual(['工作'])
    expect(harness.notifications).toContainEqual(['已恢复到稍后', true])

    await clickElement(container.querySelector<HTMLButtonElement>('.dsl-remove')!)
    await clickElement(buttonWithText('最近移出（1）'))
    expect(buttonWithText('永久删除')).toBeTruthy()
    await clickElement(buttonWithText('永久删除'))
    expect(buttonWithText('确认永久删除')).toBeTruthy()
    expect(harness.hostState.removed).toHaveLength(1)
    await clickElement(buttonWithText('确认永久删除'))
    expect(harness.hostState.removed ?? []).toHaveLength(0)
    expect(harness.notifications).toContainEqual(['已永久删除', true])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('confirm twice before emptying Recently removed', async () => {
    const { exports } = await loadBundle()
    const now = Date.now()
    const harness = createHarness([], { removed: [
      { sessionId: 's1', markedAt: 300, removedAt: now },
      { sessionId: 's2', markedAt: 200, removedAt: now - 10 },
    ] })
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const buttonWithText = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === text)!
    await clickElement(buttonWithText('最近移出（2）'))
    await clickElement(buttonWithText('清空最近移出'))
    expect(buttonWithText('确认清空（2 条）')).toBeTruthy()
    expect(harness.hostState.removed).toHaveLength(2)
    await clickElement(buttonWithText('确认清空（2 条）'))
    expect(harness.hostState.removed ?? []).toHaveLength(0)
    expect(harness.notifications).toContainEqual(['已清空最近移出', true])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('previews an import and supports replace with explicit confirmation', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([{ sessionId: 's1', markedAt: 300, tags: ['工作'] }], { pinDisabled: true })
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const file = new File([JSON.stringify({
      version: 1,
      items: [{ sessionId: 's3', markedAt: 500, tags: ['导入'] }],
      pinDisabled: false,
    })], 'replace.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(container.textContent).toContain('将导入「replace.json」：新增 1 条，跳过 0 条（已存在）')
    const buttonWithText = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === text)!
    await clickElement(buttonWithText('替换现有数据'))
    expect(buttonWithText('确认替换全部（1 条）')).toBeTruthy()
    expect(harness.hostState.items.map((item: any) => item.sessionId)).toEqual(['s1'])
    await clickElement(buttonWithText('确认替换全部（1 条）'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.hostState.items.map((item: any) => item.sessionId)).toEqual(['s3'])
    expect(harness.hostState.pinDisabled).toBe(true)
    expect(harness.notifications).toContainEqual(['已替换为导入数据（1 条）', true])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('manages tags that only exist on recently removed entries', async () => {
    const { exports } = await loadBundle()
    const now = Date.now()
    const harness = createHarness(
      [{ sessionId: 's1', markedAt: 300, tags: ['活跃标签'] }],
      { removed: [{ sessionId: 's2', markedAt: 200, tags: ['仅回收站'], removedAt: now }] },
    )
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const buttonWithText = (scope: ParentNode, text: string) => Array.from(scope.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === text)!
    await clickElement(buttonWithText(container, '管理标签'))
    const managerRow = (name: string) => Array.from(container.querySelectorAll('.dsl-tag-manager-row'))
      .find((row) => row.querySelector('.dsl-tag-manager-name')?.textContent === name)!
    expect(managerRow('#仅回收站')).toBeTruthy()
    expect(managerRow('#仅回收站').textContent).toContain('活跃 0 · 最近移出 1')

    await clickElement(buttonWithText(managerRow('#仅回收站'), '重命名'))
    const input = container.querySelector<HTMLInputElement>('.dsl-tag-manager-input')!
    await typeInto(input, '改过的回收站标签')
    await pressKey(input, { key: 'Enter' })
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.hostState.removed[0].tags).toEqual(['改过的回收站标签'])
    expect(Array.from(container.querySelectorAll('.dsl-tag-manager-name')).some((el) => el.textContent === '#改过的回收站标签')).toBe(true)

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('restores or permanently deletes selected recycle-bin entries in bulk', async () => {
    const { exports } = await loadBundle()
    const now = Date.now()
    const harness = createHarness([], { removed: [
      { sessionId: 's1', markedAt: 300, tags: ['一'], removedAt: now },
      { sessionId: 's2', markedAt: 200, tags: ['二'], removedAt: now - 10 },
      { sessionId: 's3', markedAt: 100, tags: ['三'], removedAt: now - 20 },
    ] })
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const buttonWithText = (text: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.textContent === text)!
    await clickElement(buttonWithText('最近移出（3）'))
    const boxes = container.querySelectorAll<HTMLInputElement>('.dsl-removed-row .dsl-row-check input')
    expect(boxes.length).toBe(3)
    await clickElement(boxes[0])
    await clickElement(boxes[1])
    expect(container.textContent).toContain('已选 2 项')
    await clickElement(buttonWithText('恢复所选'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.hostState.items).toHaveLength(2)
    expect(harness.hostState.removed).toHaveLength(1)
    expect(harness.hostState.items.map((item: any) => item.tags[0]).sort()).toEqual(['一', '二'])
    expect(harness.notifications).toContainEqual(['已恢复 2 项', true])

    const lastBox = container.querySelector<HTMLInputElement>('.dsl-removed-row .dsl-row-check input')!
    await clickElement(lastBox)
    await clickElement(buttonWithText('永久删除所选'))
    expect(buttonWithText('确认永久删除 1 项')).toBeTruthy()
    await clickElement(buttonWithText('确认永久删除 1 项'))
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)) })
    expect(harness.hostState.removed ?? []).toHaveLength(0)
    expect(harness.notifications).toContainEqual(['已永久删除 1 项', true])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

  it('keeps every Client descriptor aligned with the Host TYPERT invocation', async () => {
    const { exports } = await loadBundle()
    const { TYPERT } = await import('../dist/typert.js')
    const host = TYPERT.invocations as any[]
    const client = exports.contribution.descriptors as any[]
    const strip = (id: string) => id.replace(/^dsh-session-later#/, '')
    expect(client.map((descriptor: any) => descriptor.id)).toEqual(host.map((invocation: any) => strip(invocation.id)))
    for (const invocation of host) {
      const descriptor = client.find((candidate: any) => candidate.id === strip(invocation.id))
      expect(descriptor).toBeTruthy()
      expect(descriptor.method).toBe(invocation.method)
      expect(descriptor.parameters.map((p: any) => p.wire ?? p.name))
        .toEqual(invocation.parameters.map((p: any) => p.wire ?? p.name))
    }
  })

  it('rejects an oversized import file before reading it', async () => {
    const { exports } = await loadBundle()
    const harness = createHarness([])
    await exports.apply(harness.ctx)
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    const panel = harness.slots.get('main|session-later')!
    await act(async () => { root.render(panel.render({ ...harness.standardProps })) })

    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.json', { type: 'application/json' })
    Object.defineProperty(input, 'files', { value: [big], configurable: true })
    await act(async () => {
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(harness.notifications).toContainEqual(['文件超过 5 MB，无法导入', false])
    expect(container.textContent).not.toContain('将导入')
    expect(harness.calls).toEqual(['getState'])

    await act(async () => { root.unmount() })
    container.remove()
    await harness.disposeAll()
  })

})
