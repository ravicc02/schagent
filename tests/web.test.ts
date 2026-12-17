import { test } from 'node:test'
import assert from 'node:assert/strict'
import { check, publicIp } from '../src/tool/web_fetch/http.js'
import { Scope } from '../src/core/engine.js'
import { webTools } from '../src/tool/index.js'
import { extract } from '../src/tool/web_fetch/extract.js'
import { unpack } from '../src/tool/web_search/index.js'
import { Archive, summarize } from '../src/news/archive.js'
import { discover, sources } from '../src/news/feeds.js'

for (const url of [
  'file:///tmp/page',
  'http://localhost:3000',
  'https://127.0.0.1/',
  'http://[::1]/',
  'http://[::ffff:192.168.1.1]/',
  'http://user@example.com/',
])
  test('reject ' + url, () => assert.throws(() => check(new URL(url))))
test('public DNS addresses and news domains checked separately', () => {
  assert.equal(publicIp('10.0.0.1'), false)
  assert.equal(publicIp('1.1.1.1'), true)
  assert.throws(() => check(new URL('https://example.com/'), ['news.example.com']))
})
test('Web scope exposes two actions and search fails closed without config', async () => {
  const tools = new Scope().register(...webTools(''))
  assert.deepEqual(
    tools.catalog().map((a) => a.name),
    ['web_search', 'web_fetch'],
  )
  const error = await tools.invoke(
    { id: '0', name: 'web_search', args: '{"query":"a"}' },
    new AbortController().signal,
    new Set(),
    true,
  )
  assert.match(error.text, /not configured/)
})
test('Serper deduplicates results by URL and ignores non-web links', () => {
  const hit = { title: 'example', link: 'https://example.com' }
  const data = unpack({
    organic: [hit, { ...hit, link: hit.link + '/#section' }, { ...hit, link: 'file:///a' }],
  })
  assert.equal(data.results.length, 1)
})
test('html extraction strips navigation, expands links and truncates', () => {
  const result = extract(
    '<html><head><title>Title</title></head><body><nav>skip</nav><article>Hello world<script>skip</script><a href="/relative">link</a><img src="a.gif"></article></body></html>',
    'https://example.com/',
    5,
  )
  assert.equal(result.text, 'Hello')
  assert.equal(result.title, 'Title')
  assert.ok(result.truncated)
  assert.deepEqual(result.links, ['https://example.com/relative'])
  assert.deepEqual(result.media, ['https://example.com/a.gif'])
})
const feed = {
  ...sources[0],
  id: 'test',
  url: 'https://example.com/feed',
  domains: ['example.com'],
}
const rss =
  '<rss><channel><item><title>New chip</title><link>/article?utm_source=abc</link><description>summary</description></item><item><link>https://other.example.com/</link></item></channel></rss>'
for (const [format, source] of Object.entries({
  rss,
  atom: '<feed><entry><link href="/article"/></entry></feed>',
  sitemap: '<urlset><url><loc>/article</loc></url></urlset>',
  json: '{"items":[{"url":"/article"}]}',
}))
  test('discover ' + format, () => {
    assert.deepEqual(
      discover(source, feed).map((s) => s.url),
      ['https://example.com/article'],
    )
  })
test('incremental refresh falls back to summary and skips known links', async (t) => {
  const archive = new Archive(':memory:')
  t.after(() => archive.close())
  let hits = 0
  const run = () =>
    archive.refresh(feed, new AbortController().signal, async (url) => {
      hits++
      if (url !== feed.url) throw new Error('offline')
      return { status: 200, type: 'text/xml', body: rss, url, location: null }
    })
  assert.match(await run(), /新增 1/)
  assert.match(await run(), /新增 0/)
  assert.equal(hits, 3)
  const rows = archive.query(['--field', 'ai', '--topic', 'chips', '--since', '2d'])
  assert.equal(rows[0].quality, 'summary')
  assert.match(summarize(rows), /https:\/\/example.com\/article/)
  assert.equal(archive.query(['--keyword', 'missing']).length, 0)
  assert.throws(() => archive.query(['--limit', '-1']))
})
test('storage policy and content fingerprints', (t) => {
  const db = new Archive(':memory:')
  t.after(() => db.close())
  const [story] = discover(rss, feed)
  assert.equal(db.save({ ...feed, policy: 'metadata' }, story, 'body'), 1)
  const rows = db.query([])
  assert.equal(rows[0].body, '')
  assert.equal(rows[0].summary, '')
  assert.equal(
    db.save({ ...feed, policy: 'metadata' }, { ...story, url: 'https://example.com/copy' }),
    0,
  )
})
