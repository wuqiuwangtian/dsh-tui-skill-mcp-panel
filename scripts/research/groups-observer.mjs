// Loaded only inside the temporary panel's lib/types directory by probe-workspace.py.
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { filterSkills } from './domain/skills/filter.js'
import { groupMemberCount } from './domain/groups.js'
import { groupsFile } from './domain/store.js'

export async function probe(runtime, registry, sid, root, workspace) {
  const a = join(root, 'project'), b = join(root, 'second'), child = join(a, 'sub')
  const home = join(root, 'dsh')
  assert.equal(process.env.DSH_HOME, home)
  assert.equal(process.env.SKILL_MCP_PANEL_HOME, join(root, 'panel'))
  assert.equal(process.cwd(), a)
  const state = () => runtime.snapshot()
  await runtime.ensureFresh()
  assert.equal(state().scan.dshHome, home)
  assert.equal(state().scan.projectRoot, a)
  assert.deepEqual(Object.keys(state().groups), [])
  const name = 'mzero-same'
  const rows = () => state().scan.instances.filter(skill => skill.name === name)
  const by = source => rows().find(row => row.source === source)
  const paths = [join(a, '.dsh'), join(a, '.agents'), join(b, '.dsh'), home]
    .map(path => join(path, 'skills', name, 'SKILL.md'))
  const bytes = () => Promise.all(paths.map(path => readFile(path)))
  const before = await bytes()
  assert.equal(new Set(rows().map(row => row.id)).size, 3)
  assert.deepEqual(rows().filter(row => row.effective).map(row => row.source), ['project-dsh'])
  await runtime.createGroup('Root A', [by('project-dsh')])
  const [id] = Object.keys(state().groups)
  const matches = () => filterSkills(state().scan, {
    groupId: id, groups: state().groups, scope: 'all', status: 'all', query: '',
  }).map(row => row.source)
  const local = ['project-dsh', 'project-agents']
  assert.deepEqual(matches(), local)
  assert.deepEqual(runtime.groupIdsFor(by('user-dsh')), [])
  const members = groupMemberCount(state().groups[id])
  assert.equal(members, 1)
  const groupPath = groupsFile(home)
  const saved = async () => JSON.parse(await readFile(groupPath, 'utf8'))
  assert.equal((await saved()).version, 1)
  assert.deepEqual((await saved()).groups[id].scopes, { [a]: [name] })

  // Both another registration of A and a distinct child can share A's Git root.
  await mkdir(child)
  // create() reuses the first workspace starting in A. Reassign a different
  // workspace's default environment to obtain two distinct IDs at A.
  assert.equal((await registry.create(a, 'A again')).id, workspace.id)
  const temp = join(root, 'temporary')
  await mkdir(temp)
  const duplicate = await registry.create(temp)
  await registry.environments.setResources(duplicate.defaultEnvironmentId, [{ kind: 'dir', path: a }])
  const nested = await registry.create(child, 'A sub')
  const other = await registry.create(b, 'B')
  assert.equal(new Set([workspace.id, duplicate.id, nested.id, other.id]).size, 4)
  const dirs = await runtime.refreshWorkspaces(sid)
  assert.deepEqual(dirs.map(row => row.cwd), [a, b])
  const ids = state().workspaces.entries.filter(entry => entry.cwd === a).map(entry => entry.workspaceId)
  assert.equal(ids.length, 2)
  assert.ok(ids.includes(workspace.id) && ids.includes(duplicate.id))
  const preview = await runtime.previewDirectory(sid, dirs[1])
  assert.deepEqual(preview.skills.filter(skill => skill.name === name).map(skill => skill.description), ['MZERO-B-same'])
  assert.deepEqual(preview.skills.find(skill => skill.name === name).groups, [])
  assert.equal(state().scan.projectRoot, a)
  const initial = by('project-dsh')
  assert.ok(await runtime.selectWorkspace(child))
  assert.equal(state().scan.projectRoot, a)
  assert.equal(by('project-dsh').id, initial.id)
  assert.deepEqual(matches(), local)
  await runtime.setGroupMembershipForInstances(id, [by('project-agents')], false)
  assert.deepEqual(matches(), [])
  assert.ok(await runtime.selectWorkspace(a))
  assert.deepEqual(matches(), [])
  await runtime.setGroupMembershipForInstances(id, [by('project-dsh'), by('project-agents')], true)
  assert.equal(groupMemberCount(state().groups[id]), 1)

  assert.ok(await runtime.selectWorkspace(b))
  assert.deepEqual(matches(), [])
  const unchanged = await readFile(groupPath)
  await runtime.setGroupMembershipForInstances(id, [initial], true)
  assert.deepEqual(await readFile(groupPath), unchanged)
  await runtime.createGroup('Root B', [by('project-dsh')])
  assert.equal(Object.keys(state().groups).length, 2)
  await runtime.setGroupMembershipForInstances(id, [by('project-dsh')], true)
  assert.deepEqual(matches(), ['project-dsh'])
  await runtime.renameGroup(id, 'Shared')
  assert.ok(await runtime.selectWorkspace(a))
  assert.equal(state().groups[id].name, 'Shared')
  assert.deepEqual(matches(), local)
  assert.deepEqual((await saved()).groups[id].scopes, { [a]: [name], [b]: [name] })
  await runtime.setGroupMembershipForInstances(id, [by('user-dsh')], true)
  assert.deepEqual(matches(), [...local, 'user-dsh'])
  const scopes = (await saved()).groups[id].scopes
  assert.deepEqual(scopes, { [a]: [name], [b]: [name], global: [name] })
  await registry.environments.setResources(workspace.defaultEnvironmentId, [a, b, child].map(path => ({ kind: 'dir', path })))
  const refreshed = await runtime.refreshWorkspaces(sid)
  const fromChild = await runtime.previewDirectory(sid, refreshed.find(row => row.cwd === child))
  assert.deepEqual(fromChild.sharedRoots, [a])
  const twins = fromChild.skills.filter(skill => skill.name === name)
  assert.equal(twins.length, 2)
  assert.ok(twins.every(skill => skill.sharedName))
  for (const skill of twins) assert.deepEqual(skill.groups, ['Shared'])
  const fromB = await runtime.previewDirectory(sid, dirs[1])
  assert.deepEqual(fromB.sharedRoots, [])
  assert.deepEqual(fromB.skills.find(skill => skill.name === name).groups, ['Root B', 'Shared'])
  await runtime.deleteGroupById(id)
  assert.equal((await saved()).groups[id], undefined)
  assert.equal(Object.keys((await saved()).groups).length, 1)
  await runtime.createGroup('A fixture', [by('project-dsh')])
  const groupB = Object.keys(state().groups).find(key => state().groups[key].name === 'Root B')
  await runtime.setGroupMembershipForInstances(groupB, [by('project-dsh'), by('user-dsh')], true)
  assert.deepEqual(await bytes(), before)
  assert.equal(registry.resolveBySession(sid).id, workspace.id)
  return {
    repeatedCreateReusedId: true, distinctWorkspaceIdsAtA: ids.length, sameGitRoot: true, sameInstanceInChild: true,
    selectedSource: initial.source, storedMembers: members, matchedSources: local,
    removedViaShadowedSource: true, separateRootMatchesBeforeAdd: 0,
    previewSource: preview.skills.find(skill => skill.name === name).description,
    sharedRootPreview: true, independentPreviewGroups: true,
    sharedGroupScopes: ['A', 'B', 'global'], renameAndDeleteShared: true,
    staleSelectionRejected: true, unchangedFiles: true,
  }
}
