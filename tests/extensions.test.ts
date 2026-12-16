import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Attachments, Questions, assemble } from '../src/core/context.js'
import { anthropic, convert } from '../src/anthropic.js'
import { discover, sources } from '../src/news/feeds.js'
import { web } from '../src/web/actions.js'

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
test('Messages protocol keeps adjacent tool results together', async () => {
  const call = { name: 'fn', id: 'c', args: '{}' }
  const result = { role: 'tool' as const, text: '42', started: 1, call }
  const { system, messages } = convert([
    { role: 'system', text: 'policy' },
    { role: 'assistant', text: '', calls: [call] },
    result,
    result,
  ])
  assert.equal(system, 'policy')
  assert.equal(messages[1].content.length, 2)
  const model = anthropic('https://example.com/v1', 'demo', 'model', async (url: string) => {
    assert.equal(url, 'https://example.com/v1/messages')
    return Response.json({ content: [{ type: 'tool_use', name: 'fn', id: 'c', input: {} }] })
  })
  assert.deepEqual(
    (await model([{ role: 'user', text: 'test' }], [], new AbortController().signal)).calls,
    [call],
  )
})
test('Serper site filter, per-session cache and API boundary', async () => {
  let requests = 0
  const scope = web('demo', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://google.serper.dev/search')
    assert.equal(JSON.parse(String(init.body)).q, 'test site:example.com')
    requests++
    return Response.json({ organic: [] })
  })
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
