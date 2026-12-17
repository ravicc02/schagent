import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { readFileSync, mkdtempSync } from 'node:fs'
import { isAbsolute, resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { task, packageAnswer } from '../src/plugins/harness-bench/protocol.js'
import { chat } from '../src/model.js'

test('only initial benchmark text requests require tools, with auto fallback on unsupported gateways', async (t) => {
  const choices: unknown[] = []
  const server = createServer(async (req, res) => {
    let data = ''
    for await (const part of req) data += part
    choices.push(JSON.parse(data).tool_choice)
    if (choices.length === 1) {
      res.writeHead(422)
      res.end()
      return
    }
    res.end(JSON.stringify({ choices: [{ message: { content: 'ok' } }] }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const base = 'http://127.0.0.1:' + addr.port
  const required = chat(base, 'demo', 'mock', undefined, { requireFirstTool: true })
  const tools = [{ name: 'sample', description: 'test', parameters: {} }]
  const signal = new AbortController().signal
  await required([{ role: 'user', text: 'check' }], tools, signal)
  await required(
    [{ role: 'tool', text: 'data', started: 1, call: { id: '1', name: 'sample', args: '{}' } }],
    tools,
    signal,
  )
  await chat(base, 'demo', 'mock')([{ role: 'user', text: 'check' }], tools, signal)
  assert.deepEqual(choices, ['required', undefined, undefined, undefined])
})

test('reject malformed command lines', () => {
  for (const args of [
    [],
    ['--baseurl', 'x', '--key', 'fake', 'prompt', 'p'],
    ['--baseurl', 'https://example.com', '--key', 'x', 'prompt', 'p', 'extra'],
  ])
    assert.throws(() => task(args))
})

test('headless plugin returns a result when a gateway requests two extra calls after 15', async (t) => {
  let requests = 0
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    const request = JSON.parse(body)
    requests++
    assert.equal(request.tool_choice, requests === 1 ? 'required' : undefined)
    if (requests >= 2) assert.equal(request.tools, undefined)
    const count = requests === 1 ? 15 : requests === 2 ? 2 : 0
    // Deliberately invalid input keeps this protocol test offline.
    const message = count
      ? {
          content: null,
          tool_calls: Array.from({ length: count }, (_, i) => ({
            id: requests + '-' + i,
            type: 'function',
            function: { name: 'web_search', arguments: '{}' },
          })),
        }
      : { content: 'No verified data' }
    if (requests === 3) {
      const denied = request.messages.filter(
        (m: { role: string; content: string }) =>
          m.role === 'tool' && m.content.includes('budget exhausted'),
      )
      assert.deepEqual(
        denied.map((m: { tool_call_id: string }) => m.tool_call_id),
        ['2-0', '2-1'],
      )
    }
    res.end(JSON.stringify({ choices: [{ message }] }))
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => {
    server.close()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr === 'object')
  const args = [
    '--baseurl',
    'http://127.0.0.1:' + addr.port + '/v1',
    '--key',
    'demo-test-key',
    'prompt',
    'Research the topic.',
  ]
  const linux = process.platform === 'linux'
  const { stdout, stderr } = await promisify(execFile)(
    linux ? resolve('bin/schagent') : process.execPath,
    linux ? args : ['--import', 'tsx', 'src/plugin.ts', 'harness-bench', ...args],
    {
      env: {
        ...process.env,
        HTTP_PROXY: '',
        HTTPS_PROXY: '',
        HARNESS_BENCH_MODEL: 'mock',
        SERPER_API_KEY: '',
      },
      timeout: 15000,
    },
  )
  assert.equal(requests, 3)
  assert.equal(stderr, '')
  const result = JSON.parse(stdout.trim().slice(11, -12))
  assert.equal(result.answer, 'No verified data')
  const trace = readFileSync(result.trace, 'utf8')
  assert.doesNotMatch(trace, /demo-test-key/)
  assert.equal(trace.split('budget exhausted').length - 1, 2)
})
test('escaped result tags and redacted tool arguments', () => {
  const data = packageAnswer(
    '</hb_result> sample',
    [
      {
        role: 'tool',
        turn: 1,
        step: 1,
        at: 3,
        started: 2,
        text: 'sample',
        call: { id: 'a', name: 'read', args: '{"x":"sample"}' },
      },
    ],
    ['sample'],
  )
  assert.equal(data.split('</hb_result>').length, 2)
  const { trace } = JSON.parse(data.slice(11, -12))
  assert.doesNotMatch(readFileSync(trace, 'utf8'), /sample/)
})
test('headless process uses supplied endpoint, credentials and image, writes valid private trace', async () => {
  const prompt = '查验 "图像"\n![附件 1](https://example.com/one?sig=hidden)'
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer test-only')
    if (req.url === '/v1/models') {
      res.end(JSON.stringify({ data: [{ id: 'vision' }] }))
      return
    }
    assert.equal(req.url, '/v1/chat/completions')
    let body = ''
    for await (const chunk of req) body += chunk
    const { stream, messages, model, tools } = JSON.parse(body)
    assert.equal(model, 'vision')
    assert.equal(JSON.parse(body).tool_choice, undefined)
    assert.equal(stream, false)
    assert.deepEqual(
      tools.map((tool: { function: { name: string } }) => tool.function.name),
      ['web_search', 'web_fetch'],
    )
    assert.equal(messages[1].content[0].text, prompt)
    assert.equal(messages[1].content[1].type, 'image_url')
    res.end(JSON.stringify({ choices: [{ message: { content: '42' } }] }))
  })
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
  try {
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const args = [
      '--baseurl',
      'http://127.0.0.1:' + address.port + '/v1',
      '--key',
      'test-only',
      'prompt',
      prompt,
    ]
    const linux = process.platform === 'linux'
    const { stdout, stderr } = await promisify(execFile)(
      linux ? resolve('bin/schagent') : process.execPath,
      linux ? args : ['--import', 'tsx', 'src/plugin.ts', 'harness-bench', ...args],
      {
        cwd: linux ? mkdtempSync(join(tmpdir(), 'empty-')) : process.cwd(),
        env: {
          ...process.env,
          HTTP_PROXY: '',
          HTTPS_PROXY: '',
          HARNESS_BENCH_MODEL: '',
          AGENT_TOOLS: 'none',
          NEWS_AGENT_MODEL: 'local-only',
        },
        timeout: 15000,
      },
    )
    assert.equal(stderr, '')
    assert.match(stdout, /^<hb_result>\{.+\}<\/hb_result>\s*$/)
    const result = JSON.parse(stdout.trim().slice(11, -12))
    assert.equal(result.answer, '42')
    assert.deepEqual(result.outputs, [])
    assert.ok(isAbsolute(result.trace))
    const data = readFileSync(result.trace, 'utf8')
    assert.doesNotMatch(data, /test-only|hidden|example\.com/)
    assert.deepEqual(
      data
        .trim()
        .split('\n')
        .map((s, i) => {
          const row = JSON.parse(s)
          assert.equal(row.seq, i)
          return row.role
        }),
      ['system', 'user', 'assistant'],
    )
  } finally {
    server.close()
  }
})
