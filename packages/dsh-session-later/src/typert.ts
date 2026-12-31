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
  tags: z.array(z.string().min(1).refine((value) => Array.from(value).length <= 24)).max(5).optional(),
  summary: z.string().min(1).refine((value) => Array.from(value).length <= 300).optional(),
}).strict()

const removedItemSchema = () => itemSchema().extend({
  removedAt: z.number().int().nonnegative(),
})

const stateSchema = () => z.object({
  version: z.literal(1),
  items: z.array(itemSchema()),
  removed: z.array(removedItemSchema()).optional(),
  pinDisabled: z.boolean().optional(),
  recovery: z.object({
    skipped: z.number().int().nonnegative(),
    backup: z.string().min(1).optional(),
  }).optional(),
  // Runtime-only capability marker attached by SessionLaterService.getState.
  api: z.number().int().positive().optional(),
}).strict()

const stringSchema = () => z.string().min(1)
const booleanSchema = () => z.boolean()
const numberSchema = () => z.number().int().positive()
const importModeSchema = () => z.enum(['merge', 'replace'])
const tagsSchema = () => z.array(
  z.string().min(1).refine((value) => Array.from(value).length <= 24),
).max(100)
const summaryTextSchema = () => z.string().refine(
  (value) => value.length === 0 || Array.from(value).length <= 300,
)
const summaryResultSchema = () => z.object({ summary: z.string().min(1) })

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
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/setPinDisabled`]: {
      service: REMOTE_NAMESPACE,
      method: 'setPinDisabled',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('disabled', `${PACKAGE_NAME}#PinDisabled`, booleanSchema),
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/setTags`]: {
      service: REMOTE_NAMESPACE,
      method: 'setTags',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('sessionId', `${PACKAGE_NAME}#SessionId`, stringSchema),
        parameter('tags', `${PACKAGE_NAME}#Tags`, tagsSchema),
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/renameTag`]: {
      service: REMOTE_NAMESPACE,
      method: 'renameTag',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('from', `${PACKAGE_NAME}#Tag`, stringSchema),
        parameter('to', `${PACKAGE_NAME}#Tag`, stringSchema),
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/deleteTag`]: {
      service: REMOTE_NAMESPACE,
      method: 'deleteTag',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('tag', `${PACKAGE_NAME}#Tag`, stringSchema),
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/setSummary`]: {
      service: REMOTE_NAMESPACE,
      method: 'setSummary',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('sessionId', `${PACKAGE_NAME}#SessionId`, stringSchema),
        parameter('summary', `${PACKAGE_NAME}#Summary`, summaryTextSchema),
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/summarize`]: {
      service: REMOTE_NAMESPACE,
      method: 'summarize',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('sessionId', `${PACKAGE_NAME}#SessionId`, stringSchema),
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
      ],
      result: codec(`${PACKAGE_NAME}#Summary`, summaryResultSchema),
    },
    [`${REMOTE_NAMESPACE}/importState`]: {
      service: REMOTE_NAMESPACE,
      method: 'importState',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('state', `${PACKAGE_NAME}#LaterState`, stateSchema),
        parameter('mode', `${PACKAGE_NAME}#ImportMode`, importModeSchema),
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/deleteRemoved`]: {
      service: REMOTE_NAMESPACE,
      method: 'deleteRemoved',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('sessionId', `${PACKAGE_NAME}#SessionId`, stringSchema),
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
      ],
      result: codec(`${PACKAGE_NAME}#LaterState`, stateSchema),
    },
    [`${REMOTE_NAMESPACE}/clearRemoved`]: {
      service: REMOTE_NAMESPACE,
      method: 'clearRemoved',
      invocation: { kind: 'direct' },
      parameters: [
        parameter('version', `${PACKAGE_NAME}#ClientVersion`, numberSchema),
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
        { kind: 'method', name: 'getState', signature: "@Remote('getState') getState(): LaterState & { api: number; recovery?: LaterRecovery }" },
        { kind: 'method', name: 'setLater', signature: "@Remote('setLater') setLater(sessionId: string, later: boolean, clientVersion: number): Promise<LaterState>" },
        { kind: 'method', name: 'setPinDisabled', signature: "@Remote('setPinDisabled') setPinDisabled(disabled: boolean, clientVersion: number): Promise<LaterState>" },
        { kind: 'method', name: 'setTags', signature: "@Remote('setTags') setTags(sessionId: string, tags: string[], clientVersion: number): Promise<LaterState>" },
        { kind: 'method', name: 'renameTag', signature: "@Remote('renameTag') renameTag(from: string, to: string, clientVersion: number): Promise<LaterState>" },
        { kind: 'method', name: 'deleteTag', signature: "@Remote('deleteTag') deleteTag(tag: string, clientVersion: number): Promise<LaterState>" },
        { kind: 'method', name: 'setSummary', signature: "@Remote('setSummary') setSummary(sessionId: string, summary: string, clientVersion: number): Promise<LaterState>" },
        { kind: 'method', name: 'summarize', signature: "@Remote('summarize') summarize(sessionId: string, clientVersion: number): Promise<{ summary: string }>" },
        { kind: 'method', name: 'importState', signature: "@Remote('importState') importState(state: LaterState, mode: 'merge' | 'replace', clientVersion: number): Promise<LaterState>" },
        { kind: 'method', name: 'deleteRemoved', signature: "@Remote('deleteRemoved') deleteRemoved(sessionId: string, clientVersion: number): Promise<LaterState>" },
        { kind: 'method', name: 'clearRemoved', signature: "@Remote('clearRemoved') clearRemoved(clientVersion: number): Promise<LaterState>" },
      ],
      types: [
        {
          name: 'LaterState',
          declaration: 'export interface LaterState { version: 1; items: LaterItem[]; removed?: RemovedLaterItem[]; pinDisabled?: boolean }',
        },
        {
          name: 'LaterItem',
          declaration: 'export interface LaterItem { sessionId: string; markedAt: number; tags?: string[]; summary?: string }',
        },
        {
          name: 'RemovedLaterItem',
          declaration: 'export interface RemovedLaterItem extends LaterItem { removedAt: number }',
        },
        {
          name: 'LaterRecovery',
          declaration: 'export interface LaterRecovery { skipped: number; backup?: string }',
        },
        {
          name: 'ImportMode',
          declaration: "export type ImportMode = 'merge' | 'replace'",
        },
        {
          name: 'Tags',
          declaration: 'export type Tags = string[]',
        },
        {
          name: 'Tag',
          declaration: 'export type Tag = string',
        },
      ],
    }],
    events: [],
    objects: [],
  },
}
