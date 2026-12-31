/**
 * dsh-session-later · Client half
 *
 * Surfaces one plugin-owned "Later" mark in four places. The bookmark metaphor
 * follows "save for later" (read-later) and deliberately avoids the clock
 * already used by the Schedules panel:
 *   - the Session row hover strip (a bookmark toggle),
 *   - the Session context menu,
 *   - the non-interactive row badge (amber bookmark),
 *   - a global sidebar panel with a count and a dedicated list.
 *
 * The Host owns the state; this bundle only mirrors it over `ctx.remote.sessionLater`.
 */
import React from 'react'
import {
  HOST_API_VERSION,
  MIN_COMPATIBLE_HOST_API,
  PANEL_ID,
  PACKAGE_NAME,
  REMOTE_NAMESPACE,
  normalizeSummaryText,
  normalizeTagList,
  normalizeState,
  type LaterState,
} from './shared.js'
import {
  LaterClientStore,
  errorMessage,
  type LaterApi,
} from './later-client-store.js'
import { DICT, type Lang, type Translate } from './client-dict.js'
import { BookmarkMenuIcon } from './client-glyphs.js'
import { LaterPanel } from './client-panel.js'
import {
  LaterPanelIcon,
  LaterPanelTrailing,
  LaterRowAction,
  LaterTrailing,
} from './client-widgets.js'

const h = React.createElement
const NS = REMOTE_NAMESPACE
const BOOKMARK_MENU_ICON_KEY = 'session-later.bookmark'

/* ------------------------------------------------------------------ */
/* Host Remote binding                                                 */
/* ------------------------------------------------------------------ */

function unwrap(result: any): unknown {
  if (!result || result.ok !== true) {
    throw new Error(errorMessage(result && result.error))
  }
  return result.value
}

function remoteApi(host: any, outdatedMessage: string): LaterApi {
  const call = async (method: string, ...args: unknown[]): Promise<unknown> => unwrap(await host[method](...args))
  // Negotiated from getState: a compatible older Host may still enforce exact
  // equality on its own (older) API level, while a newer Host accepts our
  // older level. getState always runs before any write, so this is set first.
  let protocolVersion = HOST_API_VERSION
  return {
    getState: async () => {
      const value = await call('getState')
      // The Client installs namespace methods from its own descriptors, so an
      // old Host still looks callable. Its getState response carries the
      // runtime `api` marker that tells us which protocol levels it serves.
      const api = value !== null && typeof value === 'object' ? (value as { api?: unknown }).api : undefined
      if (typeof api !== 'number' || !Number.isInteger(api) || api < MIN_COMPATIBLE_HOST_API) {
        throw new Error(outdatedMessage)
      }
      protocolVersion = Math.min(HOST_API_VERSION, api)
      return value
    },
    setLater: (sessionId: string, later: boolean) => call('setLater', sessionId, later, protocolVersion),
    setTags: (sessionId: string, tags: readonly string[]) => call('setTags', sessionId, tags, protocolVersion),
    renameTag: (from: string, to: string) => call('renameTag', from, to, protocolVersion),
    deleteTag: (tag: string) => call('deleteTag', tag, protocolVersion),
    setSummary: (sessionId: string, summary: string) => call('setSummary', sessionId, summary, protocolVersion),
    summarize: (sessionId: string) => call('summarize', sessionId, protocolVersion),
    importState: (state: unknown, mode: 'merge' | 'replace' = 'merge') => call('importState', state, mode, protocolVersion),
    deleteRemoved: (sessionId: string) => call('deleteRemoved', sessionId, protocolVersion),
    clearRemoved: () => call('clearRemoved', protocolVersion),
  }
}

const localSchema = (validate: (value: unknown) => boolean) => ({
  safeParse(value: unknown) {
    try {
      if (!validate(value)) throw new TypeError(`Invalid ${PACKAGE_NAME} Remote value`)
      return { success: true as const, data: value }
    } catch (error) {
      return { success: false as const, error }
    }
  },
})

