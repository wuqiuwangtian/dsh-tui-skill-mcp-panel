import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile, symlink, lstat } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { nativeAccess, commitNative } from '../../lib/types/domain/mcp/native-write.js'
import { codexInventory } from '../../lib/types/domain/mcp/codex.js'
import { antigravityInventory } from '../../lib/types/domain/mcp/antigravity.js'
import { patchFingerprint } from '../../lib/types/domain/mcp/write.js'

const add = { kind: 'add', name: 'local-test', command: 'node', args: ['a "quoted" 中文', 'c:\\path', 'private-arg'] }
const http = { kind: 'add', name: 'sample', url: 'https://example.org/mcp' }
const toggle = { kind: 'toggle', name: add.name }
const undo = { kind: 'undo' }

async function fixture(t, target, empty = false) {
  const home = await mkdtemp(join(tmpdir(), 'panel-managed-'))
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
  const cwd = join(home, 'project')
  await mkdir(join(cwd, '.git'), { recursive: true })
  const access = () => nativeAccess(target)
  const path = (await access()).path
  assert.ok(path.startsWith(home + '/'))
  const dir = join(panel, 'native-mcp', target, patchFingerprint(path))
  const original = target === 'codex' ?
    '# 中文\r\n[mcp_servers.other]\r\ncommand = "private-bin"\r\nenabled = true # preserve' :
    '{ "other": 1.023000, "mcpServers": { "other" : {"command":"private-bin","disabled":false} } }'
  if (!empty) {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, original, { mode: 0o640 })
  }
  const read = () => readFile(path, 'utf8')
  const commit = async (action, expected, current = () => true) => commitNative(target, cwd, expected ?? await access(), action, current)
  const inventory = () => target === 'codex' ? codexInventory(cwd) : antigravityInventory()
  return { home, dir, cwd, path, read, original, access, commit, inventory }
}

for (const target of ['codex', 'acp-agy']) {
  test(target + ': no takeover, exact undo, private backup and cold ownership', async t => {
    const { dir, path, read, original, access, commit, inventory } = await fixture(t, target)
    await assert.rejects(commit({ ...add, name: 'other' }), /同名/)
    await assert.rejects(commit({ ...toggle, name: 'other' }), /修改/)
    assert.equal(await read(), original)
    await commit(add)
    const disabled = await read()
    assert.ok(disabled.includes(target === 'codex' ? original : '"other": 1.023000'))
    assert.equal((await lstat(path)).mode & 0o777, 0o640)
    assert.deepEqual((await access()).managed, [add.name])
    assert.equal((await inventory()).rows.find(r => r.name === add.name).enabled, 'off')
    const meta = await readFile(join(dir, 'state.json'), 'utf8')
    assert.doesNotMatch(meta, /private-bin|private-arg/)
    const backup = join(dir, JSON.parse(meta).base.undo.backup)
    assert.equal(await readFile(backup, 'utf8'), original)
    assert.equal((await lstat(backup)).mode & 0o777, 0o600)
    await commit(toggle)
    assert.equal((await inventory()).rows.find(r => r.name === add.name).enabled, 'on')
    await commit(undo)
    assert.equal(await read(), disabled)
    await assert.rejects(commit(undo))
    await commit(http)
    assert.deepEqual((await access()).managed, [add.name, http.name])
    await commit(undo)
    assert.equal(await read(), disabled)
    assert.deepEqual((await access()).managed, [add.name])
    await commit(toggle)
  })

  test(target + ': preserve empty file on undo, even after restart', async t => {
    const { path, read, commit, inventory } = await fixture(t, target)
    await writeFile(path, '')
    assert.deepEqual((await inventory()).issues, [])
    await commit(http)
    assert.equal((await inventory()).rows[0].enabled, 'off')
    await commit(undo)
    assert.equal(await read(), '')
  })

  test(target + ': first file, duplicate confirmation, original absence restored', async t => {
    const { path, commit, access } = await fixture(t, target, true)
    const initial = await access()
    const results = await Promise.allSettled([commit(add, initial), commit(add, initial)])
    assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
    assert.equal((await lstat(path)).mode & 0o777, 0o600)
    await commit(undo)
    await assert.rejects(lstat(path), { code: 'ENOENT' })
    assert.deepEqual((await access()).managed, [])
  })

  test(target + ': outside edits invalidate preview, changed owner and undo', async t => {
    const { path, read, access, commit } = await fixture(t, target)
    await commit(add)
    const preview = await access()
    const external = (await read()).replace('private-arg', 'external-arg')
    await writeFile(path, external)
    await assert.rejects(commit(toggle, preview), /变化/)
    assert.deepEqual((await access()).managed, [])
    assert.equal((await access()).undo, undefined)
    await assert.rejects(commit(toggle))
    await assert.rejects(commit(undo))
    assert.equal(await read(), external)
  })

  test(target + ': symlink, invalid request, stale binding and damaged backup fail closed', async t => {
    const { dir, path, read, original, access, commit } = await fixture(t, target)
    for (const action of [{ ...http, url: 'https://user:secret@host' }, { ...add, name: '__proto__' }, { ...add, name: 'a.b' }]) {
      await assert.rejects(commit(action))
    }
    let checks = 0
    await assert.rejects(commit(add, await access(), () => ++checks < 4))
    assert.equal(await read(), original)
    await commit(add)
    const saved = await read()
    const metadata = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'))
    const backup = join(dir, metadata.base.undo.backup)
    await writeFile(backup, 'modified')
    await assert.rejects(commit(undo), /备份/)
    assert.equal(await read(), saved)
    await rm(path)
    await symlink(backup, path)
    await assert.rejects(access(), /链接/)
    assert.equal(await read(), 'modified')
  })

  test(target + ': metadata cannot turn undo into deleting an existing file or restoring a different backup', async t => {
    const { dir, commit, read } = await fixture(t, target)
    await commit(add)
    const saved = await read()
    const record = join(dir, 'state.json')
    const metadata = JSON.parse(await readFile(record, 'utf8'))
    metadata.base.undo.before = 'missing'
    await writeFile(record, JSON.stringify(metadata))
    await assert.rejects(commit(undo), /受管记录/)
    metadata.base.undo.before = patchFingerprint(target === 'codex' ? '# wrong' : '{}')
    await writeFile(join(dir, metadata.base.undo.backup), target === 'codex' ? '# wrong' : '{}')
    await writeFile(record, JSON.stringify(metadata))
    await assert.rejects(commit(undo), /受管记录/)
    assert.equal(await read(), saved)
  })

  test(target + ': interrupted ledger recognizes exact before/after only', async t => {
    const { dir, read, original, path, access, commit } = await fixture(t, target)
    await commit(add)
    const record = join(dir, 'state.json')
    const { base } = JSON.parse(await readFile(record, 'utf8'))
    const pending = { before: patchFingerprint(original), after: patchFingerprint(await read()), next: base }
    await writeFile(record, JSON.stringify({ version: 1, base: { owners: {} }, pending }))
    assert.deepEqual((await access()).managed, [add.name])
    await writeFile(path, original)
    assert.deepEqual((await access()).managed, [])
    await writeFile(path, original + ' ')
    await assert.rejects(access(), /中断/)
    assert.ok((await readdir(dir)).includes('state.json'))
  })
}

