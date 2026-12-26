import { sessionInfo } from '../domain/backends.js'

type Channel = Parameters<typeof sessionInfo>[0] & { mcpStatus?(): unknown }
type Row = { name?: string; status: string; tools?: number }
export type CodexReport =
  | { kind: 'unsupported' | 'loading' | 'hidden' | 'unavailable' }
  | { kind: 'report'; rows: Row[]; readAt: number }

// dsh-TUI 0.21.4 returns localized presentation lines, not a typed inventory.
// Copy only allowlisted tokens. A status can describe authentication OR runtime.
const statuses = new Set(['connected', 'connecting', 'disconnected', 'failed', 'disabled', 'unknown',
  'needs-auth', 'unsupported', 'notLoggedIn', 'bearerToken', 'oAuth', 'oauth'])
const header = /^(?:MCP servers \(([1-9]\d{0,3})\)|MCP 服务器（([1-9]\d{0,3})）)$/u
const entry = /^  ([a-zA-Z0-9_.-]{1,128}) · ([a-zA-Z-]+)(?: · (\d{1,7}) (?:tools|个工具))?$/u

export function readCodexReport(channel: Channel, binding: string, diskNames: ReadonlySet<string>): CodexReport {
  try {
    const session = sessionInfo(channel, false)
    if (session.id !== 'codex' || session.binding !== binding || typeof channel.mcpStatus !== 'function') {
      return { kind: 'unsupported' }
    }
    const lines = channel.mcpStatus()
    const readAt = Date.now()
    if (!Array.isArray(lines) || !lines.length || lines.length > 10000 ||
        !lines.every(line => typeof line === 'string' && line.length < 512)) return { kind: 'hidden' }
    if (lines.length === 1) {
      if (['没有配置 MCP 服务器', 'No MCP servers configured'].includes(lines[0])) return { kind: 'report', rows: [], readAt }
      if (['正在读取 MCP 状态，稍后再运行 /mcp', 'Reading MCP status; run /mcp again in a moment'].includes(lines[0])) {
        return { kind: 'loading' }
      }
    }
    const count = header.exec(lines[0])
    if (!count || Number(count[1] ?? count[2]) !== lines.length - 1) return { kind: 'hidden' }
    const rows: Row[] = []
    for (const line of lines.slice(1)) {
      const match = entry.exec(line)
      if (!match || !statuses.has(match[2]!)) return { kind: 'hidden' }
      const name = match[1]!
      rows.push({
        ...(diskNames.has(name) ? { name } : {}),
        status: match[2]!,
        ...(match[3] === undefined ? {} : { tools: Number(match[3]) }),
      })
    }
    return { kind: 'report', readAt, rows }
  } catch { return { kind: 'unavailable' } }
}
