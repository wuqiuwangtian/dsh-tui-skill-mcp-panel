/**
 * Headless interaction smoke test (dev-only): render the real manager scene
 * against a REAL ManagerRuntime on a temporary skill tree, then drive it with
 * stdin chunks and assert the filesystem + screens. Covers M2 write paths
 * (toggle / delete+undo / add / groups) without a real TTY.
 */
import { React, ui } from './release/host-ui.mjs'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { mkdtemp, mkdir, writeFile, readFile, rm, stat, readdir, rename } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const repo = process.cwd()
const require = createRequire(import.meta.url)
const { Terminal: XtermTerminal } = require('@xterm/headless')
const { createBackendScene } = await import(pathToFileURL(join(repo, 'lib', 'types', 'ui', 'BackendScene.js')).href)
const { ManagerRuntime } = await import(pathToFileURL(join(repo, 'lib', 'types', 'host', 'manager-runtime.js')).href)
const { scanSkills } = await import(pathToFileURL(join(repo, 'lib/types/domain/skills/index.js')).href)
const { deleteSkills } = await import(pathToFileURL(join(repo, 'lib/types/domain/skills/write.js')).href)

const SKILL = (name) => `---\nname: ${name}\ndescription: ${name} fixture\n---\n\n# ${name}\n\nBody.\n`

const ALPHA_DOCUMENT = SKILL('alpha')
const root = await mkdtemp(join(tmpdir(), 'skill-mcp-ui-'))
const project = join(root, 'project')
const home = join(root, 'home')
const panel = join(root, 'panel')
const source = join(root, 'source')
await mkdir(join(project, '.git'), { recursive: true })
await mkdir(join(project, '.dsh', 'skills', 'alpha'), { recursive: true })
await writeFile(join(project, '.dsh', 'skills', 'alpha', 'SKILL.md'), ALPHA_DOCUMENT)
await writeFile(join(project, '.dsh', 'skills', 'beta.md'), SKILL('beta'))
await mkdir(source, { recursive: true })
await writeFile(join(source, 'gamma.md'), SKILL('gamma'))

process.env.CODEX_HOME = join(root, 'codex')
await mkdir(process.env.CODEX_HOME)
const codexFile = join(process.env.CODEX_HOME, 'config.toml')
const codexFixture = '[mcp_servers.example]\ncommand="secret-command"\nenabled=false\n'
await writeFile(codexFile, codexFixture)
process.env.HOME = root
if (homedir() !== root) throw new Error('Test HOME was not isolated')
process.env.DSH_AGENTS_HOME = join(root, '.agents')
process.env.DSH_HOME = home
process.env.SKILL_MCP_PANEL_HOME = panel
process.chdir(project)

const retentionSource = join(project, '.dsh/skills/retention-old.md')
await writeFile(retentionSource, SKILL('retention-old'))
const retentionRow = (await scanSkills({ cwd: project, dshHome: home, agentsHome: join(root, 'agents'), bundledDir: join(root, 'bundled') })).instances.find(row => row.name === 'retention-old')
const oldTrash = await deleteSkills([retentionRow], { panelHome: panel, now: () => new Date(Date.now() - 8 * 86400000) })

class FakeStdout extends EventEmitter {
  constructor(columns, rows) {
    super()
    this.isTTY = true
    this.columns = columns
    this.rows = rows
    this.chunks = []
  }
  write(chunk) {
    this.chunks.push(String(chunk))
    return true
  }
  getColorDepth() { return 8 }
  hasColors() { return true }
}

class FakeStdin extends Readable {
  constructor() {
    super({ read() {} })
    this.isTTY = true
  }
  setRawMode() {}
  ref() {}
  unref() {}
}

const stdout = new FakeStdout(160, 40)
const stdin = new FakeStdin()
stdin.setEncoding('utf8')
const otherProject = join(root, 'other-project'), otherChild = join(otherProject, 'sub')
await mkdir(join(otherProject, '.git'), { recursive: true }); await mkdir(otherChild)
await mkdir(join(otherProject, '.dsh/skills'), { recursive: true })
await writeFile(join(otherProject, '.dsh/skills/other-only.md'), SKILL('other-only'))
const attached = join(root, 'attached')
await mkdir(join(attached, '.git'), { recursive: true })
await mkdir(join(attached, '.agents/skills'), { recursive: true })
const attachmentFile = join(attached, '.agents/skills/attached-only.md')
await writeFile(attachmentFile, SKILL('attached-only'))
const services = {
  tuiWorkspaces: { listRegistry: async () => [{ id: 'here', path: project }, { path: otherChild, title: 'Other project' }] },
  workspaceRegistry: {
    resolveBySession: id => id === 'fixture' ? { id: 'here', defaultEnvironmentId: 'env' } : undefined,
    environments: { get: id => ({ id, resources: [project, attached].map(path => ({ kind: 'dir', path })) }) },
  },
}
const runtimeContext = { get: name => services[name] }
const runtime = new ManagerRuntime(runtimeContext)
await runtime.refresh('interaction-test')
await runtime.ensureFresh()

