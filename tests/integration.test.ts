import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Agent, PluginHost, type AgentPlugin, type Model } from '../src/index.js'
import { builtins } from '../src/plugins/index.js'
import { webFetch, webSearch, webTools } from '../src/tool/index.js'
import { local } from '../src/setup.js'

const echo: Model = async (messages, tools) => {
  assert.deepEqual(tools, [])
  return { text: messages.at(-1)!.text, calls: [] }
}

test('standalone agent starts with no tools and no web-specific system message', async () => {
  const agent = new Agent({ model: echo })
  assert.equal(await agent.ask('hello'), 'hello')
  assert.deepEqual(
    agent.journal.events.map((e) => e.role),
    ['user', 'assistant', 'end'],
  )
})

test('local tools can be enabled independently, with no fallback on unknown names', () => {
  assert.deepEqual(webTools('', 'none'), [])
  assert.deepEqual(
    webTools('', 'web_fetch, web_fetch').map((a) => a.name),
    ['web_fetch'],
  )
  assert.deepEqual(
    webTools('', 'web_search').map((a) => a.name),
    ['web_search'],
  )
  assert.throws(() => webTools('', 'other'), /AGENT_TOOLS/)
  const a = new Agent({ model: echo, tools: [webFetch()] })
  const b = new Agent({ model: echo, tools: [webSearch('')] })
  assert.deepEqual(
    a.scope.catalog().map((t) => t.name),
    ['web_fetch'],
  )
  assert.deepEqual(
    b.scope.catalog().map((t) => t.name),
    ['web_search'],
  )
})

test('local profile honors AGENT_TOOLS independently of built-in plugins', async () => {
  const original = process.env.AGENT_TOOLS
  try {
    process.env.AGENT_TOOLS = 'none'
    const agent = local()
    agent.useModel(echo)
    assert.equal(await agent.ask('hello'), 'hello')
    process.env.AGENT_TOOLS = 'web_fetch'
    assert.deepEqual(
      local()
        .scope.catalog()
        .map((a) => a.name),
      ['web_fetch'],
    )
    assert.deepEqual(builtins().list(), ['harness-bench'])
    assert.deepEqual(agent.scope.catalog(), [])
  } finally {
    if (original === undefined) delete process.env.AGENT_TOOLS
    else process.env.AGENT_TOOLS = original
  }
})

test('plugin lookup is explicit and lazy, rejects duplicates and unknown names', async () => {
  let loads = 0
  const host = new PluginHost().register('echo', async () => {
    loads++
    return async ({ argv }) => argv.join('|')
  })
  assert.deepEqual(host.list(), ['echo'])
  assert.throws(() => host.register('echo', async () => async () => ''), /duplicate/)
  await assert.rejects(host.run('../echo', []), /Unknown plugin/)
  assert.equal(loads, 0)
  assert.equal(await host.run('echo', ['hello', 'two words']), 'hello|two words')
  assert.equal(loads, 1)
})

test('custom plugins can supply domain tools and run with isolated sessions', async () => {
  const sessions: Agent[] = []
  const plugin: AgentPlugin = async ({ argv, createAgent }) => {
    const agent = createAgent({
      tools: [
        {
          name: 'length',
          description: 'Count characters',
          parameters: { type: 'object' },
          execute: async () => argv[0].length,
        },
      ],
      model: async (messages, tools) => {
        assert.deepEqual(
          tools.map((a) => a.name),
          ['length'],
        )
        if (messages.length === 1)
          return { text: '', calls: [{ name: 'length', id: '1', args: '{}' }] }
        assert.equal(messages.at(-1)?.role, 'tool')
        return { text: messages.at(-1)!.text, calls: [] }
      },
    })
    sessions.push(agent)
    return agent.ask(argv[0])
  }
  const host = new PluginHost().register('size', async () => plugin)
  assert.deepEqual(await Promise.all([host.run('size', ['one']), host.run('size', ['four'])]), [
    '3',
    '4',
  ])
  assert.equal(sessions.length, 2)
  for (const s of sessions) {
    assert.equal(s.journal.turns.size, 1)
    await assert.rejects(s.ask('closed'), /Closed/)
  }
})

test('plugin host disposes its agents after a failure', async () => {
  let agent: Agent | undefined
  const host = new PluginHost().register('fail', async () => async ({ createAgent }) => {
    agent = createAgent({ model: echo })
    throw new Error('plugin failed')
  })
  await assert.rejects(host.run('fail', []), /plugin failed/)
  assert.ok(agent)
  await assert.rejects(agent.ask('closed'), /Closed/)
})
