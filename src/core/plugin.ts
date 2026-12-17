import { Agent, type AgentOptions } from './engine.js'
import { PublicError } from './session.js'

export type AgentPlugin = (context: {
  argv: readonly string[]
  createAgent: (options: AgentOptions) => Agent
}) => Promise<string>

type PluginLoader = () => Promise<AgentPlugin>

export class PluginHost {
  #loaders = new Map<string, PluginLoader>()

  register(name: string, load: PluginLoader) {
    if (!name || this.#loaders.has(name)) throw new PublicError('Missing or duplicate plugin name')
    this.#loaders.set(name, load)
    return this
  }

  list() {
    return [...this.#loaders.keys()]
  }

  async run(name: string, argv: readonly string[]) {
    const load = this.#loaders.get(name)
    if (!load) throw new PublicError('Unknown plugin')
    const plugin = await load()
    // Ownership is per invocation, including concurrent calls of the same plugin.
    const agents: Agent[] = []
    const createAgent = (options: AgentOptions) => {
      const agent = new Agent(options)
      agents.push(agent)
      return agent
    }
    try {
      return await plugin({ argv, createAgent })
    } finally {
      for (const agent of agents) agent.dispose()
    }
  }
}
