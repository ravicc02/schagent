import { z } from 'zod'
import type { Action } from '../core/session.js'

export function cachedTool<T>(
  name: string,
  description: string,
  schema: z.ZodType<T>,
  run: (input: T, signal: AbortSignal) => Promise<unknown>,
): Action {
  const cache = new Map<string, { until: number; value: unknown }>()
  return {
    name,
    description,
    parameters: z.toJSONSchema(schema, { target: 'draft-7' }),
    async execute(input, signal) {
      signal.throwIfAborted()
      const parsed = schema.parse(input),
        key = JSON.stringify(parsed)
      const hit = cache.get(key)
      if (hit && hit.until > Date.now()) return hit.value
      const value = await run(parsed, signal)
      if (cache.size >= 64) cache.clear()
      cache.set(key, { until: Date.now() + 600000, value })
      return value
    },
  }
}
