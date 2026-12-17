import { assemble, type Section } from './context.js'
import {
  Journal,
  PublicError,
  type Action,
  type Entry,
  type Message,
  type Model,
  type Invocation,
} from './session.js'

export class Scope {
  #actions = new Map<string, Action>()
  constructor(inherited?: Scope) {
    if (inherited) this.#actions = new Map(inherited.#actions)
  }
  register(...actions: Action[]) {
    for (const action of actions) this.#actions.set(action.name, action)
    return this
  }
  catalog() {
    return [...this.#actions.values()].map(({ name, description, parameters }) => ({
      name,
      description,
      parameters,
    }))
  }
  async invoke(
    call: Invocation,
    signal: AbortSignal,
    seen: Set<string>,
    allowed: boolean,
  ): Promise<Message> {
    const started = Date.now()
    let text: string
    try {
      if (!allowed) throw new PublicError('Tool budget exhausted. Answer now.')
      const action = this.#actions.get(call.name)
      if (!action) throw new PublicError('Unknown tool')
      const input = JSON.parse(call.args)
      const key = call.name + JSON.stringify(input)
      if (seen.has(key))
        throw new PublicError('Already returned. Use the previous result or change the arguments.')
      text = JSON.stringify(await action.execute(input, signal))
      seen.add(key)
    } catch (error) {
      signal.throwIfAborted()
      text = JSON.stringify({
        error:
          error instanceof PublicError
            ? error.message
            : 'Invalid arguments or tool execution failed',
      })
    }
    return { role: 'tool', text, started, call }
  }
}

export type AgentOptions = {
  tools?: readonly Action[]
  model: Model
  scope?: Scope
  instructions?: Section[]
  variables?: Record<string, string>
  steps?: number
  calls?: number
  ms?: number
  observe?: (e: Entry) => void
  reviewPrompt?: string
}
export class Agent {
  readonly journal: Journal
  readonly scope: Scope
  #tail = Promise.resolve()
  #current?: AbortController
  #closed = false
  constructor(private settings: AgentOptions) {
    this.scope = new Scope(settings.scope).register(...(settings.tools ?? []))
    this.journal = new Journal(settings.observe)
  }
  ask(text: string) {
    const result = this.#tail.then(() => this.drive(text))
    this.#tail = result.then(
      () => {},
      () => {},
    )
    return result
  }
  idle() {
    return this.#tail
  }
  useModel(model: Model) {
    this.settings = { ...this.settings, model }
  }
  cancel() {
    this.#current?.abort()
  }
  dispose() {
    this.#closed = true
    this.cancel()
  }
  private async drive(text: string) {
    if (this.#closed || !text.trim()) throw new PublicError('Closed session or empty input')
    const {
      steps = 14,
      calls = 16,
      ms = 150000,
      model,
      instructions = [],
      reviewPrompt,
    } = this.settings
    const turn = this.journal.turns.size + 1
    const deadline = Date.now() + ms
    this.#current = new AbortController()
    const signal = AbortSignal.any([this.#current.signal, AbortSignal.timeout(ms)])
    const history = this.journal.history()
    let step = 0,
      remaining = calls
    let closing = false
    const seen = new Set<string>()
    const record = (message: Message) => {
      this.journal.write({ ...message, turn, step, at: Date.now() })
      history.push(message)
    }
    const finish = (state: 'done' | 'cancelled' | 'failed') =>
      this.journal.write({ role: 'end', state, turn, step, at: Date.now() })
    try {
      const system: Message = {
        role: 'system',
        text: assemble(instructions, {
          ...this.settings.variables,
          turn: String(turn),
          date: new Date().toISOString().slice(0, 10),
        }),
      }
      if (system.text) {
        this.journal.write({ ...system, turn, step, at: Date.now() })
        history.unshift(system)
      }
      record({ role: 'user', text })
      while (step < steps) {
        signal.throwIfAborted()
        step++
        const tools =
          !closing && step < steps && remaining > 0 && deadline - Date.now() > 18000
            ? this.scope.catalog()
            : []
        const finalizing = !tools.length && step > 1
        if (finalizing) {
          record({
            role: 'system',
            text: closing
              ? 'Additional tool requests were declined. Respond now with a text answer only, using the evidence already available.'
              : 'Tool use has ended. Give the final answer now using available evidence, noting uncertainties. Do not call more tools.',
          })
        }
        const response = await model(history, tools, signal)
        signal.throwIfAborted()
        record({ ...response, role: 'assistant' })
        if (!response.calls.length) {
          if (!response.text.trim()) throw new PublicError('Empty model response')
          if (
            !finalizing &&
            reviewPrompt &&
            seen.size &&
            step < steps &&
            deadline - Date.now() > 20000
          ) {
            step++
            record({
              role: 'system',
              text: reviewPrompt,
            })
            try {
              const checked = await model(history, [], signal)
              if (checked.text.trim() && !checked.calls.length) {
                record({ ...checked, role: 'assistant' })
                finish('done')
                return checked.text.trim()
              }
            } catch {
              if (this.#current.signal.aborted) signal.throwIfAborted()
            }
          }
          finish('done')
          return response.text.trim()
        }
        if (
          response.calls.length > 32 ||
          (!tools.length && (!finalizing || closing || step >= steps))
        )
          throw new PublicError('Model exceeded turn budget')
        // Pair every declined call with its id before the single remaining recovery attempt.
        if (finalizing) closing = true
        for (const call of response.calls) {
          signal.throwIfAborted()
          record(await this.scope.invoke(call, signal, seen, !closing && remaining-- > 0))
        }
      }
      throw new PublicError('Step limit')
    } catch (error) {
      finish(signal.aborted ? 'cancelled' : 'failed')
      throw error
    } finally {
      this.#current = undefined
    }
  }
}
export class Fleet extends Map<string, Agent> {
  open(id: string, settings: AgentOptions) {
    if (this.has(id)) throw new PublicError('Session already exists')
    const agent = new Agent(settings)
    this.set(id, agent)
    return agent
  }
  override delete(id: string) {
    this.get(id)?.dispose()
    return super.delete(id)
  }
  override clear() {
    for (const id of this.keys()) this.delete(id)
  }
}
