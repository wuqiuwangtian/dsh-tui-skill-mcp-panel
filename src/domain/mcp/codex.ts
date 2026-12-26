import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parse } from 'smol-toml'
import { projectDirectories } from '../skills/discovery.js'
import { readLayer, summarize, table, type Layer, type NativeInventory } from './native.js'

type Trust = 'trusted' | 'untrusted' | 'unknown'
export interface CodexInventory extends NativeInventory { trust: Trust }

async function scanLayer(layer: Layer, directories: string[], result: CodexInventory) {
  await readLayer(layer, result, text => {
    const issue = (reason: 'syntax' | 'shape') => { result.issues.push({ ...layer, reason }) }
    let config
    try { config = parse(text, { maxDepth: 64 }) } catch { return issue('syntax') }
    if (layer.source === 'user' && table(config.projects)) {
      for (const dir of directories) {
        const project = config.projects[dir]
        if (!table(project)) continue
        const level = project.trust_level
        if (level === 'trusted' || level === 'untrusted') {
          result.trust = level
          break
        }
      }
    }
    if (config.mcp_servers === undefined) return
    if (!table(config.mcp_servers)) return issue('shape')
    for (const [name, entry] of Object.entries(config.mcp_servers)) {
      result.rows.push(summarize(layer, name, entry, 'codex'))
    }
  })
}

export async function codexInventory(cwd?: string, home = process.env.CODEX_HOME || join(homedir(), '.codex')): Promise<CodexInventory> {
  const result: CodexInventory = { trust: 'unknown', rows: [], issues: [], checked: 0 }
  const directories = projectDirectories(cwd)
  const user = resolve(home, 'config.toml')
  await scanLayer({ path: user, source: 'user' }, directories, result)
  for (const dir of directories) {
    const path = join(dir, '.codex/config.toml')
    if (path !== user) await scanLayer({ path, source: dir === directories[0] ? 'cwd' : 'ancestor' }, directories, result)
  }
  const names = new Map<string, number>()
  for (const row of result.rows) names.set(row.name, (names.get(row.name) ?? 0) + 1)
  for (const row of result.rows) row.repeated = names.get(row.name)! > 1
  return result
}
