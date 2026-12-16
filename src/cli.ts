import { createInterface } from 'node:readline/promises'
import { load, local } from './setup.js'
import { PublicError } from './core/session.js'
load()
const agent = local((e) => {
  if (e.role === 'tool') console.error(e.call.name, e.text.includes('"error":') ? 'failed' : 'ok')
})
const input = process.argv.slice(2).join(' ')
try {
  if (input) console.log(await agent.ask(input))
  else {
    const terminal = createInterface({
      input: process.stdin,
      output: process.stdout,
      prompt: 'sch › ',
    })
    terminal.on('SIGINT', () => {
      agent.cancel()
      terminal.close()
    })
    terminal.prompt()
    for await (const line of terminal) {
      if (line === '/exit') break
      if (line.trim()) console.log(await agent.ask(line))
      terminal.prompt()
    }
  }
} catch (error) {
  console.error(
    error instanceof PublicError ? error.message : 'Request interrupted or invalid response',
  )
  process.exitCode = 1
} finally {
  agent.dispose()
}
