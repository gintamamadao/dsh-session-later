import { Service } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { SessionLaterStore } from './store.js'
import { HOST_API_VERSION, REMOTE_NAMESPACE, type LaterState } from './shared.js'

/**
 * Host half of the Later plugin.
 *
 * `ctx.storage.backend.get('json')` is the JSON backend mounted by DSH's
 * `storage-json` row; the unit is private to this plugin (see store.ts).
 */
export class SessionLaterService extends TypertRemoteService {
  static inject = ['storage', 'storage.backend.json', 'typert']

  private readonly store: SessionLaterStore

  constructor(ctx: any) {
    super(ctx, REMOTE_NAMESPACE)
    this.store = new SessionLaterStore(ctx.storage.backend.get('json'))
    ctx.effect(() => () => this.store.close(), 'session-later.store.close')
  }

  async [Service.init](): Promise<void> {
    await this.store.open()
  }

  getState(): LaterState & { api: number } {
    // `api` is a runtime capability marker for the Client's version handshake;
    // it is never persisted (the store only writes LaterState).
    return { ...this.store.snapshot(), api: HOST_API_VERSION }
  }

  setLater(sessionId: string, later: boolean): Promise<LaterState> {
    return this.store.setLater(sessionId, later)
  }

  setPinDisabled(disabled: boolean): Promise<LaterState> {
    return this.store.setPinDisabled(disabled)
  }

  setTags(sessionId: string, tags: string[]): Promise<LaterState> {
    return this.store.setTags(sessionId, tags)
  }

  renameTag(from: string, to: string): Promise<LaterState> {
    return this.store.renameTag(from, to)
  }

  deleteTag(tag: string): Promise<LaterState> {
    return this.store.deleteTag(tag)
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
