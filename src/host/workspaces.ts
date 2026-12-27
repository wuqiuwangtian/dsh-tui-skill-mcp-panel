/** Public, read-only workspace seam. Never accesses the host-only facade or ledger files. */
import { stat } from 'node:fs/promises'
import { isAbsolute, resolve } from 'node:path'
import { directoryIdentity } from '../domain/skills/write-identity.js'
import { findProjectRoot } from '../domain/skills/discovery.js'

export interface KnownWorkspace { workspaceId?: string; cwd: string; label: string; projectRoot: string; present: boolean }
const directoryIds = new WeakMap<KnownWorkspace, string | undefined>()
export function sameWorkspace(expected: KnownWorkspace, actual: KnownWorkspace): boolean {
  return expected.present && actual.present && expected.workspaceId === actual.workspaceId &&
    expected.cwd === actual.cwd && expected.projectRoot === actual.projectRoot &&
    !!directoryIds.get(expected) && directoryIds.get(expected) === directoryIds.get(actual)
}

export interface WorkspaceState {
  currentCwd: string
  currentProjectRoot: string
  selectedCwd: string
  entries: KnownWorkspace[]
  warning?: string
}
interface WorkspaceService {
  listRegistry?: () => Promise<unknown>
  list?: (cwd: string, signal?: AbortSignal) => Promise<unknown>
}

export async function readKnownWorkspaces(service: WorkspaceService | undefined, cwd: string): Promise<Pick<WorkspaceState, 'entries' | 'warning'>> {
  if (service === undefined) return { entries: [], warning: 'tuiWorkspaces 不可用；仍可管理当前工作区与全局技能' }
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const registry = typeof service.listRegistry === 'function'
    if (!registry && typeof service.list !== 'function') throw new Error('missing listing method')
    const rows = await Promise.race([
      Promise.resolve().then(() => registry ? service.listRegistry!() : service.list!(cwd, controller.signal)),
      new Promise<never>((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error('timeout')) }, 1500) }),
    ])
    if (!Array.isArray(rows)) throw new Error('invalid workspace list')
    const entries = new Map<string, KnownWorkspace>()
    let ignored = 0
    for (const row of rows) {
      if (row === null || typeof row !== 'object') { ignored++; continue }
      const path: unknown = registry ? row.path : row.kind === 'local' ? row.cwd : undefined
      const label: unknown = registry ? row.title : row.label
      if (typeof path !== 'string' || !isAbsolute(path) || /[\x00-\x1f\x7f]/u.test(path)) { ignored++; continue }
      const normalized = resolve(path)
      const present = await stat(normalized).then(info => info.isDirectory(), () => false)
      const workspaceId = registry && typeof row.id === 'string' && row.id ? row.id : undefined
      const key = JSON.stringify([workspaceId, normalized])
      const entry = { ...(workspaceId ? { workspaceId } : {}), cwd: normalized, label: typeof label === 'string' ? label.replace(/[\x00-\x1f\x7f]/gu, ' ') : normalized,
        projectRoot: findProjectRoot(normalized), present }
      if (present) directoryIds.set(entry, await directoryIdentity(normalized).catch(() => undefined))
      entries.set(key, entry)
    }
    return { entries: [...entries.values()], ...(ignored ? { warning: `已忽略 ${ignored} 条非本地或无效工作区；只管理本机目录` } : {}) }
  } catch {
    // Do not expose arbitrary provider errors, which may contain credentials.
    return { entries: [], warning: '无法读取已知工作区（服务拒绝、异常或超时）；仍可管理当前工作区与全局技能' }
  } finally { if (timer !== undefined) clearTimeout(timer) }
}

interface Registry {
  resolveBySession(id: string): { id: string; defaultEnvironmentId: string } | undefined
  environments: { get(id: string): { id: string; resources: { kind: string; path?: string }[] } | undefined }
}
export interface DirectoryTarget {
  workspaceId: string
  environmentId: string
  cwd: string
  main: boolean
  present: boolean
}

/** Only the default environment of the bound workspace. Never infer a session binding from cwd. */
export async function readDefaultDirectories(registry: Registry | undefined, sid: string,
  entries: KnownWorkspace[]): Promise<DirectoryTarget[]> {
  if (!registry || !sid) return []
  try {
    const bound = registry.resolveBySession(sid)
    if (!bound?.id || typeof bound.defaultEnvironmentId !== 'string' || !bound.defaultEnvironmentId) return []
    const rows = entries.filter(row => row.workspaceId === bound.id)
    const env = registry.environments.get(bound.defaultEnvironmentId)
    if (!env || env.id !== bound.defaultEnvironmentId || rows.length !== 1) return []
    const paths = new Set<string>()
    for (const resource of env.resources) {
      if (resource.kind !== 'dir') continue
      const path = resource.path
      // Dropping a malformed first directory would silently promote an attachment.
      if (typeof path !== 'string' || !isAbsolute(path) || /[\x00-\x1f\x7f]/u.test(path)) return []
      paths.add(resolve(path))
    }
    if (paths.values().next().value !== rows[0]?.cwd) return []
    return await Promise.all([...paths].map(async (cwd, index) => ({
      workspaceId: bound.id, environmentId: env.id, cwd, main: index === 0,
      present: await stat(cwd).then(info => info.isDirectory(), () => false),
    })))
  } catch { return [] }
}
