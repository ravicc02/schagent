import { test } from 'node:test'
import assert from 'node:assert/strict'
import { check, publicIp } from '../src/tool/web_fetch/http.js'
import { Scope } from '../src/core/engine.js'
import { webTools } from '../src/tool/index.js'
import { extract } from '../src/tool/web_fetch/extract.js'
import { unpack } from '../src/tool/web_search/index.js'

for (const url of [
  'file:///tmp/page',
  'http://localhost:3000',
  'https://127.0.0.1/',
  'http://[::1]/',
  'http://[::ffff:192.168.1.1]/',
  'http://user@example.com/',
])
  test('reject ' + url, () => assert.throws(() => check(new URL(url))))
test('public DNS addresses and allowed domains checked separately', () => {
  assert.equal(publicIp('10.0.0.1'), false)
  assert.equal(publicIp('1.1.1.1'), true)
  assert.throws(() => check(new URL('https://example.com/'), ['docs.example.com']))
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
