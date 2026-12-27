import { test } from 'node:test'
import assert from 'node:assert/strict'
import { homedir, tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { mkdir, mkdtemp, rm, writeFile, readFile, symlink, readdir, stat, rename } from 'node:fs/promises'
import { parse } from 'smol-toml'
import { skillPage, toggleExternal, changeGroup, deletionPreview, removeExternal, restoreExternal } from '../../lib/types/domain/skills/external.js'

const current = () => true
const body = '---\nname: same\ndescription: test\n---\nprivate-body'
async function fixture(t) {
  const home = await mkdtemp(join(tmpdir(), 'panel-native-skills-'))
  const env = { ...process.env }
  const panel = join(home, 'panel')
  const overrides = { HOME: home, CODEX_HOME: join(home, 'codex'), SKILL_MCP_PANEL_HOME: panel }
  Object.assign(process.env, overrides)
  t.after(async () => {
    for (const key of Object.keys(overrides)) {
      if (env[key] === undefined) delete process.env[key]
      else process.env[key] = env[key]
    }
    await rm(home, { recursive: true, force: true })
  })
  assert.equal(homedir(), home)
  const cwd = join(home, 'repo')
  const project = join(cwd, '.agents/skills/local/SKILL.md')
  const user = join(home, '.agents/skills/global/SKILL.md')
  const config = join(home, 'codex/config.toml')
  await mkdir(join(cwd, '.git'), { recursive: true })
  await mkdir(dirname(config))
  for (const file of [project, user]) {
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, body)
  }
  return { cwd, home, user, project, config, panel }
}

test('Codex name selectors apply to duplicates, path overrides toggle only one and preserve manual TOML', async t => {
  const { cwd, project, user, config, panel } = await fixture(t)
  const original = '# original\r\n[mcp_servers.a]\r\ncommand = "private-command"\r\n[[skills.config]]\r\nname = "same"\r\nenabled = false'
  await writeFile(config, original)
  const page = await skillPage('codex', cwd)
  assert.deepEqual(page.rows.map(r => r.state), ['off', 'off'])
  assert.doesNotMatch(JSON.stringify(page), /private-body|private-command/)
  await toggleExternal(page, page.rows[0], current)
  const enabled = await skillPage('codex', cwd)
  assert.deepEqual(enabled.rows.map(r => r.state), ['on', 'off'])
  assert.equal(parse(await readFile(config, 'utf8')).skills.config[1].path, project)
  await assert.rejects(toggleExternal(page, page.rows[0], current), /变化/)
  await toggleExternal(enabled, enabled.rows[0], current)
  assert.equal(await readFile(config, 'utf8'), original)
  for (const file of [project, user]) assert.equal(await readFile(file, 'utf8'), body)
  const backups = join(panel, 'native-skills/codex-backups')
  for (const file of await readdir(backups)) assert.equal((await stat(join(backups, file))).mode & 0o777, 0o600)
})

test('Codex config conflicts, project overrides and stale bindings block changes', async t => {
  const { cwd, config } = await fixture(t)
  const page = await skillPage('codex', cwd)
  await assert.rejects(toggleExternal(page, page.rows[0], () => false))
  await writeFile(config, '# outside')
  await assert.rejects(toggleExternal(page, page.rows[0], current))
  await mkdir(join(cwd, '.codex'))
  await writeFile(join(cwd, '.codex/config.toml'), '[[skills.config]]\nname = "same"\nenabled = true')
  const blocked = await skillPage('codex', cwd)
  assert.equal(blocked.policyVersion, undefined)
  await assert.rejects(toggleExternal(blocked, blocked.rows[0], current))
  assert.equal(await readFile(config, 'utf8'), '# outside')
})

test('Antigravity physical disable is visible to Codex, cannot overwrite a replacement', async t => {
  const { cwd, project } = await fixture(t)
  const page = await skillPage('acp-agy', cwd)
  await toggleExternal(page, page.rows[0], current)
  const passive = await skillPage('codex', cwd)
  assert.equal(passive.rows[0].state, 'disabled')
  await assert.rejects(toggleExternal(passive, passive.rows[0], current))
  const disabled = await skillPage('acp-agy', cwd)
  await writeFile(project, 'outside')
  await assert.rejects(toggleExternal(disabled, disabled.rows[0], current))
  assert.equal(await readFile(project, 'utf8'), 'outside')
  assert.equal(await readFile(project + '.disabled', 'utf8'), body)
  assert.ok((await skillPage('acp-agy', cwd)).rows.filter(r => r.file.startsWith(project)).every(r => !r.version))
})

