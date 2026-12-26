import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isPreview, inventory, isTarget, sessionInfo, skillLocation } from '../../lib/types/domain/backends.js'

test('backend identity fails closed on disagreement, missing services or unknown IDs', () => {
  assert.equal(sessionInfo({}, true).id, 'dsh')
  assert.equal(sessionInfo({}, false).id, 'unknown')
  assert.equal(isTarget('__proto__'), false)
  const channel = { sessionRef: { backendId: 'codex', sessionId: 'one' }, backendCapabilities: { backendId: 'dsh', commands: ['mcp'] } }
  const conflict = sessionInfo(channel, true)
  assert.equal(conflict.conflict, true)
  assert.equal(conflict.id, 'unknown')
  assert.equal(conflict.hasMcp, false)
  channel.backendCapabilities.backendId = 'codex'
  const current = sessionInfo(channel, true)
  assert.equal(current.id, 'codex')
  assert.equal(current.hasMcp, true)
  for (const patch of [{ cwd: '/tmp' }, { agentBindingGeneration: 2 }, { sessionRef: { backendId: 'codex', sessionId: 'two' } }]) {
    assert.notEqual(sessionInfo({ ...channel, ...patch }, true).binding, current.binding)
  }
  assert.equal(sessionInfo({ backendCapabilities: { backendId: 'custom' } }, true).id, 'custom')
})

test('external inventory isolates roots, keeps names distinct and collapses aliases by real file', async t => {
  const root = await mkdtemp(join(tmpdir(), 'panel-inventory-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const home = join(root, 'home'), repo = join(root, 'repo'), cwd = join(repo, 'sub')
  await mkdir(join(repo, '.git'), { recursive: true })
  const fixture = async (dir) => {
    const bundle = join(dir, 'same')
    await mkdir(bundle, { recursive: true })
    const file = join(bundle, 'SKILL.md')
    await writeFile(file, 'private body')
    return file
  }
  const user = await fixture(join(home, '.agents/skills'))
  const agy = await fixture(join(home, '.gemini/config/skills'))
  const project = await fixture(join(repo, '.agents/skills'))
  const local = await fixture(join(cwd, '.agents/skills'))
  await fixture(join(repo, '.dsh/skills'))
  await fixture(join(root, '.agents/skills'))
  await symlink(join(home, '.agents/skills/same'), join(cwd, '.agents/skills/link'))
  const codex = await inventory('codex', cwd, home)
  assert.equal(codex.files.length, 3)
  assert.ok(codex.files.every(row => row.shared))
  assert.deepEqual(new Set(codex.files.map(row => row.file)), new Set([user, project, local]))
  assert.ok(!JSON.stringify(codex).includes('private body'))
  const anti = await inventory('acp-agy', cwd, home)
  assert.deepEqual(anti.files.find(row => row.file === agy), { file: agy, shared: true, origin: 'Antigravity 用户' })
  assert.ok(!anti.files.some(row => row.file === project))
  assert.deepEqual((await inventory('codex', undefined, home)).files, [{ file: user, shared: true, origin: '用户' }])
  const env = process.env
  t.after(() => { process.env = env })
  process.env = { ...env, DSH_HOME: join(home, '.dsh'), DSH_AGENTS_HOME: join(home, '.agents'), DSH_BUNDLED_SKILL_DIR: join(root, 'bundled') }
  const bundled = await fixture(process.env.DSH_BUNDLED_SKILL_DIR)
  const dsh = await inventory('dsh', cwd)
  assert.equal(dsh.files.find(row => row.file === bundled)?.shared, false)
  assert.equal(dsh.files.find(row => row.file.startsWith(join(repo, '.dsh')))?.shared, false)
})

test('recognizing a preview backend never enables a write adapter', () => {
  for (const id of ['claude', 'acp-gemini', 'acp-qwen', 'acp-opencode', 'acp-pi']) {
    assert.ok(isPreview(id))
    assert.equal(isTarget(id), false)
    assert.equal(sessionInfo({ sessionRef: { backendId: id } }, true).id, id)
  }
})

test('skill impact distinguishes user, project, desktop and CLI directories', () => {
  const source = root => skillLocation(root, '/repo/sub', '/home/test')
  assert.equal(source('/repo/sub/.agents/skills').origin, '当前目录')
  assert.equal(source('/repo/.agents/skills').origin, '上级目录')
  assert.equal(source('/home/test/.agents/skills').origin, '用户')
  assert.match(source('/home/test/.gemini/config/skills').impact, /桌面应用/)
  assert.match(source('/home/test/.gemini/skills').impact, /Gemini CLI/)
  assert.doesNotMatch(source('/home/test/.gemini/antigravity-cli/skills').impact, /桌面应用|DSH/)
})

test('preview roots are backend-specific, shallow and never include disabled or hidden bundles', async t => {
  const base = await mkdtemp(join(tmpdir(), 'skill-preview-'))
  t.after(() => rm(base, { recursive: true, force: true }))
  const user = join(base, 'home'), cwd = join(base, 'repo')
  const expected = {
    claude: ['.claude', '.claude'],
    'acp-opencode': ['.opencode .claude .agents', '.config/opencode .claude .agents'],
    'acp-gemini': ['.gemini .agents', '.gemini .agents'],
    'acp-qwen': ['.qwen .agents', '.qwen .agents'],
    'acp-pi': ['.pi .agents', '.pi/agent .agents'],
  }
  const paths = (dir, names) => names.split(' ').map(name => join(dir, name, 'skills'))
  for (const dir of [user, cwd]) {
    for (const root of paths(dir, '.claude .opencode .config/opencode .gemini .qwen .pi .pi/agent .agents .dsh')) {
      for (const child of ['same/SKILL.md', 'off/SKILL.md.disabled', '.hidden/SKILL.md', 'deep/nested/SKILL.md']) {
        const file = join(root, child)
        await mkdir(join(file, '..'), { recursive: true })
        await writeFile(file, 'body-must-not-appear')
      }
    }
  }
  for (const [id, [projectNames, userNames]] of Object.entries(expected)) {
    const scan = await inventory(id, cwd, user)
    const roots = [...paths(cwd, projectNames), ...paths(user, userNames)]
    assert.deepEqual(scan.roots, roots)
    assert.deepEqual(scan.files.map(x => x.file), roots.map(root => join(root, 'same/SKILL.md')))
    assert.deepEqual((await inventory(id, undefined, user)).roots, paths(user, userNames))
    assert.ok(!JSON.stringify(scan).includes('body-must-not-appear'))
  }
  assert.deepEqual((await inventory('unknown', cwd, user)).roots, [])
})
