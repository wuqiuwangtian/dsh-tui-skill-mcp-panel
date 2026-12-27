/** M3.1 regression checks. Each case has disposable homes, projects and registry. */
import assert from 'node:assert/strict'
import { lstat, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ManagerRuntime } from '../../lib/types/host/manager-runtime.js'

const doc = (name = 'sample', text = 'original') => `---\nname: ${name}\ndescription: Local fixture\n---\n${text}\n`
const exists = path => lstat(path).then(() => true, err => {
  if (err.code !== 'ENOENT') throw err
  return false
})
const read = file => readFile(file, 'utf8')
const observations = {}
async function experiment(key, run) {
  const root = await mkdtemp(join(tmpdir(), 'panel-write-check-'))
  const original = process.cwd()
  const a = join(root, 'A'), b = join(root, 'B'), sub = join(b, 'sub')
  const skills = join(b, '.dsh/skills'), file = join(skills, 'sample.md')
  const disabled = file + '.disabled'
  const environment = {
    HOME: join(root, 'user'), DSH_HOME: join(root, 'home'), DSH_PROFILE_DIR: join(root, 'profile'),
    DSH_AGENTS_HOME: join(root, 'agents'), DSH_BUNDLED_SKILL_DIR: join(root, 'bundled'),
    SKILL_MCP_PANEL_HOME: join(root, 'panel'), SKILL_MCP_PANEL_DUMP: '', SKILL_MCP_PANEL_RENDER_DUMP: '',
  }
  const previous = { ...process.env }
  let runtime
  try {
    Object.assign(process.env, environment)
    delete process.env.SKILL_MCP_PANEL_DUMP
    delete process.env.SKILL_MCP_PANEL_RENDER_DUMP
    for (const path of [join(a, '.git'), join(b, '.git'), sub, skills]) await mkdir(path, { recursive: true })
    await writeFile(file, doc())
    process.chdir(a)
    const registry = { rows: [{ id: 'one', path: a }, { id: 'two', path: sub }] }
    const services = {
      tuiWorkspaces: { listRegistry: async () => registry.rows },
      workspaceRegistry: {
        resolveBySession: () => ({ id: 'one', defaultEnvironmentId: 'env' }),
        environments: { get: id => ({ id, resources: [a, sub].map(path => ({ kind: 'dir', path })) }) },
      },
    }
    runtime = new ManagerRuntime({ get: key => services[key] })
    await runtime.ensureFresh()
    const select = async () => {
      assert.ok(await runtime.selectWorkspace(sub))
      assert.equal(runtime.snapshot().scan.projectRoot, b)
      const row = runtime.snapshot().scan.instances.find(skill => skill.skillFile === file)
      assert.ok(row)
      return row
    }
    const unregister = () => { registry.rows = registry.rows.slice(0, 1) }
    const toggle = async row => {
      await runtime.toggleSkills([row])
      return { sourcePresent: await exists(file), disabledPresent: await exists(disabled) }
    }
    observations[key] = await run({ root, a, b, sub, skills, file, disabled, runtime, select, unregister, toggle })
    assert.equal(process.cwd(), a)
  } finally {
    runtime?.dispose()
    process.chdir(original)
    for (const name of Object.keys(environment)) {
      if (previous[name] === undefined) delete process.env[name]
      else process.env[name] = previous[name]
    }
    await rm(root, { recursive: true, force: true })
  }
}

