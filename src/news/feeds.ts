import { XMLParser } from 'fast-xml-parser'
import { parseHTML } from 'linkedom'
import { check } from '../tool/web_fetch/http.js'

export type Feed = {
  id: string
  field: string
  url: string
  domains: string[]
  policy: 'summary' | 'full' | 'metadata'
  enabled: boolean
}
function feed(
  id: string,
  field: string,
  url: string,
  policy: Feed['policy'] = 'summary',
  enabled = true,
  ...extra: string[]
): Feed {
  return { id, field, url, domains: [new URL(url).hostname, ...extra], policy, enabled }
}
export const sources = [
  feed('openai-news', 'ai', 'https://openai.com/news/rss.xml', 'full'),
  feed('google-ai', 'ai', 'https://blog.google/technology/ai/rss/'),
  feed('hf', 'ai', 'https://huggingface.co/blog/feed.xml', 'full'),
  feed('node', 'tech', 'https://nodejs.org/en/feed/blog.xml', 'full'),
  feed('github', 'tech', 'https://blog.github.com/feed/', 'summary', true, 'github.blog'),
  feed('techcrunch', 'tech', 'https://techcrunch.com/feed/'),
  feed('fed', 'finance', 'https://www.federalreserve.gov/feeds/press_all.xml', 'full'),
  feed('ecb', 'finance', 'https://www.ecb.europa.eu/rss/press.html'),
  feed('anthropic-news', 'ai', 'https://www.anthropic.com/sitemap.xml', 'full', false),
  feed('arxiv-ai', 'ai', 'https://rss.arxiv.org/rss/cs.AI', 'metadata', false, 'arxiv.org'),
  feed('mit-ai', 'ai', 'https://news.mit.edu/rss/topic/artificial-intelligence2', 'summary', false),
  feed('pytorch', 'ai', 'https://pytorch.org/feed.xml', 'summary', false),
  feed('apple-newsroom', 'tech', 'https://www.apple.com/newsroom/rss-feed.rss', 'summary', false),
  feed('rust', 'tech', 'https://blog.rust-lang.org/feed.xml', 'full', false),
  feed('go', 'tech', 'https://go.dev/blog/feed.atom', 'full', false),
  feed('python', 'tech', 'https://blog.python.org/feeds/posts/default', 'summary', false),
  feed('cloudflare', 'tech', 'https://blog.cloudflare.com/rss/', 'summary', false),
  feed('sec', 'finance', 'https://www.sec.gov/news/pressreleases.rss', 'metadata', false),
  feed(
    'bank-canada',
    'finance',
    'https://www.bankofcanada.ca/press/press-releases/feed/',
    'summary',
    false,
  ),
  feed(
    'cnbc-top',
    'finance',
    'https://www.cnbc.com/id/100003114/device/rss/rss.html',
    'summary',
    false,
  ),
]
export type Story = { url: string; title: string; summary: string; published: number }
const xml = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  processEntities: false,
  parseTagValue: false,
  removeNSPrefix: true,
})
function clean(value: unknown) {
  return String(value ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim()
}
export function discover(body: string, feed: Feed): Story[] {
  const html = /<html[\s>]/i.test(body.slice(0, 512))
  const data = /^\s*[\[{]/.test(body)
    ? JSON.parse(body)
    : html
      ? [...parseHTML(body).document.querySelectorAll('article a[href],main h2 a[href]')].map(
          (el) => ({ title: el.textContent, url: el.getAttribute('href') }),
        )
      : xml.parse(body)
  const rows =
    data?.rss?.channel?.item ??
    data?.feed?.entry ??
    data?.urlset?.url ??
    data?.items ??
    (Array.isArray(data) ? data : [])
  const unique = new Map<string, Story>()
  for (const row of [rows].flat()) {
    if (!row || typeof row !== 'object') continue
    const link = Array.isArray(row.link)
      ? row.link.find((l: { rel?: string }) => !l.rel || l.rel === 'alternate')
      : row.link
    const address = row.url ?? row.loc ?? link?.href ?? link
    if (typeof address !== 'string' || !address.trim()) continue
    try {
      const url = new URL(address.replaceAll('&amp;', '&'), feed.url)
      check(url, feed.domains)
      url.hash = ''
      for (const k of [...url.searchParams.keys()])
        if (/^utm_|^fbclid$/.test(k)) url.searchParams.delete(k)
      const date = Date.parse(
        row.date_published ?? row.pubDate ?? row.published ?? row.updated ?? row.lastmod,
      )
      const title =
        clean(row.title?.['#text'] ?? row.title) ||
        url.pathname.split('/').filter(Boolean).pop() ||
        url.hostname
      const summary = clean(
        row.summary?.['#text'] ?? row.summary ?? row.description ?? row.content_text,
      )
      unique.set(url.href, {
        url: url.href,
        title: title.slice(0, 300),
        summary: summary.slice(0, 550),
        published: Number.isFinite(date) ? Math.min(date, Date.now()) : Date.now(),
      })
    } catch {
      continue
    }
  }
  return [...unique.values()].sort((a, b) => b.published - a.published)
}
