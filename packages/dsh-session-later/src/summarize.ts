import {
  SUMMARY_MESSAGE_CHARS,
  SUMMARY_OUTPUT_MAX_TOKENS,
  SUMMARY_RECENT_TURNS,
  sanitizeSummaryDraft,
} from './shared.js'

/**
 * Host-side helper that turns representative real dialogue into a concise
 * summary through DSH's configured default model.
 *
 * Only `user/message` (source kind user / im) and `assistant/message`
 * (source kind model) text blocks are read. System-injected user messages such
 * as compaction checkpoints, runtime context, skill catalogs, time context and
 * agent instructions are ignored. Selection keeps the first user turn and the
 * last few user turns with each turn's last assistant reply, so the summary
 * reflects the current state instead of an early slice of a long session.
 */

export const SUMMARY_PROMPT_SYSTEM = [
  '你是会话摘要助手。根据给出的真实用户与助手对话，写一条帮助用户快速回忆当前任务的简介。',
  '',
  '严格要求：',
  '1. 只输出一段纯文本，2–3 句话，正文控制在 150–200 个汉字左右。',
  '2. 说明用户的目标或需求、已经完成或确认的结果，以及当前进展或下一步。',
  '3. 禁止 Markdown 标题、列表、编号、加粗、代码块、表格或链接；不要以“摘要：”开头，不要分段。',
  '4. 以给出对话的最新状态为准，不要写成阶段报告，不要编造没有出现的内容。',
  '示例：用户希望……；目前已经完成……，正在……，下一步……。',
].join('\n')

