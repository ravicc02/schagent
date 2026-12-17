import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Entry, PublicError } from '../../core/session.js'

export function task(argv: readonly string[]) {
  const [flag, endpoint, token, key, command, prompt] = argv
  if (
    argv.length !== 6 ||
    flag !== '--baseurl' ||
    token !== '--key' ||
    command !== 'prompt' ||
    !key ||
    !prompt.trim() ||
    !/^https?:\/\//.test(endpoint)
  )
    throw new PublicError('Invalid Runner arguments')
  return { endpoint, key, prompt }
}
function object(raw: string) {
  try {
    const value = JSON.parse(raw)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    return {}
  }
  return {}
}
export function packageAnswer(answer: string, events: Entry[], redact: string[]) {
  const clean = (text: string) =>
    redact
      .filter(Boolean)
      .reduce((str, value) => str.replaceAll(value, '[redacted]'), text)
      .replace(/!?\[([^\]]*)\]\(https?:\/\/[^)\s]+\)/g, '[$1]')
      .replace(/https?:\/\/[^\s"<>]+\?[^\s"<>]+/g, '[private URL]')
  const lines: string[] = []
  for (const event of events) {
    if (event.role === 'end') continue
    const header = {
      seq: lines.length,
      turn: lines.length === 0 && event.role === 'system' ? 0 : event.turn,
      role: event.role,
    }
    const row =
      event.role === 'tool'
        ? {
            ...header,
            time: event.started,
            name: event.call.name,
            arguments: object(event.call.args),
            result: event.text,
            end_time: event.at,
          }
        : { ...header, time: event.at, content: event.text }
    lines.push(JSON.stringify(row, (_k, v) => (typeof v === 'string' ? clean(v) : v)))
  }
  const trace = join(mkdtempSync(join(tmpdir(), 'schagent-')), 'session.jsonl')
  const payload = lines.join('\n') + '\n'
  if (Buffer.byteLength(payload) > 4000000 || !answer.trim() || Buffer.byteLength(answer) > 1000000)
    throw new PublicError('Out of protocol bounds')
  writeFileSync(trace, payload, { mode: 0o600 })
  const result = JSON.stringify({ answer: clean(answer), outputs: [], trace }).replaceAll(
    '<',
    '\\u003c',
  )
  return '<hb_result>' + result + '</hb_result>'
}
