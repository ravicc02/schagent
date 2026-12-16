import { Researcher } from '../core/engine.js'
import { PublicError } from '../core/session.js'
import { load, rules } from '../setup.js'
import { chat, inspection } from '../model.js'
import { web } from '../web/actions.js'
import { task, packageAnswer } from './protocol.js'

async function run() {
  const { endpoint, key, prompt } = task(process.argv.slice(2))
  load()
  const search = process.env.SERPER_API_KEY ?? ''
  const proxy = inspection()
  const attachments = Array.from(
    prompt.matchAll(/!?\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g),
    (m) => m[1],
  )
  const image = prompt.includes('![')
  try {
    const agent = new Researcher({
      model: chat(endpoint, key, process.env.HARNESS_BENCH_MODEL, proxy),
      scope: web(search),
      instructions: [
        ...rules,
        'Use the provided image directly for visual tasks. For web questions research efficiently. Follow the exact response constraints and omit extra commentary.',
      ],
      review: !image,
      ms: image ? 51000 : 134000,
      steps: image ? 5 : 15,
      calls: image ? 4 : 15,
    })
    const answer = await agent.ask(prompt)
    console.log(packageAnswer(answer, agent.journal.events, [key, search, ...attachments]))
  } finally {
    await proxy?.destroy()
  }
}
run().catch((err) => {
  console.error(
    err instanceof PublicError ? err.message : 'Model transport, timeout or response error',
  )
  process.exitCode = 1
})