test('Codex: a project declaration appearing after preview blocks the user change', async t => {
  const { cwd, commit, access, read, original } = await fixture(t, 'codex')
  const expected = await access()
  await mkdir(join(cwd, '.codex'))
  await writeFile(join(cwd, '.codex/config.toml'), '[mcp_servers.local-test]\nenabled = true')
  await assert.rejects(commit(add, expected), /项目存在同名/)
  assert.equal(await read(), original)
})

test('Antigravity: ambiguous JSON cannot be rewritten', async t => {
  const { path, access } = await fixture(t, 'acp-agy')
  await writeFile(path, '{"mcpServers":{},"mcpServers":{}}')
  await assert.rejects(access(), /重复键/)
})

for (const target of ['codex', 'acp-agy']) {
  test(target + ': rename and switch transport, undo restores exact enabled row and ownership', async t => {
    const { read, access, commit, inventory, dir } = await fixture(t, target)
    await commit(add)
    await commit(toggle)
    const active = await read()
    const edit = { kind: 'edit', name: add.name, newName: 'renamed', url: http.url }
    await commit(edit)
    const data = await inventory()
    assert.equal(data.rows.find(r => r.name === 'renamed').enabled, 'off')
    assert.equal(data.rows.find(r => r.name === 'renamed').transport, 'HTTP')
    assert.ok(!data.rows.some(r => r.name === add.name))
    assert.deepEqual((await access()).managed, ['renamed'])
    assert.deepEqual((await access()).undo, { kind: 'edit', name: add.name, newName: 'renamed' })
    assert.doesNotMatch(await readFile(join(dir, 'state.json'), 'utf8'), /private-arg|example.org/)
    await commit(undo)
    assert.equal(await read(), active)
    assert.deepEqual((await access()).managed, [add.name])
    await commit(edit)
    await commit({ kind: 'edit', name: 'renamed', command: 'node', args: [] })
    assert.equal((await inventory()).rows.find(r => r.name === 'renamed').transport, 'stdio')
    await commit(undo)
    assert.equal((await inventory()).rows.find(r => r.name === 'renamed').transport, 'HTTP')
  })

  test(target + ': keep omitted fields, clear args explicitly, reject no-op and name collisions', async t => {
    const { read, commit, access } = await fixture(t, target)
    await commit(add)
    const original = await read()
    const edit = { kind: 'edit', name: add.name }
    await assert.rejects(commit(edit), /没有变化/)
    await assert.rejects(commit({ ...edit, newName: 'other' }), /同名/)
    await assert.rejects(commit({ ...edit, newName: '__proto__' }), /名称/)
    await assert.rejects(commit({ ...edit, name: 'other', command: 'replace' }), /外部修改/)
    await assert.rejects(commit({ kind: 'delete', name: 'other' }), /外部修改/)
    assert.equal(await read(), original)
    await commit({ ...edit, command: 'other-bin' })
    assert.match(await read(), /private-arg/)
    await commit({ ...edit, args: [] })
    assert.doesNotMatch(await read(), /private-arg/)
    assert.match(await read(), /other-bin/)
    await commit({ ...edit, newName: 'new-id' })
    assert.deepEqual((await access()).managed, ['new-id'])
    await commit(undo)
    assert.deepEqual((await access()).managed, [add.name])
  })

  test(target + ': remove first, middle, last and only row without disturbing neighbors, undo after reload', async t => {
    const { read, access, commit, inventory } = await fixture(t, target, true)
    await commit(add)
    await commit(http)
    await commit({ ...http, name: 'third' })
    for (const name of [http.name, 'third', add.name]) {
      const before = await read()
      await commit({ kind: 'delete', name })
      assert.ok(!(await inventory()).rows.some(r => r.name === name))
      assert.ok(!(await access()).managed.includes(name))
      assert.deepEqual((await access()).undo, { kind: 'delete', name })
      await commit(undo)
      assert.equal(await read(), before)
      assert.ok((await access()).managed.includes(name))
    }
    for (const name of [add.name, http.name, 'third']) await commit({ kind: 'delete', name })
    assert.equal((await inventory()).rows.length, 0)
    await commit(undo)
    assert.deepEqual((await access()).managed, ['third'])
  })

  test(target + ': stale edits, external changes before delete, and reuse of a deleted name block writes', async t => {
    const { path, read, access, commit, original } = await fixture(t, target)
    await commit(add)
    const snapshot = await access()
    const remove = { kind: 'delete', name: add.name }
    const changed = (await read()).replace('private-arg', 'outside')
    await writeFile(path, changed)
    await assert.rejects(commit({ kind: 'edit', name: add.name, command: 'foo' }, snapshot), /变化/)
    await assert.rejects(commit(remove, snapshot), /变化/)
    await assert.rejects(commit(remove), /外部修改/)
    assert.equal(await read(), changed)
    await writeFile(path, original)
    await commit(add)
    await commit(remove)
    const before = await access()
    const reused = target === 'codex' ? original.replace('mcp_servers.other', 'mcp_servers.local-test')
      : original.replace('"other" :', '"local-test" :')
    await writeFile(path, reused)
    await assert.rejects(commit(undo, before), /变化/)
    assert.equal((await access()).undo, undefined)
    assert.equal(await read(), reused)
  })
}

