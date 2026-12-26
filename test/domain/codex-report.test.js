import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sessionInfo } from '../../lib/types/domain/backends.js'
import { readCodexReport } from '../../lib/types/host/codex-report.js'

function channel(lines) {
  return { sessionRef: { backendId: 'codex', sessionId: 'a' }, mcpStatus: () => lines }
}
const binding = sessionInfo(channel([]), false).binding
const read = lines => readCodexReport(channel(lines), binding, new Set(['one']))

test('localized reports expose only known disk names and verbatim status codes, never inferred success', () => {
  const zh = read(['MCP 服务器（2）', '  one · connected · 0 个工具', '  private-fixture · notLoggedIn · 3 个工具'])
  assert.equal(zh.kind, 'report')
  assert.ok(zh.readAt > 0)
  assert.deepEqual(zh.rows, [{ name: 'one', status: 'connected', tools: 0 }, { status: 'notLoggedIn', tools: 3 }])
  assert.deepEqual(read(['MCP servers (1)', '  one · unknown']).rows, [{ name: 'one', status: 'unknown' }])
  assert.deepEqual(read(['没有配置 MCP 服务器']).rows, [])
  assert.deepEqual(read(['No MCP servers configured']).rows, [])
  assert.equal(read(['正在读取 MCP 状态，稍后再运行 /mcp']).kind, 'loading')
  assert.equal(read(['Reading MCP status; run /mcp again in a moment']).kind, 'loading')
})

test('unexpected, incomplete or hostile lines never appear in the result', () => {
  for (const value of [null, [], {}, ['error private-fixture'], ['MCP servers (2)', '  one · connected'],
    ['MCP servers (1)', '  one · private-fixture'], ['MCP servers (1)', '  one · connected · 1 tools\nprivate-fixture'],
    ['MCP servers (1)', '  one · connected', 'private-fixture'], ['MCP servers (1)', '  one · connected · 999999999 tools']]) {
    assert.deepEqual(read(value), { kind: 'hidden' })
  }
  const broken = channel([])
  broken.mcpStatus = () => { throw Error('private-fixture') }
  assert.deepEqual(readCodexReport(broken, binding, new Set()), { kind: 'unavailable' })
})

test('a different binding or another agent is never queried', () => {
  let calls = 0
  for (const patch of [{ sessionRef: { backendId: 'codex', sessionId: 'b' } },
    { cwd: '/another' }, { agentBindingGeneration: 2 }, { backendCapabilities: { backendId: 'dsh' } }]) {
    const changed = { ...channel([]), ...patch, mcpStatus() { calls++ } }
    assert.equal(readCodexReport(changed, binding, new Set()).kind, 'unsupported')
  }
  assert.equal(calls, 0)
})
