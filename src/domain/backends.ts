import { readdir, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'
import { buildSkillRoots, projectDirectories } from './skills/discovery.js'

export const targets = { dsh: 'DSH', codex: 'Codex', 'acp-agy': 'Antigravity' } as const
export type Target = keyof typeof targets
export function isTarget(id: string): id is Target { return Object.hasOwn(targets, id) }

interface ChannelInfo {
  backendCapabilities?: { backendId?: string; commands?: readonly string[] }
  sessionRef?: { backendId?: string; sessionId?: string }
  agentBindingGeneration?: number
  cwd?: string
}

export function sessionInfo(channel: ChannelInfo, legacyDsh: boolean) {
  const caps = channel.backendCapabilities
  const sid = channel.sessionRef?.backendId
  const bid = caps?.backendId
  const conflict = sid !== undefined && bid !== undefined && sid !== bid
  const detected = sid ?? bid
  const id = conflict ? 'unknown' : typeof detected === 'string' && detected ? detected
    : legacyDsh && !caps && !channel.sessionRef ? 'dsh' : 'unknown'
  return {
    id, conflict, cwd: channel.cwd,
    hasMcp: !conflict && Array.isArray(caps?.commands) && caps.commands.some(c => c === 'mcp' || c === '/mcp') === true,
    binding: JSON.stringify([id, channel.agentBindingGeneration, channel.sessionRef?.sessionId, channel.cwd]),
  }
}

// Only conventional local skill directories. Never infer write access from a preset.
export const previews = {
  claude: { name: 'Claude', user: ['.claude'], project: ['.claude'] },
  'acp-opencode': { name: 'OpenCode', user: ['.config/opencode', '.claude', '.agents'], project: ['.opencode', '.claude', '.agents'] },
  'acp-gemini': { name: 'Gemini CLI', user: ['.gemini', '.agents'], project: ['.gemini', '.agents'] },
  'acp-qwen': { name: 'Qwen Code', user: ['.qwen', '.agents'], project: ['.qwen', '.agents'] },
  'acp-pi': { name: 'Pi', user: ['.pi/agent', '.agents'], project: ['.pi', '.agents'] },
} as const
export type Preview = keyof typeof previews
export function isPreview(id: string): id is Preview { return Object.hasOwn(previews, id) }

export function skillLocation(root: string, cwd?: string, home = homedir()) {
  if (root === join(home, '.gemini/config/skills')) return { origin: 'Antigravity 用户', impact: 'Antigravity CLI 与桌面应用可能共用此目录。' }
  if (root === join(home, '.gemini/antigravity-cli/skills')) return { origin: 'Antigravity CLI', impact: '影响读取该用户目录的所有 CLI 工作区。' }
  if (root === join(home, '.gemini/skills')) return { origin: 'Gemini 用户', impact: '共享目录：可能影响 Gemini CLI 与 Antigravity。' }
  const origin = root === join(home, '.agents/skills') ? '用户' :
    cwd && root === resolve(cwd, '.agents/skills') ? '当前目录' : '上级目录'
  return { origin, impact: '共享目录：可能影响 DSH、Codex、Antigravity 等工具。' }
}

export interface SkillFile { file: string; shared: boolean; origin?: string; disabled?: boolean }
export interface Inventory { files: SkillFile[]; unreadable: number; roots: string[] }

// Discover candidate files only. DSH precedence, metadata and enabled flags
// are not portable to another agent. Never read skill bodies in this view.
export async function inventory(target: Target | Preview, cwd: string | undefined, home = homedir()): Promise<Inventory> {
  const sources = new Map<string, boolean>()
  const local = cwd && isAbsolute(cwd) ? resolve(cwd) : undefined
  const origins = new Map<string, string>()
  if (isPreview(target)) {
    const preset = previews[target]
    function add(base: string, dirs: readonly string[], scope: string) {
      for (const dir of dirs) {
        const root = join(base, dir, 'skills')
        if (sources.has(root)) continue
        sources.set(root, dir === '.agents' || dir === '.claude' || dir === '.gemini')
        origins.set(root, scope + ' ' + dir)
      }
    }
    if (local) add(local, preset.project, '当前目录')
    add(home, preset.user, '用户')
  } else if (target === 'dsh') {
    for (const root of buildSkillRoots({ cwd: local })) {
      if (local || root.scope !== 'workspace') sources.set(root.path, root.source === 'project-agents' || root.source === 'user-agents')
    }
  } else if (isTarget(target)) {
    if (target === 'codex') {
      for (const dir of projectDirectories(local)) sources.set(join(dir, '.agents/skills'), true)
    } else if (local) sources.set(join(local, '.agents/skills'), true)
    sources.set(join(home, '.agents/skills'), true)
    if (target === 'acp-agy') {
      sources.set(join(home, '.gemini/config/skills'), true)
      sources.set(join(home, '.gemini/antigravity-cli/skills'), false)
      sources.set(join(home, '.gemini/skills'), true)
    }
  }
  const found = new Map<string, SkillFile>()
  let unreadable = 0
  function count(error: unknown) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') unreadable++
  }
  for (const [root, shared] of sources) {
    try {
      const entries = await readdir(root, { withFileTypes: true })
      for (const entry of entries) {
        if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
        if (target !== 'dsh' && entry.name.startsWith('.')) continue
        const dir = join(root, entry.name)
        for (const leaf of target === 'dsh' || isPreview(target) ? ['SKILL.md'] : ['SKILL.md', 'SKILL.md.disabled']) {
          const file = join(dir, leaf)
          try {
            if (!(await stat(file)).isFile()) continue
            const path = await realpath(file)
            const origin = origins.get(root) ?? skillLocation(root, local, home).origin
            const previous = found.get(path)
            if (!previous || (shared && !previous.shared) || (shared === previous.shared && file === path)) {
              found.set(path, { file, shared, ...(target !== 'dsh' ? { origin } : {}),
                ...(leaf.endsWith('.disabled') ? { disabled: true } : {}) })
            }
          } catch (error) { count(error) }
        }
      }
    } catch (error) { count(error) }
  }
  return { files: [...found.values()], unreadable, roots: [...sources.keys()] }
}