test('Codex checks project conflicts under both names during rename and undo', async t => {
  const { cwd, commit, read } = await fixture(t, 'codex')
  await commit(add)
  const original = await read()
  const project = join(cwd, '.codex/config.toml')
  await mkdir(dirname(project))
  const edit = { kind: 'edit', name: add.name, newName: 'next' }
  await writeFile(project, '[mcp_servers.next]\nenabled = true')
  await assert.rejects(commit(edit), /同名/)
  assert.equal(await read(), original)
  await rm(project)
  await commit(edit)
  const renamed = await read()
  await writeFile(project, '[mcp_servers.next]\nenabled = true')
  await assert.rejects(commit(undo), /同名/)
  assert.equal(await read(), renamed)
})

for (const target of ['codex', 'acp-agy']) {
  test(target + ': pre-edit version 1 add and toggle journals still undo', async t => {
    const { commit, access, dir, read, original } = await fixture(t, target)
    const record = join(dir, 'state.json')
    for (const kind of ['add', 'toggle']) {
      await commit(add)
      const disabled = await read()
      if (kind === 'toggle') await commit(toggle)
      const old = JSON.parse(await readFile(record, 'utf8'))
      delete old.base.undo.kind
      await writeFile(record, JSON.stringify(old))
      assert.equal((await access()).undo.kind, kind)
      await commit(undo)
      assert.equal(await read(), kind === 'add' ? original : disabled)
    }
  })

  test(target + ': delete rejects stale session and cannot be undone using a tampered backup', async t => {
    const { read, access, commit, dir } = await fixture(t, target)
    await commit(add)
    const row = await read()
    const remove = { kind: 'delete', name: add.name }
    let calls = 0
    await assert.rejects(commit(remove, await access(), () => ++calls < 4), /变化/)
    assert.equal(await read(), row)
    await commit(remove)
    const deleted = await read()
    const { base } = JSON.parse(await readFile(join(dir, 'state.json'), 'utf8'))
    await writeFile(join(dir, base.undo.backup), row.replace('private-arg', 'tampered'))
    await assert.rejects(commit(undo), /备份/)
    assert.equal(await read(), deleted)
  })
}
