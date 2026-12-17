import Database from 'better-sqlite3'
import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'
import { download } from '../tool/web_fetch/http.js'
import { extract } from '../tool/web_fetch/extract.js'
import { discover, sources, type Feed, type Story } from './feeds.js'
import { PublicError } from '../core/session.js'

const hour = 3600000
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{N}\p{L}]/gu, '')
type Saved = Story & { source: string; field: string; body: string; quality: string }
export function summarize(items: Saved[]) {
  const groups = new Map<string, Saved[]>()
  for (const item of items) {
    const key = normalize(item.title.split(/ [|–—] /)[0]) || item.url
    groups.set(key, [...(groups.get(key) ?? []), item])
  }
  return [...groups.values()]
    .map((group) =>
      [group[0].title, group[0].summary, ...group.map((s) => s.source + ' · ' + s.url)]
        .filter(Boolean)
        .join('\n'),
    )
    .join('\n\n')
}
export class Archive {
  db: Database.Database
  constructor(path = process.env.NEWS_DB_PATH || '.local/news.db') {
    mkdirSync(dirname(path), { recursive: true })
    this.db = new Database(path)
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS stories(url TEXT PRIMARY KEY,source TEXT,field TEXT,title TEXT,summary TEXT,body TEXT,published INTEGER,quality TEXT,digest TEXT UNIQUE,added INTEGER); CREATE TABLE IF NOT EXISTS issues(source TEXT, at INTEGER);CREATE INDEX IF NOT EXISTS recency ON stories(published)',
    )
  }
  close() {
    this.db.close()
  }
  health() {
    const counts = this.db.prepare(
      'SELECT (SELECT COUNT(*) FROM stories WHERE source=@id AND added>@cut) AS articles,(SELECT COUNT(*) FROM issues WHERE source=@id AND at>@cut) AS failures',
    )
    return sources
      .map((f) => {
        const row = counts.get({ id: f.id, cut: Date.now() - 24 * hour }) as {
          articles: number
          failures: number
        }
        return [
          f.id,
          f.field,
          f.policy,
          f.enabled ? 'on' : 'off',
          '24h +' + row.articles,
          '失败 ' + row.failures,
        ].join(' · ')
      })
      .join('\n')
  }
  save(feed: Feed, s: Story, body = '') {
    if (feed.policy !== 'full') body = ''
    const summary = feed.policy === 'metadata' ? '' : s.summary || body.slice(0, 260)
    const digest = createHash('sha256')
      .update(normalize(body || s.title + summary))
      .digest('hex')
    return this.db
      .prepare('INSERT OR IGNORE INTO stories VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(
        s.url,
        feed.id,
        feed.field,
        s.title,
        summary,
        body,
        s.published,
        body ? 'full' : summary ? 'summary' : 'metadata',
        digest,
        Date.now(),
      ).changes
  }
  async refresh(feed: Feed, signal: AbortSignal, read = download) {
    const fail = () => this.db.prepare('INSERT INTO issues VALUES (?,?)').run(feed.id, Date.now())
    let added = 0
    try {
      const { body } = await read(feed.url, signal, feed.domains)
      const stories = discover(body, feed)
      if (!stories.length) throw new PublicError('No usable entries')
      const { cursor } = this.db
        .prepare('SELECT COALESCE(MAX(published),0) cursor FROM stories WHERE source=?')
        .get(feed.id) as { cursor: number }
      const known = this.db.prepare('SELECT 1 FROM stories WHERE url=?')
      const cap = Math.min(100, Math.max(1, Number(process.env.NEWS_MAX_ITEMS) || 20))
      for (const story of stories
        .filter((s) => s.published >= cursor - 6 * hour && !known.get(s.url))
        .slice(0, cap)) {
        signal.throwIfAborted()
        let text = ''
        if (feed.policy === 'full') {
          try {
            const page = await read(story.url, signal, feed.domains)
            const article = extract(page.body, page.url, 24000)
            if (article.text.length > 120) text = article.text
            if (article.title) story.title = article.title
          } catch {
            signal.throwIfAborted()
            fail()
          }
        }
        added += this.save(feed, story, text)
      }
      return feed.id + ' · 新增 ' + added
    } catch {
      signal.throwIfAborted()
      fail()
      return feed.id + ' · 来源不可用'
    }
  }
  query(args: string[]) {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        since: { type: 'string' },
        field: { type: 'string' },
        topic: { type: 'string' },
        keyword: { type: 'string' },
        limit: { type: 'string' },
      },
    })
    const range = /^(\d+)([dh])$/.exec(values.since ?? '24h')
    const limit = Number(values.limit ?? 20)
    if (!range || !Number.isSafeInteger(limit) || limit < 1 || limit > 200)
      throw new PublicError('检查 --since 24h 或 --limit 1…200')
    const cut = Date.now() - Number(range[1]) * hour * (range[2] === 'd' ? 24 : 1)
    const keywords =
      values.topic === 'chips' ? ['chip', 'gpu', '芯片', '半导体'] : [values.topic ?? '']
    const sql =
      'SELECT * FROM stories WHERE published>=? AND (? IS NULL OR field=?) AND instr(lower(title||summary||body),lower(?))>0 AND (' +
      keywords.map(() => 'instr(lower(title||summary||body),lower(?))>0').join(' OR ') +
      ') ORDER BY published DESC LIMIT ?'
    const field = values.field ?? positionals[0] ?? null
    return this.db
      .prepare(sql)
      .all(cut, field, field, values.keyword ?? '', ...keywords, limit) as Saved[]
  }
}
export async function command(args: string[], signal: AbortSignal, progress?: (s: string) => void) {
  const [name, ...params] = args
  const archive = new Archive()
  try {
    if (name === 'sources') return { text: archive.health() }
    if (name === 'refresh') {
      const chosen = sources.filter((f) =>
        params.length
          ? params.includes(f.id) || (f.enabled && params.includes(f.field))
          : f.enabled,
      )
      if (!chosen.length) throw new PublicError('未知来源')
      const report = []
      for (const f of chosen) {
        signal.throwIfAborted()
        progress?.(f.id)
        report.push(await archive.refresh(f, signal))
      }
      return { text: report.join('\n') }
    }
    if (name !== 'news' && name !== 'brief')
      throw new PublicError('选择 sources / refresh / news / brief')
    const items = archive.query(params)
    const text =
      name === 'brief'
        ? summarize(items)
        : items
            .map((s, i) =>
              [
                i + 1,
                new Date(s.published).toISOString().slice(0, 10),
                s.source,
                s.title,
                s.url,
              ].join('  '),
            )
            .join('\n')
    return { text: text || '暂无匹配新闻，试试 refresh 或扩大 --since。', items }
  } finally {
    archive.close()
  }
}
