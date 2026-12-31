import { z } from 'zod'
import { createTypertRemoteInfo } from '@deepseek-ai/dsh-typert-protocol/remote-info'
import { PACKAGE_NAME, REMOTE_NAMESPACE } from './shared.js'

/**
 * Host-side Remote definitions for `ctx.remote.sessionLater`.
 *
 * The shapes mirror the artifacts the Typert generator emits for DSH's own
 * services; the Client mounts the matching descriptors from its own bundle.
 */
const itemSchema = () => z.object({
  sessionId: z.string().min(1),
  markedAt: z.number().int().nonnegative(),
}).strict()

const stateSchema = () => z.object({
  version: z.literal(1),
  items: z.array(itemSchema()),
  pinDisabled: z.boolean().optional(),
}).strict()

const stringSchema = () => z.string().min(1)
const booleanSchema = () => z.boolean()

const codec = (typeSymbol: string, create: () => unknown) => ({ mode: 'strict' as const, typeSymbol, create })

const parameter = (name: string, typeSymbol: string, create: () => unknown) => ({
  name,
  wire: name,
  source: 'json',
  codec: codec(typeSymbol, create),
  strictCodec: codec(typeSymbol, create),
})

const remote = createTypertRemoteInfo({
  package: PACKAGE_NAME,
  methods: {
    [`${REMOTE_NAMESPACE}/getState`]: {
      service: REMOTE_NAMESPACE,
      method: 'getState',
      invocation: { kind: 'direct' },
      parameters: [],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/setLater`]: {
      service: REMOTE_NAMESPACE,
      method: 'setLater',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('sessionId', `${PACKAGE_NAME}#SessionId`, stringSchema),
        parameter('later', `${PACKAGE_NAME}#Later`, booleanSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/setPinDisabled`]: {
      service: REMOTE_NAMESPACE,
      method: 'setPinDisabled',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('disabled', `${PACKAGE_NAME}#PinDisabled`, booleanSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
  },
} as any, z)

export const TYPERT = {
  package: PACKAGE_NAME,
  face: 'host',
  schemas: [],
  get invocations() { return remote.descriptors },
  model: {
    services: [{
      description: 'Persists manual Later marks for Sessions in DeepSeek Harness.',
      summary: 'Session Later marks',
      tags: [],
      key: REMOTE_NAMESPACE,
      exportName: 'SessionLaterService',
      members: [
        { kind: 'method', name: 'getState', signature: "@Remote('getState') getState(): LaterState" },
        { kind: 'method', name: 'setLater', signature: "@Remote('setLater') setLater(sessionId: string, later: boolean): Promise<LaterState>" },
        { kind: 'method', name: 'setPinDisabled', signature: "@Remote('setPinDisabled') setPinDisabled(disabled: boolean): Promise<LaterState>" },
      ],
      types: [
        {
          name: 'LaterState',
          declaration: 'export interface LaterState { version: 1; items: LaterItem[]; pinDisabled?: boolean }',
        },
        {
          name: 'LaterItem',
          declaration: 'export interface LaterItem { sessionId: string; markedAt: number }',
        },
      ],
    }],
    events: [],
    objects: [],
  },
}
