import { parseHTML } from 'linkedom'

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
