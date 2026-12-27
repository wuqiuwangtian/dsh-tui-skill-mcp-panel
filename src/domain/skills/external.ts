import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readdir, realpath, rmdir, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import { parseDocument } from 'yaml'
import { inventory, type SkillFile } from '../backends.js'
import { panelHome } from '../store.js'
import { table } from '../mcp/native.js'
import { requireNative, type NativeTarget } from '../mcp/native-edit.js'
import { nativeConfigPath, readNativeSnapshot } from '../mcp/native-write.js'
import { patchFingerprint, withPatchLock } from '../mcp/write.js'
import { writePatchFileAtomic } from '../mcp/patch.js'
import { codexPolicy, matchingRule, toggleCodex } from './codex-policy.js'
import { findProjectRoot } from './discovery.js'
import { splitFrontmatter } from './frontmatter.js'
import { entityExists, entityFingerprint, moveEntity } from './move.js'
import { directoryIdentity } from './write-identity.js'
import { assertTrashDirectory } from './trash-lock.js'

export interface ExternalSkill extends SkillFile {
  name: string
  description?: string
  version?: string
  groups: string[]
  state: 'present' | 'disabled' | 'off' | 'on' | 'unknown'
  reason?: string
}
interface Removal { dir: string; parentIdentity: string; digest: string; name: string; shared: boolean; batch: string }
export interface SkillPage {
  target: NativeTarget
  cwd?: string
  scope: string
  rows: ExternalSkill[]
  unreadable: number
  groupVersion?: string
  policyVersion?: string
  undo?: Removal
  warning?: string
}

const stale = '技能、工作区或配置已变化，请刷新'
const unsafe = '仅支持普通技能目录，链接或文件冲突时只读'
const invalidGroups = '技能分组文件异常，未覆盖原文件'
const validLabel = (value: unknown, limit = 64): value is string => typeof value === 'string' && !!value.trim() &&
  value.length <= limit && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(value)

const validGroup = (value: unknown) => validLabel(value, 48)

function scopeFor(target: NativeTarget, cwd?: string) {
  const root = cwd && isAbsolute(cwd) ? findProjectRoot(cwd) : null
  const id = patchFingerprint(JSON.stringify([root, homedir(), nativeConfigPath(target)]))
  return resolve(panelHome(), 'native-skills', target, id)
}

async function groups(scope: string) {
  const path = join(scope, 'groups.json')
  const { text, fingerprint } = await readNativeSnapshot(path)
  const map: unknown = fingerprint === 'missing' ? {} : JSON.parse(text)
  requireNative(table(map) && Object.entries(map).every(([key, values]) =>
    isAbsolute(key) && Array.isArray(values) && values.every(validGroup)), invalidGroups)
  return { path, fingerprint, map: map as Record<string, string[]> }
}

async function inspect(item: SkillFile) {
  requireNative(!/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(item.file), unsafe)
  const dir = dirname(item.file)
  requireNative(await realpath(item.file) === item.file && (await lstat(item.file)).nlink === 1, unsafe)
  requireNative(!await entityExists(join(dir, item.disabled ? 'SKILL.md' : 'SKILL.md.disabled')), unsafe)
  const { text, fingerprint } = await readNativeSnapshot(item.file)
  const header = splitFrontmatter(text)?.yaml
  requireNative(header && header.length < 65536, '无法确认技能声明，已设为只读')
  const doc = parseDocument(header)
  const name = doc.get('name')
  const description = doc.get('description')
  requireNative(!doc.errors.length && validLabel(name) && typeof description === 'string' && description.trim(),
    '请核对 SKILL.md 的名称和描述')
  const stat = await lstat(dir)
  return { name, description: description.slice(0, 4096), version: patchFingerprint(JSON.stringify([item.file, fingerprint, stat.dev, stat.ino])) }
}

async function latest(scope: string, roots: string[]): Promise<Removal | undefined> {
  const trash = join(scope, 'trash')
  await assertTrashDirectory(trash)
  if (!await entityExists(trash)) return
  for (const batch of (await readdir(trash)).sort().reverse()) {
    if (!/^\d{13}-[a-f0-9-]{36}$/u.test(batch)) continue
    const folder = join(trash, batch)
    await assertTrashDirectory(folder)
    if (!await entityExists(join(folder, 'bundle'))) continue
    const raw: unknown = JSON.parse((await readNativeSnapshot(join(folder, 'record.json'))).text)
    requireNative(table(raw) && typeof raw.dir === 'string' && roots.includes(dirname(raw.dir)) &&
      resolve(raw.dir) === raw.dir && !basename(raw.dir).startsWith('.') && typeof raw.digest === 'string' &&
      (raw.parentIdentity === undefined || typeof raw.parentIdentity === 'string') &&
      validLabel(raw.name) && typeof raw.shared === 'boolean', '回收记录损坏，请核对备份')
    // Pre-release records have no identity. Bind their path to this confirmation.
    const parentIdentity = raw.parentIdentity ?? await directoryIdentity(dirname(raw.dir))
    return { batch, dir: raw.dir, parentIdentity, digest: raw.digest, shared: raw.shared, name: raw.name }
  }
}

