import { z } from 'zod'
import { PublicError, type Message, type Model } from './core/session.js'
const blocks = z.array(
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('text'), text: z.string() }),
    z.object({
      type: z.literal('tool_use'),
      id: z.string(),
      name: z.string(),
      input: z.record(z.string(), z.unknown()),
    }),
    z.object({ type: z.literal('thinking') }),
  ]),
)
export function convert(messages: Message[]) {
  const system: string[] = []
  const rows: { role: 'assistant' | 'user'; content: object[] }[] = []
  for (const msg of messages) {
    if (msg.role === 'system') {
      system.push(msg.text)
      continue
    }
    const role = msg.role === 'assistant' ? 'assistant' : 'user'
    const last = rows.at(-1)
    const row: (typeof rows)[number] =
      last?.role === role ? last : { role, content: [] as object[] }
    if (row !== last) rows.push(row)
    if (msg.role === 'tool')
      row.content.push({ type: 'tool_result', tool_use_id: msg.call.id, content: msg.text })
    else {
      if (msg.text) row.content.push({ type: 'text', text: msg.text })
      if (msg.role === 'assistant')
        for (const c of msg.calls)
          row.content.push({ type: 'tool_use', name: c.name, id: c.id, input: JSON.parse(c.args) })
      else
        for (const match of msg.text.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g))
          row.content.push({ type: 'image', source: { type: 'url', url: match[1] } })
    }
  }
  return { system: system.join('\n'), messages: rows }
}
export function anthropic(
  base: string,
  key: string,
  model: string,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
): Model {
  return async (messages, actions, signal) => {
    if (!key || !model || !base) throw new PublicError('Missing Anthropic configuration')
    const url = base.replace(/\/+$/, '').replace(/\/v1$/, '') + '/v1/messages'
    const tools = actions.length
      ? actions.map((a) => ({
          name: a.name,
          description: a.description,
          input_schema: a.parameters,
        }))
      : undefined
    const result = await send(url, {
      method: 'POST',
      signal,
      redirect: 'error',
      headers: {
        'x-api-key': key,
        authorization: 'Bearer ' + key,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ model, ...convert(messages), tools, max_tokens: 4096 }),
    })
    if (!result.ok) {
      await result.body?.cancel()
      throw new PublicError('Messages HTTP ' + result.status)
    }
    const { content } = z.object({ content: blocks }).parse(await result.json())
    return {
      text: content.flatMap((c) => (c.type === 'text' ? [c.text] : [])).join('\n'),
      calls: content.flatMap((c) =>
        c.type === 'tool_use' ? [{ name: c.name, id: c.id, args: JSON.stringify(c.input) }] : [],
      ),
    }
  }
}
