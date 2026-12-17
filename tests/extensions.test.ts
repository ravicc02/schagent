import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Attachments, Questions, assemble } from '../src/core/context.js'
import { Scope } from '../src/core/engine.js'
import { discover, sources } from '../src/news/feeds.js'
import { webSearch } from '../src/tool/web_search/index.js'

test('time filters narrow searches and invalid ranges fail before sending', async () => {
  const sent: string[] = []
  const tool = webSearch('demo', async (_url, init) => {
    sent.push(JSON.parse(String(init.body)).q)
    return Response.json({ organic: [] })
  })
  const signal = new AbortController().signal
  const query = { query: 'statistics', after: '2024-01-01', before: '2024-02-01' }
  await tool.execute(query, signal)
  await assert.rejects(
    tool.execute({ ...query, after: query.before }, signal),
    /Invalid date range/,
  )
  await assert.rejects(tool.execute({ ...query, before: '2024-02-31' }, signal))
  assert.deepEqual(sent, ['statistics after:2024-01-01 before:2024-02-01'])
})

test('attachment validation and access isolation', () => {
  const files = new Attachments(5)
  assert.throws(() => files.add('image/jpeg', Buffer.from('text')))
  assert.throws(() => files.add('application/json', Buffer.from('1!')))
  const input = Buffer.from('hello'),
    id = files.add('text/plain', input)
  input.fill(0)
  assert.equal(files.read(id)?.data.toString(), 'hello')
  assert.throws(() => files.add('text/plain', input))
  assert.ok(files.remove(id))
  assert.equal(files.read(id), undefined)
})
test('reply and cancellation complete a question exactly once', async () => {
  let key = ''
  const box = new Questions((id) => {
      key = id
    }),
    stop = new AbortController()
  const result = box.ask('topic?', stop.signal)
  assert.ok(box.reply(key, 'news'))
  assert.equal(await result, 'news')
  assert.ok(!box.reply(key, 'later'))
  const cancelled = box.ask('second?', stop.signal)
  stop.abort()
  await assert.rejects(cancelled)
  assert.ok(!box.reply(key, 'x'))
})
test('instruction order and runtime variables', () =>
  assert.equal(assemble(['a', (v) => v.turn], { turn: '2' }), 'a\n2'))
test('HTML news discovery checks source host', () => {
  const rows = discover(
    '<html><main><h2><a href="/a">Hello</a></h2><h2><a href="https://example.com/">external</a></h2></main></html>',
    sources[0],
  )
  assert.equal(rows.length, 1)
  assert.equal(rows[0].title, 'Hello')
})
test('Serper site filter, per-session cache and API boundary', async () => {
  let requests = 0
  const search = webSearch('demo', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://google.serper.dev/search')
    assert.equal(JSON.parse(String(init.body)).q, 'test site:example.com')
    requests++
    return Response.json({ organic: [] })
  })
  const scope = new Scope().register(search)
  const call = {
    name: 'web_search',
    id: 'c',
    args: JSON.stringify({ query: 'test', site: 'example.com' }),
  }
  for (let i = 0; i < 2; i++)
    assert.match(
      (await scope.invoke(call, new AbortController().signal, new Set(), true)).text,
      /Serper/,
    )
  assert.equal(requests, 1)
})
