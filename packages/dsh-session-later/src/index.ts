import { Service } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { SessionLaterStore } from './store.js'
import { generateSummary } from './summarize.js'
import {
  HOST_API_VERSION,
  REMOTE_NAMESPACE,
  STALE_CLIENT_MESSAGE,
  type LaterRecovery,
  type LaterState,
} from './shared.js'

/**
 * Host half of the Later plugin.
 *
 * `ctx.storage.backend.get('json')` is the JSON backend mounted by DSH's
 * `storage-json` row; the unit is private to this plugin (see store.ts).
 */
export class SessionLaterService extends TypertRemoteService {
  static inject = ['storage', 'storage.backend.json', 'typert']

  private readonly store: SessionLaterStore
  private readonly hostCtx: any

  constructor(ctx: any) {
    super(ctx, REMOTE_NAMESPACE)
    this.hostCtx = ctx
    this.store = new SessionLaterStore(ctx.storage.backend.get('json'))
    // Expired soft-deleted entries are also purged hourly so a long-running
    // Host enforces the retention window without waiting for the next write.
    const pruneTimer = setInterval(() => {
      void this.store.pruneExpired().catch((error) => {
        console.warn('[session-later] expired recycle-bin cleanup failed:', error)
      })
    }, 60 * 60 * 1000)
    pruneTimer.unref?.()
    ctx.effect(() => async () => {
      clearInterval(pruneTimer)
      await this.store.close()
    }, 'session-later.store.close')
  }

  async [Service.init](): Promise<void> {
    await this.store.open()
  }

  getState(): LaterState & { api: number; recovery?: LaterRecovery } {
    // `api` is a runtime capability marker for the Client's version handshake;
    // it is never persisted (the store only writes LaterState).
    const recovery = this.store.getRecovery()
    return {
      ...this.store.snapshot(),
      api: HOST_API_VERSION,
      ...(recovery !== null ? { recovery } : {}),
    }
  }

  private assertClientVersion(clientVersion: unknown): void {
    if (clientVersion !== HOST_API_VERSION) throw new Error(STALE_CLIENT_MESSAGE)
  }

  async setLater(sessionId: string, later: boolean, clientVersion: number): Promise<LaterState> {
    this.assertClientVersion(clientVersion)
    return this.store.setLater(sessionId, later)
  }

  async setPinDisabled(disabled: boolean, clientVersion: number): Promise<LaterState> {
    this.assertClientVersion(clientVersion)
    return this.store.setPinDisabled(disabled)
  }

  async setTags(sessionId: string, tags: string[], clientVersion: number): Promise<LaterState> {
    this.assertClientVersion(clientVersion)
    return this.store.setTags(sessionId, tags)
  }

  async renameTag(from: string, to: string, clientVersion: number): Promise<LaterState> {
    this.assertClientVersion(clientVersion)
    return this.store.renameTag(from, to)
  }

  async deleteTag(tag: string, clientVersion: number): Promise<LaterState> {
    this.assertClientVersion(clientVersion)
    return this.store.deleteTag(tag)
  }

  async setSummary(sessionId: string, summary: string, clientVersion: number): Promise<LaterState> {
    this.assertClientVersion(clientVersion)
    return this.store.setSummary(sessionId, summary)
  }

  /** Generate a short summary from the first six owner/assistant messages. */
  async summarize(sessionId: string, clientVersion: number): Promise<{ summary: string }> {
    this.assertClientVersion(clientVersion)
    if (typeof sessionId !== 'string' || sessionId.trim().length === 0) throw new Error('会话 ID 无效')
    if (!this.store.snapshot().items.some((item) => item.sessionId === sessionId)) {
      throw new Error('该会话未标记为稍后，无法生成简介')
    }
    const summary = await generateSummary(this.hostCtx, sessionId)
    return { summary }
  }

  /** Merge or replace this Host's state with an exported state. */
  async importState(state: unknown, mode: 'merge' | 'replace', clientVersion: number): Promise<LaterState> {
    this.assertClientVersion(clientVersion)
    if (mode !== 'merge' && mode !== 'replace') throw new Error('导入模式无效')
    return this.store.importState(state, mode)
  }

  /** Permanently delete one soft-deleted entry. */
  async deleteRemoved(sessionId: string, clientVersion: number): Promise<LaterState> {
    this.assertClientVersion(clientVersion)
    return this.store.deleteRemoved(sessionId)
  }

  /** Permanently delete every soft-deleted entry. */
  async clearRemoved(clientVersion: number): Promise<LaterState> {
    this.assertClientVersion(clientVersion)
    return this.store.clearRemoved()
  }
}

// Stage-3 decorators register instance initializers. Apply them to a lightweight
// object with the Service prototype so the prototype carries the same markers as
// a decorated class, without constructing a second Service or replacing its constructor.
const remoteInitializers: Array<(this: unknown) => void> = []
for (const [name, method] of [
  ['getState', SessionLaterService.prototype.getState],
  ['setLater', SessionLaterService.prototype.setLater],
  ['setPinDisabled', SessionLaterService.prototype.setPinDisabled],
  ['setTags', SessionLaterService.prototype.setTags],
  ['renameTag', SessionLaterService.prototype.renameTag],
  ['deleteTag', SessionLaterService.prototype.deleteTag],
  ['setSummary', SessionLaterService.prototype.setSummary],
  ['summarize', SessionLaterService.prototype.summarize],
  ['importState', SessionLaterService.prototype.importState],
  ['deleteRemoved', SessionLaterService.prototype.deleteRemoved],
  ['clearRemoved', SessionLaterService.prototype.clearRemoved],
] as const) {
  ;(Remote as any)(name)(method, {
    kind: 'method',
    name,
    static: false,
    private: false,
    addInitializer(initializer: (this: unknown) => void) { remoteInitializers.push(initializer) },
  })
}
const remoteMarkerTarget = Object.create(SessionLaterService.prototype)
for (const initializer of remoteInitializers) initializer.call(remoteMarkerTarget)

export function apply(ctx: any): void {
  ctx.plugin(SessionLaterService)
}
