import { PluginHost } from '../core/plugin.js'

export function builtins() {
  return new PluginHost().register('harness-bench', async () => {
    const { harnessBench } = await import('./harness-bench/index.js')
    return harnessBench
  })
}
