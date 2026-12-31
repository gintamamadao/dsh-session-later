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
  return {
    getState: async () => {
      const value = await call('getState')
      // The Client installs namespace methods from its own descriptors, so an
      // old Host still looks callable. Its getState response lacks the runtime
      // `api` marker that tells us the newer Remote methods are really served.
      const api = value !== null && typeof value === 'object' ? (value as { api?: unknown }).api : undefined
      if (typeof api !== 'number' || api < HOST_API_VERSION) throw new Error(outdatedMessage)
      return value
    },
    setLater: (sessionId: string, later: boolean) => call('setLater', sessionId, later, HOST_API_VERSION),
    setPinDisabled: (disabled: boolean) => call('setPinDisabled', disabled, HOST_API_VERSION),
    setTags: (sessionId: string, tags: readonly string[]) => call('setTags', sessionId, tags, HOST_API_VERSION),
    renameTag: (from: string, to: string) => call('renameTag', from, to, HOST_API_VERSION),
    deleteTag: (tag: string) => call('deleteTag', tag, HOST_API_VERSION),
    setSummary: (sessionId: string, summary: string) => call('setSummary', sessionId, summary, HOST_API_VERSION),
    summarize: (sessionId: string) => call('summarize', sessionId, HOST_API_VERSION),
    importState: (state: unknown, mode: 'merge' | 'replace' = 'merge') => call('importState', state, mode, HOST_API_VERSION),
    deleteRemoved: (sessionId: string) => call('deleteRemoved', sessionId, HOST_API_VERSION),
    clearRemoved: () => call('clearRemoved', HOST_API_VERSION),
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
      id: `${REMOTE_NAMESPACE}/setPinDisabled`,
      namespace: REMOTE_NAMESPACE,
      service: REMOTE_NAMESPACE,
      method: 'setPinDisabled',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('setPinDisabled', 'disabled', booleanSchema),
        parameter('setPinDisabled', 'version', numberSchema),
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

export const inject = ['slots', 'remote', 'locale', 'contextMenus', 'uiWorkspace', 'workspaces']

export async function apply(ctx: any): Promise<void> {
  let disposed = false
  let remoteAttached = false
  const pinRetryRef: { current: (() => void) | null } = { current: null }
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
      retryPins: () => { pinRetryRef.current?.() },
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

  /* ------------------------------------------------------------------ */
  /* Optional "turn off pinning" policy                                  */
  /* ------------------------------------------------------------------ */

  const getWorkspaceRemote = (): any => {
    try {
      const fromGet = typeof ctx.get === 'function' ? ctx.get('remote.workspace') : undefined
      return fromGet ?? ctx.remote?.workspace
    } catch {
      return ctx.remote?.workspace
    }
  }
  /** null means the pinned list could not be read (unknown), never "empty". */
  const readPinnedSessionIds = (): string[] | null => {
    try {
      const snapshot = ctx.workspaces?.list?.getSnapshot?.()
      if (snapshot === undefined || snapshot === null || !Array.isArray(snapshot.pinnedSessionIds)) return null
      return snapshot.pinnedSessionIds.filter((id: unknown): id is string => typeof id === 'string')
    } catch {
      return null
    }
  }

  let pinBlockerDisposer: (() => void) | undefined
  let stopPinWatch: (() => void) | undefined
  let pinWasDisabled = false
  let unpinRunning = false
  let unpinAgain = false
  let pendingBlockedAnnounce = false
  // Ids the current pass is already handling; workspace events caused by our
  // own successful unpins are subsets of this and must not schedule a rerun.
  let activePinned = new Set<string>()
  let pinGeneration = 0
  let pinPolicyAlive = true
  let pinPolicyWarned = false

  const warnPinPolicy = (): void => {
    if (pinPolicyWarned) return
    pinPolicyWarned = true
    notify(tr('pinPolicyUnavailable') || '', false)
  }
  const pinIsActive = (generation: number): boolean =>
    pinPolicyAlive && !disposed && generation === pinGeneration && store.getSnapshot().pinDisabled === true

  // DSH ships the native pin action in the `pin` cell of the row-action list.
  // Reusing that shipped id while the switch is on shadows the native button
  // with an empty cell; disposing the registration restores the native entry.
  const installPinBlocker = (): void => {
    if (pinBlockerDisposer !== undefined) return
    try {
      pinBlockerDisposer = ctx.slots.inject('sidebar.workspaces.session.row.action', () =>
        ctx.slots.register({
          name: 'sidebar.workspaces.session.row.action',
          id: 'pin',
          order: 200,
          // DSH renders the lowest priority for a list cell and rejects a
          // same-priority duplicate: -1 shadows the shipped pin (priority 0).
          priority: -1,
          locale: NS,
        }, () => null))
    } catch (error) {
      console.warn('[session-later] native pin action could not be hidden:', error)
      pinBlockerDisposer = undefined
      warnPinPolicy()
    }
  }
  const removePinBlocker = (): void => {
    const dispose = pinBlockerDisposer
    pinBlockerDisposer = undefined
    if (dispose !== undefined) {
      try { dispose() } catch (error) { console.warn('[session-later] native pin action could not be restored:', error) }
    }
  }

  // DSH has no public API to unregister another plugin's menu contribution, so
  // the native "Pin session" menu row stays visible. Calling it still works
  // for a moment; this reconciler immediately undoes it while pinning is off.
  //
  // Robustness rules:
  //  - every await is followed by a generation/disabled check, so turning the
  //    switch off (or disposing the plugin) stops all *subsequent* Remote calls;
  //  - events that arrive while a pass is running set a dirty flag and are
  //    reconciled in another bounded pass instead of being dropped;
  //  - a pass that makes no state progress (same pinned ids remain: failure or
  //    a lagging snapshot) stops instead of hot-looping.
  const reconcilePins = async (announceBlocked: boolean): Promise<void> => {
    if (!pinPolicyAlive || disposed || store.getSnapshot().pinDisabled !== true) return
    if (unpinRunning) {
      unpinAgain = true
      if (announceBlocked) pendingBlockedAnnounce = true
      return
    }
    unpinRunning = true
    let announce = announceBlocked
    try {
      let attempts = 0
      let lastKey = ''
      const failedInPass = new Set<string>()
      while (attempts < 5) {
        if (!pinPolicyAlive || disposed || store.getSnapshot().pinDisabled !== true) break
        const generation = pinGeneration
        const pinned = readPinnedSessionIds()
        if (pinned === null) { notify(tr('pinUnavailable') || '', false); break }
        if (pinned.length === 0) break
        activePinned = new Set(pinned)
        const key = [...pinned].sort().join('\n')
        if (key === lastKey) break
        lastKey = key
        attempts += 1
        if (pendingBlockedAnnounce) { announce = true; pendingBlockedAnnounce = false }
        const remote = getWorkspaceRemote()
        if (remote === null || remote === undefined || typeof remote.unpinSession !== 'function') {
          notify(tr('pinUnavailable') || '', false)
          break
        }
        let removed = 0
        let lastError: unknown
        for (const sessionId of pinned) {
          if (!pinIsActive(generation)) break
          if (failedInPass.has(sessionId)) continue
          try {
            const result = await remote.unpinSession({ sessionId })
            if (result !== null && typeof result === 'object' && (result as any).ok === true) removed += 1
            else {
              lastError = (result as any)?.error ?? new Error(tr('pinUnpinFailed') || '')
              failedInPass.add(sessionId)
            }
          } catch (error) {
            lastError = error
            failedInPass.add(sessionId)
          }
          if (!pinIsActive(generation)) break
        }
        if (removed > 0 && announce) {
          notify(tr('pinBlockedToast') || '', true)
          announce = false
        }
        if (lastError !== undefined) notify(`${tr('pinUnpinFailed') || ''}: ${errorMessage(lastError)}`, false)
        if (!pinIsActive(generation)) break
        const remaining = readPinnedSessionIds()
        if (remaining === null) { notify(tr('pinUnavailable') || '', false); break }
        if (remaining.length === 0) break
        // everything still pinned already failed in this pass: stop and wait
        // for an explicit retry or a new pin instead of retrying immediately.
        if (remaining.every((sessionId) => failedInPass.has(sessionId))) break
        if (unpinAgain) continue
        const remainingKey = [...remaining].sort().join('\n')
        if (remainingKey === key) break
      }
    } finally {
      unpinRunning = false
      activePinned = new Set<string>()
      const rerun = unpinAgain
      const rerunBlocked = pendingBlockedAnnounce
      unpinAgain = false
      pendingBlockedAnnounce = false
      if (rerun && pinPolicyAlive && !disposed && store.getSnapshot().pinDisabled === true) {
        setTimeout(() => {
          if (pinPolicyAlive && !disposed && store.getSnapshot().pinDisabled === true) void reconcilePins(rerunBlocked)
        }, 0)
      }
    }
  }

  const syncPinPolicy = (): void => {
    if (disposed) return
    const disabled = store.getSnapshot().pinDisabled === true
    if (!disabled) {
      // Invalidate any in-flight unpin pass before restoring the native UI.
      pinGeneration += 1
      removePinBlocker()
      const stop = stopPinWatch
      stopPinWatch = undefined
      if (stop !== undefined) { try { stop() } catch { /* ignore */ } }
      pinWasDisabled = false
      return
    }
    installPinBlocker()
    if (stopPinWatch === undefined) {
      try {
        const source = ctx.workspaces?.list
        if (source !== undefined && typeof source.subscribe === 'function') {
          stopPinWatch = source.subscribe(() => {
            if (!pinPolicyAlive || disposed || store.getSnapshot().pinDisabled !== true) return
            const pinned = readPinnedSessionIds()
            if (pinned === null) { warnPinPolicy(); return }
            if (pinned.length === 0) return
            if (unpinRunning) {
              // Only a pin id outside the current pass is a new user action;
              // snapshot updates from our own unpins are already being handled.
              if (pinned.some((id) => !activePinned.has(id))) {
                unpinAgain = true
                pendingBlockedAnnounce = true
              }
              return
            }
            void reconcilePins(true)
          })
        } else {
          warnPinPolicy()
        }
      } catch (error) {
        console.warn('[session-later] pin watcher unavailable:', error)
        warnPinPolicy()
      }
    }
    if (!pinWasDisabled) {
      pinWasDisabled = true
      pinGeneration += 1
      void reconcilePins(false)
    }
  }

  // The store is the single trigger: a toggle submitted here or synced from
  // another window both converge through the authoritative Host state.
  removeListeners.push(store.subscribe(syncPinPolicy))
  syncPinPolicy()
  pinRetryRef.current = () => {
    if (pinPolicyAlive && !disposed && store.getSnapshot().pinDisabled === true) {
      pendingBlockedAnnounce = false
      void reconcilePins(false)
    }
  }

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
    pinRetryRef.current = null
    pinGeneration += 1
    pinPolicyAlive = false
    removePinBlocker()
    const stopPin = stopPinWatch
    stopPinWatch = undefined
    if (stopPin !== undefined) { try { stopPin() } catch { /* ignore */ } }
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
