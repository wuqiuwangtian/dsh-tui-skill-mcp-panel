import { constants } from 'node:fs'
import { open, realpath } from 'node:fs/promises'

type Source = 'user' | 'cwd' | 'ancestor'
export interface Layer { path: string; source: Source }
export interface NativeRow extends Layer {
  name: string
  transport: 'stdio' | 'HTTP' | 'unknown' | 'invalid'
  enabled: 'on' | 'off' | 'defaultOn' | 'unspecified' | 'invalid'
  repeated: boolean
}
export interface NativeInventory {
  rows: NativeRow[]
  issues: (Layer & { reason: 'read' | 'syntax' | 'shape' | 'size' | 'link' })[]
  checked: number
}

export function table(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
}

// Never retain raw configuration, parser messages, arguments, environment values or endpoints.
export function summarize(layer: Layer, name: string, value: unknown, format: 'codex' | 'agy'): NativeRow {
  const row: NativeRow = { ...layer, name, transport: 'invalid', enabled: 'invalid', repeated: false }
  if (!table(value)) return row
  const { command } = value
  const url = format === 'codex' ? value.url : value.serverUrl
  const enabled = format === 'codex' ? value.enabled :
    typeof value.disabled === 'boolean' ? !value.disabled : value.disabled
  row.enabled = enabled === undefined ? 'unspecified' : enabled === true ? 'on' : enabled === false ? 'off' : 'invalid'
  if (command === undefined && url === undefined) row.transport = 'unknown'
  else if (typeof command === 'string' && command.trim() && url === undefined) row.transport = 'stdio'
  else if (typeof url === 'string' && url.trim() && command === undefined) row.transport = 'HTTP'
  // agy 1.6.4 removes disabled on enable. Do not infer defaults for malformed rows.
  if (format === 'agy' && enabled === undefined && (row.transport === 'stdio' || row.transport === 'HTTP')) {
    row.enabled = 'defaultOn'
  }
  return row
}

const limit = 2 * 1024 * 1024
export async function readLayer(layer: Layer, result: NativeInventory, consume: (text: string) => void) {
  result.checked++
  const issue = (reason: NativeInventory['issues'][number]['reason']) => { result.issues.push({ ...layer, reason }) }
  try {
    // A project must not redirect the preview to an unrelated file.
    const path = await realpath(layer.path)
    if (layer.source !== 'user' && path !== layer.path) return issue('link')
    const handle = await open(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW)
    let text: string
    try {
      const info = await handle.stat()
      if (!info.isFile()) return issue('read')
      if (info.size > limit) return issue('size')
      const buffer = Buffer.alloc(info.size + 1)
      let offset = 0
      while (offset < buffer.length) {
        const { bytesRead } = await handle.read(buffer, offset, buffer.length - offset, offset)
        if (!bytesRead) break
        offset += bytesRead
      }
      if (offset !== info.size) return issue('read')
      text = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, offset))
    } finally { await handle.close() }
    consume(text)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') issue('read')
  }
}
