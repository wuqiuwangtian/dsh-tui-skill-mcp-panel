import { isDeepStrictEqual } from 'node:util'
import { parse } from 'smol-toml'
import { findNodeAtLocation, parseTree, type Node } from 'jsonc-parser'
import { table } from './native.js'
import { patchFingerprint } from './write.js'

export type NativeTarget = 'codex' | 'acp-agy'
export type NativeAction =
  | { kind: 'add'; name: string; command: string; args: string[] }
  | { kind: 'add'; name: string; url: string }
  | { kind: 'edit'; name: string; newName?: string; command?: string; args?: string[]; url?: string }
  | { kind: 'delete'; name: string }
  | { kind: 'toggle'; name: string }
  | { kind: 'undo' }

export class NativeError extends Error {}
export function requireNative(ok: unknown, message: string): asserts ok {
  if (!ok) throw new NativeError(message)
}

type RecordData = Record<string, unknown>
const malformed = '原生配置格式不受支持，未写入'
const changed = '受管项已被外部修改，请刷新'
export const validServerName = (name: string) => /^[a-zA-Z0-9_-]{1,64}$/u.test(name) && !Object.hasOwn(Object.prototype, name)

function checkKeys(node: Node): void {
  if (node.type === 'object') {
    const keys = node.children?.map(item => item.children?.[0]?.value) ?? []
    requireNative(new Set(keys).size === keys.length, 'JSON 存在重复键，未写入')
  }
  for (const child of node.children ?? []) checkKeys(child)
}

function document(target: NativeTarget, text: string) {
  const codex = target === 'codex'
  const key = codex ? 'mcp_servers' : 'mcpServers'
  const tree = codex ? undefined : parseTree(text)
  if (!codex) {
    requireNative(tree?.type === 'object', malformed)
    checkKeys(tree)
  }
  const config: unknown = codex ? parse(text, { maxDepth: 64, integersAsBigInt: true }) : JSON.parse(text)
  requireNative(table(config), malformed)
  const servers = config[key] === undefined ? (codex ? Object.create(null) : {}) : config[key]
  requireNative(table(servers), malformed)
  return { config, key, servers, tree }
}

export function newRow(target: NativeTarget, add: Extract<NativeAction, { kind: 'add' }>): RecordData {
  const codex = target === 'codex'
  const row: RecordData = codex ? { enabled: false } : { disabled: true }
  const safe = (s: string) => typeof s === 'string' && s.length <= 4096 && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(s)
  if ('url' in add) {
    const url = URL.parse(add.url)
    requireNative(safe(add.url) && url && /^https?:$/u.test(url.protocol) && !url.username && !url.password && !url.search && !url.hash,
      '请输入不含账号、查询参数或片段的 HTTP(S) 地址')
    row[codex ? 'url' : 'serverUrl'] = add.url
  } else {
    requireNative(safe(add.command) && add.command.trim() && Array.isArray(add.args) && add.args.length <= 128 && add.args.every(safe),
      '请检查可执行程序及参数数组')
    row.command = add.command
    row.args = add.args
  }
  return row
}

function stanza(name: string, row: RecordData, newline: string): string {
  return [`[mcp_servers.${name}]`, ...Object.entries(row).map(([key, value]) =>
    `${key} = ${JSON.stringify(value)}`), ''].join(newline)
}

function rowText(target: NativeTarget, name: string, row: RecordData, text: string) {
  return target === 'codex' ? stanza(name, row, text.includes('\r\n') ? '\r\n' : '\n') : JSON.stringify(row)
}

// Ownership is recorded separately at creation. A name or a TOML comment alone never grants it.
export function inspectNative(target: NativeTarget, text: string, owners: Record<string, string>) {
  const doc = document(target, text)
  const verified: Record<string, string> = {}
  for (const [name, digest] of Object.entries(owners)) {
    const row = doc.servers[name]
    if (!validServerName(name) || !table(row)) continue
    // External TOML edits can introduce non-JSON values, including bigint.
    let block: string
    try { block = rowText(target, name, row, text) } catch { continue }
    if (patchFingerprint(block) !== digest) continue
    if (doc.tree) {
      const node = findNodeAtLocation(doc.tree, [doc.key, name])
      if (!node || text.slice(node.offset, node.offset + node.length) !== block) continue
    } else if (text.indexOf(block) < 0 || text.indexOf(block) !== text.lastIndexOf(block)) continue
    verified[name] = digest
  }
  return { ...doc, verified }
}