const stringSchema = () => localSchema((value) => typeof value === 'string' && value.length > 0)
const booleanSchema = () => localSchema((value) => typeof value === 'boolean')
const numberSchema = () => localSchema((value) => typeof value === 'number' && Number.isInteger(value) && value > 0)
const importModeSchema = () => localSchema((value) => value === 'merge' || value === 'replace')
const tagsSchema = () => localSchema((value) => {
  try {
    normalizeTagList(value)
    return true
  } catch {
    return false
  }
})
const summaryTextSchema = () => localSchema((value) => {
  if (typeof value !== 'string') return false
  if (value.length === 0) return true
  try {
    normalizeSummaryText(value)
    return true
  } catch {
    return false
  }
})
const summaryResultSchema = () => localSchema((value) => (
  value !== null && typeof value === 'object' && typeof (value as { summary?: unknown }).summary === 'string'
  && (value as { summary: string }).summary.length > 0
))
const stateSchema = () => localSchema((value) => {
  try {
    normalizeState(value)
    return true
  } catch {
    return false
  }
})

const strictCodec = (typeSymbol: string, create: () => { safeParse(value: unknown): { success: boolean } }, decode = false) => ({
  mode: 'strict' as const,
  typeSymbol,
  create,
  ...(decode ? {
    decode: (value: unknown) => {
      normalizeState(value)
      return value
    },
  } : {}),
})

const parameter = (method: string, name: string, schema: () => { safeParse(value: unknown): { success: boolean } }) => ({
  name,
  wire: name,
  source: 'json',
  codec: strictCodec(`${PACKAGE_NAME}#${REMOTE_NAMESPACE}/${method}:${name}`, schema),
})

const stateCodec = () => strictCodec(`${PACKAGE_NAME}#LaterState`, stateSchema, true)

