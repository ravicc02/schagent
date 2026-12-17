import { readFileSync } from 'node:fs'
import { ProxyAgent } from 'undici'
import type { AgentPlugin } from '../../core/plugin.js'
import { chat } from '../../model.js'
import { researchRules } from '../../tool/instructions.js'
import { webTools } from '../../tool/index.js'
import { task, packageAnswer } from './protocol.js'

function inspection() {
  const uri = process.env.HTTPS_PROXY || process.env.HTTP_PROXY
  if (!uri) return
  const file = process.env.NODE_EXTRA_CA_CERTS || process.env.SSL_CERT_FILE
  return new ProxyAgent({ uri, requestTls: file ? { ca: readFileSync(file) } : undefined })
}

export const harnessBench: AgentPlugin = async ({ argv, createAgent }) => {
  const { endpoint, key, prompt } = task(argv)
  const search = process.env.SERPER_API_KEY ?? ''
  const proxy = inspection()
  const attachments = Array.from(
    prompt.matchAll(/!?\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g),
    (m) => m[1],
  )
  const image = prompt.includes('![')
  try {
    const agent = createAgent({
      model: chat(endpoint, key, process.env.HARNESS_BENCH_MODEL, proxy, {
        requireFirstTool: !image,
      }),
      tools: webTools(search),
      instructions: [
        ...researchRules,
        image
          ? 'Use the provided image directly for visual tasks.'
          : 'Start by calling a web tool to verify the requested facts, even when you know the answer. Use reliable evidence from the results. For ambiguous or changing facts, cross-check independent sources and resolve conflicts before answering.',
        'Follow the exact response constraints. Give the requested facts concisely and omit extra commentary.',
      ],
      reviewPrompt: image
        ? undefined
        : 'Review the draft against all evidence, dates, units and constraints. Correct supported errors only. Output the requested final answer alone.',
      ms: image ? 51000 : 155000,
      steps: image ? 5 : 15,
      calls: image ? 4 : 15,
    })
    const answer = await agent.ask(prompt)
    return packageAnswer(answer, agent.journal.events, [key, search, ...attachments])
  } finally {
    await proxy?.destroy()
  }
}
