import { Agent } from './core/engine.js'
import type { Entry } from './core/session.js'
import { chat } from './model.js'
import { webTools } from './tool/index.js'
import { researchRules } from './tool/instructions.js'

export { load } from './env.js'

export function configured(model = process.env.NEWS_AGENT_MODEL) {
  const env = process.env
  return chat(env.NEWS_AGENT_BASE_URL ?? '', env.NEWS_AGENT_API_KEY ?? '', model)
}
function positive(value?: string) {
  const n = Number(value)
  return Number.isSafeInteger(n) && n > 0 ? n : undefined
}
export function local(observe?: (event: Entry) => void, model = process.env.NEWS_AGENT_MODEL) {
  const env = process.env
  const tools = webTools(env.SERPER_API_KEY ?? '', env.AGENT_TOOLS)
  const instructions = tools.length
    ? researchRules
    : [
        'You are Schagent. Answer directly in the requested language and format. No external tools are available.',
      ]
  return new Agent({
    model: configured(model),
    steps: positive(env.AGENT_MAX_STEPS),
    calls: positive(env.AGENT_MAX_TOOL_CALLS),
    ms: positive(env.AGENT_MAX_TURN_MS),
    tools,
    instructions: [...instructions, ({ date }) => 'Current UTC date: ' + date],
    observe,
  })
}