export const contribution = {
  package: PACKAGE_NAME,
  descriptors: [
    {
      id: `${REMOTE_NAMESPACE}/getState`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'getState',
      invocation: { kind: 'direct' },
      parameters: [],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/setLater`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'setLater',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('setLater', 'sessionId', stringSchema),
        parameter('setLater', 'later', booleanSchema),
        parameter('setLater', 'version', numberSchema),
      ],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/setTags`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'setTags',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('setTags', 'sessionId', stringSchema),
        parameter('setTags', 'tags', tagsSchema),
        parameter('setTags', 'version', numberSchema),
      ],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/renameTag`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'renameTag',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('renameTag', 'from', stringSchema),
        parameter('renameTag', 'to', stringSchema),
        parameter('renameTag', 'version', numberSchema),
      ],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/deleteTag`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'deleteTag',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('deleteTag', 'tag', stringSchema),
        parameter('deleteTag', 'version', numberSchema),
      ],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/setSummary`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'setSummary',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('setSummary', 'sessionId', stringSchema),
        parameter('setSummary', 'summary', summaryTextSchema),
        parameter('setSummary', 'version', numberSchema),
      ],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/summarize`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'summarize',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('summarize', 'sessionId', stringSchema),
        parameter('summarize', 'version', numberSchema),
      ],
      result: strictCodec(`${PACKAGE_NAME}#Summary`, summaryResultSchema),
    },
    {
      id: `${REMOTE_NAMESPACE}/importState`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'importState',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('importState', 'state', stateSchema),
        parameter('importState', 'mode', importModeSchema),
        parameter('importState', 'version', numberSchema),
      ],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/deleteRemoved`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'deleteRemoved',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('deleteRemoved', 'sessionId', stringSchema),
        parameter('deleteRemoved', 'version', numberSchema),
      ],
      result: stateCodec(),
    },
    {
      id: `${REMOTE_NAMESPACE}/clearRemoved`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'clearRemoved',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('clearRemoved', 'version', numberSchema),
      ],
      result: stateCodec(),
    },
  ],
}

/* ------------------------------------------------------------------ */
/* Plugin entry                                                        */
/* ------------------------------------------------------------------ */

export const inject = ['slots', 'remote', 'locale', 'contextMenus', 'uiWorkspace']

export async function apply(ctx: any): Promise<void> {
  let disposed = false
  let remoteAttached = false
  let namespaceFiber: any
  let remoteDisposer: (() => Promise<void> | void) | undefined
  let channel: any
  const removeListeners: Array<() => void> = []

  // BroadcastChannel fans a commit out to other windows of the same origin;
  // each window still reads the authoritative state from the Host.
  const onMutated = (): void => {
    try { channel?.postMessage('changed') } catch { /* the channel may be closing */ }
  }
  const notify = (message: string, ok: boolean): void => {
    try { ctx.contextMenus.notify(message, ok) } catch { /* notification is best effort */ }
  }
  const store = new LaterClientStore(notify, onMutated)

  // Register the dictionary while the fiber is being set up, then let the fiber
  // own the returned disposer. A failed registration (for example a namespace
  // left behind by a hot-reload edge) must not block the plugin: `tr` below
  // already falls back to the bundled dictionaries.
  let localeNs = NS
  let disposeLocale: (() => void) | undefined
  try {
    disposeLocale = ctx.locale.register(localeNs, DICT)
  } catch (error) {
    // A namespace left behind by an earlier hot-reloaded build must not make
    // this activation show stale copy: register the same dictionaries under a
    // private namespace for the lifetime of this fiber.
    const fallbackNs = `${NS}.${Date.now().toString(36)}.${Math.random().toString(36).slice(2, 6)}`
    try {
      disposeLocale = ctx.locale.register(fallbackNs, DICT)
      localeNs = fallbackNs
    } catch (fallbackError) {
      console.warn('[session-later] locale namespace unavailable; using bundled dictionaries:', fallbackError)
    }
  }
  if (typeof disposeLocale === 'function') {
    ctx.effect(() => disposeLocale as () => void)
  }
  const bound = ctx.locale.bind(localeNs)
  // When the locale service cannot provide our dictionary (stale namespace on
  // hot reload, or a registration failure), fall back to the Host's active
  // language instead of always showing Chinese to English users.
  const fallbackLang = (): Lang => {
    try {
      const snapshot = ctx.locale.getLocale?.() ?? ctx.locale.getSnapshot?.()
      const active = typeof snapshot?.active === 'string' ? snapshot.active.toLowerCase() : ''
      return active.startsWith('zh') ? 'zh' : 'en'
    } catch {
      return 'en'
    }
  }
  const tr: Translate = (key) => {
    const value = bound(key)
    if (typeof value === 'string' && value.length > 0 && value !== key) return value
    const lang = fallbackLang()
    return DICT[lang][key] ?? DICT.en[key] ?? DICT.zh[key]
  }

  const disposers: Array<() => void> = []
  const addSlot = (slot: string, options: Record<string, unknown>, render: (owner: any) => React.ReactNode): void => {
    try {
      disposers.push(ctx.slots.inject(slot, () => ctx.slots.register({
        name: slot, locale: NS, ...options,
      }, render)))
    } catch (error) {
      // One missing or renamed slot must not take down the panel, menu and
      // Remote wiring; the remaining surfaces keep working and this logs.
      console.warn(`[session-later] slot unavailable: ${slot}`, error)
    }
  }

  addSlot('sidebar.workspaces.session.row.action',
    { id: 'session-later', order: 150, label: () => tr('markLater') },
    (owner) => h(LaterRowAction, { ...owner, store, tr, notify }))

  addSlot('sidebar.session.row.trailing',
    { id: 'session-later-marker', order: 35, label: () => tr('laterBadge') },
    (owner) => h(LaterTrailing, { ...owner, store, tr }))

  addSlot('sidebar.panellist',
    { id: PANEL_ID, order: 5, label: () => tr('navTitle') },
    (owner) => h(LaterPanelIcon, owner))

  addSlot('sidebar.panellist.trailing',
    { id: PANEL_ID, order: 0 },
    (owner) => h(LaterPanelTrailing, { ...owner, store, tr }))

  addSlot('main',
    { key: PANEL_ID },
    (owner) => h(LaterPanel, {
      ...owner,
      store,
      tr,
      notify,
      openSession: (sessionId: string) => ctx.uiWorkspace.openSession(sessionId),
    }))

  try {
    addSlot('contextMenu.icon', { key: BOOKMARK_MENU_ICON_KEY }, () => h(BookmarkMenuIcon))
  } catch (error) {
    console.warn('[session-later] context menu icon unavailable:', error)
  }

  try {
    disposers.push(ctx.contextMenus.register({
      id: 'session-later.toggle',
      target: 'session',
      order: 170,
      async resolve({ sessionId }: { sessionId?: string }, signal?: AbortSignal) {
        if (typeof sessionId !== 'string' || sessionId.length === 0) return []
        const snapshot = store.getSnapshot()
        if (snapshot.phase === 'loading') await store.refresh()
        if (signal?.aborted) return []
        // A missing Remote API stays `loading` forever (inject never satisfied)
        // or becomes `error`; neither allows the menu action to run.
        if (store.getSnapshot().phase !== 'ready') {
          return [{
            id: 'unavailable', label: tr('unavailable') || '', disabled: true,
            icon: { key: BOOKMARK_MENU_ICON_KEY },
          }]
        }
        const marked = store.isMarked(sessionId)
        return [{
          id: 'toggle',
          label: tr(marked ? 'unmarkLater' : 'markLater') || '',
          failureLabel: tr('operationFailed') || '',
          icon: { key: BOOKMARK_MENU_ICON_KEY },
          run: async () => {
            if (store.getSnapshot().pending.has(sessionId)) {
              notify(tr('saving') || '', false)
              return
            }
            const ok = await store.setLater(sessionId, !marked)
            if (ok) notify(tr(marked ? 'unmarkedToast' : 'markedToast') || '', true)
            // A failed write already reports itself through the store notifier;
            // returning keeps the menu framework from showing a second toast.
          },
        }]
      },
    }))
  } catch (error) {
    console.warn('[session-later] session context menu unavailable:', error)
  }

  // Pinning itself stays native. Shadow ONLY the shipped row-action `pin` cell
  // so sidebar rows keep one fewer icon; the session menu's pin item remains
  // available and works normally (no unpin calls, no pin state changes).
  addSlot('sidebar.workspaces.session.row.action',
    { id: 'pin', order: 200, priority: -1 },
    () => null)

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(`dsh-session-later:${REMOTE_NAMESPACE}`)
      channel.onmessage = () => { if (!disposed) void store.refresh() }
    } catch (error) {
      console.warn('[session-later] BroadcastChannel unavailable:', error)
    }
  }
  if (typeof window !== 'undefined') {
    const onFocus = (): void => { if (!disposed) void store.refresh() }
    window.addEventListener('focus', onFocus)
    removeListeners.push(() => window.removeEventListener('focus', onFocus))
  }

  ctx.effect(() => async () => {
    disposed = true
    for (const remove of removeListeners.splice(0).reverse()) { try { remove() } catch { /* ignore */ } }
    for (const dispose of disposers.splice(0).reverse()) { try { dispose() } catch { /* ignore */ } }
    try { channel?.close() } catch { /* ignore */ }
    channel = undefined
    const fiber = namespaceFiber
    namespaceFiber = undefined
    if (fiber !== undefined) { try { await fiber.dispose() } catch { /* ignore */ } }
    const unmount = remoteDisposer
    remoteDisposer = undefined
    if (unmount !== undefined) { try { await unmount() } catch { /* ignore */ } }
  }, 'session-later.presentation')

  try {
    const unmount = await ctx.remote.$mount(contribution)
    if (disposed) {
      await unmount()
      return
    }
    remoteDisposer = unmount
    namespaceFiber = ctx.plugin({
      name: 'session-later:remote',
      inject: [`remote.${REMOTE_NAMESPACE}`],
      apply(remoteCtx: any) {
        const host = remoteCtx.get(`remote.${REMOTE_NAMESPACE}`)
        remoteAttached = true
        // The Client bundle can hot-reload ahead of the Host. A getState result
        // without a sufficient `api` marker fails refresh with hostOutdated;
        // once the Host is reloaded, any later refresh (retry/focus) recovers.
        store.attach(remoteApi(host, tr('hostOutdated') || 'The Host service is outdated'))
        return store.refresh()
      },
    })
    await namespaceFiber.await()
    if (!disposed && !remoteAttached) {
      // Cordis settles fiber.await() even when an inject never becomes
      // available; surface that as an explicit error instead of an endless
      // loading state. If the service appears later, apply() still runs and
      // the successful refresh clears this error.
      store.fail(new Error(tr('unavailable') || 'Later marks are temporarily unavailable'))
    }
  } catch (error) {
    if (!disposed) {
      console.warn('[session-later] host Remote unavailable:', error)
      store.fail(error)
    }
  }
}
