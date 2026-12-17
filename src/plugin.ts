import { PublicError } from './core/session.js'
import { load } from './env.js'
import { builtins } from './plugins/index.js'

const host = builtins()
const [name, ...argv] = process.argv.slice(2)
try {
  if (!name || name === '--list') console.log(host.list().join('\n'))
  else {
    load()
    console.log(await host.run(name, argv))
  }
} catch (error) {
  console.error(error instanceof PublicError ? error.message : 'Plugin execution failed')
  process.exitCode = 1
}
