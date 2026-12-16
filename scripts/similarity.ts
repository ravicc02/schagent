import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'

function source(dir: string) {
  const hash = createHash('sha256')
  const names = readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((p) => /\.tsx?$/.test(p))
    .map((p) => p.replaceAll('\\', '/'))
    .sort()
  if (!names.length) throw new Error('No TypeScript sources under ' + dir)
  const files = names.map((name) => {
    const source = readFileSync(join(dir, name), 'utf8').replaceAll('\r\n', '\n')
    hash.update(name + '\0' + source + '\0')
    const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest)
    const tokens: string[] = [],
      normalized: string[] = []
    function walk(node: ts.Node) {
      const children = node.getChildren(file)
      if (children.length) {
        children.forEach(walk)
        return
      }
      if (
        node.kind === ts.SyntaxKind.EndOfFileToken ||
        node.kind === ts.SyntaxKind.SemicolonToken ||
        !node.getWidth(file) ||
        !ts.isToken(node)
      )
        return
      tokens.push(node.getText(file))
      normalized.push(String(node.kind))
    }
    walk(file)
    return { tokens, normalized }
  })
  return { files, sha256: hash.digest('hex') }
}
type Inventory = ReturnType<typeof source>
function measure(
  main: Inventory,
  reference: Inventory,
  key: 'tokens' | 'normalized',
  width: number,
) {
  function windows(input: string[], visit: (key: string, i: number) => void) {
    for (let i = 0; i + width <= input.length; i++)
      visit(JSON.stringify(input.slice(i, i + width)), i)
  }
  const known = new Set<string>()
  for (const file of reference.files) windows(file[key], (k) => known.add(k))
  let total = 0,
    covered = 0
  for (const file of main.files) {
    const stream = file[key]
    const marks = new Uint8Array(stream.length)
    windows(stream, (k, i) => {
      if (known.has(k)) marks.fill(1, i, i + width)
    })
    covered += marks.reduce((a, b) => a + b, 0)
    total += stream.length
  }
  if (!known.size || !total) throw new Error('Insufficient tokens')
  const percent = (100 * covered) / total
  if (percent >= 20) process.exitCode = 1
  return { key, width, covered, total, percent: Number(percent.toFixed(4)) }
}
const reference = process.argv[2] ?? '../参考项目/agent-harness'
const results = ['src', 'src/core'].map((dir) => {
  const main = source(dir),
    other = source(join(reference, dir))
  return {
    dir,
    mainFiles: main.files.length,
    referenceFiles: other.files.length,
    mainSHA256: main.sha256,
    referenceSHA256: other.sha256,
    metrics: [measure(main, other, 'tokens', 12), measure(main, other, 'normalized', 25)],
  }
})
console.log(JSON.stringify({ typescript: ts.version, thresholdExclusive: 20, results }, null, 2))
