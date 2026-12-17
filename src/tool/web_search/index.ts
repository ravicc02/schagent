import { z } from 'zod'
import { PublicError } from '../../core/session.js'
import { cachedTool } from '../define.js'

const query = z.object({
  query: z.string().trim().min(1).max(400),
  site: z
    .string()
    .regex(/^[a-z0-9.-]+$/i)
    .max(253)
    .optional(),
  count: z.number().int().min(1).max(10).optional(),
  after: z.iso.date().describe('Restrict results to dates after YYYY-MM-DD').optional(),
  before: z.iso.date().describe('Restrict results to dates before YYYY-MM-DD').optional(),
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

export function webSearch(
  key: string,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  return cachedTool(
    'web_search',
    'Find public web sources with a short search query. Returns titles, URLs and excerpts.',
    query,
    async ({ query, count, site, after, before }, signal) => {
      if (!key) throw new PublicError('Search is not configured')
      if (after && before && after >= before) throw new PublicError('Invalid date range')
      const q = [
        query,
        site && 'site:' + site,
        after && 'after:' + after,
        before && 'before:' + before,
      ]
        .filter(Boolean)
        .join(' ')
      const res = await send('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'X-API-KEY': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ q, num: count ?? 6 }),
        redirect: 'error',
        signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
      })
      if (!res.ok) throw new PublicError('Serper HTTP ' + res.status)
      return unpack(await res.json())
    },
  )
}
