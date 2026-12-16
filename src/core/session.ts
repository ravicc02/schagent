export type Invocation = { id: string; name: string; args: string }
export type Reply = { text: string; calls: Invocation[]; reasoning?: string }
export type Message =
  | { role: 'user' | 'system'; text: string }
  | ({ role: 'assistant' } & Reply)
  | { role: 'tool'; call: Invocation; text: string; started: number }
export type Entry = { turn: number; step: number; at: number } & (
  Message | { role: 'end'; state: 'done' | 'cancelled' | 'failed' }
)
export class Journal {
  #log: Entry[] = []
  constructor(private notify?: (item: Entry) => void) {}
  get events() {
    return structuredClone(this.#log)
  }
  write(entry: Entry) {
    this.#log.push(structuredClone(entry))
    this.notify?.(structuredClone(entry))
  }
  get turns() {
    const index = new Map<number, { steps: number; state: string }>()
    for (const item of this.#log)
      index.set(item.turn, { steps: item.step, state: item.role === 'end' ? item.state : 'active' })
    return index
  }
  history(): Message[] {
    const completed = new Set(
      [...this.turns]
        .filter(([, v]) => v.state === 'done')
        .slice(-8)
        .map(([k]) => k),
    )
    return this.events.filter(
      (e): e is Entry & Message => completed.has(e.turn) && e.role !== 'end' && e.role !== 'system',
    )
  }
}
export type Action = {
  name: string
  description: string
  parameters: object
  execute: (input: unknown, signal: AbortSignal) => Promise<unknown>
}
export type Model = (
  messages: Message[],
  actions: Omit<Action, 'execute'>[],
  signal: AbortSignal,
) => Promise<Reply>
export class PublicError extends Error {}
