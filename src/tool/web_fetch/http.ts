import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import ip from 'ipaddr.js'
import robots from 'robots-parser'
import { Agent, fetch } from 'undici'
import { PublicError } from '../../core/session.js'

const bot = 'Schagent'
const rules = new Map<string, { expires: number; policy: ReturnType<typeof robots> }>()
export function publicIp(address: string) {
  return ip.process(address).range() === 'unicast'
}
export function check(url: URL, domains?: string[]) {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    (isIP(host) && !publicIp(host)) ||
    (domains && !domains.includes(host))
  )
    throw new PublicError('Only allowed public web locations are supported')
  return host
}
async function request(url: URL, signal: AbortSignal, limit: number) {
  const host = check(url)
  const addresses = await lookup(host, { all: true, order: 'ipv4first' })
  if (!addresses.length || addresses.some((a) => !publicIp(a.address)))
    throw new PublicError('Non-public destination')
  const target = addresses.find((a) => a.family === 4) ?? addresses[0]
  // Bind the connection to the checked address, retaining Host and TLS verification.
  const dispatcher = new Agent({
    connect: {
      family: target.family,
      lookup: (_name, _options, done) => done(null, target.address, target.family),
    },
  })
  try {
    const res = await fetch(url, {
      signal,
      dispatcher,
      redirect: 'manual',
      headers: { 'user-agent': bot + '/1.0 (+https://github.com/ravicc02/schagent)' },
    })
    const status = res.status
    const type = res.headers.get('content-type')?.split(';')[0] ?? 'text/plain'
    const location = res.headers.get('location')
    const chunks: Buffer[] = []
    if (res.ok && res.body && /^(text\/|application\/(.*xml|json|rss|atom))/i.test(type)) {
      let bytes = 0
      for await (const chunk of res.body) {
        bytes += chunk.length
        if (bytes > limit) throw new PublicError('Page exceeds byte limit')
        chunks.push(Buffer.from(chunk))
      }
    } else await res.body?.cancel()
    return { status, type, location, body: Buffer.concat(chunks).toString('utf8'), url: url.href }
  } finally {
    await dispatcher.destroy()
  }
}
async function permission(url: URL, signal: AbortSignal, domains?: string[]) {
  let cached = rules.get(url.origin)
  if (!cached || cached.expires <= Date.now()) {
    const start = new URL('/robots.txt', url)
    let next = start
    for (let redirects = 0; redirects <= 5; redirects++) {
      check(next, domains)
      const result = await request(next, signal, 524288)
      if (result.status >= 300 && result.status < 400 && result.location) {
        next = new URL(result.location, next)
        continue
      }
      if (result.status >= 500 || [401, 403, 429].includes(result.status))
        throw new PublicError('Cannot confirm crawler access')
      cached = { expires: Date.now() + 600000, policy: robots(start.href, result.body) }
      if (rules.size >= 128) rules.clear()
      rules.set(url.origin, cached)
      break
    }
  }
  if (!cached || cached.expires <= Date.now() || cached.policy.isAllowed(url.href, bot) !== true)
    throw new PublicError('Blocked by robots policy')
}
export async function download(address: string, cancel: AbortSignal, domains?: string[]) {
  let url = new URL(address)
  const signal = AbortSignal.any([cancel, AbortSignal.timeout(12000)])
  for (let hop = 0; hop < 5; hop++) {
    check(url, domains)
    await permission(url, signal, domains)
    const result = await request(url, signal, 2500000)
    if (result.status >= 300 && result.status < 400 && result.location) {
      url = new URL(result.location, url)
      continue
    }
    if (result.status < 200 || result.status >= 300)
      throw new PublicError('Page HTTP ' + result.status)
    return result
  }
  throw new PublicError('Too many redirects')
}
