import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { codexInventory } from '../../lib/types/domain/mcp/codex.js'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'panel-codex-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const home = join(root, 'custom-home'), repo = join(root, 'repo'), cwd = join(repo, 'sub')
  for (const dir of [home, join(repo, '.git'), ...[root, repo, cwd].map(d => join(d, '.codex'))]) {
    await mkdir(dir, { recursive: true })
  }
  return { root, home, repo, cwd, user: join(home, 'config.toml'), project: join(repo, '.codex/config.toml'), local: join(cwd, '.codex/config.toml') }
}

test('Codex reads only layer declarations and never exports command, URL, auth, arguments or headers', async t => {
  const { root, home, repo, cwd, user, project, local } = await fixture(t)
  const text = `[projects."${repo}"]
trust_level = "untrusted"
[mcp_servers."name.with.dots"]
command = "secret-executable"
args = ["secret-arg"]
env = { TOKEN = "secret-env" }
enabled = false
`
  await writeFile(user, text)
  await writeFile(project, '[mcp_servers."name.with.dots"]\nurl="https://secret-url"\nhttp_headers={ Authorization="secret-header" }\nbearer_token_env_var="secret-key"')
  await writeFile(local, 'mcp_servers = { "name.with.dots" = { enabled = true } }')
  await writeFile(join(root, '.codex/config.toml'), '[mcp_servers.outside]')
  const data = await codexInventory(cwd, home)
  assert.equal(data.trust, 'untrusted')
  assert.equal(data.checked, 3)
  assert.deepEqual(data.issues, [])
  assert.deepEqual(data.rows.map(r => [r.source, r.transport, r.enabled]), [
    ['user', 'stdio', 'off'], ['cwd', 'unknown', 'on'], ['ancestor', 'HTTP', 'unspecified'],
  ])
  assert.ok(data.rows.every(row => row.repeated && row.name === 'name.with.dots'))
  assert.doesNotMatch(JSON.stringify(data), /secret|outside/u)
  assert.equal(await readFile(user, 'utf8'), text)
  await writeFile(user, text.replace('untrusted', 'trusted'))
  assert.equal((await codexInventory(cwd, home)).trust, 'trusted')
})

test('invalid files do not hide other layers or leak parser snippets', async t => {
  const { cwd, home, user, local, project } = await fixture(t)
  await writeFile(user, '[mcp_servers.bad]\nurl = "secret')
  await writeFile(local, 'mcp_servers = []')
  await writeFile(project, '[mcp_servers.bad]\ncommand="secret"\nurl="secret"\nenabled="secret"')
  const result = await codexInventory(cwd, home)
  assert.deepEqual(result.issues.map(i => i.reason), ['syntax', 'shape'])
  assert.equal(result.rows[0].enabled, 'invalid')
  assert.equal(result.rows[0].transport, 'invalid')
  assert.doesNotMatch(JSON.stringify(result), /secret/u)
})

test('no implicit workspace, duplicate user path, oversized file or redirected project reads', async t => {
  const { home, cwd, local, project, user } = await fixture(t)
  assert.deepEqual(await codexInventory(undefined, home), { trust: 'unknown', checked: 1, rows: [], issues: [] })
  await writeFile(user, 'mcp_servers.only = {command="fixture"}')
  await symlink(user, local)
  await writeFile(project, ' '.repeat(2 * 1024 * 1024 + 1))
  const result = await codexInventory(cwd, home)
  assert.deepEqual(result.issues.map(i => i.reason), ['link', 'size'])
  assert.equal(result.rows.length, 1)
  assert.equal((await codexInventory(cwd, join(cwd, '.codex'))).checked, 2)
})
