import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { antigravityInventory } from '../../lib/types/domain/mcp/antigravity.js'

async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'panel-agy-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const dir = join(home, '.gemini/config')
  await mkdir(dir, { recursive: true })
  return { home, path: join(dir, 'mcp_config.json') }
}

test('agy 1.6.4: explicit disabled is inverted, private fields and unrelated settings stay out of the view', async t => {
  const { home, path } = await fixture(t)
  const text = JSON.stringify({ mcpServers: {
    api: { disabled: false, serverUrl: 'https://private-host', headers: { Authorization: 'private-header' } },
    local: { disabled: true, command: 'private-bin', args: ['private-arg'], env: { KEY: 'private-env' } },
    partial: { command: 'private-bin', enabled: false },
    mixed: { command: 'private-bin', serverUrl: 'private-host', disabled: 'false' },
    broken: null,
  }, other: 'private-data' })
  await writeFile(path, text)
  const data = await antigravityInventory(home)
  assert.deepEqual(data.issues, [])
  assert.deepEqual(data.rows.map(r => [r.name, r.transport, r.enabled]), [
    ['api', 'HTTP', 'on'], ['local', 'stdio', 'off'], ['partial', 'stdio', 'defaultOn'],
    ['mixed', 'invalid', 'invalid'], ['broken', 'invalid', 'invalid'],
  ])
  assert.ok(data.rows.every(row => row.source === 'user' && row.path === path))
  assert.doesNotMatch(JSON.stringify(data), /private-/u)
  assert.equal(await readFile(path, 'utf8'), text)
})

test('agy: missing, empty, malformed, unreadable and oversized inputs remain distinct', async t => {
  const { home, path } = await fixture(t)
  const empty = { checked: 1, rows: [], issues: [] }
  assert.deepEqual(await antigravityInventory(home), empty)
  await writeFile(path, '{"mcpServers":{}}')
  assert.deepEqual(await antigravityInventory(home), empty)
  for (const [input, reason] of [['{"mcpServers":[]}', 'shape'], ['{"private-data"', 'syntax'],
    [Buffer.from([0xff]), 'read'], [' '.repeat(2 * 1024 * 1024 + 1), 'size']]) {
    await writeFile(path, input)
    assert.deepEqual(await antigravityInventory(home), { ...empty, issues: [{ path, source: 'user', reason }] })
  }
})
