/**
 * Host-side state for the management scene: skill scan results, detail reads,
 * host capability diagnostics and an optional JSON dump (env
 * `SKILL_MCP_PANEL_DUMP`) used by real-machine verification.
 *
 * No React here; the scene subscribes to `snapshot()`.
 */
import { appendFile, lstat, mkdir, stat, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { basename, dirname, isAbsolute, join, resolve } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import { entityFingerprint } from '../domain/skills/move.js'
import { directoryIdentity } from '../domain/skills/write-identity.js'
import { indexSkillRows } from '../domain/skills/filter.js'
import { scanSkills } from '../domain/skills/index.js'
import { findProjectRoot } from '../domain/skills/discovery.js'
import { readSkillPreview, SkillTextReader } from '../domain/skills/text-reader.js'
import type { SkillInstance, SkillScanResult } from '../domain/skills/types.js'
import {
  addSkill as addSkillOp,
  deleteSkills as deleteSkillsOp,
  listTrash,
  toggleSkill,
  undoTrash,
  type AddSkillResult,
  type TrashBatch,
  type UndoResult,
} from '../domain/skills/write.js'
import { openSkillRecovery, commitSkillRecovery, type SkillRecoverySession, type SkillRecoveryResult } from '../domain/skills/recovery.js'
import { runTrashCleanup, type TrashCleanupReport } from '../domain/skills/retention.js'
import {
  deleteGroup as deleteGroupOp,
  groupIdsForSkill,
  groupMemberCount,
  loadGroups,
  saveGroups,
  setGroupMembership,
  upsertGroup,
  type SkillGroups,
} from '../domain/groups.js'
import {
  backupsRoot,
  configFile,
  groupsFile,
  loadPanelDocument,
  panelHome,
  updateMcpGroups,
  updateLastTab,
  type PanelTab,
  type PanelConfig,
} from '../domain/store.js'
import {
  MCP_MODULE,
  buildMcpRows,
  maskSecretConfig,
  legacyMcpToggles,
  parsePatchText,
  type LoaderMcpRow,
  type McpRowView,
  type PatchRow,
  type ToggleRow,
} from '../domain/mcp/patch.js'
import { PatchConflictError, readPatchSnapshot, saveMcpMigration, saveMcpToggle, type McpMigrationInput, type McpMigrationTarget, type TogglePatchInput } from '../domain/mcp/write.js'
import { copyMcpIntent, prepareMcpConflict, type McpWriteIntent, type McpConflictPlan } from '../domain/mcp/conflict.js'
import { managedMcpEntries } from '../domain/mcp/managed.js'
import { deleteMcpEntry, listMcpDeletions, openMcpEditor, restoreMcpEntry, saveMcpEditor, prepareMcpRestore, mergeRestoreMcpEntry,
  type McpDeletionSummary, type McpEditSession, type McpRestorePlan } from '../domain/mcp/crud.js'
import type { McpConfig } from '../domain/mcp/model.js'
import { prepareMcpGroupRepair, commitMcpGroupRepair, type McpGroupRepairPlan } from '../domain/mcp/group-repair.js'
import { deleteMcpGroup, groupsForMcpProfile, mcpGroupIds, mcpMemberKey, mcpProfileKey, renameMcpMember, setMcpMembership, upsertMcpGroup,
  type McpGroups, type McpIdentity } from '../domain/mcp/groups.js'
import {
  describeService,
  getService,
  type CommandResultLike,
  type DocumentPathLike,
  type LoaderEntryLike,
  type LoaderLike,
  type ToolRegistryLike,
  type TuiSceneServiceLike,
} from '../shared/seams.js'
import { readDefaultDirectories, readKnownWorkspaces, sameWorkspace, type KnownWorkspace, type DirectoryTarget, type WorkspaceState } from './workspaces.js'
import { collectVersions, type HostVersionService, type RuntimeVersions } from './versions.js'

const PROBED_SERVICES = [
  'tuiScenes',
  'tuiDialogs',
  'tuiToast',
  'tuiPanels',
  'tuiSettingsSections',
  'tuiWorkspaces',
  'tuiPluginHost',
  'commands',
  'pluginManager',
  'configEditor',
  'settings',
  'skills',
  'loader',
] as const

function readMcpConnection(entry: LoaderEntryLike): Pick<LoaderMcpRow, 'connectionState' | 'toolCount'> {
  try {
    if (!entry.fiber) return {}
    const status = entry.moduleNamespace?.connectionStatusOf?.(entry.fiber)?.current()
    if (!isRecordValue(status)) return {}
    const state = status.state
    if (state === 'connected') {
      const count = status.toolCount
      return typeof count === 'number' && Number.isSafeInteger(count) && count >= 0
        ? { connectionState: state, toolCount: count } : { connectionState: state }
    }
    if (state === 'closed' || state === 'waiting-credentials' || state === 'connecting' || state === 'reconnecting' || state === 'failed') return { connectionState: state }
  } catch { /* An unavailable connection snapshot does not invalidate the loader row. */ }
  return {}
}

export interface ManagerServiceInfo {
  name: string
  present: boolean
  members: string[]
}

export interface ManagerPaths {
  skillGroupsFile?: string
  settingsDocument?: string
  configEditorDocument?: string
  homePatch: string
  panelHome: string
}

export type ManagerStatusTone = 'info' | 'success' | 'warning' | 'error'

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const FIBER_PHASE: Record<number, string> = {
  0: 'pending',
  1: 'loading',
  2: 'active',
  3: 'failed',
  4: 'disposed',
  5: 'unloading',
}

export interface McpToggleOutcome {
  outcome: 'saved' | 'applied' | 'overridden' | 'restart-required' | 'timeout' | 'conflict' | 'error'
  id: string
  serverName?: string
  savedAt: number
  appliedAt?: number
  detail?: string
  backupPath?: string
  action?: 'create' | 'edit' | 'delete' | 'restore'
}

export interface McpPanelState {
  loadedAt?: string
  profilePatchPath?: string
  homePatchPath?: string
  profileFingerprint?: string
  homeFingerprint?: string
  rows: McpRowView[]
  errors: string[]
  warnings: string[]
  loaderComplete?: boolean
  legacyToggles?: ToggleRow[]
  togglingId?: string
  lastAction?: McpToggleOutcome
  latestDeletion?: McpDeletionSummary
  conflict?: McpConflictView
  restoreConflict?: McpRestoreConflictView
  groupRepair?: McpGroupRepairView
  groupRepairBackup?: string
  lastMigration?: McpMigrationOutcome
}

export interface McpMigrationOutcome {
  outcome: 'saved' | 'conflict' | 'error'
  savedAt?: number
  count: number
  backupPath?: string
  detail?: string
}

export interface McpGroupRepairView {
  token: string
  confirmation: string
  before: McpIdentity
  after: McpIdentity
  groups: { id: string; name: string }[]
  patchPath: string
  homePatchPath: string
  configPath: string
  backupRoot: string
}

export interface McpRestoreConflictView {
  token: string
  batchId: string
  id: string
  serverName: string
  patchPath: string
  homePatchPath: string
}

export interface McpRestorePreview extends McpRestoreConflictView {
  confirmation: string
  sourceBackupPath: string
  backupRoot: string
  transport: string
  enabled: boolean
}

export interface McpConflictView {
  token: string
  action: McpWriteIntent['kind']
  serverName: string
  patchPath: string
  homePatchPath: string
  id?: string
}

export interface McpConflictPreview extends McpConflictView {
  confirmation: string
  fields: string[]
  externalFields: string[]
  backupRoot: string
  operation: string
  nextServerName?: string
  migrationTargets?: McpMigrationTarget[]
}

export interface ManagerStatusMessage {
  text: string
  tone: ManagerStatusTone
  at: number
}

export interface ManagerDetailState {
  id?: string
  status: 'idle' | 'loading' | 'ready' | 'error'
  content?: string
  error?: string
  truncated?: boolean
}

export interface ManagerFullTextState {
  id: string
  status: 'loading' | 'ready' | 'error'
  lines: string[]
  offset: number
  totalRows: number
  bytesRead: number
  bytes: number
  error?: string
}

export interface ManagerState {
  versions?: RuntimeVersions
  activeTab?: PanelTab
  workspaces?: WorkspaceState
  status: 'loading' | 'ready' | 'error'
  scan?: SkillScanResult
  error?: string
  refreshing: boolean
  refreshReason?: string
  services: ManagerServiceInfo[]
  paths: ManagerPaths
  detail: ManagerDetailState
  fullText?: ManagerFullTextState
  mcp: McpPanelState
  groups: SkillGroups
  groupsWarning?: string
  groupsFingerprint?: string
  groupsWritable?: boolean
  groupsBackupPath?: string
  latestTrash?: TrashBatch
  trashCleanup?: TrashCleanupReport
  lastTrashCleanup?: TrashCleanupReport
  config: PanelConfig
  configWarning?: string
  statusMessage?: ManagerStatusMessage
  busy: boolean
  sceneError?: string
  dumpPath?: string
  dumpMessage?: string
}

export class ManagerRuntime {
  readonly startedAt = Date.now()
  private readonly ctx: Context
  private readonly listeners = new Set<() => void>()
  private readonly dumpPath: string | undefined
  private readonly renderDumpPath: string | undefined
  private renderFrames = 0
  private detailRequest = 0
  private fullTextRequest = 0
  private pageRequest = 0
  private textReader: SkillTextReader | undefined
  private textAbort: AbortController | undefined
  private sceneService: TuiSceneServiceLike | undefined
  private readonly panelHomePath: string
  private state: ManagerState
  private capabilityTimer: ReturnType<typeof setTimeout> | undefined
  private statusTimer: ReturnType<typeof setTimeout> | undefined
  private disposed = false
  private scanStartedAt = 0
  private startupPromise?: Promise<void>
  private tabSave: Promise<void> = Promise.resolve()
  private currentCwd = process.cwd()
  private selectedCwd = this.currentCwd
  private selectedWorkspace?: KnownWorkspace
  private scanDirectory?: string
  private importRoots = new Map<string, string | undefined>()
  private refreshGeneration = 0
  private versionRequest = 0
  private pendingMcpConflict?: { view: McpConflictView; intent: McpWriteIntent; plan?: McpConflictPlan; confirmation?: string }
  private pendingMcpRestore?: { view: McpRestoreConflictView; plan?: McpRestorePlan; confirmation?: string }
  private pendingMcpGroupRepair?: { view?: McpGroupRepairView; plan?: McpGroupRepairPlan }

  constructor(ctx: Context, options: { deferStartup?: boolean } = {}) {
    this.ctx = ctx
    this.dumpPath = process.env.SKILL_MCP_PANEL_DUMP ?? undefined
    this.renderDumpPath = process.env.SKILL_MCP_PANEL_RENDER_DUMP ?? undefined
    this.panelHomePath = panelHome()
    this.state = {
      status: 'loading',
      refreshing: true,
      services: [],
      paths: {
        skillGroupsFile: groupsFile(process.env.DSH_HOME ?? join(homedir(), '.dsh')),
        homePatch: join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'cordis.patch.yml'),
        panelHome: this.panelHomePath,
      },
      detail: { status: 'idle' },
      groups: {},
      mcp: { rows: [], errors: [], warnings: [] },
      config: { version: 1, trashRetentionDays: 7, mcpGroups: {} },
      busy: true,
      workspaces: { currentCwd: this.currentCwd, currentProjectRoot: findProjectRoot(this.currentCwd), selectedCwd: this.currentCwd, entries: [] },
      ...(this.dumpPath === undefined ? {} : { dumpPath: this.dumpPath }),
    }
    if (!options.deferStartup) this.startDsh()
  }

  hasDshProfile(): boolean {
    return !!getService(this.ctx, 'commands') && this.mcpProfilePatchPath() !== undefined
  }

  startDsh(): void {
    if (this.disposed || this.startupPromise) return
    this.startupPromise = this.initialize()
    // TUI seam services appear ~1s after plugin activation (measured in M0 probe).
    this.capabilityTimer = setTimeout(() => {
      if (!this.disposed) { this.captureCapabilities(); void this.refreshVersions() }
    }, 1500)
  }

  private async initialize(): Promise<void> {
    try {
      await this.refresh('activation')
      if (!this.disposed && this.state.scan !== undefined) await this.performTrashCleanup('startup')
    } catch (error) {
      if (!this.disposed) this.setStatus(`启动清理未完成：${error instanceof Error ? error.message : String(error)}`, 'warning')
    } finally { if (!this.disposed) this.patchState({ busy: false }) }
  }

  private async performTrashCleanup(trigger: string): Promise<void> {
    let disabledReason: string | undefined, fingerprint: string | undefined
    let retentionDays = this.state.config.trashRetentionDays
    try {
      const path = configFile(this.panelHomePath)
      const info = await lstat(path).catch((error: NodeJS.ErrnoException) => { if (error.code === 'ENOENT') return undefined; throw error })
      if (info !== undefined && !info.isFile()) throw new Error('插件配置不是普通文件，自动清理已停用')
      const document = await loadPanelDocument(this.panelHomePath)
      const days = document.raw.trashRetentionDays
      if (!document.writable || (days !== undefined && (typeof days !== 'number' || !Number.isFinite(days) || days < 1 || days > 90))) throw new Error(document.warning ?? '插件保留策略无效，自动清理已停用')
      fingerprint = document.fingerprint
      retentionDays = document.config.trashRetentionDays
    } catch (error) { disabledReason = error instanceof Error ? error.message : String(error) }
    const result = await runTrashCleanup(this.panelHomePath, { retentionDays, trigger, disabledReason,
      cancelled: () => this.disposed,
      policyUnchanged: async () => (await readPatchSnapshot(configFile(this.panelHomePath))).fingerprint === fingerprint,
      onPlanned: async (report) => {
        if (this.disposed) return
        this.patchState({ trashCleanup: structuredClone(report) })
        await this.writeDump('trash-cleanup:planned')
      },
    })
    if (this.disposed) return
    this.patchState({ trashCleanup: result.report,
      lastTrashCleanup: result.report.plan.candidates.length > 0 && result.report.phase === 'finished' ? result.report : result.previous ?? this.state.lastTrashCleanup })
    this.patchState({ latestTrash: (await listTrash(this.panelHomePath))[0] })
    await this.writeDump(`trash-cleanup:${result.report.phase}`)
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  snapshot(): ManagerState {
    return this.state
  }

  private notify(): void {
    for (const listener of this.listeners) {
      try {
        listener()
      } catch {
        // A broken listener must not take the manager down.
      }
    }
  }

  private patchState(patch: Partial<ManagerState>): void {
    this.state = { ...this.state, ...patch }
    this.notify()
  }

  private captureCapabilities(): void {
    const services: ManagerServiceInfo[] = PROBED_SERVICES.map((name) => {
      const service = getService<object>(this.ctx, name)
      if (service === undefined) return { name, present: false, members: [] }
      let members: string[] = []
      try {
        members = describeService(service)
      } catch {
        members = ['[unreadable]']
      }
      return { name, present: true, members }
    })

    const readDocument = (name: string): string | undefined => {
      const service = getService<{ readonly documentPath?: string }>(this.ctx, name)
      if (service === undefined) return undefined
      try {
        const path = service.documentPath
        return typeof path === 'string' ? path : undefined
      } catch {
        return undefined
      }
    }

    this.patchState({
      services,
      paths: {
        skillGroupsFile: this.groupsFilePath(),
        ...(readDocument('settings') === undefined ? {} : { settingsDocument: readDocument('settings') as string }),
        ...(readDocument('configEditor') === undefined
          ? {}
          : { configEditorDocument: readDocument('configEditor') as string }),
        homePatch: join(process.env.DSH_HOME ?? join(homedir(), '.dsh'), 'cordis.patch.yml'),
        panelHome: this.panelHomePath,
      },
    })
  }

  setSceneService(service: TuiSceneServiceLike | undefined): void {
    this.sceneService = service
  }

  /** Open the manager scene; the command handler returns the result verbatim. */
  openScene(sceneId: string): CommandResultLike {
    if (this.sceneService === undefined) {
      return { kind: 'error', text: 'tuiScenes is unavailable in this host' }
    }
    try {
      return this.sceneService.open(sceneId)
        ? { kind: 'success' }
        : { kind: 'error', text: `scene ${sceneId} is not registered` }
    } catch (error) {
      return { kind: 'error', text: error instanceof Error ? error.message : String(error) }
    }
  }

  reportSceneError(message: string): void {
    this.patchState({ sceneError: message })
  }

  async refresh(reason: string): Promise<void> {
    if (reason !== 'activation') await this.startupPromise
    if (this.disposed) return
    this.cancelMcpConflict()
    const generation = ++this.refreshGeneration
    const cwd = this.selectedCwd
    this.scanStartedAt = Date.now()
    this.patchState({ status: this.state.scan === undefined ? 'loading' : this.state.status, refreshing: true, refreshReason: reason })
    try {
      const identity = await directoryIdentity(cwd).catch(() => undefined)
      const scan = await scanSkills({ cwd })
      const importRoots = new Map<string, string | undefined>()
      for (const target of [join(scan.projectRoot, '.dsh', 'skills'), join(scan.dshHome, 'skills')]) {
        importRoots.set(target, await directoryIdentity(target, true).catch(() => undefined))
      }
      if (this.disposed || generation !== this.refreshGeneration) return
      this.scanDirectory = identity
      this.importRoots = importRoots
      this.captureCapabilities()
      this.detailRequest++
      this.patchState({ status: 'ready', scan, error: undefined, refreshing: false, detail: { status: 'idle' } })
      await this.loadMetadata(scan.dshHome)
      await this.loadMcp()
      if (generation !== this.refreshGeneration) return
      await this.refreshWorkspaces()
      await this.refreshVersions()
      await this.writeDump(`refresh:${reason}`)
    } catch (error) {
      if (this.disposed || generation !== this.refreshGeneration) return
      this.patchState({
        status: 'error',
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
        refreshing: false,
      })
    }
  }

  async refreshVersions(): Promise<void> {
    const request = ++this.versionRequest
    const versions = await collectVersions({
      host: getService<HostVersionService>(this.ctx, 'tuiPluginHost'),
      profile: getService<{ installAnchor?: string }>(this.ctx, 'profileContext'),
    })
    if (!this.disposed && request === this.versionRequest) this.patchState({ versions })
  }

  /** Refresh when the last scan is older than `maxAgeMs` (scene mount). */
  async ensureFresh(maxAgeMs = 3000): Promise<void> {
    await this.startupPromise
    if (Date.now() - this.scanStartedAt > maxAgeMs) await this.refresh('scene-mount')
  }

  async rememberTab(tab: PanelTab): Promise<void> {
    this.patchState({ activeTab: tab })
    this.tabSave = this.tabSave.then(async () => {
      await this.startupPromise
      if (this.disposed) return
      try {
        await updateLastTab(this.panelHomePath, tab)
        if (!this.disposed) this.patchState({ config: { ...this.state.config, lastTab: tab } })
      } catch (error) {
        if (!this.disposed) this.setStatus(`页签记忆未保存：${error instanceof Error ? error.message : String(error)}`, 'warning')
      }
    })
    await this.tabSave
  }

  async refreshWorkspaces(sessionId?: string): Promise<DirectoryTarget[]> {
    const result = await readKnownWorkspaces(getService(this.ctx, 'tuiWorkspaces'), this.currentCwd)
    if (!this.disposed) this.patchState({ workspaces: { currentCwd: this.currentCwd, currentProjectRoot: findProjectRoot(this.currentCwd), selectedCwd: this.selectedCwd, ...result } })
    if (!sessionId || this.disposed) return []
    return readDefaultDirectories(getService(this.ctx, 'workspaceRegistry'), sessionId, result.entries)
  }

  /** Inventory is deliberately detached from selectedCwd, state.scan and all write paths. */
  async previewDirectory(sessionId: string, target: DirectoryTarget) {
    const directories = await this.refreshWorkspaces(sessionId)
    const fresh = directories.find(row => row.workspaceId === target.workspaceId && row.environmentId === target.environmentId
      && row.cwd === target.cwd && row.main === target.main)
    if (this.disposed || !fresh?.present) return
    const scan = await scanSkills({ cwd: fresh.cwd, projectOnly: true })
    const index = indexSkillRows(scan)
    const groups = this.state.groups
    const sharedWith = new Set(directories.filter(row => row.present).map(row => row.cwd))
    sharedWith.add(this.currentCwd)
    sharedWith.add(this.selectedCwd)
    return {
      projectRoot: scan.projectRoot, warnings: scan.warnings,
      sharedRoots: [...sharedWith].filter(cwd => cwd !== fresh.cwd && findProjectRoot(cwd) === scan.projectRoot),
      skills: scan.instances.map(row => ({
        name: row.name, source: row.source, status: row.status, skillFile: row.skillFile,
        description: row.description.slice(0, 4096), invalidReason: row.invalidReason,
        sharedName: index.shared(row),
        groups: groupIdsForSkill(groups, scan.projectRoot, row.name).map(id => groups[id]!.name).sort(),
      })),
    }
  }

  /** Scene channel cwd is the session truth; never chdir the host process. */
  async syncSessionCwd(cwd: string): Promise<void> {
    await this.startupPromise
    if (this.disposed) return
    if (!isAbsolute(cwd) || /[\x00-\x1f\x7f]/u.test(cwd)) {
      this.setStatus('当前会话不是可管理的本地目录；面板仍显示原本地目标', 'warning'); return
    }
    cwd = resolve(cwd)
    if (cwd === this.currentCwd) return
    await this.withBusy(async () => {
      if (!await stat(cwd).then(info => info.isDirectory(), () => false)) {
        this.setStatus('当前会话目录不可访问；面板仍显示原本地目标', 'warning'); return
      }
      this.selectedWorkspace = undefined
      this.currentCwd = cwd
      this.selectedCwd = cwd
      await this.refresh('session-cwd')
    })
  }

  private async registered(entry: KnownWorkspace): Promise<boolean> {
    const { entries } = await readKnownWorkspaces(getService(this.ctx, 'tuiWorkspaces'), this.currentCwd)
    return entries.some(row => sameWorkspace(entry, row))
  }

  async selectWorkspace(cwd: string, expected?: KnownWorkspace): Promise<boolean> {
    return (await this.withBusy(async () => {
      const entry = cwd === this.currentCwd ? undefined : expected ?? this.state.workspaces?.entries.find(row => row.cwd === cwd)
      if (cwd !== this.currentCwd && (!entry || entry.cwd !== cwd || !await this.registered(entry))) {
        this.setStatus('工作区登记、目录或项目根已变化，请重新打开工作区列表', 'warning'); return false
      }
      if (!await stat(cwd).then(info => info.isDirectory(), () => false)) {
        this.setStatus('工作区目录已不存在，保留原视图；请刷新列表', 'warning'); return false
      }
      const previous = this.selectedCwd
      const oldEntry = this.selectedWorkspace
      this.selectedWorkspace = entry
      this.selectedCwd = cwd
      await this.refresh('workspace-selection')
      if (this.state.status === 'error') { this.selectedCwd = previous; this.selectedWorkspace = oldEntry; return false }
      this.setStatus(cwd === this.currentCwd ? '已返回当前工作区' : '已切换面板管理目标；当前聊天会话未切换', 'info')
      return true
    })) ?? false
  }

  // ── metadata: groups / trash / config ─────────────────────────────────────
  private async loadMetadata(dshHome?: string): Promise<void> {
    const home = dshHome ?? this.state.scan?.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh')
    try {
      const loaded = await loadGroups(groupsFile(home))
      if (this.disposed) return
      this.patchState({
        groups: loaded.groups,
        groupsFingerprint: loaded.fingerprint,
        groupsWritable: loaded.writable,
        ...(loaded.warning === undefined ? { groupsWarning: undefined } : { groupsWarning: loaded.warning }),
      })
    } catch (error) {
      this.patchState({ groupsFingerprint: undefined, groupsWritable: false, groupsWarning: error instanceof Error ? error.message : String(error) })
    }
    try {
      const [batches, document] = await Promise.all([listTrash(this.panelHomePath), loadPanelDocument(this.panelHomePath)])
      if (this.disposed) return
      this.patchState({ latestTrash: batches[0], config: document.config, configWarning: document.warning,
        ...(this.state.activeTab === undefined ? { activeTab: document.config.lastTab ?? 'skills' } : {}) })
    } catch (error) {
      this.patchState({ configWarning: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Show a transient status line (auto-clears). */
  setStatus(text: string, tone: ManagerStatusTone = 'info'): void {
    if (this.statusTimer !== undefined) clearTimeout(this.statusTimer)
    this.patchState({ statusMessage: { text, tone, at: Date.now() } })
    const timeout = tone === 'error' ? 20000 : tone === 'warning' ? 15000 : 10000
    this.statusTimer = setTimeout(() => {
      if (this.disposed) return
      this.patchState({ statusMessage: undefined })
    }, timeout)
    this.statusTimer.unref?.()
  }

  private async withBusy<T>(operation: () => Promise<T>): Promise<T | undefined> {
    await this.startupPromise
    if (this.disposed) return undefined
    if (this.state.busy) {
      this.setStatus('已有操作在进行中，请稍候…', 'warning')
      return undefined
    }
    this.patchState({ busy: true })
    try {
      return await operation()
    } finally {
      if (!this.disposed) this.patchState({ busy: false })
    }
  }

  // ── skill write operations (M2) ───────────────────────────────────────────
  /** Space / batch enable-disable. */
  async toggleSkills(instances: SkillInstance[]): Promise<string[] | undefined> {
    if (instances.length === 0) return
    return this.withBusy(async () => {
      if (!await this.skillsStillInView(instances)) return
      const failures: string[] = []
      const lines: string[] = []
      for (const [index, instance] of instances.entries()) {
        if (instances.length > 1) this.setStatus(`切换 ${index + 1}/${instances.length} · ${instance.name}`)
        const result = index > 0 && !await this.skillsStillInView([instance])
          ? { ok: false as const, error: '管理目标已变化，请刷新' } : await toggleSkill(instance)
        const outcome = result.ok ? (result.newStatus === 'enabled' ? '已启用' : '已停用') : `失败：${result.error ?? 'unknown'}`
        lines.push(`${instance.name} · ${outcome}`, instance.skillFile)
        if (!result.ok) failures.push(`${instance.name}：${result.error ?? 'unknown'}`)
      }
      await this.refresh('toggle')
      if (failures.length === 0) {
        const otherWorkspace = instances.some(instance => instance.scope === 'workspace') && this.state.scan?.projectRoot !== findProjectRoot(this.currentCwd)
        this.setStatus(`已切换 ${instances.length} 个技能（${otherWorkspace ? '已保存到其他工作区；当前会话未切换' : '热加载中'}）`, 'success')
      } else {
        this.setStatus(
          `已切换 ${instances.length - failures.length}/${instances.length}；失败：${failures.slice(0, 3).join('；')}`,
          'warning',
        )
      }
      return lines
    })
  }

  /** Hash bundle contents only when preparing a delete confirmation. */
  async prepareSkillDelete(instances: SkillInstance[]): Promise<Map<SkillInstance, string>> {
    const confirmed = new Map<SkillInstance, string>()
    for (const instance of instances) {
      if (instance.form !== 'directory' || instance.source === 'bundled') continue
      try {
        await directoryIdentity(instance.locatorDir)
        const fingerprint = await entityFingerprint(instance.locatorDir)
        if (fingerprint) confirmed.set(instance, fingerprint)
      } catch { /* Missing identity refuses this entry at commit. */ }
    }
    return confirmed
  }

  async deleteSkillInstances(instances: SkillInstance[], confirmed?: ReadonlyMap<SkillInstance, string>): Promise<string[] | undefined> {
    if (instances.length === 0) return
    return this.withBusy(async () => {
      if (!await this.skillsStillInView(instances)) return
      const result = await deleteSkillsOp(instances, {
        panelHome: this.panelHomePath,
        confirmed: confirmed ?? await this.prepareSkillDelete(instances),
        beforeCommit: async row => {
          if (!await this.skillsStillInView([row])) throw new Error('管理目标已变化，请刷新')
        },
        onProgress: (instance, position) => {
          if (instances.length > 1) this.setStatus(`删除 ${position}/${instances.length} · ${instance.name}`)
        },
      })
      const failures = new Map(result.failed.map(entry => [entry.id, entry.error]))
      const lines = instances.flatMap(instance => [
        `${instance.name} · ${failures.has(instance.id) ? `失败：${failures.get(instance.id)}` : '已移入回收站'}`, instance.skillFile,
      ])
      const journalError = result.batchId === undefined ? undefined : failures.get(result.batchId)
      if (journalError !== undefined) lines.push(journalError)
      await this.performTrashCleanup('after-delete')
      await this.refresh('delete')
      if (result.deleted.length === 0) {
        this.setStatus(
          `删除失败：${result.failed.map((entry) => entry.error).slice(0, 3).join('；') || 'unknown'}`,
          'error',
        )
        return lines
      }
      const suffix = result.failed.length > 0 ? `；失败 ${result.failed.length}：${result.failed[0]?.error ?? ''}` : ''
      const cleanupIssue = this.state.trashCleanup?.phase === 'blocked' || (this.state.trashCleanup?.failed.length ?? 0) > 0
      this.setStatus(`已移入回收站 ${result.deleted.length} 个技能，可按 u 撤销${suffix}${cleanupIssue ? '；清理未完成，请查看诊断页' : ''}`, cleanupIssue || result.failed.length > 0 ? 'warning' : 'success')
      if (cleanupIssue) lines.push('清理未完成，请查看诊断页')
      return lines
    })
  }

  private async writableProject(scan: SkillScanResult | undefined): Promise<boolean> {
    const entry = this.selectedWorkspace
    if (scan && (entry ? await this.registered(entry) : scan.cwd === this.currentCwd) &&
      this.scanDirectory && await directoryIdentity(scan.cwd).catch(() => undefined) === this.scanDirectory &&
      !this.disposed && this.state.scan === scan && scan.cwd === this.selectedCwd &&
      findProjectRoot(scan.cwd) === scan.projectRoot && (!entry || entry.projectRoot === scan.projectRoot)) return true
    this.setStatus('工作区登记、目录或项目根已变化，未写入。请刷新或重新选择管理目标', 'warning')
    return false
  }

  private async skillsStillInView(instances: SkillInstance[]): Promise<boolean> {
    const scan = this.state.scan
    if (instances.every(instance => scan?.instances.includes(instance))) {
      return !instances.some(row => row.scope === 'workspace') || this.writableProject(scan)
    }
    this.setStatus('技能视图已变化，请重新选择后操作；未修改旧工作区', 'warning')
    return false
  }

  /** Undo the most recent trash batch. */
  async undoLastDelete(): Promise<UndoResult | undefined> {
    return this.withBusy(async () => {
      try {
        const result = await undoTrash(this.panelHomePath)
        await this.refresh('undo')
        if (result.batchId === undefined) {
          this.setStatus('回收站为空，没有可撤销的删除', 'info')
          return result
        }
        if (result.restored.length === 0 && result.conflicts.length === 0 && result.failed.length === 0) {
          this.setStatus('没有恢复任何技能', 'warning')
          return result
        }
        const parts = [`已恢复 ${result.restored.length} 个`]
        if (result.conflicts.length > 0) parts.push(`冲突 ${result.conflicts.length}（${result.conflicts[0] ?? ''}）`)
        if (result.failed.length > 0) parts.push(`失败 ${result.failed.length}：${result.failed[0]?.error}；回收站记录已保留`)
        this.setStatus(parts.join('；'), result.conflicts.length > 0 || result.failed.length > 0 ? 'warning' : 'success')
        return result
      } catch (error) {
        this.setStatus(`恢复失败：${error instanceof Error ? error.message : String(error)}`, 'error')
        return undefined
      }
    })
  }

  private recoveryRoot(scope: 'global' | 'workspace'): string {
    return scope === 'global' ? join(this.dshHomePath(), 'skills') : join(this.state.scan?.projectRoot ?? process.cwd(), '.dsh', 'skills')
  }

  async openSkillRecovery(batchId: string, entryId: string, kind: 'replace' | 'scope' | 'original', scope: 'global' | 'workspace'): Promise<SkillRecoverySession | undefined> {
    await this.startupPromise
    try {
      return await openSkillRecovery(this.panelHomePath, batchId, entryId,
        kind !== 'scope' ? { kind } : { kind, scope, rootPath: this.recoveryRoot(scope) })
    } catch (error) {
      this.setStatus(`无法准备恢复：${error instanceof Error ? error.message : String(error)}`, 'error')
      return undefined
    }
  }

  async recoverSkill(session: SkillRecoverySession): Promise<SkillRecoveryResult | undefined> {
    return this.withBusy(async () => {
      try {
        if (session.panelHome !== resolve(this.panelHomePath) || (session.choice.kind === 'scope' && resolve(this.recoveryRoot(session.choice.scope)) !== session.choice.rootPath)) throw new Error('当前恢复路径已变化，请重新选择')
        if (session.choice.kind === 'scope' && session.choice.scope === 'workspace' && !await this.writableProject(this.state.scan)) return
        const result = await commitSkillRecovery(session)
        await this.refresh('recover-conflict')
        this.setStatus(`已恢复 → ${result.destination}${result.backupPath ? `；覆盖前备份：${result.backupPath}` : ''}${result.warnings.length ? `；${result.warnings.join('；')}` : ''}`, result.warnings.length ? 'warning' : 'success')
        return result
      } catch (error) {
        await this.refresh('recover-conflict-error')
        this.setStatus(`恢复失败：${error instanceof Error ? error.message : String(error)}`, 'error')
        return undefined
      }
    })
  }

  /** Add/import a skill from a local absolute path into a discovery root. */
  async addSkillFromPath(sourcePath: string, targetScope: 'global' | 'workspace', expected = this.state.scan): Promise<void> {
    await this.withBusy(async () => {
      const scan = this.state.scan
      if (!scan || scan !== expected) { this.setStatus('导入视图已变化，请重新选择', 'warning'); return }
      if (targetScope === 'workspace' && !await this.writableProject(scan)) return
      const projectRoot = scan.projectRoot
      const dshHome = scan?.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh')
      const targetRoot = targetScope === 'global' ? join(dshHome, 'skills') : join(projectRoot, '.dsh', 'skills')
      const identity = this.importRoots.get(targetRoot)
      if (!identity || await directoryIdentity(targetRoot, true).catch(() => undefined) !== identity || scan !== this.state.scan) {
        this.setStatus('导入目录已变化或经过符号链接，请刷新后重试', 'warning'); return
      }
      const result: AddSkillResult = await addSkillOp({
        sourcePath, targetRoot,
        beforeCommit: async () => {
          if (scan !== this.state.scan || this.disposed || (targetScope === 'workspace' && !await this.writableProject(scan))) {
            throw new Error('管理目标已变化，请重新选择')
          }
        },
      })
      await this.refresh('add')
      if (!result.ok) {
        this.setStatus(`添加失败：${result.error ?? 'unknown'}`, 'error')
        return
      }
      const warnings = result.warnings !== undefined && result.warnings.length > 0 ? `（${result.warnings.join('；')}）` : ''
      this.setStatus(`已添加技能 ${result.name} → ${result.destPath}${warnings}`, warnings.length > 0 ? 'warning' : 'success')
    })
  }

  // ── MCP (profile patch + home layer + loader runtime state) ──────────────
  private dshHomePath(): string {
    return this.state.scan?.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh')
  }

  private mcpProfilePatchPath(): string | undefined {
    for (const name of ['configEditor', 'settings']) {
      const service = getService<DocumentPathLike>(this.ctx, name)
      if (service === undefined) continue
      try {
        const path = service.documentPath
        if (typeof path === 'string' && path.length > 0) return path
      } catch {
        // fall through
      }
    }
    return undefined
  }

  private addNamespaceToolCounts(rows: McpRowView[]): void {
    const candidates = rows.filter(row => row.phase === 'active' && !row.connectionState && !row.duplicateServerName &&
      typeof row.config?.serverName === 'string' && /^[A-Za-z0-9_-]{1,32}$/u.test(row.serverName))
    if (candidates.length === 0) return
    try {
      const tools = getService<ToolRegistryLike>(this.ctx, 'tools')
      // DSH 0.3 may expose only run_code in the model-facing view.
      const definitions = tools?.registrations?.getAll?.() ?? tools?.definitions?.() ?? tools?.getAll?.()
      if (!Array.isArray(definitions)) return
      const names = new Set(definitions.map(tool => tool?.name).filter(name => typeof name === 'string' && name.startsWith('mcp__')))
      for (const row of candidates) {
        const prefix = `mcp__${row.serverName}__`
        // Overlapping namespaces cannot identify an instance from a tool name.
        const overlaps = rows.some(other => {
          if (other.id === row.id) return false
          const otherPrefix = `mcp__${other.serverName}__`
          return otherPrefix.startsWith(prefix) || prefix.startsWith(otherPrefix)
        })
        if (row.serverName.includes('__') || overlaps) continue
        row.namespaceToolCount = [...names].filter(name => name.startsWith(prefix) && name.length > prefix.length).length
      }
    } catch { /* Older hosts may not expose the global registry in this context. */ }
  }

  private readLoaderMcpRows(warnings: string[]): { rows: LoaderMcpRow[]; complete: boolean } {
    const loader = getService<LoaderLike>(this.ctx, 'loader')
    if (loader === undefined) {
      warnings.push('loader 服务不可用，无法读取 MCP 运行时状态')
      return { rows: [], complete: false }
    }
    const rows: LoaderMcpRow[] = []
    try {
      for (const entry of loader.entries()) {
        const options = (entry as LoaderEntryLike).options
        if (options?.name !== MCP_MODULE || typeof options.id !== 'string') continue
        let disabled: boolean | undefined
        try {
          disabled = (entry as LoaderEntryLike).disabled === true
        } catch {
          warnings.push(`无法求值 ${options.id} 的 disabled 表达式`)
        }
        const config = isRecordValue(options.config) ? options.config : undefined
        const state = (entry as LoaderEntryLike).fiber?.state
        rows.push({
          id: options.id,
          ...readMcpConnection(entry),
          ...(config === undefined ? {} : { config }),
          disabled,
          ...(typeof state === 'number' && FIBER_PHASE[state] !== undefined ? { phase: FIBER_PHASE[state] } : {}),
        })
      }
    } catch (error) {
      warnings.push(`读取 loader 条目失败：${error instanceof Error ? error.message : String(error)}`)
      return { rows, complete: false }
    }
    return { rows, complete: true }
  }

  /** Re-read both patch layers + loader runtime rows into `state.mcp`. */
  async refreshMcp(): Promise<void> {
    this.cancelMcpConflict()
    try {
      const document = await loadPanelDocument(this.panelHomePath)
      if (!this.disposed) this.patchState({ config: document.config, configWarning: document.warning })
    } catch { this.patchState({ configWarning: '插件配置读取失败；请检查 config.json 权限或语法' }) }
    await this.loadMcp()
  }

  private async loadMcp(): Promise<void> {
    const errors: string[] = []
    const warnings: string[] = []
    const profilePatchPath = this.mcpProfilePatchPath()
    const homePatchPath = join(this.dshHomePath(), 'cordis.patch.yml')
    let profileRows: PatchRow[] = []
    let homeRows: PatchRow[] = []
    const fingerprints: Record<string, string> = {}
    const texts: Record<string, string> = {}
    const readLayer = async (path: string, label: string): Promise<PatchRow[]> => {
      let text: string
      try {
        const snapshot = await readPatchSnapshot(path)
        text = snapshot.text
        texts[path] = text
        fingerprints[path] = snapshot.fingerprint
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') errors.push(`${label}读取失败：${error instanceof Error ? error.message : String(error)}`)
        return []
      }
      const parsed = parsePatchText(text)
      if (!parsed.ok) {
        errors.push(`${label}解析失败：${parsed.error ?? 'unknown'}`)
        return []
      }
      return parsed.rows
    }
    if (profilePatchPath === undefined) {
      errors.push('无法确定当前 profile 的 patch 路径（configEditor/settings 不可用）')
    } else {
      profileRows = await readLayer(profilePatchPath, 'profile patch ')
    }
    homeRows = await readLayer(homePatchPath, 'home patch ')
    if ([...profileRows, ...homeRows].some(row => row.name === MCP_MODULE && !row.id)) warnings.push('存在缺少 entryId 的 MCP 定义，无法与运行时对应；请检查配置')
    const loader = this.readLoaderMcpRows(warnings)
    let legacyToggles: ToggleRow[] = []
    try {
      legacyToggles = legacyMcpToggles(texts[profilePatchPath ?? ''] ?? '')
      if (legacyToggles.length > 0) warnings.push(`有 ${legacyToggles.length} 条旧启停配置，web 开关可能不一致；按 m 迁移`)
    } catch { warnings.push('旧启停覆盖标记无法安全解析；请手工合并，原文件保留') }
    let managedIds = new Set<string>()
    try { managedIds = new Set(managedMcpEntries(texts[profilePatchPath ?? ''] ?? '').map((row) => row.id)) }
    catch { warnings.push('MCP 受管块无法安全解析，编辑/删除已禁用；请手工检查标记与 YAML') }
    const rows = buildMcpRows({ loaderRows: loader.rows, profileRows, homeRows }).map((row) => ({
      ...row,
      managed: managedIds.has(row.id) && row.layer === 'profile' && row.targetable,
      editReadOnlyReason: row.layer !== 'profile' || !row.targetable ? row.readOnlyReason :
        managedIds.has(row.id) ? undefined : '已有 profile 行仅支持启停；编辑/删除仅限本面板新增的受管行',
    }))
    this.addNamespaceToolCounts(rows)
    let latestDeletion: McpDeletionSummary | undefined
    if (profilePatchPath !== undefined) {
      try { latestDeletion = (await listMcpDeletions(this.mcpTrashDir(), profilePatchPath, (warning) => warnings.push(warning)))[0] }
      catch { warnings.push('MCP 回收站读取失败，请检查本插件存储目录') }
    }
    if (rows.length === 0 && errors.length === 0) warnings.push('当前 profile 与 home 层没有 MCP 行')
    this.patchState({
      mcp: {
        loadedAt: new Date().toISOString(),
        ...(profilePatchPath === undefined ? {} : { profilePatchPath }),
        homePatchPath,
        profileFingerprint: profilePatchPath === undefined ? undefined : fingerprints[profilePatchPath],
        homeFingerprint: fingerprints[homePatchPath],
        rows,
        errors,
        warnings,
        legacyToggles,
        loaderComplete: loader.complete,
        latestDeletion,
        conflict: this.state.mcp.conflict,
        restoreConflict: this.state.mcp.restoreConflict,
        ...(this.state.mcp.profilePatchPath !== profilePatchPath ? {} : { lastMigration: this.state.mcp.lastMigration }),
        ...(this.state.mcp.profilePatchPath !== profilePatchPath ? {} : { groupRepairBackup: this.state.mcp.groupRepairBackup }),
        ...(this.state.mcp.togglingId === undefined ? {} : { togglingId: this.state.mcp.togglingId }),
        ...(this.state.mcp.lastAction === undefined ? {} : { lastAction: this.state.mcp.lastAction }),
      },
    })
  }

  private mcpTrashDir(): string { return join(this.panelHomePath, 'trash', 'mcp') }

  private mcpFiles(): Pick<McpEditSession, 'patchPath' | 'homePatchPath' | 'expectedProfile' | 'expectedHome'> {
    const mcp = this.state.mcp
    if (mcp.profilePatchPath === undefined || mcp.homePatchPath === undefined || mcp.profileFingerprint === undefined || mcp.homeFingerprint === undefined) {
      throw new Error('配置快照不可用，请按 r 重新读取')
    }
    return { patchPath: mcp.profilePatchPath, homePatchPath: mcp.homePatchPath,
      expectedProfile: mcp.profileFingerprint, expectedHome: mcp.homeFingerprint }
  }

  async openMcpForm(id?: string): Promise<McpEditSession | undefined> {
    await this.startupPromise
    try {
      if (this.state.busy) throw new Error('已有操作在进行中，请稍候')
      const row = id === undefined ? undefined : this.state.mcp.rows.find((entry) => entry.id === id)
      if (id !== undefined && !row?.managed) throw new Error(row?.editReadOnlyReason ?? '仅能编辑本面板的受管行')
      return await openMcpEditor(this.mcpFiles(), row === undefined ? undefined : { id: row.id, serverName: row.serverName })
    } catch (error) {
      this.setStatus(error instanceof Error ? error.message : '无法打开 MCP 表单，请刷新', 'error')
      return undefined
    }
  }

  async saveMcpForm(session: McpEditSession, config: McpConfig): Promise<void> {
    this.cancelMcpConflict()
    const intent = copyMcpIntent<McpWriteIntent>({ kind: 'save', session, config })
    const runtimeRows = this.state.mcp.rows.filter((row) => row.id !== session.id)
    await this.runMcpMutation(session.id === undefined ? 'create' : 'edit', session.id, async () => {
      const result = await saveMcpEditor({ session, config, backupRoot: backupsRoot(this.panelHomePath),
        runtimeNames: runtimeRows.filter((row) => row.enabled).map((row) => row.serverName), runtimeIds: runtimeRows.map((row) => row.id) })
      if (result.changed && session.id !== undefined && session.serverName !== undefined && session.serverName !== result.value.serverName) {
        try {
          const current = await loadPanelDocument(this.panelHomePath)
          if (!current.writable) throw new Error('MCP 分组配置不可写')
          const before = { serverName: session.serverName, entryId: session.id }
          if (mcpGroupIds(current.config.mcpGroups, session.patchPath, before).length > 0) {
            const document = await updateMcpGroups(this.panelHomePath, session.patchPath,
              (groups) => renameMcpMember(groups, session.patchPath, before, { serverName: result.value.serverName, entryId: session.id! }))
            this.patchState({ config: document.config, configWarning: document.warning })
          }
          if (current.warning !== undefined) {
            this.patchState({ configWarning: current.warning })
            return { ...result, warning: `服务器配置已保存；${current.warning}` }
          }
        } catch {
          const warning = '服务器配置已保存，但分组更名同步失败；请刷新检查成员归属，可在 g 中显式修复旧引用'
          this.patchState({ configWarning: warning })
          return { ...result, warning }
        }
      }
      return result
    }, intent)
  }

  async deleteMcp(id: string): Promise<void> {
    this.cancelMcpConflict()
    await this.startupPromise
    const row = this.state.mcp.rows.find(entry => entry.id === id)
    if (!row?.managed) { this.setStatus(row?.editReadOnlyReason ?? '仅能删除本面板受管行', 'warning'); return }
    try {
      const session = { ...this.mcpFiles(), id, serverName: row.serverName, config: row.config ?? {} }
      await this.applyMcpDelete(session)
    } catch (error) { this.setStatus(error instanceof Error ? error.message : '无法准备删除', 'error') }
  }

  private async applyMcpDelete(session: McpEditSession): Promise<void> {
    await this.runMcpMutation('delete', session.id, async () => {
      // Recheck the same read-only boundaries as opening an editor.
      await openMcpEditor(session, { id: session.id!, serverName: session.serverName! })
      return deleteMcpEntry({ session, backupRoot: backupsRoot(this.panelHomePath), trashDir: this.mcpTrashDir() })
    }, copyMcpIntent({ kind: 'delete', session }))
  }

  async undoMcpDelete(): Promise<void> {
    this.cancelMcpConflict()
    const latest = this.state.mcp.latestDeletion
    if (latest === undefined) { this.setStatus('没有可撤销的 MCP 删除', 'info'); return }
    const before = this.state.mcp.lastAction
    await this.runMcpMutation('restore', latest.id, () => restoreMcpEntry({ files: this.mcpFiles(), backupRoot: backupsRoot(this.panelHomePath),
      trashDir: this.mcpTrashDir(), batchId: latest.batchId, expectedIdentity: latest }))
    if (!this.disposed && this.state.mcp.lastAction !== before && this.state.mcp.lastAction?.outcome === 'conflict') {
      const files = this.mcpFiles()
      const view: McpRestoreConflictView = { token: randomUUID(), batchId: latest.batchId, id: latest.id,
        serverName: latest.serverName, patchPath: files.patchPath, homePatchPath: files.homePatchPath }
      this.pendingMcpRestore = { view }
      this.patchState({ mcp: { ...this.state.mcp, restoreConflict: view } })
    }
  }

  cancelMcpRestore(token?: string): void {
    if (token !== undefined && this.pendingMcpRestore?.view.token !== token) return
    this.pendingMcpRestore = undefined
    if (this.state.mcp.restoreConflict !== undefined) this.patchState({ mcp: { ...this.state.mcp, restoreConflict: undefined } })
  }

  private assertRestoreRuntimeFree(plan: McpRestorePlan): void {
    const loader = this.readLoaderMcpRows([])
    if (!loader.complete) throw new Error('无法核对宿主中的同名 MCP，请刷新后重试；未恢复')
    if (loader.rows.some(row => row.id === plan.id || row.config?.serverName === plan.serverName)) {
      throw new Error('运行时已有同 id 或 serverName，请刷新/等待旧连接移除后重试；未恢复')
    }
  }

  async previewMcpRestore(token: string): Promise<McpRestorePreview | undefined> {
    return this.withBusy(async () => {
      const pending = this.pendingMcpRestore
      try {
        if (pending?.view.token !== token || pending.view.patchPath !== this.mcpProfilePatchPath() ||
            pending.view.homePatchPath !== join(this.dshHomePath(), 'cordis.patch.yml')) throw new Error('撤销合并请求已失效，请重新按 u')
        pending.plan = undefined
        pending.confirmation = undefined
        const plan = await prepareMcpRestore({ files: this.mcpFiles(), backupRoot: backupsRoot(this.panelHomePath),
          trashDir: this.mcpTrashDir(), batchId: pending.view.batchId, expectedIdentity: pending.view })
        if (plan.id !== pending.view.id || plan.serverName !== pending.view.serverName) throw new Error('撤销目标已变化，请重新按 u')
        this.assertRestoreRuntimeFree(plan)
        if (this.disposed || this.pendingMcpRestore !== pending) return undefined
        const confirmation = randomUUID()
        pending.plan = plan
        pending.confirmation = confirmation
        return { ...pending.view, confirmation, sourceBackupPath: plan.sourceBackupPath, backupRoot: backupsRoot(this.panelHomePath),
          transport: plan.transport, enabled: plan.enabled }
      } catch (error) {
        this.setStatus(error instanceof Error ? error.message : '无法准备撤销合并', 'error')
        return undefined
      }
    })
  }

  async commitMcpRestore(token: string, confirmation: string): Promise<McpToggleOutcome | undefined> {
    if (this.state.busy || this.disposed) return
    const pending = this.pendingMcpRestore
    if (pending?.view.token !== token || pending.confirmation !== confirmation || pending.plan === undefined ||
        pending.view.patchPath !== this.mcpProfilePatchPath() || pending.view.homePatchPath !== join(this.dshHomePath(), 'cordis.patch.yml')) {
      this.setStatus('撤销合并确认已失效，请重新按 u', 'warning'); return
    }
    const plan = pending.plan
    this.cancelMcpRestore(token)
    const before = this.state.mcp.lastAction
    await this.runMcpMutation('restore', plan.id, async () => {
      this.assertRestoreRuntimeFree(plan)
      return mergeRestoreMcpEntry({ plan, backupRoot: backupsRoot(this.panelHomePath), trashDir: this.mcpTrashDir() })
    })
    return this.state.mcp.lastAction === before ? undefined : this.state.mcp.lastAction
  }

  private loaderRevision(id: string | undefined): { fiber?: unknown; options?: unknown; signature?: string } {
    if (id === undefined) return {}
    const loader = getService<LoaderLike>(this.ctx, 'loader')
    if (loader === undefined) return {}
    try {
      for (const entry of loader.entries()) {
        if (entry.options?.id !== id) continue
        let signature: string | undefined
        try { signature = JSON.stringify(entry.options.config) } catch { /* Reference change can still prove reload. */ }
        return { fiber: entry.fiber, options: entry.options, signature }
      }
    } catch { /* A missing/unready loader cannot crash the scene. */ }
    return {}
  }

  private async runMcpMutation(
    action: 'create' | 'edit' | 'delete' | 'restore', id: string | undefined,
    operation: () => Promise<{ changed: boolean; backupPath?: string; warning?: string; value: { id: string; serverName: string } }>,
    intent?: McpWriteIntent,
  ): Promise<void> {
    await this.withBusy(async () => {
      const before = this.loaderRevision(id)
      const labels = { create: '新增', edit: '修改', delete: '删除', restore: '恢复' }
      let saved: McpToggleOutcome | undefined
      try {
        const result = await operation()
        if (!result.changed) { this.setStatus('配置未变化，无需保存', 'info'); return }
        const target = result.value
        saved = { outcome: 'saved', action, id: target.id, serverName: target.serverName, savedAt: Date.now(), backupPath: result.backupPath, detail: result.warning }
        this.patchState({ mcp: { ...this.state.mcp, togglingId: target.id, lastAction: saved } })
        this.setStatus(`已保存，热加载中…（${labels[action]} ${target.serverName}）`, 'info')
        const source = await readPatchSnapshot(this.mcpFiles().patchPath)
        let disabled: boolean | undefined
        for (const row of parsePatchText(source.text).rows) {
          if (row.id === target.id && typeof row.disabled === 'boolean') disabled = row.disabled
        }
        const deadline = Date.now() + 10_000
        while (Date.now() < deadline && !this.disposed) {
          await new Promise((resolve) => setTimeout(resolve, 400))
          await this.loadMcp()
          const current = this.state.mcp.rows.find((row) => row.id === target.id)
          const after = this.loaderRevision(target.id)
          const revised = after.options !== before.options || after.fiber !== before.fiber || after.signature !== before.signature
          // HMR keeps the previous failed entry until the replacement is ready.
          // Only a new revision can fail this mutation; deletion waits for removal.
          if (action !== 'delete' && revised && current?.enabled && current.connectionState === 'failed') {
            throw new Error('配置已保存，但 MCP 连接失败；请检查诊断页/宿主日志')
          }
          if (action !== 'delete' && revised && current?.enabled && current.phase === 'failed') {
            throw new Error('配置已保存，但 MCP 插件加载失败；请检查诊断/宿主日志')
          }
          const ready = action === 'delete' ? current === undefined && this.state.mcp.loaderComplete : current !== undefined && !current.diskOnly &&
            current.enabled === !disabled && (disabled ? current.phase === undefined || current.phase === 'disposed' : current.phase === 'active') &&
            (action !== 'edit' || revised)
          if (ready) {
            this.patchState({ mcp: { ...this.state.mcp, togglingId: undefined, lastAction: { ...saved, outcome: 'applied', appliedAt: Date.now() } } })
            this.setStatus(`已生效：${target.serverName} 已${labels[action]}${action === 'delete' ? '，可按 u 撤销' : ''}${result.warning === undefined ? '' : `；${result.warning}`}`, result.warning === undefined ? 'success' : 'warning')
            await this.writeDump(`mcp:${action}`)
            return
          }
        }
        this.patchState({ mcp: { ...this.state.mcp, togglingId: undefined, lastAction: { ...saved, outcome: 'timeout', detail: '10s 内未观察到运行时完成变更' } } })
        this.setStatus('配置已保存，但尚未观察到生效；请刷新并检查诊断/日志', 'warning')
      } catch (error) {
        const detail = error instanceof Error ? error.message : '未知错误，请刷新后重试'
        this.patchState({ mcp: { ...this.state.mcp, togglingId: undefined, lastAction: {
          ...(saved ?? { id: id ?? '(new)', savedAt: Date.now(), action }), outcome: error instanceof PatchConflictError ? 'conflict' : 'error', detail,
        } } })
        this.setStatus(`MCP ${labels[action]}失败：${detail}`, 'error')
        if (error instanceof PatchConflictError && saved === undefined && intent !== undefined) this.offerMcpConflict(intent)
      }
    })
  }

  /** Explicitly migrate old overrides without changing their saved enabled states. */
  async migrateMcpToggles(expected: Pick<McpPanelState, 'profilePatchPath' | 'homePatchPath' | 'profileFingerprint' | 'homeFingerprint'> & { targets: McpMigrationTarget[] }): Promise<McpMigrationOutcome | undefined> {
    const { profilePatchPath, homePatchPath, profileFingerprint, homeFingerprint } = expected
    if (profilePatchPath === undefined || homePatchPath === undefined || profileFingerprint === undefined || homeFingerprint === undefined) {
      this.setStatus('迁移快照不可用，请重新加载后确认', 'error'); return
    }
    return this.applyMcpMigration({ patchPath: profilePatchPath, homePatchPath, expectedProfile: profileFingerprint,
      expectedHome: homeFingerprint, backupRoot: backupsRoot(this.panelHomePath),
      targets: expected.targets.map(row => ({ id: row.id, serverName: row.serverName, disabled: row.disabled })) })
  }

  private async applyMcpMigration(input: McpMigrationInput): Promise<McpMigrationOutcome | undefined> {
    this.cancelMcpConflict()
    return this.withBusy(async () => {
      try {
        if (input.patchPath !== this.mcpProfilePatchPath() || input.homePatchPath !== join(this.dshHomePath(), 'cordis.patch.yml')) throw new Error('当前 profile 已切换，请重新加载后确认迁移')
        const result = await saveMcpMigration(input)
        await this.loadMcp()
        const outcome: McpMigrationOutcome = { outcome: 'saved', count: input.targets.length, savedAt: Date.now(), backupPath: result.backupPath }
        this.patchState({ mcp: { ...this.state.mcp, lastMigration: outcome } })
        this.setStatus(result.changed ? '旧启停配置已保存迁移并备份，保存的启停状态不变；运行时连接请刷新核对' : '没有待迁移的旧启停配置', 'success')
        await this.writeDump('mcp:migration')
        return outcome
      } catch (error) {
        const detail = error instanceof Error ? error.message : '请刷新后重试'
        const outcome: McpMigrationOutcome = { outcome: error instanceof PatchConflictError ? 'conflict' : 'error', count: input.targets.length, detail }
        this.patchState({ mcp: { ...this.state.mcp, lastMigration: outcome } })
        this.setStatus(`旧启停配置迁移失败：${detail}`, 'error')
        if (error instanceof PatchConflictError) this.offerMcpConflict({ kind: 'migrate', input })
        return outcome
      }
    })
  }

  /** Toggle the definition's boolean field and remove only its own legacy override. */
  async toggleMcp(id: string): Promise<void> {
    this.cancelMcpConflict()
    const row = this.state.mcp.rows.find((entry) => entry.id === id)
    if (row === undefined) {
      this.setStatus('MCP 行不存在，请按 r 刷新', 'error')
      return
    }
    if (!row.targetable || row.enabled === undefined) {
      this.setStatus(row.readOnlyReason ?? '该 MCP 行不可直接启停', 'warning')
      return
    }
    const profilePatchPath = this.mcpProfilePatchPath()
    if (profilePatchPath === undefined) {
      this.setStatus('无法确定当前 profile 的 patch 路径', 'error')
      return
    }
    const { profileFingerprint, homeFingerprint, homePatchPath } = this.state.mcp
    if (profileFingerprint === undefined || homeFingerprint === undefined || homePatchPath === undefined) {
      this.setStatus('配置快照不可用，请按 r 重新读取后重试', 'error')
      return
    }
    await this.applyMcpToggle({ patchPath: profilePatchPath, homePatchPath, expectedProfile: profileFingerprint,
      expectedHome: homeFingerprint, id: row.id, serverName: row.serverName, disabled: row.enabled,
      backupRoot: backupsRoot(this.panelHomePath) })
  }

  private hmrExplicitlyDisabled(): boolean {
    try {
      if (this.ctx.get('hmr', false)) return false
      const loader = getService<LoaderLike>(this.ctx, 'loader')
      if (!loader) return false
      const entries = [...loader.entries()].filter(entry => entry.options?.name === '@deepseek-ai/dsh-hmr')
      return entries.length > 0 && entries.every(entry => entry.disabled === true && !entry.fiber)
    } catch { return false }
  }

  private async applyMcpToggle(input: TogglePatchInput): Promise<void> {
    const id = input.id
    const row = { serverName: input.serverName }
    await this.withBusy(async () => {
      const desiredEnabled = !input.disabled
      try {
        const { backupPath, profileFingerprint } = await saveMcpToggle(input)
        const savedAt = Date.now()
        this.patchState({
          mcp: {
            ...this.state.mcp,
            togglingId: id,
            lastAction: { outcome: 'saved', id, serverName: row.serverName, savedAt, ...(backupPath === undefined ? {} : { backupPath }) },
          },
        })
        this.setStatus(`已保存，热加载中…（${row.serverName} → ${desiredEnabled ? '启用' : '停用'}）`, 'info')

        const deadline = Date.now() + 10_000
        while (Date.now() < deadline && !this.disposed) {
          await new Promise((resolve) => setTimeout(resolve, 400))
          await this.loadMcp()
          if (this.disposed) return
          const mcp = this.state.mcp
          const current = mcp.rows.find(entry => entry.id === id)
          if (mcp.profilePatchPath !== input.patchPath || mcp.profileFingerprint !== profileFingerprint || mcp.errors.length) break
          if (current?.overriddenByHome && current.homeDisabled === desiredEnabled) {
            if (current.diskOnly || current.enabled !== !desiredEnabled || !mcp.loaderComplete) continue
            const detail = `配置已保存，但被 home 层覆盖：${input.homePatchPath}；请检查目标 ${id} 的 disabled。`
            this.patchState({ mcp: { ...mcp, togglingId: undefined, lastAction: { outcome: 'overridden', id, serverName: row.serverName, savedAt, backupPath, detail } } })
            this.setStatus(detail, 'warning')
            return
          }
          if (desiredEnabled && current?.enabled && current.connectionState === 'failed') {
            throw new Error('配置已保存，但 MCP 连接失败；请检查诊断页/宿主日志')
          }
          if (desiredEnabled && current?.enabled && current.phase === 'failed') {
            throw new Error('配置已保存，但 MCP 插件加载失败；请检查诊断页/宿主日志')
          }
          const settled = desiredEnabled
            ? current?.phase === 'active'
            : current?.phase === undefined || current.phase === 'disposed'
          if (current !== undefined && !current.diskOnly && current.enabled === desiredEnabled && settled) {
            this.patchState({
              mcp: {
                ...this.state.mcp,
                togglingId: undefined,
                lastAction: { outcome: 'applied', id, serverName: row.serverName, savedAt, appliedAt: Date.now(), ...(backupPath === undefined ? {} : { backupPath }) },
              },
            })
            this.setStatus(`已生效：${row.serverName} 已${desiredEnabled ? '启用' : '停用'}`, 'success')
            return
          }
        }
        if (this.disposed) return
        const mcp = this.state.mcp
        const observed = mcp.rows.find(entry => entry.id === id)
        const restart = mcp.profilePatchPath === input.patchPath && mcp.profileFingerprint === profileFingerprint &&
          mcp.homeFingerprint === input.expectedHome && !mcp.errors.length && mcp.loaderComplete &&
          observed?.layer === 'profile' && !observed.diskOnly && observed.enabled === !desiredEnabled && this.hmrExplicitlyDisabled()
        const profile = basename(dirname(input.patchPath))
        const command = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/u.test(profile) && input.patchPath === join(this.dshHomePath(), 'profiles', profile, 'cordis.patch.yml')
          ? `dsh --profile ${profile}` : '原启动命令'
        const detail = restart
          ? `配置已保存，需要重启：宿主已停用热重载。退出当前 TUI 后用 ${command} 重新打开。`
          : '配置已保存，尚未观察到生效；按 r 刷新，按 4 查看诊断。'
        this.patchState({ mcp: { ...mcp, togglingId: undefined, lastAction: {
          outcome: restart ? 'restart-required' : 'timeout', id, serverName: row.serverName, savedAt, backupPath, detail,
        } } })
        this.setStatus(detail, 'warning')
      } catch (error) {
        this.patchState({
          mcp: {
            ...this.state.mcp,
            togglingId: undefined,
            lastAction: { outcome: error instanceof PatchConflictError ? 'conflict' : 'error', id, serverName: row.serverName, savedAt: Date.now(), detail: error instanceof Error ? error.message : String(error) },
          },
        })
        this.setStatus(`MCP 启停失败：${error instanceof Error ? error.message : String(error)}`, 'error')
        if (error instanceof PatchConflictError) this.offerMcpConflict({ kind: 'toggle', input })
      }
    })
  }

  private offerMcpConflict(intent: McpWriteIntent): void {
    const files = intent.kind === 'toggle' || intent.kind === 'migrate' ? intent.input : intent.session
    const serverName = intent.kind === 'migrate' ? `旧启停迁移（${intent.input.targets.length} 项）` : intent.kind === 'toggle' ? intent.input.serverName : intent.session.serverName ?? String(intent.kind === 'save' ? intent.config.serverName : '')
    const view: McpConflictView = { token: randomUUID(), action: intent.kind, serverName,
      id: intent.kind === 'migrate' ? undefined : intent.kind === 'toggle' ? intent.input.id : intent.session.id,
      patchPath: files.patchPath, homePatchPath: files.homePatchPath }
    this.pendingMcpConflict = { view, intent: copyMcpIntent(intent) }
    this.patchState({ mcp: { ...this.state.mcp, conflict: view } })
  }

  cancelMcpConflict(token?: string): void {
    if (token === undefined) { this.cancelMcpRestore(); this.cancelMcpGroupRepair() }
    if (token !== undefined && this.pendingMcpConflict?.view.token !== token) return
    this.pendingMcpConflict = undefined
    if (this.state.mcp.conflict !== undefined) this.patchState({ mcp: { ...this.state.mcp, conflict: undefined } })
  }

  async previewMcpConflict(token: string): Promise<McpConflictPreview | undefined> {
    return this.withBusy(async () => {
      const pending = this.pendingMcpConflict
      try {
        if (pending?.view.token !== token || pending.view.patchPath !== this.mcpProfilePatchPath() ||
            pending.view.homePatchPath !== join(this.dshHomePath(), 'cordis.patch.yml')) throw new Error('冲突操作已失效，请重新加载')
        pending.plan = undefined
        pending.confirmation = undefined
        const plan = await prepareMcpConflict(pending.intent)
        if (this.disposed || this.pendingMcpConflict !== pending) return undefined
        const confirmation = randomUUID()
        pending.plan = plan
        pending.confirmation = confirmation
        const request = plan.intent
        return { ...pending.view, confirmation, fields: plan.fields, externalFields: plan.externalFields,
          operation: request.kind === 'migrate' ? '迁移原批次旧启停覆盖' : request.kind === 'toggle' ? request.input.disabled ? '停用' : '启用' : request.kind === 'delete' ? '删除' : request.session.id === undefined ? '新增' : '修改',
          ...(request.kind === 'migrate' ? { migrationTargets: structuredClone(request.input.targets) } : {}),
          ...(request.kind === 'save' && request.config.serverName !== pending.view.serverName ? { nextServerName: String(request.config.serverName) } : {}),
          backupRoot: backupsRoot(this.panelHomePath) }
      } catch (error) {
        this.setStatus(error instanceof Error ? error.message : '无法准备冲突操作，请重新加载', 'error')
        return undefined
      }
    })
  }

  async commitMcpConflict(token: string, confirmation: string): Promise<McpToggleOutcome | McpMigrationOutcome | undefined> {
    if (this.state.busy || this.disposed) return
    const pending = this.pendingMcpConflict
    if (pending?.view.token !== token || pending.confirmation !== confirmation || pending.plan === undefined ||
        pending.view.patchPath !== this.mcpProfilePatchPath() || pending.view.homePatchPath !== join(this.dshHomePath(), 'cordis.patch.yml')) {
      this.setStatus('冲突确认已失效，请重新加载', 'warning'); return
    }
    const intent = pending.plan.intent
    const before = this.state.mcp.lastAction
    this.cancelMcpConflict(token)
    if (intent.kind === 'migrate') return this.applyMcpMigration(intent.input)
    if (intent.kind === 'save') await this.saveMcpForm(intent.session, intent.config)
    else if (intent.kind === 'delete') await this.applyMcpDelete(intent.session)
    else await this.applyMcpToggle(intent.input)
    return this.state.mcp.lastAction === before ? undefined : this.state.mcp.lastAction
  }

  // ── MCP groups: private display metadata, isolated by profile ─────────────
  cancelMcpGroupRepair(token?: string): void {
    if (token !== undefined && this.pendingMcpGroupRepair?.view?.token !== token) return
    this.pendingMcpGroupRepair = undefined
    if (this.state.mcp.groupRepair !== undefined) this.patchState({ mcp: { ...this.state.mcp, groupRepair: undefined } })
  }

  async previewMcpGroupRepair(before: McpIdentity, after: McpIdentity): Promise<void> {
    this.cancelMcpConflict()
    const pending: NonNullable<ManagerRuntime['pendingMcpGroupRepair']> = {}
    this.pendingMcpGroupRepair = pending
    before = { serverName: before.serverName, entryId: before.entryId }
    after = { serverName: after.serverName, entryId: after.entryId }
    await this.withBusy(async () => {
      if (this.pendingMcpGroupRepair !== pending) return
      try {
        const patchPath = this.mcpProfilePatchPath()
        if (patchPath === undefined) throw new Error('无法确定当前 profile，请刷新后重试')
        const homePatchPath = join(this.dshHomePath(), 'cordis.patch.yml')
        const plan = await prepareMcpGroupRepair(this.panelHomePath, { patchPath, homePatchPath }, before, after)
        if (this.disposed || this.pendingMcpGroupRepair !== pending || patchPath !== this.mcpProfilePatchPath() ||
            homePatchPath !== join(this.dshHomePath(), 'cordis.patch.yml')) return
        const view: McpGroupRepairView = { token: randomUUID(), confirmation: randomUUID(), before: plan.before,
          after: plan.after, groups: plan.groups, patchPath, homePatchPath, configPath: configFile(this.panelHomePath),
          backupRoot: join(backupsRoot(this.panelHomePath), 'mcp-group-repair') }
        pending.plan = plan
        pending.view = view
        this.patchState({ mcp: { ...this.state.mcp, groupRepair: structuredClone(view) } })
      } catch (error) {
        if (this.pendingMcpGroupRepair === pending) this.cancelMcpGroupRepair()
        this.setStatus(`无法预览分组修复：${error instanceof Error ? error.message : '请刷新后重试'}`, 'error')
      }
    })
    if (this.pendingMcpGroupRepair === pending && pending.view === undefined) this.cancelMcpGroupRepair()
  }

  async commitMcpGroupRepair(token: string, confirmation: string): Promise<string | undefined> {
    if (this.state.busy || this.disposed) return
    const pending = this.pendingMcpGroupRepair
    const view = pending?.view
    if (view?.token !== token || view.confirmation !== confirmation || pending?.plan === undefined ||
        view.patchPath !== this.mcpProfilePatchPath() || view.homePatchPath !== join(this.dshHomePath(), 'cordis.patch.yml')) {
      this.setStatus('分组修复确认已失效，请重新预览', 'warning'); return
    }
    const plan = pending.plan
    this.cancelMcpGroupRepair(token)
    return this.withBusy(async () => {
      try {
        if (view.patchPath !== this.mcpProfilePatchPath() || view.homePatchPath !== join(this.dshHomePath(), 'cordis.patch.yml')) throw new Error('profile 已变化，请重新预览')
        const result = await commitMcpGroupRepair(this.panelHomePath, plan, backupsRoot(this.panelHomePath))
        this.patchState({ config: result.config, configWarning: result.warning,
          mcp: { ...this.state.mcp, groupRepairBackup: result.backupPath } })
        this.setStatus('已修复当前 profile 的分组引用；服务器配置与连接未改变', 'success')
        await this.writeDump('mcp:group-repair')
        return result.backupPath
      } catch (error) { this.setStatus(`分组修复停止：${error instanceof Error ? error.message : '请重新预览'}`, 'error'); return undefined }
    })
  }

  mcpGroupsForCurrentProfile(): McpGroups {
    const path = this.state.mcp.profilePatchPath
    return path === undefined ? {} : groupsForMcpProfile(this.state.config.mcpGroups, path)
  }

  private async mutateMcpGroups(mutate: (groups: McpGroups, path: string) => McpGroups, message: string): Promise<void> {
    this.cancelMcpGroupRepair()
    await this.withBusy(async () => {
      try {
        const path = this.state.mcp.profilePatchPath
        if (path === undefined) throw new Error('无法确定当前 profile，不能保存 MCP 分组')
        const document = await updateMcpGroups(this.panelHomePath, path, (groups) => mutate(groups, mcpProfileKey(path)), this.state.config.mcpGroups)
        this.patchState({ config: document.config, configWarning: document.warning })
        this.setStatus(message, 'success')
        await this.writeDump('mcp:groups')
      } catch (error) { this.setStatus(`MCP 分组操作失败：${error instanceof Error ? error.message : '请刷新后重试'}`, 'error') }
    })
  }

  async createMcpGroup(name: string, members: McpIdentity[] = []): Promise<void> {
    await this.mutateMcpGroups((groups, path) => upsertMcpGroup(groups, path, undefined, name, members.map(mcpMemberKey)).groups, '已创建 MCP 分组（仅显示层）')
  }

  async renameMcpGroup(id: string, name: string): Promise<void> {
    await this.mutateMcpGroups((groups, path) => upsertMcpGroup(groups, path, id, name).groups, '已重命名 MCP 分组')
  }

  async deleteMcpGroup(id: string): Promise<void> {
    await this.mutateMcpGroups((groups, path) => deleteMcpGroup(groups, path, id), '已删除 MCP 分组；服务器配置与连接未改变')
  }

  async setMcpGroupMembership(id: string, row: McpIdentity, member: boolean): Promise<void> {
    await this.mutateMcpGroups((groups, path) => setMcpMembership(groups, path, id, row, member), member ? '已加入 MCP 分组' : '已移出 MCP 分组')
  }

  // ── skill groups (shared groups.json v1) ──────────────────────────────────
  scopeKeyFor(instance: SkillInstance): string {
    if (instance.scope === 'global') return 'global'
    return this.state.scan?.projectRoot ?? 'workspace'
  }

  groupIdsFor(instance: SkillInstance): string[] {
    return groupIdsForSkill(this.state.groups, this.scopeKeyFor(instance), instance.name)
  }

  private groupsFilePath(): string {
    const dshHome = this.state.scan?.dshHome ?? process.env.DSH_HOME ?? join(homedir(), '.dsh')
    return groupsFile(dshHome)
  }

  private async persistGroups(groups: SkillGroups): Promise<void> {
    const expectedFingerprint = this.state.groupsFingerprint
    if (expectedFingerprint === undefined || this.state.groupsWritable !== true) throw new Error(this.state.groupsWarning ?? '技能分组状态未就绪，请按 R 刷新后重试')
    const saved = await saveGroups(this.groupsFilePath(), groups, { expectedFingerprint, backupRoot: backupsRoot(this.panelHomePath) })
    this.patchState({ groups: saved.groups, groupsFingerprint: saved.fingerprint, groupsWritable: saved.writable, groupsWarning: saved.warning,
      ...(saved.backupPath === undefined ? {} : { groupsBackupPath: saved.backupPath }) })
  }

  private groupFailure(error: unknown): void {
    this.setStatus(`分组操作失败：${error instanceof Error ? error.message : String(error)}；文件：${this.groupsFilePath()}`, 'error')
  }

  async createGroup(name: string, instances: SkillInstance[] = []): Promise<void> {
    await this.withBusy(async () => {
      if (!await this.skillsStillInView(instances)) return
      try {
        let groups = this.state.groups
        const created = upsertGroup(groups, undefined, name, instances[0] === undefined ? 'global' : this.scopeKeyFor(instances[0]), [])
        groups = created.groups
        for (const instance of instances) {
          groups = setGroupMembership(groups, created.id, this.scopeKeyFor(instance), instance.name, true)
        }
        await this.persistGroups(groups)
        this.setStatus(`已创建分组 "${name}"${instances.length > 0 ? `，加入 ${instances.length} 个技能` : ''}`, 'success')
      } catch (error) {
        this.groupFailure(error)
      }
    })
  }

  async renameGroup(id: string, name: string): Promise<void> {
    await this.withBusy(async () => {
      const group = this.state.groups[id]
      if (group === undefined) {
        this.setStatus('分组不存在', 'error')
        return
      }
      const trimmed = name.trim()
      if (trimmed.length === 0) {
        this.setStatus('分组名称不能为空', 'error')
        return
      }
      const duplicate = Object.entries(this.state.groups).some(
        ([otherId, other]) => otherId !== id && other.name.toLowerCase() === trimmed.toLowerCase(),
      )
      if (duplicate) {
        this.setStatus(`分组名 "${trimmed}" 已存在`, 'error')
        return
      }
      try {
        await this.persistGroups({ ...this.state.groups, [id]: { ...group, name: trimmed } })
        this.setStatus(`已重命名为 "${trimmed}"`, 'success')
      } catch (error) {
        this.groupFailure(error)
      }
    })
  }

  async deleteGroupById(id: string): Promise<void> {
    await this.withBusy(async () => {
      try {
        await this.persistGroups(deleteGroupOp(this.state.groups, id))
        this.setStatus('已删除分组（技能本身未受影响）', 'success')
      } catch (error) {
        this.groupFailure(error)
      }
    })
  }

  /** Add/remove the given instances to a group (per instance scope key). */
  async setGroupMembershipForInstances(groupId: string, instances: SkillInstance[], member: boolean): Promise<void> {
    await this.withBusy(async () => {
      if (!await this.skillsStillInView(instances)) return
      try {
        let groups = this.state.groups
        for (const instance of instances) {
          groups = setGroupMembership(groups, groupId, this.scopeKeyFor(instance), instance.name, member)
        }
        await this.persistGroups(groups)
        const groupName = this.state.groups[groupId]?.name ?? groupId
        this.setStatus(
          `已${member ? '加入' : '移出'}分组 "${groupName}"：${instances.length} 个技能`,
          'success',
        )
      } catch (error) {
        this.groupFailure(error)
      }
    })
  }

  findInstance(id: string): SkillInstance | undefined {
    return this.state.scan?.instances.find((instance) => instance.id === id)
  }

  async loadDetail(instance: SkillInstance): Promise<void> {
    if (this.state.detail.id === instance.id && ['ready', 'loading'].includes(this.state.detail.status)) return
    const request = ++this.detailRequest
    this.patchState({ detail: { id: instance.id, status: 'loading' } })
    try {
      const preview = await readSkillPreview(instance.skillFile)
      if (this.disposed || request !== this.detailRequest) return
      this.patchState({ detail: { id: instance.id, status: 'ready', ...preview } })
    } catch (error) {
      if (this.disposed || request !== this.detailRequest) return
      this.patchState({
        detail: {
          id: instance.id,
          status: 'error',
          error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
        },
      })
    }
  }

  closeSkillText(): void {
    this.fullTextRequest++; this.pageRequest++
    this.textAbort?.abort(); this.textAbort = undefined
    if (this.textReader !== undefined) void this.textReader.close().catch(() => undefined)
    this.textReader = undefined
    if (!this.disposed) this.patchState({ fullText: undefined })
  }

  async openSkillText(instance: SkillInstance, width: number, rows: number): Promise<void> {
    this.closeSkillText()
    if (this.disposed) return
    const request = this.fullTextRequest
    const controller = new AbortController(); this.textAbort = controller
    let lastProgressAt = 0
    this.patchState({ fullText: { id: instance.id, status: 'loading', lines: [], offset: 0, totalRows: 0, bytesRead: 0, bytes: 0 } })
    try {
      const reader = await SkillTextReader.create(instance.skillFile, width, { signal: controller.signal, progress: (bytesRead, bytes) => {
        if (Date.now() - lastProgressAt < 150 && bytesRead !== bytes) return
        lastProgressAt = Date.now()
        if (request === this.fullTextRequest && this.state.fullText !== undefined) this.patchState({ fullText: { ...this.state.fullText, bytesRead, bytes } })
      } })
      if (this.disposed || request !== this.fullTextRequest) { await reader.close(); return }
      this.textReader = reader
      await this.readSkillTextPage(0, rows)
    } catch (error) {
      if (this.disposed || request !== this.fullTextRequest) return
      this.fullTextFailure(error)
    }
  }

  private fullTextFailure(error: unknown): void {
    if (this.state.fullText === undefined) return
    this.patchState({ fullText: { ...this.state.fullText, status: 'error', lines: [], error: error instanceof Error ? error.message : String(error) } })
  }

  async readSkillTextPage(offset: number, rows: number): Promise<void> {
    const reader = this.textReader, request = ++this.pageRequest
    if (reader === undefined) return
    try {
      const page = await reader.page(offset, rows, this.textAbort?.signal)
      if (this.disposed || request !== this.pageRequest || this.state.fullText === undefined) return
      this.patchState({ fullText: { ...this.state.fullText, ...page, status: 'ready' } })
    } catch (error) {
      if (this.disposed || request !== this.pageRequest) return
      this.fullTextFailure(error)
    }
  }

  /** Write the optional JSON dump (verification/debug); no-op without the env var. */
  async writeDump(reason: string): Promise<void> {
    if (this.dumpPath === undefined) return
    try {
      const payload = {
        generatedAt: new Date().toISOString(),
        reason,
        pid: process.pid,
        node: process.version,
        cwd: process.cwd(),
        env: {
          dshHome: process.env.DSH_HOME ?? null,
          agentsHome: process.env.DSH_AGENTS_HOME ?? null,
          bundledDir: process.env.DSH_BUNDLED_SKILL_DIR ?? null,
        },
        services: this.state.services.map((service) => ({
          name: service.name,
          present: service.present,
          members: service.members,
        })),
        paths: this.state.paths,
        versions: this.state.versions,
        sceneError: this.state.sceneError ?? null,
        scan: this.state.scan,
        activeTab: this.state.activeTab,
        workspaces: this.state.workspaces,
        mcpGroups: this.mcpGroupsForCurrentProfile(),
        configWarning: this.state.configWarning,
        skillGroups: { fingerprint: this.state.groupsFingerprint, writable: this.state.groupsWritable, warning: this.state.groupsWarning, backupPath: this.state.groupsBackupPath },
        trashCleanup: this.state.trashCleanup,
        lastTrashCleanup: this.state.lastTrashCleanup,
        mcp: {
          ...this.state.mcp,
          rows: this.state.mcp.rows.map((row) => ({ ...row, config: maskSecretConfig(row.config) })),
        },
      }
      await mkdir(dirname(this.dumpPath), { recursive: true })
      await writeFile(this.dumpPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8')
      this.patchState({ dumpMessage: `已写入 ${this.dumpPath}` })
    } catch (error) {
      this.patchState({
        dumpMessage: `写入失败：${error instanceof Error ? error.message : String(error)}`,
      })
    }
  }

  /**
   * Login-free UI evidence: append what the scene actually rendered to
   * `SKILL_MCP_PANEL_RENDER_DUMP` (verification/debug only; no env, no I/O).
   */
  writeRenderFrame(reason: string, text: string): void {
    if (this.renderDumpPath === undefined) return
    this.renderFrames += 1
    const header = `\n=== frame ${this.renderFrames} @ ${new Date().toISOString()} ${reason} ===\n`
    void appendFile(this.renderDumpPath, `${header}${text}\n`, 'utf8').catch(() => undefined)
  }

  async dumpNow(): Promise<void> {
    await this.writeDump('manual')
  }

  dispose(): void {
    if (this.disposed) return
    this.closeSkillText()
    this.disposed = true
    this.pendingMcpConflict = undefined
    this.pendingMcpRestore = undefined
    this.pendingMcpGroupRepair = undefined
    if (this.capabilityTimer !== undefined) clearTimeout(this.capabilityTimer)
    if (this.statusTimer !== undefined) clearTimeout(this.statusTimer)
    this.listeners.clear()
  }
}