await experiment('attachmentOnly', async ({ runtime, sub, unregister, file }) => {
  unregister()
  const dirs = await runtime.refreshWorkspaces('session')
  const preview = await runtime.previewDirectory('session', dirs[1])
  assert.equal(preview.skills[0].name, 'sample')
  assert.equal(await runtime.selectWorkspace(sub), false)
  assert.equal(await read(file), doc())
  return { preview: true, managementRejected: true }
})
await experiment('unregisteredBeforeSelection', async ({ runtime, sub, unregister }) => {
  unregister()
  return { oldSelectionAccepted: await runtime.selectWorkspace(sub) }
})
await experiment('unregisteredAfterSelection', async ({ runtime, sub, unregister, select, toggle }) => {
  const row = await select()
  unregister()
  await runtime.refreshWorkspaces('session')
  assert.ok(!runtime.snapshot().workspaces.entries.some(entry => entry.cwd === sub))
  return toggle(row)
})
await experiment('switchBackToSession', async ({ runtime, a, select, toggle }) => {
  const row = await select()
  assert.ok(await runtime.selectWorkspace(a))
  const result = await toggle(row)
  assert.ok(result.sourcePresent && !result.disabledPresent)
  return result
})
await experiment('nearerGitRoot', async ({ runtime, sub, select, toggle }) => {
  const row = await select()
  await mkdir(join(sub, '.git'))
  const result = await toggle(row)
  return { ...result, nowScansChild: runtime.snapshot().scan.projectRoot === sub }
})
await experiment('sameNameReplacement', async ({ select, toggle, file, disabled }) => {
  const row = await select()
  await rename(file, file + '.old')
  await writeFile(file, doc('sample', 'replacement'))
  const result = await toggle(row)
  return { ...result, replacementMoved: result.disabledPresent && await read(disabled) === doc('sample', 'replacement') }
})
await experiment('changedName', async ({ select, toggle, file }) => {
  const row = await select()
  await writeFile(file, doc('changed'))
  const result = await toggle(row)
  assert.ok(result.sourcePresent && !result.disabledPresent)
  return result
})
await experiment('linkedBundle', async ({ root, skills, runtime, select }) => {
  const shared = join(root, 'shared')
  await mkdir(shared)
  await writeFile(join(shared, 'SKILL.md'), doc('linked'))
  await symlink(shared, join(skills, 'linked'), 'dir')
  await select()
  const linked = runtime.snapshot().scan.instances.find(row => row.name === 'linked')
  assert.ok(linked)
  await runtime.toggleSkills([linked])
  return { sharedDisabled: await exists(join(shared, 'SKILL.md.disabled')) }
})
await experiment('occupiedTarget', async ({ select, toggle, disabled }) => {
  const row = await select()
  await writeFile(disabled, 'occupied')
  const result = await toggle(row)
  assert.equal(await read(disabled), 'occupied')
  return result
})
await experiment('danglingTarget', async ({ select, toggle, disabled }) => {
  const row = await select()
  await symlink('absent', disabled)
  const result = await toggle(row)
  return { ...result, linkPreserved: (await lstat(disabled)).isSymbolicLink() }
})
await experiment('changedRootImport', async ({ root, sub, skills, runtime, select }) => {
  await select()
  await mkdir(join(sub, '.git'))
  const source = join(root, 'imported.md')
  await writeFile(source, doc('imported'))
  await runtime.addSkillFromPath(source, 'workspace')
  return { previousRoot: await exists(join(skills, 'imported.md')), newRoot: await exists(join(sub, '.dsh/skills/imported.md')) }
})
await experiment('deleteReplacement', async ({ select, runtime, file }) => {
  const row = await select()
  await rename(file, file + '.old')
  await writeFile(file, doc('sample', 'new owner'))
  await runtime.deleteSkillInstances([row])
  const replacementMoved = !await exists(file)
  if (replacementMoved) await runtime.undoLastDelete()
  assert.equal(await read(file), doc('sample', 'new owner'))
  return { replacementMoved, finalContentPreserved: true }
})
await experiment('linkedBundleDelete', async ({ root, skills, runtime, select }) => {
  const shared = join(root, 'shared'), link = join(skills, 'linked')
  await mkdir(shared)
  await writeFile(join(shared, 'SKILL.md'), doc('linked'))
  await symlink(shared, link, 'dir')
  await select()
  const row = runtime.snapshot().scan.instances.find(item => item.name === 'linked')
  assert.ok(row)
  await runtime.deleteSkillInstances([row])
  const linkMoved = !await exists(link)
  assert.equal(await read(join(shared, 'SKILL.md')), doc('linked'))
  if (linkMoved) await runtime.undoLastDelete()
  return { linkMoved, targetUntouched: true, linkAtOriginalPath: (await lstat(link)).isSymbolicLink() }
})
await experiment('batchSecondChanged', async ({ select, runtime, skills, disabled }) => {
  const second = join(skills, 'second.md')
  await writeFile(second, doc('second'))
  const first = await select()
  const row = runtime.snapshot().scan.instances.find(item => item.skillFile === second)
  assert.ok(row)
  await writeFile(second, doc('changed'))
  const lines = await runtime.toggleSkills([first, row])
  assert.equal(await read(second), doc('changed'))
  return { firstDisabled: await exists(disabled), secondUntouched: true,
    errorReported: !!lines?.some(line => line.includes('失败')) }
})
await experiment('sameNameOtherSource', async ({ select, runtime, b, file, disabled }) => {
  const dir = join(b, '.agents/skills')
  await mkdir(dir, { recursive: true })
  const twin = join(dir, 'sample.md')
  await writeFile(twin, doc('sample', 'shared'))
  await runtime.toggleSkills([await select()])
  const rows = runtime.snapshot().scan.instances
  assert.equal(await read(twin), doc('sample', 'shared'))
  return { selectedDisabled: !await exists(file) && await exists(disabled),
    sharedUntouched: true, sharedNowEffectiveInScan: rows.some(row => row.skillFile === twin && row.effective) }
})
await experiment('replacedParentToggle', async ({ select, root, skills, toggle }) => {
  const row = await select()
  const replacement = join(root, 'replacement')
  await rename(skills, skills + '.old')
  await mkdir(replacement)
  await writeFile(join(replacement, 'sample.md'), doc('sample', 'other project'))
  await symlink(replacement, skills, 'dir')
  await toggle(row)
  assert.equal(await read(join(skills + '.old', 'sample.md')), doc())
  return { originalUntouched: true, otherProjectDisabled: await exists(join(replacement, 'sample.md.disabled')) }
})
for (const mode of ['original', 'occupied', 'replacedParent']) {
  await experiment('undo-' + mode, async ({ a, root, runtime, select, skills, file }) => {
    await runtime.deleteSkillInstances([await select()])
    assert.ok(!await exists(file))
    assert.ok(await runtime.selectWorkspace(a))
    const replacement = join(root, 'replacement')
    if (mode === 'occupied') await writeFile(file, 'occupied')
    if (mode === 'replacedParent') {
      await rename(skills, skills + '.old')
      await mkdir(replacement)
      await symlink(replacement, skills, 'dir')
    }
    const result = await runtime.undoLastDelete()
    if (mode === 'original') assert.equal(await read(file), doc())
    if (mode === 'occupied') {
      assert.equal(await read(file), 'occupied')
      assert.equal(result.conflicts.length, 1)
    }
    return { restored: result.restored.length, conflicts: result.conflicts.length, failed: result.failed.length,
      restoredIntoReplacement: await exists(join(replacement, 'sample.md')) }
  })
}
console.log(JSON.stringify(observations, null, 2))
const o = observations
assert.equal(o.unregisteredBeforeSelection.oldSelectionAccepted, false)
for (const key of ['unregisteredAfterSelection', 'nearerGitRoot', 'sameNameReplacement']) {
  assert.equal(o[key].sourcePresent, true, key)
  assert.equal(o[key].disabledPresent, false, key)
}
assert.equal(o.linkedBundle.sharedDisabled, false)
assert.equal(o.danglingTarget.linkPreserved, true)
assert.equal(o.danglingTarget.sourcePresent, true)
assert.deepEqual(o.changedRootImport, { previousRoot: false, newRoot: false })
assert.equal(o.deleteReplacement.replacementMoved, false)
assert.equal(o.linkedBundleDelete.linkMoved, false)
assert.equal(o.replacedParentToggle.otherProjectDisabled, false)
assert.equal(o['undo-replacedParent'].restoredIntoReplacement, false)
assert.equal(o['undo-replacedParent'].restored, 0)
assert.equal(o.batchSecondChanged.errorReported, true)
assert.ok(o.sameNameOtherSource.selectedDisabled && o.sameNameOtherSource.sharedNowEffectiveInScan)
