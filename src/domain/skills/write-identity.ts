import { createHash } from 'node:crypto'
import { lstat } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import type { SkillInstance } from './types.js'

/** Ignore directory mtime: a sibling in the same batch can change it. */
export async function directoryIdentity(path: string, allowMissing = false): Promise<string> {
  const parts: string[] = []
  let current = resolve(path)
  while (true) {
    const info = await lstat(current, { bigint: true }).catch(error => {
      if (allowMissing && error.code === 'ENOENT') return undefined
      throw error
    })
    if (info && !info.isDirectory()) throw new Error(`目录经过符号链接或不是普通目录，已拒绝写入：${current}`)
    parts.push(info ? `${info.dev}:${info.ino}:${info.birthtimeNs}` : '-')
    if (dirname(current) === current) break
    current = dirname(current)
  }
  return createHash('sha256').update(JSON.stringify([resolve(path), parts])).digest('hex')
}

// Keep filesystem identities private, outside render snapshots and persisted UI data.
const files = new WeakMap<SkillInstance, string | undefined>()
async function fileIdentity(file: string, raw: Buffer): Promise<string> {
  const parent = await directoryIdentity(dirname(file))
  const info = await lstat(file, { bigint: true })
  if (!info.isFile()) throw new Error('技能文件不是普通文件，符号链接仅供浏览')
  return createHash('sha256').update(`${parent}:${info.dev}:${info.ino}:${info.birthtimeNs}:`).update(raw).digest('hex')
}

export async function rememberSkill(row: SkillInstance, raw: Buffer): Promise<void> {
  files.set(row, await fileIdentity(row.skillFile, raw).catch(() => undefined))
}

export async function checkSkill(row: SkillInstance, raw: Buffer): Promise<void> {
  const actual = await fileIdentity(row.skillFile, raw)
  if (files.get(row) !== actual) throw new Error('技能文件或目录已变化，请刷新后重试')
}
