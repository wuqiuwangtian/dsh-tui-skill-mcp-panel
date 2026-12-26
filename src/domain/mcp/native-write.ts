import { randomUUID } from 'node:crypto'
import { lstat, mkdir, realpath, unlink, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { panelHome } from '../store.js'
import { codexInventory } from './codex.js'
import { table } from './native.js'
import { editNative, inspectNative, NativeError, requireNative, validServerName, type NativeAction, type NativeTarget } from './native-edit.js'
import { writePatchFileAtomic } from './patch.js'
import { patchFingerprint, readPatchSnapshot, withPatchLock } from './write.js'

type Owners = Record<string, string>
type Operation = Exclude<NativeAction['kind'], 'undo'>
interface UndoInfo { name: string; kind: Operation; newName?: string }
interface Undo {
  name: string
  backup: string
  before: string
  after: string
  owners: Owners
  // Older version 1 journals only distinguished add and toggle via added.
  added: boolean
  kind?: Operation
  newName?: string
}
interface State { owners: Owners; undo?: Undo }
interface Journal { version: 1; base: State; pending?: { before: string; after: string; next: State } }
export interface NativeAccess {
  path: string
  version: string
  managed: string[]
  undo?: UndoInfo
}

const conflict = '配置或受管记录已变化，请按 r 刷新'
const unsafe = '文件路径、链接或权限不安全，已阻止写入'
const damaged = '受管记录异常，请检查面板备份'
const digest = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{64}$/u.test(s)
const validOwners = (o: unknown) => table(o) && Object.entries(o).every(([name, hash]) => validServerName(name) && digest(hash))
function validState(v: unknown): v is State {
  if (!table(v) || !validOwners(v.owners)) return false
  const u = v.undo
  if (u === undefined) return true
  if (!table(u) || typeof u.name !== 'string' || !validServerName(u.name) ||
      typeof u.added !== 'boolean' || !digest(u.after) || !validOwners(u.owners)) return false
  if (u.kind !== undefined && (typeof u.kind !== 'string' ||
      !['add', 'toggle', 'edit', 'delete'].includes(u.kind) || (u.kind === 'add') !== u.added)) return false
  if (u.newName !== undefined && (u.kind !== 'edit' || typeof u.newName !== 'string' || !validServerName(u.newName))) return false
  if (u.before === 'missing') return u.backup === '' && u.added
  return digest(u.before) && typeof u.backup === 'string' && /^[a-f0-9-]{36}\.bak$/u.test(u.backup)
}

export function nativeConfigPath(target: NativeTarget) {
  const home = target === 'codex' ? process.env.CODEX_HOME || join(homedir(), '.codex') : join(homedir(), '.gemini/config')
  requireNative(isAbsolute(home) && isAbsolute(panelHome()), unsafe)
  return resolve(home, target === 'codex' ? 'config.toml' : 'mcp_config.json')
}

function paths(target: NativeTarget) {
  const path = nativeConfigPath(target)
  const folder = join(panelHome(), 'native-mcp', target, patchFingerprint(path))
  return { path, folder, record: join(folder, 'state.json') }
}

async function safePath(path: string) {
  for (let candidate = path; ; candidate = dirname(candidate)) {
    const info = await lstat(candidate).catch(error => {
      if (error.code !== 'ENOENT') throw error
      return undefined
    })
    if (!info) continue
    requireNative(await realpath(candidate) === candidate &&
      (candidate !== path ? info.isDirectory() : info.isFile() && info.nlink === 1 && info.size <= 2 * 1024 * 1024), unsafe)
    return
  }
}

export async function readNativeSnapshot(path: string) {
  await safePath(path)
  return readPatchSnapshot(path)
}

function recover(text: string, file: string): State {
  const log: unknown = JSON.parse(text)
  requireNative(table(log) && log.version === 1 && validState(log.base), damaged)
  const p = log.pending
  if (p === undefined) return log.base
  requireNative(table(p) && validState(p.next) && p.before !== p.after, damaged)
  if (p.before === file) return log.base
  if (p.after === file) return p.next
  throw new NativeError('写入中断后配置又有变化，请核对备份')
}

async function load(target: NativeTarget) {
  const location = paths(target)
  const file = await readNativeSnapshot(location.path)
  const metadata = await readNativeSnapshot(location.record)
  const state: State = metadata.fingerprint === 'missing' ? { owners: {} } : recover(metadata.text, file.fingerprint)
  const text = target === 'acp-agy' && !file.text.trim() ? file.text + '{}' : file.text
  const version = patchFingerprint(JSON.stringify([location, file.fingerprint, metadata.fingerprint]))
  return { location, file, state, text, version }
}

export function nativeMessage(error: unknown): string {
  return error instanceof NativeError ? error.message : '无法安全处理原生配置，请刷新并检查文件及备份'
}

function availableUndo(state: State, fingerprint: string, doc: ReturnType<typeof inspectNative>): UndoInfo | undefined {
  const u = state.undo
  if (!u || u.after !== fingerprint) return
  const kind = u.kind ?? (u.added ? 'add' : 'toggle')
  const destination = u.newName ?? u.name
  if (kind === 'delete') {
    if (!Object.hasOwn(u.owners, u.name) || Object.hasOwn(doc.servers, u.name)) return
  } else if (!Object.hasOwn(doc.verified, destination)) return
  return { kind, name: u.name, ...(u.newName ? { newName: u.newName } : {}) }
}

export async function nativeAccess(target: NativeTarget): Promise<NativeAccess> {
  const { location, file, state, text, version } = await load(target)
  const doc = inspectNative(target, text, state.owners)
  const undo = availableUndo(state, file.fingerprint, doc)
  return { path: location.path, version, managed: Object.keys(doc.verified), ...(undo ? { undo } : {}) }
}

// Reconstruct the forward operation without putting its command, URL or
// arguments into the ledger. The backup must reproduce the current bytes.
function replayAction(target: NativeTarget, info: UndoInfo, row: unknown): Exclude<NativeAction, { kind: 'undo' }> {
  const { kind, name } = info
  if (kind === 'toggle' || kind === 'delete') return { kind, name }
  requireNative(table(row), damaged)
  const url = target === 'codex' ? row.url : row.serverUrl
  const fields = typeof url === 'string' ? { url } : { command: row.command as string, args: row.args as string[] }
  if (kind === 'add') return { kind, name, ...fields }
  return { kind, name, newName: info.newName, ...fields }
}

async function checkScope(target: NativeTarget, cwd: string | undefined, names: string[]) {
  if (target !== 'codex') return
  const inventory = await codexInventory(cwd)
  requireNative(!inventory.issues.length, '配置读取不完整，无法检查同名项')
  requireNative(!inventory.rows.some(r => r.source !== 'user' && names.includes(r.name)), '项目存在同名项，已阻止用户层修改')
}

// Prepare both ledger outcomes before replacing the configuration. After a process
// interruption the exact file digest selects the old or new state, never a guess.
export async function commitNative(target: NativeTarget, cwd: string | undefined, expected: NativeAccess,
  action: NativeAction, current: () => boolean): Promise<void> {
  const { path, folder, record } = paths(target)
  requireNative(current() && path === expected.path, conflict)
  await safePath(path)
  await safePath(record)
  await mkdir(folder, { recursive: true, mode: 0o700 })
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  await safePath(path)
  await withPatchLock(path, async () => {
    const { file, state, text, version } = await load(target)
    requireNative(current() && expected.version === version, conflict)
    const before = file.fingerprint
    const name = action.kind === 'undo' ? state.undo?.name : action.name
    requireNative(name, '没有可撤销的操作')
    const newName = action.kind === 'edit' ? action.newName : action.kind === 'undo' ? state.undo?.newName : undefined
    const names = newName ? [name, newName] : [name]
    await checkScope(target, cwd, names)
    const backup = before === 'missing' ? '' : randomUUID() + '.bak'
    let next: State
    let content: string | undefined
    if (action.kind === 'undo') {
      const u = state.undo
      const doc = inspectNative(target, text, state.owners)
      const info = availableUndo(state, before, doc)
      requireNative(u && info, conflict)
      if (u.before !== 'missing') {
        const saved = await readNativeSnapshot(join(folder, u.backup))
        requireNative(saved.fingerprint === u.before, '备份缺失或已变化，不能撤销')
        content = saved.text
      }
      // Replay from the backup. Refuse to restore unrelated bytes even if
      // the backup pointer and its matching digest were both changed.
      const replay = replayAction(target, info, doc.servers[info.newName ?? name])
      const source = target === 'acp-agy' && !content?.trim() ? (content ?? '') + '{}' : content ?? ''
      requireNative(editNative(target, source, u.owners, replay).next === text, damaged)
      next = { owners: u.owners }
    } else {
      const edited = editNative(target, text, state.owners, action)
      content = edited.next
      next = { owners: edited.owners, undo: { name, backup, before, after: patchFingerprint(content),
        owners: state.owners, added: action.kind === 'add', kind: action.kind,
        ...(newName && newName !== name ? { newName } : {}) } }
    }
    if (before !== 'missing') await writeFile(join(folder, backup), file.text, { mode: 0o600, flag: 'wx' })
    const after = content === undefined ? 'missing' : patchFingerprint(content)
    const save = (journal: Journal) => writePatchFileAtomic(record, JSON.stringify(journal))
    const guard = async () => {
      await checkScope(target, cwd, names)
      const check = await readNativeSnapshot(path)
      requireNative(current() && paths(target).path === path && paths(target).record === record &&
        check.fingerprint === before, conflict)
    }
    await guard()
    requireNative((await load(target)).version === version, conflict)
    await save({ version: 1, base: state, pending: { before, after, next } })
    let replaced = false
    try {
      if (content === undefined) {
        await guard()
        await unlink(path)
      } else await writePatchFileAtomic(path, content, guard)
      replaced = true
      requireNative((await readNativeSnapshot(path)).fingerprint === after, conflict)
      await save({ version: 1, base: next })
    } catch (error) {
      if (replaced) throw new NativeError('配置已写入，记录待核对，请刷新，勿重复提交')
      await save({ version: 1, base: state })
      throw error
    }
  }, { resourceName: '用户 MCP 配置' })
}
