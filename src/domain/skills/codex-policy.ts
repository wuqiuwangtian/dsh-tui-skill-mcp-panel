import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { parse } from 'smol-toml'
import { panelHome } from '../store.js'
import { nativeConfigPath, readNativeSnapshot } from '../mcp/native-write.js'
import { requireNative } from '../mcp/native-edit.js'
import { table } from '../mcp/native.js'
import { writePatchFileAtomic } from '../mcp/patch.js'
import { patchFingerprint, withPatchLock } from '../mcp/write.js'
import { assertTrashDirectory } from './trash-lock.js'
import { projectDirectories } from './discovery.js'

type Rule = { name?: string; path?: string; enabled: boolean }
export interface CodexPolicy { version: string; rules: Rule[] }
const conflict = 'Codex 规则已变化，请刷新'
const unsupported = '技能配置格式不支持或存在项目覆盖，已禁止改写'

function readRules(config: Record<string, unknown>): Rule[] {
  if (config.skills === undefined) return []
  requireNative(table(config.skills), unsupported)
  const entries = config.skills.config
  if (entries === undefined) return []
  requireNative(Array.isArray(entries), unsupported)
  for (const rule of entries) {
    requireNative(table(rule) && typeof rule.enabled === 'boolean' &&
      ((typeof rule.name === 'string' && rule.path === undefined) ||
       (typeof rule.path === 'string' && rule.name === undefined)), unsupported)
  }
  return entries
}

async function load(cwd?: string) {
  const path = nativeConfigPath('codex')
  const { text, fingerprint } = await readNativeSnapshot(path)
  const config = parse(text, { integersAsBigInt: true, maxDepth: 64 })
  const rules = readRules(config)
  const layers = [path, fingerprint]
  for (const dir of projectDirectories(cwd)) {
    const project = join(dir, '.codex/config.toml')
    if (project === path) continue
    const snapshot = await readNativeSnapshot(project)
    const local = parse(snapshot.text, { maxDepth: 64 })
    requireNative(local.skills === undefined || (table(local.skills) && local.skills.config === undefined), unsupported)
    layers.push(project, snapshot.fingerprint)
  }
  return { path, config, text, fingerprint, rules, version: patchFingerprint(JSON.stringify(layers)) }
}

export async function codexPolicy(cwd?: string): Promise<CodexPolicy> {
  const { version, rules } = await load(cwd)
  return { version, rules: rules.map(({ name, path, enabled }) => ({ name, path, enabled })) }
}

export function matchingRule(policy: CodexPolicy, file: string, name: string) {
  return policy.rules.findLast(rule => rule.path === file || rule.name === name)
}

export async function toggleCodex(cwd: string | undefined, expected: string, file: string, name: string, guard: () => Promise<void>) {
  const path = nativeConfigPath('codex')
  await guard()
  await assertTrashDirectory(dirname(path))
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  await withPatchLock(path, async () => {
    const loaded = await load(cwd)
    requireNative(loaded.version === expected && path === loaded.path, conflict)
    const { text, config, rules, fingerprint } = loaded
    const enabled = !(matchingRule(loaded, file, name)?.enabled ?? true)
    const newline = text.includes('\r\n') ? '\r\n' : '\n'
    // Preserve manual selectors and their order. Only remove our exact trailing
    // override if doing so restores the requested prior state.
    const suffix = (value: boolean) => [ '', '# skill-mcp-panel: Codex', '[[skills.config]]',
      'path = ' + JSON.stringify(file), 'enabled = ' + value, '' ].join(newline)
    const previous = suffix(!enabled)
    const revert = text.endsWith(previous) && rules.at(-1)?.path === file &&
      (matchingRule({ ...loaded, rules: rules.slice(0, -1) }, file, name)?.enabled ?? true) === enabled
    const next = revert ? text.slice(0, -previous.length) : text + suffix(enabled)
    requireNative(Buffer.byteLength(next) <= 2 * 1024 * 1024, unsupported)
    const parsed = parse(next, { integersAsBigInt: true, maxDepth: 64 })
    const after = readRules(parsed)
    const rule = Object.assign(Object.create(null), { path: file, enabled })
    requireNative(isDeepStrictEqual(after, revert ? rules.slice(0, -1) : [...rules, rule]), unsupported)
    for (const doc of [config, parsed]) {
      if (table(doc.skills)) {
        delete doc.skills.config
        if (!Object.keys(doc.skills).length) delete doc.skills
      }
    }
    requireNative(isDeepStrictEqual(config, parsed), unsupported)
    if (fingerprint !== 'missing') {
      const backups = join(panelHome(), 'native-skills', 'codex-backups')
      await assertTrashDirectory(backups)
      await mkdir(backups, { recursive: true, mode: 0o700 })
      await writeFile(join(backups, randomUUID() + '.bak'), text, { flag: 'wx', mode: 0o600 })
    }
    await writePatchFileAtomic(path, next, async () => {
      await guard()
      requireNative((await load(cwd)).version === expected, conflict)
    })
  }, { resourceName: 'Codex config.toml' })
}
