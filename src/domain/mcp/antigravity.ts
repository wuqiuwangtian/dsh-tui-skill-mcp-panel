import { homedir } from 'node:os'
import { join } from 'node:path'
import { readLayer, summarize, table, type Layer, type NativeInventory } from './native.js'

export type AntigravityInventory = NativeInventory

export async function antigravityInventory(home = homedir()): Promise<AntigravityInventory> {
  const result: NativeInventory = { checked: 0, rows: [], issues: [] }
  const layer: Layer = { path: join(home, '.gemini/config/mcp_config.json'), source: 'user' }
  await readLayer(layer, result, text => {
    if (!text.trim()) return
    let config: unknown
    try { config = JSON.parse(text) } catch {
      result.issues.push({ ...layer, reason: 'syntax' })
      return
    }
    if (table(config) && !Object.hasOwn(config, 'mcpServers')) return
    if (!table(config) || !table(config.mcpServers)) {
      result.issues.push({ ...layer, reason: 'shape' })
      return
    }
    for (const [name, value] of Object.entries(config.mcpServers)) {
      result.rows.push(summarize(layer, name, value, 'agy'))
    }
  })
  return result
}
