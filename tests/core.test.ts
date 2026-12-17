import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Fleet, Agent, Scope } from '../src/core/engine.js'
import { type Model } from '../src/core/session.js'
import { wire } from '../src/model.js'
const done = { text: 'ok', calls: [] }
const tool = { name: 'count', description: 'test', parameters: {}, execute: async () => 42 }
const call = { name: 'count', id: 'first', args: '{}' }
const answer: Model = async () => done

test('scope snapshots and lifecycle', async () => {
  const fleet = new Fleet(),
    scope = new Scope()
  const a = fleet.open('a', { scope, model: answer }),
    b = fleet.open('b', { scope, model: answer })
  a.scope.register(tool)
  assert.equal(b.scope.catalog().length, 0)
  assert.equal(scope.catalog().length, 0)
  assert.equal(a.scope.catalog().length, 1)
  assert.equal(fleet.get('a'), a)
  assert.throws(() => fleet.open('a', { model: answer }))
  fleet.clear()
  await assert.rejects(a.ask('x'))
  assert.equal(fleet.size, 0)
})
test('serial inbox preserves completed history across model switch', async () => {
  const agent = new Agent({ model: answer })
  await Promise.all([agent.ask('one'), agent.ask('two')])
  await agent.idle()
  agent.useModel(async (messages) => {
    assert.deepEqual(
      messages.map((m) => m.text),
      ['one', 'ok', 'two', 'ok', 'three'],
    )
    return done
  })
  await agent.ask('three')
  const events = agent.journal.events
  events.pop()
  assert.equal(agent.journal.events.length, 9)
  assert.deepEqual(agent.journal.turns.get(3), { steps: 1, state: 'done' })
})
test('batched calls return tool results with correct ids and bounded execution', async () => {
  let times = 0
  const scope = new Scope().register({ ...tool, execute: async () => ++times })
  const agent = new Agent({
    scope,
    calls: 1,
    model: async (messages, actions) => {
      if (messages.length === 1) return { text: '', calls: [call, { ...call, id: 'second' }] }
      assert.equal(actions.length, 0)
      assert.deepEqual(wire(messages[2]), { role: 'tool', content: '1', tool_call_id: 'first' })
      assert.match(messages[3].text, /budget/)
      return done
    },
  })
  assert.equal(await agent.ask('count'), 'ok')
  assert.equal(times, 1)
  assert.equal(agent.journal.turns.get(1)?.steps, 2)
})
test('duplicate requests, unknown actions and malformed input are recoverable', async () => {
  const scope = new Scope().register(tool),
    seen = new Set<string>()
  const invoke = (args = call) => scope.invoke(args, new AbortController().signal, seen, true)
  assert.equal((await invoke()).text, '42')
  assert.match((await invoke()).text, /Already/)
  assert.match((await invoke({ ...call, name: 'ignored' })).text, /Unknown/)
  assert.match((await invoke({ ...call, args: '{' })).text, /Invalid/)
})
test('model cannot request tools past final step', async () => {
  const agent = new Agent({
    steps: 1,
    scope: new Scope().register(tool),
    model: async () => ({ text: '', calls: [call] }),
  })
  await assert.rejects(agent.ask('test'), /budget/)
  assert.equal(agent.journal.history().length, 0)
})
test('after 15 calls, reject both extra requests and let the model finish once', async () => {
  let executed = 0
  let requests = 0
  const agent = new Agent({
    calls: 15,
    steps: 15,
    tools: [{ ...tool, execute: async () => ++executed }],
    model: async (messages, tools) => {
      requests++
      if (requests <= 5) {
        assert.equal(tools.length, 1)
        return {
          text: '',
          calls: Array.from({ length: 3 }, (_, n) => {
            const id = String(requests * 3 + n)
            return { ...call, id, args: JSON.stringify({ id }) }
          }),
        }
      }
      assert.deepEqual(tools, [])
      if (requests === 6) return { text: '', calls: [call, { ...call, id: 'second' }] }
      const denied = messages.filter(
        (m) => m.role === 'tool' && m.text.includes('budget exhausted'),
      )
      assert.equal(denied.length, 2)
      assert.equal(messages.at(-1)?.role, 'system')
      return { text: 'existing evidence', calls: [] }
    },
  })
  assert.equal(await agent.ask('test'), 'existing evidence')
  assert.equal(executed, 15)
  assert.equal(requests, 7)
  assert.equal(agent.journal.turns.get(1)?.state, 'done')
})
test('a model cannot keep retrying tools once the budget is spent', async () => {
  let requests = 0
  const agent = new Agent({
    tools: [tool],
    calls: 1,
    model: async () => ({ text: '', calls: [{ ...call, id: String(++requests) }] }),
  })
  await assert.rejects(agent.ask('repeat'), /budget/)
  assert.equal(requests, 3)
  assert.equal(agent.journal.history().length, 0)
})
test('abort drops incomplete turn and next turn can run', async () => {
  const agent = new Agent({
    model: async (_m, _t, signal) =>
      new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))),
  })
  const waiting = agent.ask('stop')
  await new Promise((ok) => setImmediate(ok))
  agent.cancel()
  await assert.rejects(waiting)
  assert.equal(agent.journal.turns.get(1)?.state, 'cancelled')
  assert.deepEqual(agent.journal.history(), [])
  agent.useModel(answer)
  assert.equal(await agent.ask('next'), 'ok')
})
test('review runs once without tools and returns corrected text', async () => {
  const agent = new Agent({
    reviewPrompt: 'Check the answer',
    scope: new Scope().register(tool),
    model: async (messages, actions) => {
      if (messages.length === 1) return { text: '', calls: [call] }
      if (actions.length) return done
      return { text: 'corrected', calls: [] }
    },
  })
  assert.equal(await agent.ask('check'), 'corrected')
  assert.equal(agent.journal.turns.get(1)?.steps, 3)
})
