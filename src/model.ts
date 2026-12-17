import { fetch, type Dispatcher } from 'undici'
import { z } from 'zod'
import { PublicError, type Model, type Message } from './core/session.js'

export function wire(msg: Message) {
  const { role, text: content } = msg
  if (msg.role === 'tool') return { role, content, tool_call_id: msg.call.id }
  if (msg.role === 'assistant')
    return {
      role,
      content,
      reasoning_content: msg.reasoning,
      tool_calls: msg.calls.length
        ? msg.calls.map((c) => ({
            id: c.id,
            type: 'function',
            function: { name: c.name, arguments: c.args },
          }))
        : undefined,
    }
  if (role === 'user') {
    const images = [...content.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g)]
    if (images.length)
      return {
        role,
        content: [
          { type: 'text', text: content },
          ...images.map((m) => ({ type: 'image_url', image_url: { url: m[1] } })),
        ],
      }
  }
  return { role, content }
}
const output = z.object({
  content: z.string().nullish(),
  reasoning_content: z.string().nullish(),
  tool_calls: z
    .array(
      z.object({ id: z.string(), function: z.object({ name: z.string(), arguments: z.string() }) }),
    )
    .nullish(),
})
export function chat(
  base: string,
  key: string,
  model?: string,
  dispatcher?: Dispatcher,
  options: { requireFirstTool?: boolean } = {},
): Model {
  const url = base.replace(/\/+$/, '')
  const headers = { authorization: 'Bearer ' + key, 'content-type': 'application/json' }
  return async (messages, actions, signal) => {
    if (!key || !url) throw new PublicError('Missing model configuration')
    if (!model) {
      try {
        const response = await fetch(url + '/models', {
          headers,
          dispatcher,
          redirect: 'error',
          signal: AbortSignal.any([signal, AbortSignal.timeout(4500)]),
        })
        const catalog = z
          .object({ data: z.array(z.object({ id: z.string() })) })
          .parse(await response.json())
        model = catalog.data[0]?.id
      } catch {
        signal.throwIfAborted()
      }
    }
    const tools = actions.length
      ? actions.map((def) => ({ type: 'function', function: def }))
      : undefined
    const payload = { model, stream: false, messages: messages.map(wire), tools }
    const required = options.requireFirstTool && tools && messages.at(-1)?.role === 'user'
    const send = (force: boolean) =>
      fetch(url + '/chat/completions', {
        method: 'POST',
        headers,
        body: JSON.stringify(force ? { ...payload, tool_choice: 'required' } : payload),
        dispatcher,
        signal,
        redirect: 'error',
      })
    let result = await send(Boolean(required))
    // Some compatible endpoints only accept automatic tool selection.
    if (required && [400, 422].includes(result.status)) {
      await result.body?.cancel()
      result = await send(false)
    }
    if (!result.ok) {
      await result.body?.cancel()
      throw new PublicError('Model HTTP ' + result.status)
    }
    const response = z
      .object({ choices: z.array(z.object({ message: output })) })
      .parse(await result.json()).choices[0]?.message
    if (!response) throw new PublicError('No model choices')
    return {
      text: response.content ?? '',
      reasoning: response.reasoning_content ?? undefined,
      calls: (response.tool_calls ?? []).map((c) => ({
        id: c.id,
        name: c.function.name,
        args: c.function.arguments,
      })),
    }
  }
}