export interface SummaryMessage {
  readonly role: 'user' | 'assistant'
  readonly text: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function contentText(content: unknown): string {
  if (!Array.isArray(content)) return ''
  const parts: string[] = []
  for (const block of content) {
    if (!isRecord(block) || block.type !== 'text' || typeof block.text !== 'string') continue
    const text = block.text.trim()
    if (text.length > 0) parts.push(text)
  }
  return parts.join('\n').trim()
}

function truncate(text: string, maxChars: number): string {
  const chars = Array.from(text)
  return chars.length > maxChars ? `${chars.slice(0, maxChars).join('')}…` : text
}

/** Feed mostly plain prose to the model so it is less likely to mirror chat Markdown. */
function plainExcerpt(text: string): string {
  return text
    .replace(/```[^\n]*\n?/g, ' ')
    .replace(/^\s*#{1,6}\s*/gm, '')
    .replace(/^\s*(?:[-*+]|\d+[.)、])\s+/gm, '')
    .replace(/\*\*|__/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/<im-chat[^>]*\/>/g, ' ')
    .replace(/<\/?im-message[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function sourceKind(value: unknown): string | undefined {
  if (!isRecord(value) || !isRecord(value.source)) return undefined
  return typeof value.source.kind === 'string' ? value.source.kind : undefined
}

function messageFromSurfaceEvent(event: unknown): SummaryMessage | null {
  if (!isRecord(event) || !isRecord(event.data)) return null
  if (event.type === 'user/message') {
    const data = event.data
    if (data.role !== undefined && data.role !== 'user') return null
    // Real user input is source.kind "user"; IM input is "im". Everything else
    // on the user role (compaction checkpoints, runtime context, skill
    // catalogs, time reminders, instructions...) is system-injected context.
    const kind = sourceKind(data)
    if (kind !== undefined && kind !== 'user' && kind !== 'im') return null
    const text = contentText(data.content)
    return text.length > 0 ? { role: 'user', text } : null
  }
  if (event.type === 'assistant/message') {
    const data = event.data
    const message = isRecord(data.message) ? data.message : data
    if (message.role !== undefined && message.role !== 'assistant') return null
    const kind = sourceKind(message) ?? sourceKind(data)
    if (kind !== undefined && kind !== 'model') return null
    const text = contentText(message.content)
    return text.length > 0 ? { role: 'assistant', text } : null
  }
  return null
}

/** Collect real dialogue in chronological order, without system-injected user messages. */
function collectDialogue(events: readonly unknown[], derived: boolean): SummaryMessage[] {
  const messages: SummaryMessage[] = []
  for (const event of events) {
    let message: SummaryMessage | null
    if (derived) {
      if (!isRecord(event)) continue
      const role = event.role
      if (role !== 'user' && role !== 'assistant') continue
      const kind = sourceKind(event)
      if (role === 'user' && kind !== undefined && kind !== 'user' && kind !== 'im') continue
      if (role === 'assistant' && kind !== undefined && kind !== 'model') continue
      const text = contentText(event.content)
      message = text.length > 0 ? { role, text } : null
    } else {
      message = messageFromSurfaceEvent(event)
    }
    if (message !== null) messages.push(message)
  }
  return messages
}

/** First turn + the last few turns, with each turn's last assistant reply. */
function selectSummaryMessages(dialogue: readonly SummaryMessage[]): SummaryMessage[] {
  if (dialogue.length === 0) return []
  const turns: Array<{ user: SummaryMessage; assistants: SummaryMessage[] }> = []
  for (const message of dialogue) {
    if (message.role === 'user') {
      turns.push({ user: message, assistants: [] })
    } else if (turns.length > 0) {
      turns[turns.length - 1].assistants.push(message)
    }
  }
  if (turns.length === 0) {
    return dialogue.slice(-SUMMARY_RECENT_TURNS).map((message) => ({
      role: message.role,
      text: truncate(plainExcerpt(message.text), SUMMARY_MESSAGE_CHARS),
    }))
  }
  const selectedTurns = new Set<number>([0])
  for (let index = Math.max(0, turns.length - SUMMARY_RECENT_TURNS); index < turns.length; index += 1) {
    selectedTurns.add(index)
  }
  const selected: SummaryMessage[] = []
  for (const index of [...selectedTurns].sort((left, right) => left - right)) {
    const turn = turns[index]
    selected.push({ role: 'user', text: truncate(plainExcerpt(turn.user.text), SUMMARY_MESSAGE_CHARS) })
    const assistant = turn.assistants[turn.assistants.length - 1]
    if (assistant !== undefined) {
      selected.push({ role: 'assistant', text: truncate(plainExcerpt(assistant.text), SUMMARY_MESSAGE_CHARS) })
    }
  }
  return selected
}

/**
 * Extract the representative real messages from a DSH
 * `SessionSurfaceSnapshot.events`-shaped list, or from `deriveMessages()`
 * shaped messages when `derived` is true.
 */
export function extractSummaryMessages(events: readonly unknown[], derived = false): SummaryMessage[] {
  return selectSummaryMessages(collectDialogue(events, derived))
}

export function buildSummaryPrompt(messages: readonly SummaryMessage[]): string {
  return messages
    .map((message) => `${message.role === 'user' ? '用户' : '助手'}：${message.text}`)
    .join('\n\n')
}

/** Read representative real dialogue; live or persisted, never mutating the Session. */
export async function readSummaryMessages(ctx: any, sessionId: string): Promise<SummaryMessage[]> {
  const sessionQuery = typeof ctx.get === 'function' ? ctx.get('sessionQuery') : undefined
  if (sessionQuery !== undefined && typeof sessionQuery.readSurface === 'function') {
    try {
      const surface = await sessionQuery.readSurface(sessionId)
      const events = Array.isArray(surface?.events) ? surface.events : []
      const messages = extractSummaryMessages(events)
      if (messages.length > 0) return messages
    } catch {
      // Fall through to a live Session when available; otherwise report below.
    }
  }
  const sessions = typeof ctx.get === 'function' ? ctx.get('sessions') : undefined
  const live = sessions !== undefined && typeof sessions.get === 'function' ? sessions.get(sessionId) : undefined
  if (live !== undefined && typeof live.deriveMessages === 'function') {
    const messages = extractSummaryMessages(live.deriveMessages(), true)
    if (messages.length > 0) return messages
  }
  if (sessionQuery === undefined && live === undefined) {
    throw new Error('无法读取会话内容，请确认 DSH 版本支持会话读取')
  }
  return []
}

/** Generate one concise summary of the representative real dialogue. */
export async function generateSummary(ctx: any, sessionId: string): Promise<string> {
  const messages = await readSummaryMessages(ctx, sessionId)
  if (messages.length === 0) throw new Error('该会话没有可用于生成简介的对话内容')
  const modelService = typeof ctx.get === 'function' ? ctx.get('agentDefaultModel') : undefined
  const selection = typeof modelService?.currentSelection === 'function' ? modelService.currentSelection() : undefined
  if (selection === undefined || typeof selection.provider !== 'string' || typeof selection.model !== 'string'
    || selection.provider.length === 0 || selection.model.length === 0) {
    throw new Error('当前没有可用的默认模型')
  }
  const llm = typeof ctx.get === 'function' ? ctx.get('llm') : undefined
  if (llm === undefined || typeof llm.prepareCall !== 'function' || typeof llm.stream !== 'function') {
    throw new Error('模型服务暂时不可用')
  }
  const signal = AbortSignal.timeout(60_000)
  const prompt = buildSummaryPrompt(messages)
  const callConfig: Record<string, unknown> = {
    provider: selection.provider,
    model: selection.model,
    // A short summary needs no chain-of-thought. Leaving this unset falls back
    // to the provider's default effort (often "high"), which can spend the
    // entire output budget on reasoning and leave no visible text.
    reasoningEffort: 'off',
    maxTokens: SUMMARY_OUTPUT_MAX_TOKENS,
  }
  const call = await llm.prepareCall(callConfig, signal)
  let text = ''
  for await (const chunk of call.stream({
    ...call.config,
    messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
    system: SUMMARY_PROMPT_SYSTEM,
    maxTokens: SUMMARY_OUTPUT_MAX_TOKENS,
    signal,
  })) {
    if (!isRecord(chunk)) continue
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
      text += chunk.text
      continue
    }
    if (chunk.type === 'finish') {
      const reason = isRecord(chunk.reason) ? chunk.reason : undefined
      if (reason !== undefined && (reason.kind === 'error' || reason.kind === 'aborted')) {
        const failure = isRecord(reason.failure) ? reason.failure : undefined
        const message = typeof failure?.message === 'string' && failure.message.length > 0 ? failure.message : '模型调用失败'
        throw new Error(message)
      }
    }
  }
  const summary = sanitizeSummaryDraft(text)
  if (summary.length === 0) throw new Error('模型没有返回可用的简介')
  return summary
}