const Component = createBackendScene(runtime, 'skill-mcp-panel', () => true)
let bindSession
let reportReads = 0
function mcpStatus() {
  reportReads++
  return reportReads === 1 ? ['MCP servers (1)', '  example · connected · 1 tools'] : ['error: private-fixture']
}
function TestHost() {
  const [backendId, bind] = React.useState('dsh')
  bindSession = bind
  return React.createElement(Component, { React, ui, channel: { cwd: project, mcpStatus, sessionRef: { backendId, sessionId: 'fixture' }, backendCapabilities: { backendId, commands: ['mcp'] } }, close() {} })
}
const instance = ui.renderSync(React.createElement(TestHost), {
  stdout,
  stdin,
  stderr: stdout,
  patchConsole: false,
  exitOnCtrlC: false,
  terminalImages: false,
})

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const failures = []
const check = (label, condition, detail) => {
  if (!condition) failures.push(`${label}${detail === undefined ? '' : `: ${detail}`}`)
}
const screenText = async () => {
  const raw = stdout.chunks.join('')
  const term = new XtermTerminal({ cols: 160, rows: 40, allowProposedApi: true, scrollback: 0 })
  await new Promise((resolve) => term.write(raw, resolve))
  const buffer = term.buffer.active
  const lines = []
  for (let y = 0; y < 40; y += 1) lines.push((buffer.getLine(y)?.translateToString(true) ?? '').replace(/\s+$/u, ''))
  term.dispose()
  return lines.join('\n')
}
const press = async (key) => {
  stdin.push(key)
  await sleep(140)
  const deadline = Date.now() + 5000
  while (runtime.snapshot().busy) {
    if (Date.now() >= deadline) throw new Error('Timed out waiting for panel operation')
    await sleep(25)
  }
}
const pressText = async (text) => {
  for (const char of text) await press(char)
  await sleep(100)
}