export async function skillPage(target: NativeTarget, cwd?: string): Promise<SkillPage> {
  const scope = scopeFor(target, cwd)
  const scan = await inventory(target, cwd)
  const page: SkillPage = { target, cwd, scope, rows: [], unreadable: scan.unreadable }
  const policy = target === 'codex' ? await codexPolicy(cwd).catch(() => undefined) : undefined
  if (target === 'codex' && !policy) page.warning = 'Codex 规则读取不完整或项目存在覆盖，暂停启停'
  page.policyVersion = policy?.version
  const tags = await groups(scope).catch(() => undefined)
  if (!tags) page.warning = invalidGroups
  page.groupVersion = tags?.fingerprint
  try { page.undo = await latest(scope, scan.roots) } catch { page.warning = '回收记录异常，暂停恢复' }
  for (const item of scan.files) {
    const dir = dirname(item.file)
    const row: ExternalSkill = { ...item, name: basename(dir), state: 'unknown', groups: tags?.map[dir] ?? [] }
    try {
      const info = await inspect(item)
      Object.assign(row, info)
      const rule = policy && matchingRule(policy, item.file, info.name)
      row.state = item.disabled ? 'disabled' : rule ? rule.enabled ? 'on' : 'off' : 'present'
    } catch { row.reason = '链接、文件冲突或声明不完整，只读' }
    page.rows.push(row)
  }
  return page
}

async function verify(page: SkillPage, row: ExternalSkill, current: () => boolean) {
  requireNative(current() && page.rows.includes(row) && row.version && scopeFor(page.target, page.cwd) === page.scope, stale)
  const scan = await inventory(page.target, page.cwd)
  const match = scan.files.find(item => item.file === row.file)
  requireNative(match && match.shared === row.shared && (await inspect(match)).version === row.version && current(), stale)
}

async function locked<T>(page: SkillPage, fn: () => Promise<T>) {
  await assertTrashDirectory(page.scope)
  await mkdir(page.scope, { recursive: true, mode: 0o700 })
  return withPatchLock(join(page.scope, 'skills'), fn, { resourceName: '技能操作' })
}

export async function changeGroup(page: SkillPage, row: ExternalSkill, input: string, current: () => boolean) {
  const group = input.trim()
  requireNative(validGroup(group), '组名为 1–48 个字符')
  return locked(page, async () => {
    const { path, fingerprint, map } = await groups(page.scope)
    requireNative(fingerprint === page.groupVersion, stale)
    const key = dirname(row.file)
    const set = new Set(map[key])
    if (set.has(group)) set.delete(group)
    else set.add(group)
    if (set.size) map[key] = [...set]
    else delete map[key]
    await writePatchFileAtomic(path, JSON.stringify(map), async () => {
      await verify(page, row, current)
      requireNative((await groups(page.scope)).fingerprint === fingerprint && current(), stale)
    })
  })
}

export async function toggleExternal(page: SkillPage, row: ExternalSkill, current: () => boolean) {
  const guard = () => verify(page, row, current)
  if (page.target === 'codex') {
    requireNative(!row.disabled && page.policyVersion, '文件已停用或规则不确定，无法改写 Codex 配置')
    return toggleCodex(page.cwd, page.policyVersion, row.file, row.name, guard)
  }
  return locked(page, async () => {
    const to = join(dirname(row.file), row.disabled ? 'SKILL.md' : 'SKILL.md.disabled')
    await guard()
    await moveEntity(row.file, to)
  })
}

export async function deletionPreview(page: SkillPage, row: ExternalSkill, current: () => boolean) {
  await verify(page, row, current)
  const dir = dirname(row.file)
  requireNative(!page.scope.startsWith(dir + '/') && !dir.startsWith(page.scope + '/') && dir !== page.scope, unsafe)
  const digest = await entityFingerprint(dir, false)
  requireNative(digest && current(), stale)
  return digest
}

async function discardEmptyRecord(folder: string) {
  // Preserve recovery metadata if a move left any payload behind.
  try {
    await assertTrashDirectory(folder)
    if (await entityExists(join(folder, 'bundle'))) return
    await unlink(join(folder, 'record.json'))
    await rmdir(folder)
  } catch { /* A leftover empty batch is ignored during recovery. */ }
}

export async function removeExternal(page: SkillPage, row: ExternalSkill, expected: string, current: () => boolean) {
  return locked(page, async () => {
    const dir = dirname(row.file)
    const batch = Date.now() + '-' + randomUUID()
    const folder = join(page.scope, 'trash', batch)
    await assertTrashDirectory(folder)
    await mkdir(folder, { recursive: true, mode: 0o700 })
    const record = { dir, parentIdentity: await directoryIdentity(dirname(dir)), digest: expected, name: row.name, shared: row.shared }
    await writeFile(join(folder, 'record.json'), JSON.stringify(record), { flag: 'wx', mode: 0o600 })
    try {
      requireNative(await deletionPreview(page, row, current) === expected, stale)
      requireNative(await directoryIdentity(dirname(dir)) === record.parentIdentity && current(), stale)
      await moveEntity(dir, join(folder, 'bundle'))
    } catch (error) {
      await discardEmptyRecord(folder)
      throw error
    }
  })
}

export async function restoreExternal(page: SkillPage, current: () => boolean) {
  return locked(page, async () => {
    const scan = await inventory(page.target, page.cwd)
    const undo = await latest(page.scope, scan.roots)
    requireNative(undo && JSON.stringify(undo) === JSON.stringify(page.undo), stale)
    const source = join(page.scope, 'trash', undo.batch, 'bundle')
    await assertTrashDirectory(source)
    await assertTrashDirectory(dirname(undo.dir))
    requireNative(!await entityExists(undo.dir), '原目录已被占用，未覆盖')
    requireNative(await entityFingerprint(source, false) === undo.digest, '回收内容已变化，未恢复')
    requireNative(await directoryIdentity(dirname(undo.dir)) === undo.parentIdentity, '原技能父目录已变化，未恢复，回收记录已保留')
    requireNative(current() && scopeFor(page.target, page.cwd) === page.scope, stale)
    await moveEntity(source, undo.dir)
    await discardEmptyRecord(dirname(source))
  })
}
