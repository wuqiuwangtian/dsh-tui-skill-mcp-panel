// Feasibility probe only. No host action or profile path is accepted by this fixture.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { lstat, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { parse } from 'smol-toml'
import { PatchConflictError, patchFingerprint, readExactUtf8, withPatchLock } from '../../lib/types/domain/mcp/write.js'
import { writePatchFileAtomic } from '../../lib/types/domain/mcp/patch.js'

const original = [
  '# Preserve spacing and comments. 中文',
  '[mcp_servers.other]',
  'enabled = true',
  'command = "other"',
  '[mcp_servers."panel.fixture"]',
  'enabled = true  # only this token changes',
  'command = "local-fixture"',
  'args = ["enabled = true"]',
  '[mcp_servers."panel.fixture".env]',
  'TOKEN = "test-only-secret"',
  '',
].join('\r\n')

// A future owner record would store the location and fingerprint at creation.
// Never infer ownership by matching a TOML key, server name or comment.
function flip(text, offset) {
  const before = parse(text)
  const target = before.mcp_servers['panel.fixture']
  if (typeof target.enabled !== 'boolean') throw Error('unsupported declaration')
  const token = String(target.enabled)
  if (!text.startsWith(token, offset)) throw Error('stale offset')
  const next = text.slice(0, offset) + String(!target.enabled) + text.slice(offset + token.length)
  target.enabled = !target.enabled
  if (!isDeepStrictEqual(parse(next), before)) throw Error('unexpected semantic change')
  return next
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'codex-toggle-probe-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const path = join(root, 'config.toml')
  await writeFile(path, original, { mode: 0o600 })
  const offset = original.indexOf('true  # only')
  const fingerprint = patchFingerprint(original)
  async function verify(expected) {
    const info = await lstat(path)
    if (!info.isFile() || info.nlink !== 1) throw Error('unsafe target')
    const text = await readExactUtf8(path)
    if (patchFingerprint(text) !== expected) throw new PatchConflictError()
    return text
  }
  async function commit(intervene) {
    return withPatchLock(path, async () => {
      const current = await verify(fingerprint)
      const next = flip(current, offset)
      const backup = join(root, randomUUID() + '.bak')
      await writeFile(backup, current, { flag: 'wx', mode: 0o600 })
      await writePatchFileAtomic(path, next, async () => {
        await intervene?.()
        await verify(fingerprint)
      })
      const after = patchFingerprint(next)
      await verify(after)
      const undo = () => withPatchLock(path, async () => {
        await verify(after)
        const saved = await readExactUtf8(backup)
        if (patchFingerprint(saved) !== fingerprint) throw Error('backup changed')
        await writePatchFileAtomic(path, saved, () => verify(after))
        await verify(fingerprint)
      })
      return { backup, undo }
    })
  }
  return { path, root, commit }
}

test('Codex probe: change one boolean, keep exact private backup and undo byte-for-byte', async t => {
  const { path, commit } = await fixture(t)
  const { backup, undo } = await commit()
  assert.equal(await readFile(path, 'utf8'), original.replace('true  # only', 'false  # only'))
  assert.equal((await lstat(backup)).mode & 0o777, 0o600)
  assert.equal(await readFile(backup, 'utf8'), original)
  await undo()
  assert.equal(await readFile(path, 'utf8'), original)
  await assert.rejects(undo(), PatchConflictError)
})

test('Codex probe: offset cannot change another server or a token inside a string', () => {
  assert.throws(() => flip(original, original.indexOf('true')), /unexpected semantic change/)
  assert.throws(() => flip(original, original.lastIndexOf('true')), /unexpected semantic change/)
})

test('Codex probe: stale preview and last-moment external edit both win over a pending commit', async t => {
  const { path, root, commit } = await fixture(t)
  const external = original + '# another editor\n'
  await assert.rejects(commit(() => writeFile(path, external)), PatchConflictError)
  await assert.rejects(commit(), PatchConflictError)
  assert.equal(await readFile(path, 'utf8'), external)
  assert.equal((await readdir(root)).some(name => /tmp-|\.lock$/u.test(name)), false)
})

test('Codex probe: concurrent confirmations serialize and rollback refuses subsequent edits', async t => {
  const { path, commit } = await fixture(t)
  const results = await Promise.allSettled([commit(), commit()])
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1)
  assert.ok(results.find(r => r.status === 'rejected').reason instanceof PatchConflictError)
  const { undo } = results.find(r => r.status === 'fulfilled').value
  await writeFile(path, '# later edit')
  await assert.rejects(undo(), PatchConflictError)
  assert.equal(await readFile(path, 'utf8'), '# later edit')
})

test('Codex probe: no rollback from damaged backup and no commit through a link', async t => {
  const { path, commit } = await fixture(t)
  const { undo, backup } = await commit()
  const saved = await readFile(path)
  await writeFile(backup, '# damaged')
  await assert.rejects(undo(), /backup changed/)
  assert.deepEqual(await readFile(path), saved)
  await rm(path)
  await symlink(backup, path)
  await assert.rejects(commit(), /unsafe target/)
  assert.equal(await readFile(backup, 'utf8'), '# damaged')
})