test('group membership is path-, backend- and workspace-scoped; stale state cannot overwrite it', async t => {
  const { cwd, home } = await fixture(t)
  const page = await skillPage('codex', cwd)
  await changeGroup(page, page.rows[1], 'work', current)
  await assert.rejects(changeGroup(page, page.rows[1], 'second', current))
  const after = await skillPage('codex', cwd)
  assert.deepEqual(after.rows.map(r => r.groups), [[], ['work']])
  assert.deepEqual((await skillPage('acp-agy', cwd)).rows[1].groups, [])
  const other = join(home, 'other')
  await mkdir(other)
  assert.deepEqual((await skillPage('codex', other)).rows[0].groups, [])
  await changeGroup(after, after.rows[1], 'work', current)
  assert.deepEqual((await skillPage('codex', cwd)).rows[1].groups, [])
})

for (const target of ['codex', 'acp-agy']) {
  test(target + ': restore refuses a replacement skill root even after refresh', async t => {
    const { cwd, project } = await fixture(t)
    const page = await skillPage(target, cwd)
    const row = page.rows[0]
    await removeExternal(page, row, await deletionPreview(page, row, current), current)
    const deleted = await skillPage(target, cwd)
    const root = dirname(dirname(project))
    await rename(root, root + '-old')
    await mkdir(root)
    for (const snapshot of [deleted, await skillPage(target, cwd)]) {
      await assert.rejects(restoreExternal(snapshot, current), /目录已变化/)
      assert.deepEqual(await readdir(root), [])
    }
    await rm(root, { recursive: true })
    await rename(root + '-old', root)
    await restoreExternal(deleted, current)
    assert.equal(await readFile(project, 'utf8'), body)
  })

  test(target + ': delete checks scripts, restore is isolated and never overwrites', async t => {
    const { cwd, project } = await fixture(t)
    const dir = dirname(project)
    const asset = join(dir, 'helper.sh')
    await writeFile(asset, 'one')
    const page = await skillPage(target, cwd)
    const row = page.rows[0]
    const first = await deletionPreview(page, row, current)
    await writeFile(asset, 'two')
    await assert.rejects(removeExternal(page, row, first, current))
    await removeExternal(page, row, await deletionPreview(page, row, current), current)
    await assert.rejects(stat(dir), { code: 'ENOENT' })
    const deleted = await skillPage(target, cwd)
    assert.equal(deleted.undo.dir, dir)
    assert.equal((await skillPage(target === 'codex' ? 'acp-agy' : 'codex', cwd)).undo, undefined)
    await mkdir(dir)
    await assert.rejects(restoreExternal(deleted, current), /占用/)
    await rm(dir, { recursive: true })
    await restoreExternal(deleted, current)
    assert.equal(await readFile(asset, 'utf8'), 'two')
    assert.equal(await readFile(project, 'utf8'), body)
    await assert.rejects(restoreExternal(deleted, current))
  })
}

test('links and changed recycle contents are read-only', async t => {
  const { cwd, project, home } = await fixture(t)
  const outside = join(home, 'outside')
  await mkdir(outside)
  await writeFile(join(outside, 'SKILL.md'), body)
  await symlink(outside, join(dirname(dirname(project)), 'alias'))
  const page = await skillPage('acp-agy', cwd)
  const alias = page.rows.find(row => row.file.includes('/alias/'))
  assert.equal(alias.version, undefined)
  await assert.rejects(toggleExternal(page, alias, current))
  const row = page.rows.find(r => r.file === project)
  await removeExternal(page, row, await deletionPreview(page, row, current), current)
  const deleted = await skillPage('acp-agy', cwd)
  await writeFile(join(deleted.scope, 'trash', deleted.undo.batch, 'bundle/SKILL.md'), 'changed')
  await assert.rejects(restoreExternal(deleted, current), /变化/)
})

test('skill names are independent of group limits and actions require a row from this view', async t => {
  const { cwd, project, config } = await fixture(t)
  const name = 'a'.repeat(64)
  await writeFile(project, body.replace('same', name))
  const page = await skillPage('codex', cwd)
  const other = await skillPage('acp-agy', cwd)
  const row = page.rows.find(item => item.file === project)
  assert.equal(row.name, name)
  await assert.rejects(changeGroup(page, row, name, current))
  await assert.rejects(toggleExternal(page, other.rows.find(item => item.file === project), current))
  await assert.rejects(stat(config), { code: 'ENOENT' })
  await writeFile(project, body.replace('description: test', 'description: ""'))
  assert.equal((await skillPage('codex', cwd)).rows.find(item => item.file === project).version, undefined)
})

test('description preview is bounded, body stays private and misleading paths are read-only', async t => {
  const { cwd, project } = await fixture(t)
  await writeFile(project, body.replace('description: test', 'description: ' + 'a'.repeat(5100)))
  const deceptive = join(dirname(dirname(project)), 'same\u202ename', 'SKILL.md')
  await mkdir(dirname(deceptive))
  await writeFile(deceptive, body)
  const page = await skillPage('codex', cwd)
  assert.equal(page.rows.find(row => row.file === project).description.length, 4096)
  assert.ok(!JSON.stringify(page).includes('private-body'))
  assert.equal(page.rows.find(row => row.file === deceptive).version, undefined)
})
