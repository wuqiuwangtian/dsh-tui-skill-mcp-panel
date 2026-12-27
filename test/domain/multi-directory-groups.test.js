import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { scanSkills } from '../../lib/types/domain/skills/discovery.js'
import { filterSkills, indexSkillRows } from '../../lib/types/domain/skills/filter.js'
import { groupMemberCount } from '../../lib/types/domain/groups.js'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'm2-projects-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const project = join(root, 'project')
  await mkdir(join(project, '.git'), { recursive: true })
  const add = async (cwd, source, suffix = '') => {
    const dir = join(cwd, source, 'skills')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'twin.md' + suffix), '---\nname: twin\ndescription: Fixture\n---\n')
  }
  await add(project, '.dsh')
  const groups = { g: { name: 'G', scopes: { [project]: ['twin'] } } }
  const scan = cwd => scanSkills({ cwd, projectOnly: true })
  const matches = (snapshot, status = 'all') => filterSkills(snapshot, { groups, groupId: 'g', scope: 'all', query: '', status })
  return { root, project, add, groups, scan, matches }
}

test('v1 membership counts names even when disabled and enabled files share a name', async t => {
  const { project, add, groups, scan, matches } = await fixture(t)
  await add(project, '.agents', '.disabled')
  const snapshot = await scan(project)
  assert.equal(groupMemberCount(groups.g), 1)
  assert.equal(matches(snapshot).length, 2)
  assert.deepEqual(matches(snapshot, 'enabled').map(row => row.source), ['project-dsh'])
  assert.deepEqual(matches(snapshot, 'disabled').map(row => row.source), ['project-agents'])
  await rm(join(project, '.agents'), { recursive: true })
  await rm(join(project, '.dsh'), { recursive: true })
  assert.equal(matches(await scan(project)).length, 0)
  assert.equal(groupMemberCount(groups.g), 1)
})

test('a child shares its parent membership until a nearer Git root appears', async t => {
  const { project, add, scan, matches } = await fixture(t)
  const child = join(project, 'child')
  await add(child, '.dsh')
  assert.equal(matches(await scan(child))[0].id, matches(await scan(project))[0].id)
  await mkdir(join(child, '.git'))
  const nested = await scan(child)
  assert.equal(nested.projectRoot, child)
  assert.equal(nested.instances.length, 1)
  assert.equal(matches(nested).length, 0)
})

test('direct scans of a symlink alias use distinct v1 path keys even for the same physical file', { skip: process.platform === 'win32' }, async t => {
  const { root, project, scan, matches } = await fixture(t)
  const alias = join(root, 'alias')
  await symlink(project, alias, 'dir')
  const direct = await scan(project), linked = await scan(alias)
  assert.equal(linked.instances[0].path, direct.instances[0].path)
  assert.notEqual(linked.instances[0].id, direct.instances[0].id)
  assert.equal(matches(direct).length, 1)
  assert.equal(matches(linked).length, 0)
})

test('group counts include all matching scan rows once, excluding absent names and other roots', async t => {
  const { root, project, add } = await fixture(t)
  const home = join(root, 'home')
  await add(home, '.dsh')
  const options = { cwd: project, dshHome: join(home, '.dsh'), agentsHome: join(home, '.agents'), bundledDir: join(home, 'bundled') }
  const group = { name: 'Mixed', scopes: { [project]: ['twin', 'missing'], global: ['twin'], [home]: ['twin'] } }
  const snapshot = await scanSkills(options)
  const single = indexSkillRows(snapshot)
  assert.equal(single.matches(group), 2)
  assert.ok(snapshot.instances.every(row => !single.shared(row)))
  await add(project, '.agents', '.disabled')
  const updated = await scanSkills(options)
  const index = indexSkillRows(updated)
  assert.equal(index.matches(group), 3)
  assert.equal(index.matches({ name: 'Duplicates', scopes: { [project]: ['twin', 'twin'] } }), 2)
  assert.equal(index.matches({ name: 'Other', scopes: { [home]: ['twin'] } }), 0)
  assert.equal(indexSkillRows(undefined).matches(group), 0)
  for (const row of updated.instances) assert.equal(index.shared(row), row.scope === 'workspace')
})
