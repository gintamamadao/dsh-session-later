import {
  SUMMARY_MESSAGE_CHARS,
  SUMMARY_MESSAGE_COUNT,
  SUMMARY_OUTPUT_MAX_TOKENS,
  sanitizeSummaryDraft,
} from './shared.js'

/**
 * Host-side helper that turns the first few owner/assistant messages of one
 * Session into a summary through DSH's configured default model.
 *
 * Only `user/message` and `assistant/message` text blocks are read; system,
 * developer and tool messages are ignored. Each message is capped at
 * SUMMARY_MESSAGE_CHARS before it leaves the Host; the first
 * SUMMARY_MESSAGE_COUNT messages are used.
 */

export const SUMMARY_PROMPT_SYSTEM = [
  '你是会话摘要助手。下面给出的是一次会话开头的若干条消息（长消息已截断）。',
  '请用中文写一段结构清晰的摘要（建议 2–5 句、尽量不超过 800 字），',
  '说明用户想解决什么问题、会话中讨论的关键内容或决定，以及当前进展或下一步。',
  '只使用给出的内容，不要编造，也不要添加标题或项目符号。',
].join('')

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

function messageFromSurfaceEvent(event: unknown): SummaryMessage | null {
  if (!isRecord(event) || !isRecord(event.data)) return null
  if (event.type === 'user/message') {
    const data = event.data
    if (data.role !== undefined && data.role !== 'user') return null
    const text = contentText(data.content)
    return text.length > 0 ? { role: 'user', text } : null
  }
  if (event.type === 'assistant/message') {
    const message = isRecord(event.data.message) ? event.data.message : event.data
    if (message.role !== undefined && message.role !== 'assistant') return null
    const text = contentText(message.content)
    return text.length > 0 ? { role: 'assistant', text } : null
  }
  return null
}

/**
 * Extract the first batch of non-empty owner/assistant messages from a DSH
 * `SessionSurfaceSnapshot.events`-shaped list, or from `deriveMessages()`
 * shaped messages when `derived` is true.
 */
export function extractSummaryMessages(events: readonly unknown[], derived = false): SummaryMessage[] {
  const messages: SummaryMessage[] = []
  for (const event of events) {
    let message: SummaryMessage | null
    if (derived) {
      if (!isRecord(event)) continue
      const role = event.role
      if (role !== 'user' && role !== 'assistant') continue
      const text = contentText(event.content)
      message = text.length > 0 ? { role, text } : null
    } else {
      message = messageFromSurfaceEvent(event)
    }
    if (message === null) continue
    messages.push({ role: message.role, text: truncate(message.text, SUMMARY_MESSAGE_CHARS) })
    if (messages.length >= SUMMARY_MESSAGE_COUNT) break
  }
  return messages
}

export function buildSummaryPrompt(messages: readonly SummaryMessage[]): string {
  return messages
    .map((message) => `${message.role === 'user' ? '用户' : '助手'}：${message.text}`)
    .join('\n\n')
}

/** Read the first batch of owner/assistant messages; live or persisted, never mutating the Session. */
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

/** Generate one summary of the first batch of owner/assistant messages. */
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
    // A short session summary needs no chain-of-thought. Leaving this unset
    // falls back to the provider's default effort (often "high"), which can
    // spend the entire output budget on reasoning and leave no visible text
    // for the summary.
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
