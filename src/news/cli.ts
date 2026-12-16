import { command } from './archive.js'
import { load } from '../setup.js'
import { PublicError } from '../core/session.js'
load()
const stop = new AbortController()
process.once('SIGINT', () => stop.abort())
try {
  console.log(
    (await command(process.argv.slice(2), stop.signal, (id) => console.error('采集', id))).text,
  )
} catch (e) {
  console.error(e instanceof PublicError ? e.message : '任务取消或参数错误')
  process.exitCode = 1
}
