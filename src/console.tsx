import { useRef, useState, useEffect } from 'react'
import { Box, render, Text, useApp, useInput } from 'ink'
import TextInput from 'ink-text-input'
import { local, load, configured } from './setup.js'
import { PublicError } from './core/session.js'

load()
const help = '/model [名称]   /cancel   /home   /help   /quit'
const env = process.env
function Desk() {
  const { exit } = useApp()
  const [model, select] = useState(env.AGENT_MODEL)
  const [line, edit] = useState('')
  const [status, update] = useState('')
  const [log, setLog] = useState<string[]>([])
  const busy = useRef(false)
  const print = (s: string) => setLog((lines) => [...lines.slice(-8), s])
  const [agent] = useState(() =>
    local((event) => {
      if (event.role === 'assistant' && event.calls.length)
        update(event.calls.map((call) => call.name).join(' → '))
      if (event.role === 'tool')
        print(
          event.call.name +
            (event.text.includes('"error":') ? ' ×' : ' ✓') +
            '  ' +
            (event.at - event.started) +
            ' ms',
        )
    }),
  )
  useEffect(() => () => agent.dispose(), [agent])
  useInput((_, key) => {
    if (key.escape) {
      if (busy.current) agent.cancel()
      else setLog([])
      edit('')
    }
  })
  async function submit(raw: string) {
    const text = raw.trim()
    if (!text) return
    edit('')
    if (text === '/quit') {
      agent.cancel()
      exit()
      return
    }
    if (text === '/cancel') {
      agent.cancel()
      return
    }
    if (busy.current) return
    if (['/cover', '/home'].includes(text)) {
      setLog([])
      return
    }
    print('› ' + text)
    busy.current = true
    update('处理中')
    try {
      if (!text.startsWith('/')) return print(await agent.ask(text))
      const [cmd, ...args] = text.slice(1).split(/\s+/)
      if (cmd === 'help') return print(help)
      if (cmd === 'model') {
        if (args[0]) {
          agent.useModel(configured(args[0]))
          select(args[0])
        }
        return print(
          '当前 ' +
            (args[0] || model || '自动') +
            ' · ' +
            (env.AGENT_MODELS || env.AGENT_MODEL || ''),
        )
      }
      print('未知命令，输入 /help 查看可用命令')
    } catch (e) {
      print(e instanceof PublicError ? e.message : '任务取消或请求失败')
    } finally {
      busy.current = false
      update('')
    }
  }
  return (
    <Box flexDirection="column" paddingX={1}>
      <Box marginY={1} gap={2}>
        <Text bold color="cyan">
          ◈ SCHAGENT
        </Text>
        <Text dimColor>
          {model || '自动'} ·{' '}
          {agent.scope
            .catalog()
            .map((tool) => tool.name)
            .join(' · ') || '纯对话'}
        </Text>
      </Box>
      {log.length ? (
        log.map((s, i) => (
          <Text key={i} color={s.startsWith('› ') ? 'cyan' : undefined}>
            {s}
          </Text>
        ))
      ) : (
        <Box flexDirection="column">
          <Text bold>输入问题开始对话</Text>
          <Text dimColor>{help}</Text>
          {!env.AGENT_API_KEY && <Text color="yellow">对话需配置 AGENT_API_KEY</Text>}
        </Box>
      )}
      {status && <Text color="yellow">{status} · Esc 取消</Text>}
      <Box borderStyle="round" borderColor="cyan" paddingX={1}>
        <Text color="cyan">› </Text>
        <TextInput value={line} onChange={edit} onSubmit={submit} placeholder="输入问题或 /help" />
      </Box>
    </Box>
  )
}
if (process.stdin.isTTY) render(<Desk />)
else console.log(help)
