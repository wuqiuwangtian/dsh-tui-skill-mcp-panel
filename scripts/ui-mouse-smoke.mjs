/** Feed real SGR pointer reports through the host renderer; no direct handler calls. */
import { React, ui } from './release/host-ui.mjs'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { writeFile } from 'node:fs/promises'
import { wrapTextLines as wrapSkillText } from '../lib/types/shared/format.js'
import { createManagerScene } from '../lib/types/ui/ManagerScene.js'
import { cellWidth } from '../lib/types/shared/format.js'

const require = createRequire(import.meta.url)
const { Terminal } = require('@xterm/headless')
const { Unicode11Addon } = require('@xterm/addon-unicode11')
const body = Array.from({ length: 100 }, (_, i) => `MOUSE-BODY-${String(i).padStart(3, '0')} 中文🧭`).join('\n')
const profile = '/fixture/cordis.patch.yml'
class Runtime {
  listeners = new Set()
  calls = []
  state = {
    status: 'ready', busy: false, services: [], groupsWritable: true,
    paths: { homePatch: '/fixture/home/cordis.patch.yml', panelHome: '/fixture/panel', skillGroupsFile: '/fixture/groups.json' },
    detail: { status: 'idle' }, config: { version: 1, mcpGroups: {} },
    groups: Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`g${i}`, { name: `Mouse group ${String(i).padStart(3, '0')}`, scopes: { global: [] } }])),
    scan: { scannedAt: 'mouse-fixture', cwd: '/fixture/project', projectRoot: '/fixture/project', dshHome: '/fixture/home', agentsHome: '/fixture/agents', roots: [], warnings: [],
      instances: Array.from({ length: 40 }, (_, i) => ({ id: `s${i}`, name: `mouse-${String(i).padStart(3, '0')}`, description: 'Mouse fixture',
        scope: 'workspace', source: 'project-dsh', rank: 100, providerOrder: i, form: 'directory', status: 'enabled', effective: true,
        locatorDir: `/fixture/project/.dsh/skills/mouse-${i}`, rootPath: '/fixture/project/.dsh/skills', path: `/fixture/project/.dsh/skills/mouse-${i}/SKILL.md`, skillFile: '/fixture/SKILL.md' })) },
    mcp: { profilePatchPath: profile, warnings: [], errors: [], rows: Array.from({ length: 30 }, (_, i) => ({ id: `m${i}`, entryId: `m${i}`, serverName: `mc-${String(i).padStart(3, '0')}`,
      layer: 'profile', transport: 'stdio', enabled: false, targetable: true, managed: i === 0, notes: [],
      config: { serverName: `mc-${String(i).padStart(3, '0')}`, transport: 'stdio', command: 'node', args: [],
        env: Object.fromEntries(Array.from({ length: 80 }, (_, j) => [`MOUSE_ENV_${String(j).padStart(3, '0')}`, 'never-show-this-value'])) } })) },
  }
  snapshot() { return this.state }
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn) }
  notify() { for (const fn of this.listeners) fn() }
  async ensureFresh() {}
  async openSkillText(row, width, rows) {
    this.fullLines = wrapSkillText((this.state.detail.content ?? body).replace(/\r\n?/gu, '\n').split('\n'), width)
    this.state.fullText = { id: row.id, status: 'ready', lines: [], offset: 0, totalRows: this.fullLines.length, bytesRead: 0, bytes: 0 }
    await this.readSkillTextPage(0, rows)
  }
  async readSkillTextPage(offset, rows) {
    if (!this.state.fullText) return
    offset = Math.max(0, Math.min(offset, Math.max(0, this.fullLines.length - rows)))
    this.state.fullText = { ...this.state.fullText, offset, lines: this.fullLines.slice(offset, offset + rows) }; this.notify()
  }
  closeSkillText() { this.state.fullText = undefined; this.notify() }

  async syncSessionCwd() {}
  async rememberTab(tab) { this.state.activeTab = tab; this.notify() }
  async refreshWorkspaces() {
    this.state.workspaces = { currentCwd: '/fixture', currentProjectRoot: '/fixture', selectedCwd: '/fixture', entries: [
      { cwd: '/fixture/other', projectRoot: '/fixture/other', label: 'Other workspace', present: true },
    ] }
    this.notify()
    return [{ cwd: '/fixture', main: true, present: true }, { cwd: '/extra', main: false, present: true }]
  }
  async previewDirectory() {
    return { projectRoot: '/extra', warnings: [], skills: [
      { name: 'read-only', source: 'project-dsh', status: 'enabled', skillFile: '/extra/file.md', description: 'fixture' },
    ] }
  }
  async selectWorkspace(cwd) { this.calls?.push(`workspace:${cwd}`); return true }
  async loadDetail(row) { this.state.detail = { id: row.id, status: 'ready', content: body }; this.notify() }
  writeRenderFrame() {}
  groupIdsFor() { return [] }
  setStatus(text) { this.state.statusMessage = { text, at: Date.now() }; this.notify() }
  async refresh() { this.calls.push('refresh') }
  async refreshMcp() { this.calls.push('refresh-mcp') }
  async toggleSkills(rows) {
    this.calls.push(`toggle:${rows[0].id}`)
    // The real scan ID changes with SKILL.md -> SKILL.md.disabled.
    this.state.scan.instances = this.state.scan.instances.map(row => rows.includes(row)
      ? { ...row, id: row.id + '.disabled', path: row.path + '.disabled', status: 'disabled', effective: false } : row)
    this.notify()
    return rows.map(row => row.name)
  }
  async deleteSkillInstances(rows) { this.calls.push(`delete:${rows[0].id}`) }
  async undoLastDelete() {
    this.calls.push('undo')
    if (this.recoveryFixture) return { batchId: 'fixture', conflictEntries: [{ name: 'mouse-002', scope: 'workspace', entryId: 'conflict' }] }
  }
  async openSkillRecovery(batchId, entryId, kind) {
    return { kind, entry: { name: 'mouse-002', scope: 'workspace', trashPath: '/fixture/trash/mouse-002' }, destination: '/fixture/restored-mouse',
      ...(kind === 'replace' ? { backupDir: '/fixture/backup' } : {}) }
  }
  async recoverSkill(session) {
    this.calls.push(`recover:${session.kind}`)
    return { destination: session.destination, ...(session.backupDir ? { backupPath: session.backupDir + '/entity' } : {}), warnings: [] }
  }
  async setGroupMembershipForInstances(id) { this.calls.push(`membership:${id}`) }
  async createGroup(name) { this.calls.push(`create-group:${name}`) }
  async openMcpForm(id) { return { id, config: { serverName: 'new-server', transport: 'stdio', command: 'node', args: [] }, patchPath: profile } }
}
class Output extends EventEmitter {
  isTTY = true; chunks = []
  constructor(columns, rows) { super(); this.columns = columns; this.rows = rows }
  write(value) { this.chunks.push(String(value)); return true }
  getColorDepth() { return 8 }
  hasColors() { return true }
}
class Input extends Readable {
  isTTY = true
  constructor() { super({ read() {} }) }
  setRawMode() {}; ref() {}; unref() {}
}
let checks = 0
const results = []
for (const [columns, rows] of [[40, 16], [58, 22], [64, 24], [90, 24], [116, 33]]) {
  const runtime = new Runtime(), stdout = new Output(columns, rows), stdin = new Input()
  const term = new Terminal({ cols: columns, rows, allowProposedApi: true, scrollback: 0 })
  term.loadAddon(new Unicode11Addon()); term.unicode.activeVersion = '11'
  const Component = createManagerScene(runtime, 'mouse-fixture')
  const app = ui.renderSync(React.createElement(ui.AlternateScreen, { mouseTracking: true }, React.createElement(Component, { React, ui, channel: { sessionRef: { backendId: 'dsh', sessionId: 'test' } }, close() {} })),
    { stdout, stdin, stderr: stdout, patchConsole: false, exitOnCtrlC: false, terminalImages: false })
  let consumed = 0
  const screen = async () => {
    await sleep(55)
    const raw = stdout.chunks.slice(consumed).join(''); consumed = stdout.chunks.length
    await new Promise(done => term.write(raw, done))
    const lines = Array.from({ length: rows }, (_, y) => term.buffer.active.getLine(y)?.translateToString(true) ?? '')
    assert.ok(!lines.join('\n').includes('never-show-this-value'), 'pointer path must stay masked')
    return lines
  }
  const press = async chars => { stdin.push(chars); await sleep(85) }
  const anchor = async (text, fromRow = 0) => {
    const lines = await screen(), y = lines.findIndex((line, row) => row >= fromRow && line.includes(text))
    assert.ok(y >= 0, `${columns}x${rows}: missing pointer target ${text}\n${lines.join('\n')}`)
    return { x: cellWidth(lines[y].slice(0, lines[y].indexOf(text))) + 1, y: y + 1 }
  }
  const click = async (text, fromRow = 0) => { const { x, y } = await anchor(text, fromRow); await press(`\x1b[<0;${x};${y}M\x1b[<0;${x};${y}m`) }
  const wheel = async (text, down = true) => { const { x, y } = await anchor(text); await press(`\x1b[<${down ? 65 : 64};${x};${y}M`) }
  const passed = label => { checks++; results.push({ viewport: `${columns}x${rows}`, label, pass: true }) }
  const check = async (label, condition) => { const lines = await screen(); assert.ok(condition(lines.join('\n')), `${columns}x${rows}: ${label}\n${lines.join('\n')}`); passed(label) }
  try {
    await click('mouse-001')
    await check('row click selects the skill and opens narrow detail', s => s.includes('详情') && (columns >= 64 || !s.includes('技能列表')))
    if (columns < 64) {
      await check('narrow detail has mouse return', s => s.includes('←返回'))
      await click('←返回')
      await check('return restores list', s => s.includes('技能列表'))
    }
    await wheel('技能列表')
    await check('list wheel advances selection', s => /❯.*mouse-002/u.test(s))
    await click('mouse-002')
    await wheel('详情  ') // Card title, not the single-pane breadcrumb.
    await check('detail wheel scrolls text', s => s.includes('↕2/'))
    if (columns < 64) await click('←返回')
    await click(columns < 110 ? '␣启停' : '空格 启停')
    assert.deepEqual(runtime.calls, ['toggle:s2']); passed('toggle targets selected skill')
    await check('toggle preserves the selected logical skill after scan ID changes', s => /❯.*mouse-002/u.test(s))
    await click(columns < 110 ? 'd删除' : 'd 删除')
    const beforeWheel = (await screen()).join('\n'), range = beforeWheel.match(/(\d+)(?:-(\d+))?\/(\d+)/u)
    const canScroll = Number(range?.[3]) > rows - 9
    await wheel('删除技能')
    await check('confirmation wheel respects bounds without deleting', s => s.includes('将移入回收站') === !canScroll && !runtime.calls.some(c => c.startsWith('delete:')))
    await click('[末]')
    await check('confirmation last page shows file path', s => s.replace(/[│\s]/gu, '').includes('/fixture/SKILL.md'))
    await click('n / Esc 取消')
    assert.ok(!runtime.calls.some(c => c.startsWith('delete:'))); passed('delete cancellation makes no delete call')
    await click(columns < 110 ? 'd删除' : 'd 删除')
    await click('y 确认')
    assert.ok(runtime.calls.includes('delete:s2.disabled')); passed('delete confirmation targets selected skill')
    await click(columns < 110 ? 'u撤销' : 'u 撤销')
    assert.ok(runtime.calls.includes('undo')); passed('undo button invokes undo')
    runtime.recoveryFixture = true
    await sleep(550) // Host groups same-target presses within 500ms as multi-click selection.
    await click(columns < 110 ? 'u撤销' : 'u 撤销')
    await click('取消（保留')
    assert.ok(!runtime.calls.some(call => call.startsWith('recover:'))); passed('recovery choice mouse cancellation does not write')
    await click(columns < 110 ? 'u撤销' : 'u 撤销')
    await click('覆盖前备份')
    await check('mouse replacement preview', s => s.includes('确认恢复技能') && s.includes('[y 确认]'))
    await click('n / Esc 取消')
    await check('mouse preview cancellation returns to safe choices', s => s.includes('恢复冲突') && !runtime.calls.some(call => call.startsWith('recover:')))
    await click('覆盖前备份'); await click('y 确认'); await click('[末]')
    await check('mouse replacement result exposes backup path', s => s.replace(/[│\s]/gu, '').includes('/fixture/backup/entity') && runtime.calls.includes('recover:replace'))
    await click('Enter/Esc 关闭')
    await click(columns < 110 ? 'u撤销' : 'u 撤销'); await click('恢复到全局'); await click('y 确认')
    assert.ok(runtime.calls.includes('recover:scope')); passed('mouse alternative scope invokes explicit recovery')
    await click('Enter/Esc 关闭')
    runtime.recoveryFixture = false
    await click(columns < 110 ? 'g分组' : 'g 分组')
    await wheel('Mouse group 000')
    await check('picker wheel moves active item', s => /❯.*Mouse group 001/u.test(s))
    await click('Mouse group 002')
    assert.ok(runtime.calls.includes('membership:g2')); passed('picker row applies chosen group')
    await click('[?')
    await wheel('快捷键')
    await check('help wheel advances page', s => !s.includes('快捷键 Keys') && s.includes('关闭帮助'))
    await click('[末]')
    await check('help last page', s => s.includes('迁移/复制'))
    await click('关闭帮助')
    await click('MCP', 1)
    await wheel('筛选:')
    await check('MCP wheel advances row', s => /❯.*mc-001/u.test(s))
    await click(columns < 110 ? 'i详情' : 'i 详情')
    await wheel('MCP 详情')
    await click('[末]')
    await check('info last page is readable and masked', s => {
      const joined = s.replace(/[│\s]/gu, '')
      return joined.includes('MOUSE_ENV_079') && joined.includes('值已隐藏')
    })
    await click('Enter/Esc 关闭')
    await click(columns < 110 ? 'a新增' : 'a 新增')
    await click('serverName')
    await press('\x15'); await press('mouse-input')
    await click('Enter 提交')
    await check('input submit returns to field list', s => s.includes('mouse-input') && !s.includes('[Enter 提交]'))
    await click('command')
    await press('DO-NOT-SAVE')
    await click('Esc 取消')
    await check('input cancellation keeps original field', s => !s.includes('DO-NOT-SAVE'))
    await click('Esc 取消')
    await check('field-list cancellation closes the form', s => !s.includes('新增 MCP') && s.includes('筛选:'))
    await press('1')
    await click(columns < 110 ? '[i全文]' : '[i 全文]')
    await click('[末]')
    await check('full reader pointer last page', s => s.includes('MOUSE-BODY-099') && s.includes('Enter/Esc 关闭'))
    await click('[首]')
    const readerOffset = runtime.state.fullText.offset
    await wheel('技能全文')
    assert.ok(runtime.state.fullText.offset > readerOffset); passed('full reader pointer wheel scrolls')
    await click('Enter/Esc 关闭')
    await click(columns < 110 ? '[p路径]' : '[p 路径]')
    await click('[末]')
    await check('path copy help pointer last page', s => s.includes('终端选择复制路径'))
    await click('Enter/Esc 关闭')
    await click(columns < 72 ? '分组' : 'Groups 分组')
    await wheel('Mouse group 000')
    await check('group wheel advances selected row', s => /❯.*Mouse group 001/u.test(s))
    await click(columns < 110 ? 'a新建' : 'a 新建')
    await press('mouse-created'); await click('Enter 提交')
    assert.ok(runtime.calls.includes('create-group:mouse-created')); passed('input submit invokes group creation')
    await click(columns < 72 ? '诊断' : 'Diagnostics 诊断')
    const versionCalls = runtime.calls.length
    await click(columns < 110 ? '[v版本]' : '[v 版本来源]')
    await check('version source pointer unavailable', s => s.includes('运行版本与来源') && s.includes('unavailable'))
    await click('[末]'); await click('Enter/Esc 关闭')
    assert.equal(runtime.calls.length, versionCalls); passed('version source pointer view is read only')
    const beforeCleanup = runtime.calls.length
    await click(columns < 110 ? 'c清理' : 'c 清理记录')
    await click('[末]')
    await check('cleanup records pointer reader exposes close button', s => s.includes('技能回收站清理记录') && s.includes('Enter/Esc 关闭'))
    assert.equal(runtime.calls.length, beforeCleanup); passed('cleanup history pointer view is read only')
    await click('Enter/Esc 关闭')
    await press('1')
    await click(columns < 110 ? 'o工作区' : 'o 工作区')
    await check('workspace pointer opens public picker', s => s.includes('面板管理工作区'))
    const beforeView = runtime.calls.length
    await click('附加目录')
    await click('read-only')
    await check('attachment detail is read only', s => s.includes('未确认当前会话') && s.includes('加载。') && s.includes('/extra/file.md'))
    await click('Enter/Esc 关闭'); await click('Esc 取消')
    assert.equal(runtime.calls.length, beforeView); passed('preview never selects a management target')
    await click('Other workspace')
    await click('[末]')
    await check('workspace pointer shows target confirmation', s => s.includes('不改变当前聊天会话'))
    await click('n / Esc 取消')
    assert.ok(!runtime.calls.some(call => call.startsWith('workspace:'))); passed('workspace pointer cancel keeps target')
    await click(columns < 110 ? 'o工作区' : 'o 工作区')
    await click('Other workspace'); await click('[y 确认]')
    assert.ok(runtime.calls.includes('workspace:/fixture/other')); passed('workspace pointer confirm invokes selected target')
    const filterCalls = runtime.calls.length
    await click(columns < 110 ? '[f筛选]' : '[f 状态筛选]')
    await check('skill filter pointer opens choices', s => s.includes('技能状态筛选'))
    await click('停用 (1)')
    await check('skill filter pointer selects disabled', s => s.includes('mouse-002') && (s.includes('f停用') || s.includes('f 停用')))
    await click(columns < 110 ? '[f停用]' : '[f 停用]')
    await click('无效 (0)')
    await check('skill filter pointer empty state', s => s.includes('没有匹配的技能') && s.includes('无效'))
    await click(columns < 110 ? '[f无效]' : '[f 无效]'); await click('Esc 取消')
    await check('skill filter pointer cancellation keeps state', s => s.includes('f无效') || s.includes('f 无效'))
    await click(columns < 110 ? '[x清除]' : '[x 清除]')
    await check('skill filter pointer clear restores list', s => s.includes('技能列表') && s.includes('mouse-000') && (s.includes('f筛选') || s.includes('f 状态筛选')))
    assert.equal(runtime.calls.length, filterCalls); passed('skill filter pointer path is read only')

    const navigationCalls = runtime.calls.length
    if (columns >= 90) {
      await click('▾ 分组 [b]')
      await check('navigation pointer collapses groups', s => s.includes('▸ 分组 [b]'))
      await sleep(550)
      await click('▸ 分组 [b]')
      await click('Mouse group 0')
      await check('navigation pointer applies group', s => {
        // Ink can wrap between CJK characters. Join only the middle pane so
        // the group name in the navigation tree cannot satisfy the assertion.
        const list = s.split('\n').map(line => line.split('│')[3]?.trim() ?? '').join('')
        return list.replace(/\s+/gu, '').includes('分组「Mousegroup000」在当前作用域没有技能')
      })
      await click(columns < 110 ? '[x清除]' : '[x 清除]')
    } else {
      await click('[b 分组:')
      await check('group chip opens pointer picker', s => s.includes('技能分组筛选'))
      await click('Mouse group 002')
      await check('group chip pointer applies filter', s => s.includes('没有技能') && s.includes('Mouse group 002'))
      await click('[x清除]')
    }
    await check('navigation clear restores list', s => s.includes('技能列表') && s.includes('mouse-000'))
    assert.equal(runtime.calls.length, navigationCalls); passed('group navigation pointer never invokes writers')

    if (columns >= 110) {
      await click('mouse-000'); await press('v')
      await click('mouse-001'); await press('v')
      const before = runtime.calls.length
      await click('空格 启停'); await check('pointer previews marked pair', s => s.includes('确认批量启停') && s.includes('mouse-000') && s.includes('mouse-001'))
      await click('n / Esc 取消')
      assert.equal(runtime.calls.length, before); passed('pointer batch cancel skips writer')
      await click('空格 启停'); await click('y 确认')
      await check('pointer confirms marked pair', s => s.includes('批量启停结果') && s.includes('mouse-000') && s.includes('mouse-001'))
    }

  } finally { app.unmount(); term.dispose() }
}
if (process.env.MOUSE_SMOKE_REPORT) await writeFile(process.env.MOUSE_SMOKE_REPORT, JSON.stringify(results, null, 2) + '\n')
console.log(`ui-mouse-smoke OK: ${checks} assertions across 5 sizes (SGR click/release + wheel)`)