// JSON member removal also consumes exactly one adjacent comma. Never reprint
// the whole object: other entries may contain significant number spellings.
function removeMember(text: string, property: Node): string {
  const siblings = property.parent!.children!
  const index = siblings.indexOf(property)
  const left = siblings[index - 1]
  const right = siblings[index + 1]
  let start = property.offset
  let end = start + property.length
  if (left) start = left.offset + left.length
  else if (right) end = right.offset
  return text.slice(0, start) + text.slice(end)
}

function replacement(target: NativeTarget, old: RecordData, action: Extract<NativeAction, { kind: 'edit' }>) {
  const name = action.newName ?? action.name
  const previousUrl = target === 'codex' ? old.url : old.serverUrl
  requireNative(action.url === undefined || (action.command === undefined && action.args === undefined), malformed)
  const url = action.url ?? (action.command === undefined ? previousUrl : undefined)
  let next: RecordData
  if (typeof url === 'string') {
    requireNative(action.args === undefined, 'HTTP 地址不能设置 stdio 参数')
    next = newRow(target, { kind: 'add', name, url })
  } else {
    const command = action.command ?? old.command
    const args = action.args ?? old.args ?? []
    requireNative(typeof command === 'string' && Array.isArray(args), malformed)
    next = newRow(target, { kind: 'add', name, command, args })
  }
  const flag = target === 'codex' ? 'enabled' : 'disabled'
  requireNative(name !== action.name || !isDeepStrictEqual({ ...old, [flag]: next[flag] }, next), '内容没有变化，未写入')
  return next
}

export function editNative(target: NativeTarget, text: string, owners: Record<string, string>, action: Exclude<NativeAction, { kind: 'undo' }>) {
  const { name } = action
  requireNative(validServerName(name), '名称限 1–64 位字母、数字、下划线或连字符，不能用保留名称')
  const { config, key, servers, tree, verified } = inspectNative(target, text, owners)
  const newline = text.includes('\r\n') ? '\r\n' : '\n'
  let next: string
  let row: RecordData | undefined
  const destination = action.kind === 'edit' ? action.newName ?? name : name
  if (destination !== name) {
    requireNative(validServerName(destination), '新名称无效')
    requireNative(!Object.hasOwn(servers, destination), '已有同名 MCP，不能覆盖')
  }
  if (action.kind === 'add') {
    requireNative(!Object.hasOwn(servers, name), '已有同名 MCP，不能覆盖')
    row = newRow(target, action)
    if (!tree) {
      next = text + (text && !text.endsWith('\n') ? newline : '') + stanza(name, row, newline)
    } else {
      const parent = findNodeAtLocation(tree, [key])
      const object = parent ?? tree
      const pos = object.offset + object.length - 1
      const pair = JSON.stringify(name) + ': ' + JSON.stringify(row)
      const field = parent ? pair : `"mcpServers": {${pair}}`
      next = text.slice(0, pos) + (object.children?.length ? ',' : '') + newline + '  ' + field + newline + text.slice(pos)
    }
  } else {
    const old = servers[name]
    requireNative(Object.hasOwn(verified, name) && table(old), changed)
    const flag = tree ? 'disabled' : 'enabled'
    requireNative(typeof old[flag] === 'boolean', changed)
    if (action.kind === 'toggle') row = { ...old, [flag]: !old[flag] }
    else if (action.kind === 'edit') row = replacement(target, old, action)
    else requireNative(action.kind === 'delete', malformed)

    if (tree) {
      const node = findNodeAtLocation(tree, [key, name])!
      const property = node.parent!
      if (!row) next = removeMember(text, property)
      else {
        const start = destination === name ? node.offset : property.offset
        const prefix = destination === name ? '' : JSON.stringify(destination) + ': '
        next = text.slice(0, start) + prefix + JSON.stringify(row) + text.slice(node.offset + node.length)
      }
    } else {
      const previous = rowText(target, name, old, text)
      const offset = text.indexOf(previous)
      next = text.slice(0, offset) + (row ? stanza(destination, row, newline) : '') + text.slice(offset + previous.length)
    }
    delete verified[name]
    delete servers[name]
  }
  config[key] = servers
  if (row) {
    servers[destination] = tree ? row : Object.assign(Object.create(null), row)
    verified[destination] = patchFingerprint(rowText(target, destination, row, next))
  }
  requireNative(Buffer.byteLength(next) <= 2 * 1024 * 1024, malformed)
  const parsed = document(target, next).config
  // Removing the last TOML child also removes its implicit parent table.
  if (!tree && !row && !Object.keys(servers).length && !Object.hasOwn(parsed, key)) delete config[key]
  requireNative(isDeepStrictEqual(parsed, config), malformed)
  return { next, owners: verified }
}
