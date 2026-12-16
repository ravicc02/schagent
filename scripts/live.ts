import assert from 'node:assert/strict'
import { load, local } from '../src/setup.js'
import { PublicError } from '../src/core/session.js'
load()
const agent = local()
try {
  const hello = await agent.ask('计算 37 加 28，只输出数字，无需网络。')
  assert.equal(hello, '65')
  const answer = await agent.ask(
    '先用 web_search 搜索 site:example.com Example Domain，再用 web_fetch 读取 https://example.com/ 。返回抓取到的页面标题、首句和链接。',
  )
  const calls = agent.journal.events.flatMap((e) => {
    if (e.role !== 'tool') return []
    const data = JSON.parse(e.text)
    return [
      {
        name: e.call.name,
        at: new Date(e.at).toISOString(),
        id: e.call.id,
        input: JSON.parse(e.call.args),
        ms: e.at - e.started,
        source: data.source,
        first: data.results?.[0]?.url,
        status: data.status,
        title: data.title,
        error: data.error,
      },
    ]
  })
  console.log(
    JSON.stringify({ model: process.env.NEWS_AGENT_MODEL, hello, answer, calls }, null, 2),
  )
  assert.ok(calls.some((c) => c.name === 'web_search' && c.first))
  assert.ok(
    calls.some((c) => c.name === 'web_fetch' && c.status === 200 && c.title === 'Example Domain'),
  )
  assert.match(answer, /Example Domain/i)
} catch (e) {
  console.error(e instanceof PublicError ? e.message : e instanceof Error ? e.name : 'failed')
  process.exitCode = 1
}
