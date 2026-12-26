// Developer probe only. Read the installed declaration without executing host code.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { isPreview, previews, isTarget, targets } from '../lib/types/domain/backends.js'

const root = process.argv[2] ?? 'node_modules/@deepseek-harness-tui/dsh-tui'
const read = file => readFile(join(root, file), 'utf8')
const pkg = JSON.parse(await read('package.json'))
if (pkg.name !== '@deepseek-harness-tui/dsh-tui') throw new Error('Expected a dsh-tui package directory')
const types = await read('lib/types/dsh-adapter/backends.generated.d.ts')
const header = types.match(/\* (\d+) backend manifest\(s\)[^\n]+\n \* ([a-z0-9, -]+)\./u)
if (!header) throw new Error('Cannot identify generated backend list. Check the host declaration format.')
const ids = header[2].split(', ')
if (new Set(ids).size !== Number(header[1]) || ids.length !== Number(header[1])) {
  throw new Error('Incomplete or duplicate backend list')
}
// The default DSH adapter is outside the generated list.
const matrix = ['dsh', ...ids].map(id => ({
  id, name: isTarget(id) ? targets[id] : isPreview(id) ? previews[id].name : undefined,
  adapter: isTarget(id) ? 'implemented' : isPreview(id) ? 'skill files only' : 'unclassified',
}))
console.log(JSON.stringify({ version: pkg.version, matrix }, null, 2))
if (matrix.some(row => row.adapter === 'unclassified')) process.exitCode = 1
