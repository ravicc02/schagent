import { readdirSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
const tests = readdirSync('tests')
  .filter((n) => n.endsWith('.test.ts'))
  .map((n) => 'tests/' + n)
if (!tests.length) throw new Error('No tests found')
process.exitCode =
  spawnSync(process.execPath, ['--import', 'tsx', '--test', ...tests], { stdio: 'inherit' })
    .status ?? 1
