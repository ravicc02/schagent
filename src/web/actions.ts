import { parseHTML } from 'linkedom'
import { z } from 'zod'
import { PublicError, type Action } from '../core/session.js'
import { Scope } from '../core/engine.js'
import { download } from './http.js'

function action<T>(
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
const query = z.object({
  query: z.string().trim().min(1).max(400),
  site: z
    .string()
    .regex(/^[a-z0-9.-]+$/i)
    .max(253)
    .optional(),
  count: z.number().int().min(1).max(10).optional(),
})
const listing = z.object({
  organic: z
    .array(
      z.object({
        title: z.string(),
        link: z.string(),
        snippet: z.string().optional(),
        date: z.string().optional(),
      }),
    )
    .default([]),
})
export function unpack(data: unknown) {
  const results = new Map<string, object>()
  for (const hit of listing.parse(data).organic) {
    if (!/^https?:\/\//i.test(hit.link) || !URL.canParse(hit.link)) continue
    const link = new URL(hit.link)
    link.hash = ''
    if (!results.has(link.href))
      results.set(link.href, {
        url: link.href,
        title: hit.title.slice(0, 220),
        snippet: hit.snippet?.slice(0, 600),
        date: hit.date,
      })
  }
  return { source: 'Serper', results: [...results.values()].slice(0, 10) }
}
export function extract(body: string, url: string, limit = 5000) {
  const { document } = parseHTML(body)
  const title =
    document.querySelector('title')?.textContent?.trim() ||
    document.querySelector('h1')?.textContent ||
    ''
  const published =
    document.querySelector('meta[property="article:published_time"]')?.getAttribute('content') ??
    document.querySelector('time')?.getAttribute('datetime')
  document
    .querySelectorAll('script,style,noscript,template,nav,footer,aside,svg,form')
    .forEach((el) => el.remove())
  const root = document.querySelector<HTMLElement>('article,main,[role=main]') ?? document.body
  const urls = (selector: string, attr: string) => {
    const set = new Set<string>()
    for (const node of root.querySelectorAll(selector)) {
      const raw = node.getAttribute(attr)
      if (raw && raw.length < 512 && URL.canParse(raw, url)) {
        const link = new URL(raw, url)
        if (['https:', 'http:'].includes(link.protocol)) set.add(link.href)
      }
      if (set.size >= 10) break
    }
    return [...set]
  }
  const text = (root.innerText || document.documentElement?.textContent || '')
    .replace(/\s+/g, ' ')
    .trim()
  return {
    title: title.slice(0, 300),
    published,
    text: text.slice(0, limit),
    truncated: text.length > limit,
    links: urls('a', 'href'),
    media: urls('img,video,source', 'src'),
  }
}
export function web(
  key: string,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const search = action(
    'web_search',
    'Find public web sources with a short search query. Returns titles, URLs and excerpts.',
    query,
    async ({ query: q, count, site }, signal) => {
      if (!key) throw new PublicError('Search is not configured')
      const res = await send('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q: site ? q + ' site:' + site : q, num: count ?? 6 }),
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      })
      if (!res.ok) throw new PublicError('Serper HTTP ' + res.status)
      return unpack(await res.json())
    },
  )
  const read = action(
    'web_fetch',
    'Read one public page, including metadata, text and links.',
    z.object({ url: z.url().max(2048) }),
    async ({ url }, signal) => {
      const { body, ...info } = await download(url, signal)
      return {
        ...info,
        ...(info.type.includes('html') ? extract(body, info.url) : { text: body.slice(0, 5000) }),
      }
    },
  )
  return new Scope().register(search, read)
}