try {
  await sleep(200)
  let screen = await screenText()
  check('initial renders list', screen.includes('技能列表') && screen.includes('alpha'), screen.slice(0, 400))
  const nativeBundle = join(project, '.agents/skills/native-example')
  const nativeFile = join(nativeBundle, 'SKILL.md')
  await mkdir(nativeBundle, { recursive: true })
  await writeFile(nativeFile, SKILL('native-example'))
  await press('z'); await press('j'); await press('\r')
  screen = await screenText()
  check('Codex preview preserves DSH session', screen.includes('会话 DSH · 查看 Codex · 技能') && !screen.includes('alpha'), screen.slice(0, 400))
  await press('/'); await press('d'); await press('q'); await press('a'); await press('u'); await press('\r')
  check('search consumes action keys', (await screenText()).includes('没有匹配项') && existsSync(nativeFile))
  await press('x'); await press('/'); await press('fixture'); await press('\r'); await press('i')
  screen = await screenText()
  check('skill details show metadata without body', screen.includes('只读详情') && screen.includes('native-example fixture') && !screen.includes('Body.'))
  await press('d'); await press('q'); await press('x'); await press('f')
  check('status filter hides present file', (await screenText()).includes('没有匹配项'))
  await press('x'); await press(' ')
  check('Codex confirms path-only toggle', (await screenText()).includes('共享文件不变') && await readFile(codexFile, 'utf8') === codexFixture)
  await press('y')
  screen = await screenText()
  check('Codex disabled without moving file', existsSync(nativeFile) && screen.includes('规则停用') &&
    (await readFile(codexFile, 'utf8')).includes(nativeFile), screen.slice(0, 650))
  await press(' '); await press('y')
  check('Codex reversible path override', await readFile(codexFile, 'utf8') === codexFixture)
  await press('g'); await press('native-tag'); await press('\r'); await press('b')
  check('Codex group filter', (await screenText()).includes('native-tag'))
  await press('d')
  check('shared deletion asks first', (await screenText()).includes('共享目录') && existsSync(nativeFile))
  await press('i'); await press('y')
  check('path reader cannot confirm deletion', (await screenText()).includes('完整操作路径') && existsSync(nativeFile))
  await press('q'); await press('n')
  check('cancel keeps skill', existsSync(nativeFile))
  await press('2')
  screen = await screenText()
  check('Codex MCP declaration is separate from session', screen.includes('Codex MCP') && screen.includes('非当前内核') &&
    screen.includes('停用 · stdio · example') && !screen.includes('secret-command'), screen.slice(0, 550))
  await press(' '); await press('d'); await press('u')
  await press('3')
  check('inactive target never calls session report', reportReads === 0 && (await screenText()).includes('非当前内核'))
  check('Codex existing MCP ignores writes', await readFile(codexFile, 'utf8') === codexFixture)
  const addCommand = async () => {
    await press('a'); await press('local'); await press('\r')
    await press('node'); await press('\r'); await press('["example.js"]'); await press('\r')
  }
  await addCommand()
  screen = await screenText()
  check('Codex requires explicit confirmation with scope', screen.includes('修改 Codex 用户配置') &&
    screen.includes('默认停用') && await readFile(codexFile, 'utf8') === codexFixture, screen.slice(0, 550))
  await press('n')
  check('cancel does not write', await readFile(codexFile, 'utf8') === codexFixture)
  await addCommand(); await press('y')
  screen = await screenText()
  check('managed Codex added disabled', screen.includes('受管 · 停用 · stdio · local') &&
    (await readFile(codexFile, 'utf8')).startsWith(codexFixture), screen.slice(0, 700))
  await press('/'); await press('local'); await press('\r'); await press('i')
  screen = await screenText()
  check('filtered MCP details are redacted', screen.includes('只读详情') && screen.includes('local') && !screen.includes('example.js'))
  await press('q'); await press(' '); await press('y'); await press('x')
  check('Codex managed toggle', (await readFile(codexFile, 'utf8')).includes('enabled = true'))
  await press('u'); await press('y')
  check('Codex undo toggle', !(await readFile(codexFile, 'utf8')).includes('enabled = true'))
  const beforeEdit = await readFile(codexFile, 'utf8')
  await press('j'); await press('\r')
  screen = await screenText()
  check('Codex edit masks old fields', screen.includes('编辑 local') && !screen.includes('example.js'), screen.slice(0, 500))
  await press('renamed'); await press('\r'); await press('https://example.org/mcp'); await press('\r')
  check('rename waits for consent', (await screenText()).includes('local → renamed') && await readFile(codexFile, 'utf8') === beforeEdit)
  await press('y')
  screen = await screenText()
  check('Codex rename and HTTP', screen.includes('受管 · 停用 · HTTP · renamed'), screen.slice(0, 750))
  await press('u'); await press('y')
  check('Codex undo edit restores original', await readFile(codexFile, 'utf8') === beforeEdit)
  await press('j'); await press('d')
  screen = await screenText()
  check('Codex deletion names target', screen.includes('删除受管 MCP · local') && await readFile(codexFile, 'utf8') === beforeEdit)
  await press('n')
  check('cancel delete leaves file unchanged', await readFile(codexFile, 'utf8') === beforeEdit)
  await press('d'); await press('y')
  check('Codex delete leaves existing row alone', await readFile(codexFile, 'utf8') === codexFixture)
  await press('u'); await press('y')
  check('Codex undo delete restores original', await readFile(codexFile, 'utf8') === beforeEdit)
  await writeFile(codexFile, '[mcp_servers.example]\ncommand="secret-command')
  await press('r')
  screen = await screenText()
  check('Codex refresh drops old data and redacts TOML errors', screen.includes('TOML 解析失败') &&
    !screen.includes('secret-command') && !screen.includes('stdio'), screen.slice(0, 480))
  await press('\t')
  check('Tab returns to Codex skills', (await screenText()).includes('技能文件'))
  await press('z'); await press('k'); await press('\r')
  check('back to DSH', (await screenText()).includes('技能列表'))
  await writeFile(codexFile, codexFixture)
  bindSession('codex'); await sleep(180); await press('2')
  screen = await screenText()
  check('active Codex names the session and does not infer runtime state', screen.includes('会话 Codex') &&
    screen.includes('example') && screen.includes('会话加载和调用未验证') && screen.includes('/mcp'), screen.slice(0, 520))
  await press('3')
  screen = await screenText()
  check('session report separate and dated', reportReads === 1 && screen.includes('缓存可能滞后') &&
    screen.includes('读取于') && screen.includes('example · connected · 1 个工具'), screen.slice(0, 520))
  await press('r')
  screen = await screenText()
  check('bad report drops cached details', reportReads === 2 && screen.includes('隐藏原文') &&
    !screen.includes('private-fixture') && !screen.includes('connected'), screen.slice(0, 520))
  bindSession('acp-agy'); await sleep(180)
  screen = await screenText()
  check('session rebind drops old declarations', screen.includes('会话 Antigravity') && !screen.includes('隐藏原文') && !screen.includes('stdio · example'))
  check('Antigravity isolated skill groups', !screen.includes('native-tag') && screen.includes('native-example'))
  await press(' ')
  check('Antigravity warns about rename', (await screenText()).includes('SKILL.md.disabled') && existsSync(nativeFile))
  await press('y')
  check('physical disable', existsSync(nativeFile + '.disabled') && !existsSync(nativeFile))
  await press(' '); await press('y')
  await press('d'); await press('y')
  check('soft deletion moves bundle', !existsSync(nativeBundle))
  await press('u'); await press('y')
  check('undo from empty list', existsSync(nativeFile) && await readFile(nativeFile, 'utf8') === SKILL('native-example'))
  await rm(nativeBundle, { recursive: true, force: true })
  const agyDir = join(root, '.gemini/config')
  const agyFile = join(agyDir, 'mcp_config.json')
  await mkdir(agyDir, { recursive: true })
  const agyFixture = JSON.stringify({ mcpServers: { api: { serverUrl: 'http://secret-host', disabled: true } } })
  await writeFile(agyFile, agyFixture)
  await press('2'); await press('3'); await press(' '); await press('d')
  screen = await screenText()
  check('Antigravity uses native flags and never reads Codex reports', screen.includes('Antigravity MCP') &&
    screen.includes('停用 · HTTP · api') && screen.includes('登录状态未知') && !screen.includes('secret-host') &&
    reportReads === 2 && await readFile(agyFile, 'utf8') === agyFixture, screen.slice(0, 520))
  await press('a'); await press('http'); await press('\r'); await press('https://example.org/mcp'); await press('\r')
  await press('y')
  screen = await screenText()
  check('Antigravity managed HTTP starts disabled', screen.includes('受管 · 停用 · HTTP · http') &&
    JSON.parse(await readFile(agyFile, 'utf8')).mcpServers.http?.disabled === true, screen.slice(0, 600))
  await press('u'); await press('y')
  check('Antigravity undo add restores exact file', await readFile(agyFile, 'utf8') === agyFixture)
  await press('a'); await press('another'); await press('\r'); await press('https://example.org/mcp'); await press('\r'); await press('y')
  await press('j'); await press('\r'); await press('\r'); await press('node'); await press('\r'); await press('[]'); await press('\r'); await press('y')
  const editedAgy = await readFile(agyFile, 'utf8')
  check('Antigravity HTTP to stdio, same name', JSON.parse(editedAgy).mcpServers.another?.command === 'node')
  await press('j'); await press('d'); await press('y')
  check('Antigravity delete only selected', !JSON.parse(await readFile(agyFile, 'utf8')).mcpServers.another)
  await press('u'); await press('y')
  check('Antigravity undo delete', await readFile(agyFile, 'utf8') === editedAgy)
  await writeFile(agyFile, JSON.stringify({ mcpServers: { api: { serverUrl: 'http://secret-host' } } }))
  await press('r')
  check('agy enable removes disabled', (await screenText()).includes('默认启用 · HTTP · api'))
  await writeFile(agyFile, '{"mcpServers": {"private-fixture"')
  await press('r')
  screen = await screenText()
  check('Antigravity drops stale rows on malformed JSON', screen.includes('JSON 解析失败') &&
    !screen.includes('private-fixture') && !screen.includes('HTTP · api'), screen.slice(0, 520))
  for (const [id, dir] of [['claude', '.claude'], ['acp-opencode', '.opencode'],
    ['acp-qwen', '.qwen'], ['acp-pi', '.pi'], ['acp-gemini', '.gemini']]) {
    const bundle = join(project, dir, 'skills', 'preview-' + id)
    const path = join(bundle, 'SKILL.md')
    await mkdir(bundle, { recursive: true })
    await writeFile(path, 'private-fixture')
    bindSession(id); await sleep(200)
    screen = await screenText()
    check(id + ' lists local files only', screen.includes('只读') && screen.includes('preview-' + id) &&
      !screen.includes('private-fixture'), screen.slice(0, 520))
    for (const action of [' ', 'd', 'y', 'g', '2', 'a']) await press(action)
    check(id + ' ignores write shortcuts', (await screenText()).includes('技能文件') &&
      await readFile(path, 'utf8') === 'private-fixture')
  }
  await press('/'); await press('preview-acp-gemini'); await press('\r'); await press('i')
  check('preview details show roots without skill body', (await screenText()).includes('检查目录'))
  await press('q'); await press('z'); await press('j'); await press('j'); await press('\r')
  check('preview session viewing Codex cannot edit skills', (await screenText()).includes('查看 Codex · 只读'))
  await press('2')
  check('preview session viewing Codex cannot edit MCP', (await screenText()).includes('Codex MCP · 只读'))
  bindSession('unknown-custom'); await sleep(180)
  check('unrecognized backend stays closed', (await screenText()).includes('未读取配置'))
  bindSession('dsh'); await sleep(180)
  check('startup removes only expired fixture', !existsSync(join(panel, 'trash', oldTrash.batchId)) && runtime.snapshot().lastTrashCleanup.removed.includes(oldTrash.batchId))
  const auditPath = join(panel, 'trash-cleanup.json'), auditBytes = await readFile(auditPath)
  await press('4'); await press('v')
  screen = await screenText()
  check('actual runtime versions include plugin and Node', screen.includes(require('../package.json').version) && runtime.snapshot().versions.node.value === process.versions.node)
  check('headless host and CLI unavailable', runtime.snapshot().versions.host.value === undefined && runtime.snapshot().versions.kernel.value === undefined)
  check('version viewing preserves cleanup record', (await readFile(auditPath)).equals(auditBytes))
  await press('\r'); await press('c'); await press('\x1b[F')
  screen = await screenText()
  check('diagnostics cleanup history contains pre-plan and result', screen.includes('清理前快照') && screen.includes(oldTrash.batchId) && screen.includes('已清理'))
  check('viewing cleanup records is read only', (await readFile(auditPath)).equals(auditBytes))
  await press('\r'); await press('1')
  const textPath = join(project, '.dsh/skills/alpha/SKILL.md'), originalText = await readFile(textPath)
  const fullDocument = Buffer.from(ALPHA_DOCUMENT + '正文中文😀'.repeat(4000) + '\n' + 'read-line\n'.repeat(600) + 'FULL-BODY-END')
  await writeFile(textPath, fullDocument)
  await press('i'); await sleep(180); await press('\x1b[F')
  screen = await screenText()
  check('full reader reaches original tail past 400 lines', screen.includes('FULL-BODY-END') && runtime.snapshot().fullText.lines.length <= 30)
  check('full reader does not write source', (await readFile(textPath)).equals(fullDocument))
  await writeFile(textPath, Buffer.concat([fullDocument, Buffer.from('\nEXTERNAL-TEXT-END')]))
  await press('\x1b[H')
  check('full reader refuses changed file', runtime.snapshot().fullText.status === 'error')
  await press('r'); await sleep(180); await press('\x1b[F')
  check('full reader explicit reread sees new tail', (await screenText()).includes('EXTERNAL-TEXT-END'))
  await press('\r'); await writeFile(textPath, originalText); await runtime.refresh('text-restored')
  await press('p'); await press('\x1b[F')
  check('full paths give terminal copy instructions', (await screenText()).includes('终端选择复制路径'))
  await press('\r')

  await press(' ')
  await sleep(200)
  check('space disables alpha', existsSync(join(project, '.dsh', 'skills', 'alpha', 'SKILL.md.disabled')))
  screen = await screenText()
  check('screen shows 停用', screen.includes('停用'), screen.slice(0, 400))

  await press(' ')
  await sleep(200)
  check('space re-enables alpha', existsSync(join(project, '.dsh', 'skills', 'alpha', 'SKILL.md')))

  // mark (v) + batch toggle
  await press('v')
  await press(' ')
  await sleep(200)
  check('batch toggle via v+space', existsSync(join(project, '.dsh', 'skills', 'alpha', 'SKILL.md.disabled')))
  await press(' ')
  await sleep(200)

  // Confirm the reviewed pair before writing. An external edit makes beta fail
  // independently; alpha must complete and both outcomes must remain readable.
  const betaPath = join(project, '.dsh/skills/beta.md')
  const betaBefore = await readFile(betaPath)
  const batchProgress = new Set()
  const unsubscribe = runtime.subscribe(() => batchProgress.add(runtime.snapshot().statusMessage?.text))
  for (const action of ['toggle', 'delete']) {
    await press('\x1b[H'); await press('v'); await press('\x1b[B'); await press('v')
    const key = action === 'toggle' ? ' ' : 'd'
    await press(key)
    screen = await screenText()
    check(`${action} reviews both targets`, screen.includes('alpha') && screen.includes(betaPath) && screen.includes('[y 确认]'))
    await press('\x1b')
    check(`${action} cancel leaves files intact`, (await readFile(textPath)).equals(originalText) && (await readFile(betaPath)).equals(betaBefore))
    await press(key)
    await writeFile(betaPath, SKILL('external-change'))
    await press('y')
    const resultTitle = action === 'toggle' ? '批量启停结果' : '批量删除结果'
    const deadline = Date.now() + 5000
    do {
      screen = await screenText()
      if (screen.includes(resultTitle)) break
      await sleep(25)
    } while (Date.now() < deadline)
    check(`${action} shows success and failure with identity`, screen.includes(resultTitle) && screen.includes('alpha · 已') && screen.includes('beta · 失败') && screen.includes(betaPath))
    const progress = action === 'toggle' ? '切换' : '删除'
    check(`${action} publishes each item`, batchProgress.has(`${progress} 1/2 · alpha`) && batchProgress.has(`${progress} 2/2 · beta`))
    check(`${action} preserves failed target`, await readFile(betaPath, 'utf8') === SKILL('external-change'))
    await press('\r')
    if (action === 'toggle') {
      check('first batch toggle persisted', existsSync(textPath + '.disabled'))
      await rename(textPath + '.disabled', textPath)
    } else {
      check('first batch deletion persisted', !existsSync(textPath))
      await press('u')
      check('partial batch undo restores alpha', (await readFile(textPath)).equals(originalText))
    }
    await writeFile(betaPath, betaBefore); await runtime.refresh('batch-fixture-restored')
  }
  unsubscribe()
  await press('\x1b[H')

  // delete + undo
  await press('d')
  screen = await screenText()
  check('delete opens confirm modal', screen.includes('删除技能') && screen.includes('[y 确认]'), screen.slice(0, 300))
  check('confirm identifies directory and scope', screen.includes('作用域：工作区') && screen.includes(`删除目录：${join(project, '.dsh', 'skills', 'alpha')}`))
  await press('\x1b')
  check('cancel leaves skill bytes unchanged', await readFile(join(project, '.dsh', 'skills', 'alpha', 'SKILL.md'), 'utf8') === ALPHA_DOCUMENT)
  check('cancel creates no trash batch', (await readdir(join(panel, 'trash'))).length === 0)
  await press('d')
  await press('y')
  await sleep(300)
  check('delete removes alpha dir', !existsSync(join(project, '.dsh', 'skills', 'alpha')))
  const trashEntries = existsSync(panel) ? (await import('node:fs/promises')).readdir(join(panel, 'trash')) : []
  check('trash batch created', (await trashEntries).length > 0)
  await press('u')
  await sleep(400)
  check('undo restores alpha', existsSync(join(project, '.dsh', 'skills', 'alpha', 'SKILL.md')))

  // Conflict recovery uses the real scene/runtime and temporary filesystem.
  const alphaDir = join(project, '.dsh', 'skills', 'alpha')
  const conflict = async () => {
    await press('1'); await press('\x1b[H'); await press('d'); await press('y'); await sleep(180)
    await mkdir(alphaDir, { recursive: true }); await writeFile(join(alphaDir, 'SKILL.md'), SKILL('replacement'))
    await press('u'); await sleep(150)
  }
  await conflict()
  screen = await screenText()
  check('conflict defaults to cancel', screen.includes('恢复冲突') && /❯\s*取消/u.test(screen))
  const conflictManifest = join(panel, 'trash', runtime.snapshot().latestTrash.batchId, 'manifest.json')
  const conflictBytes = await readFile(conflictManifest)
  await press('\r')
  check('cancel preserves occupant and trash journal', await readFile(join(alphaDir, 'SKILL.md'), 'utf8') === SKILL('replacement') && (await readFile(conflictManifest)).equals(conflictBytes))
  check('cancel does not create skill backups', !existsSync(join(panel, 'backups', 'skills')))
  await press('u'); await press('\x1b[B'); await press('\r'); await sleep(150)
  check('replace preview shows paths and backup plan', (await screenText()).includes('确认恢复技能') && (await screenText()).includes('覆盖前备份：'))
  await press('n')
  check('declining preview returns to choices without backup', (await screenText()).includes('恢复冲突') && !existsSync(join(panel, 'backups', 'skills')))
  await press('\x1b')
  await press('u'); await press('\x1b[B'); await press('\r'); await sleep(150)
  await writeFile(join(alphaDir, 'SKILL.md'), SKILL('outside-new'))
  await press('y'); await sleep(200)
  check('stale recovery preview fails visibly without replacing data', (await screenText()).includes('恢复未完成') && (await screenText()).includes('已变化') && await readFile(join(alphaDir, 'SKILL.md'), 'utf8') === SKILL('outside-new'))
  await press('\r')
  await press('u'); await press('\x1b[B'); await press('\r'); await sleep(150); await press('y'); await sleep(250)
  check('confirmed replace restores original skill', await readFile(join(alphaDir, 'SKILL.md'), 'utf8') === ALPHA_DOCUMENT)
  const backupDirs = await readdir(join(panel, 'backups', 'skills'))
  check('replace saves exact external occupant backup', backupDirs.length === 1 && await readFile(join(panel, 'backups', 'skills', backupDirs[0], 'entity', 'SKILL.md'), 'utf8') === SKILL('outside-new'))
  check('result shows backup location', (await screenText()).includes('恢复结果') && (await screenText()).includes('覆盖前备份：'))
  await press('\r')
  await conflict()
  await press('\x1b[B'); await press('\x1b[B'); await press('\r'); await sleep(150)
  check('alternate-scope preview names global destination', (await screenText()).includes(join(home, 'skills', 'alpha')))
  await press('y'); await sleep(250)
  check('alternate scope restores without overwriting occupant', await readFile(join(home, 'skills', 'alpha', 'SKILL.md'), 'utf8') === ALPHA_DOCUMENT && await readFile(join(alphaDir, 'SKILL.md'), 'utf8') === SKILL('replacement'))
  await press('\r')
  // Reset only these fixture skills so later existing group scenarios stay unchanged.
  await rm(alphaDir, { recursive: true }); await rename(join(home, 'skills', 'alpha'), alphaDir)
  await runtime.refresh('after-recovery-scenarios')

  // add via a -> path -> scope
  await press('a')
  screen = await screenText()
  check('add modal asks path', screen.includes('本地绝对路径'), screen.slice(0, 300))
  await pressText(join(source, 'gamma.md'))
  await press('\r')
  await sleep(200)
  screen = await screenText()
  check('add modal asks scope', screen.includes('添加到哪个作用域'), screen.slice(0, 300))
  await press('\r')
  await sleep(500)
  check('add copied gamma file', existsSync(join(project, '.dsh', 'skills', 'gamma.md')))
  screen = await screenText()
  check('screen shows gamma', screen.includes('gamma'), screen.slice(0, 400))

  // group: g -> new -> name
  await press('g')
  await sleep(200)
  screen = await screenText()
  check('group modal opens', screen.includes('新建分组') || screen.includes('分组（'), screen.slice(0, 300))
  await press('\r') // choose the first option (＋ 新建分组… when no groups exist)
  await sleep(200)
  screen = await screenText()
  check('group name input opens', screen.includes('分组名称'), screen.slice(0, 300))
  await pressText('交互测试')
  await press('\r')
  await sleep(400)
  const groupsPath = join(home, 'skills', '.system', 'skill-viewer', 'groups.json')
  check('groups.json written', existsSync(groupsPath))
  if (existsSync(groupsPath)) {
    const groups = JSON.parse(await readFile(groupsPath, 'utf8'))
    check('groups.json has group', Object.values(groups.groups).some((group) => group.name === '交互测试'), JSON.stringify(groups))
  }

  // groups page: Tab twice (skills -> mcp -> groups)
  await press('\t')
  await press('\t')
  await sleep(250)
  screen = await screenText()
  check('groups tab renders', screen.includes('分组 Groups'), screen.slice(0, 300))
  // direct horizontal arrow from group content switches tab (same as mcp/diagnostics)
  await press('\x1b[D') // left from body -> previous tab (mcp)
  await sleep(200)
  screen = await screenText()
  check('left from group body switches tab', screen.includes('MCP') && !screen.includes('分组 Groups'), screen.slice(0, 300))
  await press('\t') // back to groups
  await sleep(200)

  // focus traversal: up from first group reaches the tab bar, then left switches tab
  await press('\x1b[B') // down arrow: ensure list focus (if already body, stays)
  await press('\x1b[A') // up arrow at top group -> tabs
  await sleep(200)
  await press('\x1b[D') // left: previous tab (mcp)
  await sleep(200)
  screen = await screenText()
  check('up reaches tab bar and left switches tab', screen.includes('MCP') && !screen.includes('分组 Groups'), screen.slice(0, 300))

  // back to groups (Tab twice from mcp -> groups)
  await press('\t')
  await sleep(200)

  // Esc cancels create-group input and delete confirm
  await press('a')
  await sleep(200)
  check('create group modal open', (await screenText()).includes('分组名称'))
  await press('\x1b')
  await sleep(200)
  screen = await screenText()
  check('esc cancels create group', !screen.includes('分组名称') && screen.includes('分组 Groups'), screen.slice(0, 300))
  await press('d')
  await sleep(200)
  check('delete group confirm open', (await screenText()).includes('删除分组'))
  await press('\x1b')
  await sleep(200)
  screen = await screenText()
  check('esc cancels delete group', !screen.includes('删除分组') && screen.includes('分组 Groups'), screen.slice(0, 300))

  // r opens rename (regression: r must not be swallowed by refresh)
  await press('r')
  await sleep(200)
  screen = await screenText()
  check('r opens rename group', screen.includes('重命名分组') && screen.includes('分组名称'), screen.slice(0, 300))
  await press('\x1b')
  await sleep(200)

  await press('a')
  await sleep(200)
  check('group page create input', (await screenText()).includes('分组名称'))
  await pressText('第二组')
  await press('\r')
  await sleep(300)
  const groups2 = JSON.parse(await readFile(groupsPath, 'utf8'))
  check('second group created', Object.values(groups2.groups).some((group) => group.name === '第二组'), JSON.stringify(groups2))

  // A web/editor write invalidates the shared snapshot; UI must show a conflict.
  const beforeExternal = JSON.parse(await readFile(groupsPath, 'utf8'))
  const originalId = Object.keys(beforeExternal.groups)[0]
  const external = { ...beforeExternal, extra: { retain: true }, groups: { ...beforeExternal.groups,
    web: { name: 'Web external', scopes: { global: ['web-added'] } } } }
  const externalText = `${JSON.stringify(external, null, 2)}\n`
  await writeFile(groupsPath, externalText)
  await press('a'); await pressText('stale-create'); await press('\r')
  await sleep(200)
  check('stale group create displays refresh conflict', (await screenText()).includes('按 R 刷新'))
  check('stale create leaves external bytes unchanged', await readFile(groupsPath, 'utf8') === externalText)
  await press('R'); await sleep(350)
  check('refresh loads external group', runtime.snapshot().groups.web?.name === 'Web external')
  await press('a'); await pressText('after-refresh'); await press('\r'); await sleep(200)
  const savedGroups = JSON.parse(await readFile(groupsPath, 'utf8'))
  check('retry preserves external member and unknown metadata', savedGroups.groups.web.scopes.global.includes('web-added') && savedGroups.extra.retain)
  check('retry writes desired group', Object.values(savedGroups.groups).some((group) => group.name === 'after-refresh'))
  check('write records exact backup', await readFile(runtime.snapshot().groupsBackupPath, 'utf8') === externalText)

  // Two stale runtimes cannot clobber one another; retry uses a fresh snapshot.
  const concurrent = new ManagerRuntime({ get: () => undefined })
  try {
    await concurrent.refresh('shared-group-concurrency')
    await concurrent.ensureFresh()
    await runtime.renameGroup(originalId, 'runtime-new-name')
    const firstWrite = await readFile(groupsPath, 'utf8')
    await concurrent.deleteGroupById(originalId)
    check('other runtime stale delete rejected', concurrent.snapshot().statusMessage.text.includes('按 R 刷新'))
    check('stale delete preserves first runtime write', await readFile(groupsPath, 'utf8') === firstWrite)
    await concurrent.refresh('retry-delete')
    await concurrent.deleteGroupById(originalId)
    check('refreshed delete only removes its target', JSON.parse(await readFile(groupsPath, 'utf8')).groups.web.name === 'Web external')
    await runtime.refresh('reload-after-delete')
  } finally { concurrent.dispose() }

  // MCP tab reports an incomplete read when the runtime cannot locate its profile patch.
  await press('\t') // groups -> diagnostics
  await press('\t') // diagnostics -> skills
  await press('\t') // skills -> mcp
  await sleep(250)
  screen = await screenText()
  check('mcp tab renders', screen.includes('MCP servers') && screen.includes('读取不完整') && screen.includes('4 查看路径'), screen.slice(0, 400))
  // P0 FR-2: actual runtime writes tab preference and browses the registered git root.
  const currentAlpha = join(project, '.dsh/skills/alpha', existsSync(join(project, '.dsh/skills/alpha/SKILL.md')) ? 'SKILL.md' : 'SKILL.md.disabled')
  const currentAlphaBytes = await readFile(currentAlpha)
  await press('1'); await press('v'); await press('o')
  screen = await screenText()
  check('workspace picker uses public known list', screen.includes('Other project'))
  check('default directory roles', screen.includes('主目录') && screen.includes('附加目录 · 只读'))
  const beforePreview = runtime.snapshot().scan
  await press('j'); await press('\r')
  screen = await screenText()
  check('read-only project inventory', screen.includes('只读浏览') && screen.includes('attached-only') && !screen.includes('alpha'))
  await press('d'); await press(' '); await press('d')
  screen = await screenText()
  check('attachment details show source without claiming visibility', screen.includes('attached-only.md') && screen.includes('未确认当前会话加载'))
  await press('\x1b'); await press('\x1b')
  check('preview returns to picker with unchanged target', (await screenText()).includes('面板管理工作区') &&
    runtime.snapshot().scan === beforePreview && await readFile(attachmentFile, 'utf8') === SKILL('attached-only'))
  await press('\x1b[B'); await press('\r'); await press('n')
  check('workspace cancel retains current scan', runtime.snapshot().scan.projectRoot === project)
  await press('o'); await press('j'); await press('j'); await press('\r'); await press('y')
  screen = await screenText()
  check('workspace target root and list change', runtime.snapshot().scan.projectRoot === otherProject && screen.includes('other-only') && screen.includes('其他工作区'))
  check('workspace switch keeps process cwd', process.cwd() === project)
  await press('/'); await pressText('other-only'); await press('\r'); await press(' ')
  check('new workspace action targets only new root', existsSync(join(otherProject, '.dsh/skills/other-only.md.disabled')) && (await readFile(currentAlpha)).equals(currentAlphaBytes))
  await press('o'); await press('\x1b[H'); await press('\r'); await press('y')
  check('return current workspace', runtime.snapshot().scan.projectRoot === project)
  const sharedDir = join(project, '.agents/skills/shared-example')
  await mkdir(sharedDir, { recursive: true })
  const sharedFile = join(sharedDir, 'SKILL.md')
  await writeFile(sharedFile, SKILL('shared-example'))
  await runtime.refresh('shared-example')
  await press('x'); await press('/'); await pressText('shared-example'); await press('\r')
  await press(' ')
  check('shared toggle waits for consent', (await screenText()).includes('确认启停共享技能') && existsSync(sharedFile))
  await press('n'); await press('d')
  check('shared delete warns', (await screenText()).includes('Antigravity') && existsSync(sharedFile))
  await press('n'); await press(' '); await press('y')
  check('confirmed toggle applies once', existsSync(sharedFile + '.disabled'))
  await press('4'); await runtime.rememberTab('diagnostics')
  check('tab persisted to private config', JSON.parse(await readFile(join(panel, 'config.json'), 'utf8')).lastTab === 'diagnostics')
  const coldView = new ManagerRuntime(runtimeContext)
  try { await coldView.ensureFresh(); check('cold runtime restores last tab', coldView.snapshot().activeTab === 'diagnostics') } finally { coldView.dispose() }
} finally {
  try { instance.unmount() } catch {}
  try { runtime.dispose() } catch {}
  await rm(root, { recursive: true, force: true }).catch(() => undefined)
  if (failures.length > 0) {
    console.error('ui-interaction-smoke FAILED')
    for (const failure of failures) console.error(` - ${failure}`)
    const screen = await screenText().catch(() => '')
    console.error('--- last screen (tail) ---')
    console.error(screen.slice(-4000))
    process.exit(1)
  }
  console.log('ui-interaction-smoke OK: toggle / delete+undo / add / groups / stale conflict+refresh / multi-runtime / exact backup')
}
