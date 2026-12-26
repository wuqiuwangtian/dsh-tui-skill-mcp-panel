/** @jsxRuntime classic */
// Use only the React instance supplied when the host renders the scene.
import { basename, dirname } from 'node:path'
import type { TuiSceneProps } from '@deepseek-harness-tui/dsh-tui/scenes'
import { textOffset } from './navigation.js'
import { useNativeBrowse } from './NativeBrowse.js'
import { isPreview, previews, inventory, isTarget, sessionInfo, targets, type Inventory } from '../domain/backends.js'
import { codexInventory, type CodexInventory } from '../domain/mcp/codex.js'
import { antigravityInventory, type AntigravityInventory } from '../domain/mcp/antigravity.js'
import { readCodexReport, type CodexReport } from '../host/codex-report.js'
import type { ManagerRuntime } from '../host/manager-runtime.js'
import { oneLine } from '../shared/format.js'
import { ExternalSkills } from './ExternalSkills.js'
import { NativeDialog, type NativeRequest } from './NativeDialog.js'
import { nativeAccess, nativeMessage, type NativeAccess } from '../domain/mcp/native-write.js'
import { createManagerScene } from './ManagerScene.js'

type Session = ReturnType<typeof sessionInfo>
type BrowserProps = TuiSceneProps & { session: Session; target: string; choose(): void }
function label(id: string) { return isTarget(id) ? targets[id] : isPreview(id) ? previews[id].name : oneLine(id || 'unknown', 24) }

const sourceLabels = { user: '用户', cwd: '当前目录', ancestor: '上级目录' }
const trustLabels = { trusted: '已信任', untrusted: '未信任，项目层预计跳过', unknown: '未知，项目层待核实' }
const issueLabels = { read: '读取失败', syntax: 'TOML 解析失败', shape: 'mcp_servers 格式错误', size: '超过 2 MiB', link: '跳过项目重定向路径' }
const flags = { defaultOn: '默认启用', on: '启用', off: '停用', unspecified: '未指定', invalid: '格式错误' }

type BrowserPage = 'skills' | 'mcp' | 'report'
type PageProps = BrowserProps & { go(page: BrowserPage): void }

const reportMessages = {
  hidden: '报告格式无法安全识别，已隐藏原文',
  unsupported: '当前会话没有可用的报告接口',
  unavailable: '宿主报告读取失败',
  loading: '宿主正在读取，稍后按 r 再查看',
}

function CodexSession({ React, ui, session, channel, choose, close, go }: PageProps) {
  const { Box, Text, useInput, useTerminalSize } = ui
  const { rows } = useTerminalSize()
  const [report, setReport] = React.useState<CodexReport>()
  const [revision, refresh] = React.useReducer((n: number) => n + 1, 0)
  const [index, select] = React.useState(0)
  React.useEffect(() => {
    let current = true
    setReport(undefined)
    const read = (names: string[]) => {
      if (current) setReport(readCodexReport(channel, session.binding, new Set(names)))
    }
    void codexInventory(session.cwd).then(data => read(data.rows.map(row => row.name)), () => read([]))
    return () => { current = false }
  }, [session.binding, revision])
  const list = report?.kind === 'report' ? report.rows : []
  const height = Math.max(1, rows - 9)
  const offset = Math.max(0, index - height + 1)
  useInput((input, key) => {
    if (key.escape || input === 'q') close()
    else if (input === 'z') choose()
    else if (input === '1') go('skills')
    else if (input === '2' || key.tab) go('mcp')
    else if (input === 'r') { select(0); refresh() }
    else if (key.upArrow || input === 'k') select(i => Math.max(0, i - 1))
    else if (key.downArrow || input === 'j') select(i => Math.max(0, Math.min(list.length - 1, i + 1)))
  })
  return <Box flexDirection="column" paddingX={1}>
    <Text bold color="accent" wrap="truncate">Codex · 当前会话 MCP 报告 · 只读</Text>
    <Text wrap="truncate">1 技能 · 2 配置 · r 重读 · z 内核 · q 退出</Text>
    <Text wrap="truncate">宿主缓存可能滞后 · 读取时请求下次更新</Text>
    <Text wrap="truncate">状态可能来自认证或运行信息，未验证调用</Text>
    <Text wrap="truncate">{!report ? '正在读取…' : report.kind === 'report'
      ? `读取于 ${new Date(report.readAt).toTimeString().slice(0, 8)} · 报告列出 ${list.length} 项`
      : reportMessages[report.kind]}</Text>
    {list.slice(offset, offset + height).map((row, i) =>
      <Text key={offset + i} bold={offset + i === index} wrap="truncate">
        {offset + i === index ? '❯ ' : '  '}{row.name ?? '名称未匹配，已隐藏'} · {row.status}{row.tools === undefined ? '' : ` · ${row.tools} 个工具`}
      </Text>)}
  </Box>
}

function NativeMcp(props: PageProps) {
  const { React, ui, session, target, choose, close, go } = props
  const [access, setAccess] = React.useState<NativeAccess>()
  const [request, setRequest] = React.useState<NativeRequest>()
  const [message, setMessage] = React.useState('')
  const codex = target === 'codex'
  const issues = codex ? issueLabels : { ...issueLabels, syntax: 'JSON 解析失败', shape: 'mcpServers 格式错误' }
  const { Box, Text, useInput, useTerminalSize } = ui
  const { columns, rows } = useTerminalSize()
  const browse = useNativeBrowse(props, columns, rows)
  const [mode, setMode] = React.useState(0)
  const modes = ['全部', '停用', '启用', '受管', '同名']
  const [data, setData] = React.useState<CodexInventory | AntigravityInventory | null>()
  const [revision, refresh] = React.useReducer((n: number) => n + 1, 0)
  const [index, select] = React.useState(0)
  React.useEffect(() => {
    let current = true
    setData(undefined)
    setAccess(undefined)
    void (async () => {
      let rights: NativeAccess | undefined
      if (isTarget(session.id) && !session.conflict) {
        try { rights = await nativeAccess(codex ? 'codex' : 'acp-agy') }
        catch (error) { if (current) setMessage(nativeMessage(error)) }
      }
      const result = await (codex ? codexInventory(session.cwd) : antigravityInventory())
      if (!current) return
      setData(result)
      if (!result.issues.length) setAccess(rights)
    })().catch(() => { if (current) setData(null) })
    return () => { current = false }
  }, [codex, session.binding, revision])
  // Keep the original row with each filtered line. Issue rows stay visible
  // and never inherit an adjacent server's edit permissions.
  const lines = [
    ...(data?.issues ?? []).map(issue => ({ row: undefined, path: issue.path, text: `! ${sourceLabels[issue.source]} · ${issues[issue.reason]}` })),
    ...(data?.rows ?? []).map(row => {
      const transport = row.transport === 'unknown' ? '未指定传输' : row.transport === 'invalid' ? '传输异常' : row.transport
      const name = oneLine(row.name.replace(/[\u202a-\u202e\u2066-\u2069]/gu, ''), 120) || '(空名称)'
      const managed = row.source === 'user' && !row.repeated && access?.managed.includes(row.name)
      return { row, managed, path: row.path, text: `${managed ? '受管' : sourceLabels[row.source]} · ${flags[row.enabled]} · ${transport} · ${row.repeated ? '[同名] ' : ''}${name}` }
    }).filter(({ row, managed, text }) => browse.matches(text) &&
      [true, row.enabled === 'off', row.enabled === 'on' || row.enabled === 'defaultOn', managed, row.repeated][mode]),
  ]
  const selected = lines[index]?.row
  const canManage = selected?.source === 'user' && !selected.repeated && access?.managed.includes(selected.name)
  const height = Math.max(1, rows - 13)
  const offset = Math.max(0, index - height + 1)
  useInput((input, key) => {
    if (request) return
    const line = lines[index]
    if (browse.handle(input, key, () => select(0), () => line ? [
      line.text, line.path, canManage ? '面板受管用户配置' : '只读',
      '仅显示声明，不展示命令、地址和凭据。会话加载未验证。',
    ] : [])) return
    if (input === 'x') { browse.clear(); setMode(0); select(0); setMessage(''); return }
    if (input === 'f') { setMode((mode + 1) % modes.length); select(0); setMessage(''); return }
    if (access && input === 'a') return setRequest({ kind: 'add' })
    if (access && input === 'u') {
      if (access.undo) setRequest({ kind: 'undo' })
      else setMessage('没有可安全撤销的操作')
      return
    }
    if (access && (input === ' ' || key.return || input === 'd')) {
      if (!canManage || !selected) return setMessage('只有本面板受管且无同名冲突的用户行可修改')
      const { name, transport } = selected
      if (input === 'd') setRequest({ kind: 'delete', name })
      else if (input === ' ') setRequest({ kind: 'toggle', name, enable: selected.enabled === 'off' })
      else if (transport === 'stdio' || transport === 'HTTP') setRequest({ kind: 'edit', name, transport })
      return
    }
    setMessage('')
    if (key.escape || input === 'q') close()
    else if (input === 'z') choose()
    else if (input === '1' || key.tab) go('skills')
    else if (input === '3' && codex && session.id === 'codex') go('report')
    else if (input === 'r') { select(0); refresh() }
    else select(textOffset(key, input, index, lines.length, height, true) ?? index)
  })
  if (browse.reader) return browse.reader
  if (request && access) return <NativeDialog {...props} target={codex ? 'codex' : 'acp-agy'} request={request} access={access}
    finish={result => {
      setRequest(undefined)
      if (result) { setAccess(undefined); select(0); setMessage(result); refresh() }
    }} />
  const sessionNotice = session.id !== target ? '非当前内核 · 仅管理用户配置'
    : codex ? '3 宿主报告 · 会话加载和调用未验证' + (session.hasMcp ? ' · /mcp' : '')
    : 'ACP 会话加载和调用未验证'
  return <Box flexDirection="column" paddingX={1}>
    <Text bold color="accent" wrap="truncate">会话 {label(session.id)} · {label(target)} MCP · {access ? '受管操作' : '只读'}</Text>
    <Text wrap="truncate">{columns < 48 ? '1 技能 · z 内核 · r 刷新 · q 退出' : '1 技能 · z 内核 · ↑↓ 浏览 · r 刷新 · q 退出'}</Text>
    <Text wrap="truncate">{browse.prompt || `/ 搜索 · x 清除 · i 详情 · f 筛选`}</Text>
    <Text wrap="truncate">{data ? `磁盘声明 ${data.rows.length} · ${modes[mode]} · 检查路径 ${data.checked} · 异常 ${data.issues.length}` : data === null ? '读取失败' : '正在读取…'}</Text>
    <Text wrap="truncate">{data && ('trust' in data ? `项目信任记录：${trustLabels[data.trust]}` : '~/.gemini/config/mcp_config.json')}</Text>
    <Text wrap="truncate">{codex ? '启停仅表示本层声明 · 受信任项目同字段就近优先' : '仅查看用户配置 · 登录状态未知'}</Text>
    <Text wrap="truncate">{sessionNotice}</Text>
    {access ? <Text wrap="truncate">a 新增{canManage ? ' · 空格启停 · Enter编辑 · d删除' : ' · 非受管行只读'}{access.undo ? ' · u撤销' : ''}</Text> : null}
    {message ? <Text wrap="truncate">{message}</Text> : null}
    {data && !lines.length ? <Text>{data.rows.length ? '没有匹配项 · x 清除筛选' : '暂无 MCP 声明'}</Text> : null}
    {lines.slice(offset, offset + height).map((line, i) =>
      <Text key={offset + i} bold={offset + i === index} wrap="truncate">{offset + i === index ? '❯ ' : '  '}{line.text}</Text>)}
    <Text dimColor wrap="truncate">{oneLine(lines[index]?.path ?? '', columns - 2)}</Text>
  </Box>
}

function Browser(props: BrowserProps) {
  const { React } = props
  const [page, go] = React.useState<BrowserPage>('skills')
  if (props.target === 'codex' || props.target === 'acp-agy') {
    if (props.target === 'codex' && page === 'report' && props.session.id === 'codex') return <CodexSession {...props} go={go} />
    if (page === 'mcp') return <NativeMcp {...props} go={go} />
    if (isTarget(props.session.id) && !props.session.conflict) return <ExternalSkills {...props} target={props.target} go={go} />
  }
  return <SkillBrowser {...props} go={go} />
}

function SkillBrowser(props: PageProps) {
  const { React, ui, session, target, choose, close, go } = props
  const { Box, Text, useInput, useTerminalSize } = ui
  const { columns, rows } = useTerminalSize()
  const browse = useNativeBrowse(props, columns, rows)
  const supported = isTarget(target) || isPreview(target)
  const [data, setData] = React.useState<Inventory | null>()
  const [revision, reload] = React.useReducer((n: number) => n + 1, 0)
  const [index, select] = React.useState(0)
  React.useEffect(() => {
    if (!isTarget(target) && !isPreview(target)) return
    let active = true
    setData(undefined)
    void inventory(target, session.cwd).then(result => {
      if (active) setData(result)
    }, () => { if (active) setData(null) })
    return () => { active = false }
  }, [target, session.cwd, revision])
  const height = Math.max(1, rows - 10)
  const files = (data?.files ?? []).filter(item => browse.matches(item.file + ' ' + (item.origin ?? '')))
  const offset = Math.max(0, index - height + 1)
  const selected = files[index]
  const safe = (text: string) => text.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '�')
  useInput((input, key) => {
    if (browse.handle(input, key, () => select(0), () => data ? [
      ...(selected ? [safe(selected.file), selected.origin ?? '', selected.shared ? '其他工具可能读取此目录' : ''] : []),
      '检查目录', ...data.roots.map(safe),
    ] : [])) return
    if (key.escape || input === 'q') close()
    else if (input === 'z') choose()
    else if ((target === 'codex' || target === 'acp-agy') && (input === '2' || key.tab)) go('mcp')
    else if (input === 'x') { browse.clear(); select(0) }
    else if (input === 'r') { select(0); reload() }
    else select(textOffset(key, input, index, files.length, height, true) ?? index)
  })
  if (browse.reader) return browse.reader
  const guide = target === 'codex' || target === 'acp-agy' ? '2 MCP 配置 · Tab 切换'
    : target === session.id && session.hasMcp ? '退出面板后用 /mcp 查看宿主报告'
    : '未读取 MCP 配置'
  return <Box flexDirection="column" paddingX={1}>
    <Text bold color="accent" wrap="truncate">会话 {label(session.id)} · 查看 {label(target)} · 只读</Text>
    <Text wrap="truncate">z 选择内核 · ↑↓ 浏览 · r 刷新 · q 退出</Text>
    {supported ? <Text wrap="truncate">{browse.prompt || '/ 搜索 · x 清除 · i 路径与来源'}</Text> : null}
    <Text wrap="truncate">{guide}</Text>
    {target === 'dsh' && session.id === 'dsh' ? <Text wrap="truncate">无法定位 DSH 配置或命令服务，仅浏览文件</Text> : null}
    <Text wrap="truncate">{session.conflict ? '会话内核信息冲突，写入已关闭' : !supported ? '当前内核未接入，未读取配置' : '仅列出本地技能文件，未验证加载状态'}</Text>
    <Text wrap="truncate">{!supported ? '尚未适配此内核，可按 z 查看其他目标' :
      data === null ? '读取失败' : !data ? '正在读取…' :
      `技能文件 ${files.length}/${data.files.length} · 检查 ${data.roots.length} 个目录 · 读取异常 ${data.unreadable}`}</Text>
    {data && !files.length ? <Text wrap="truncate">{browse.query ? '没有匹配项 · x 清除筛选' : '未发现技能 · i 查看检查目录'}</Text> : null}
    {files.slice(offset, offset + height).map((item, i) =>
      <Text key={item.file} bold={i + offset === index} wrap="truncate">
        {i + offset === index ? '❯ ' : '  '}{item.disabled ? '[文件停用] ' : ''}{item.shared ? '[可能共享] ' : ''}{oneLine(safe(basename(dirname(item.file))), columns)} · {item.origin}
      </Text>)}
    <Text dimColor wrap="truncate">{oneLine(safe(selected?.file ?? session.cwd ?? '无本地工作区'), columns - 2)}</Text>
  </Box>
}

export function createBackendScene(runtime: ManagerRuntime, sceneId: string, dshAvailable: () => boolean) {
  const Dsh = createManagerScene(runtime, sceneId)
  function Bound(props: TuiSceneProps & { session: Session; allowDsh: boolean }) {
    const { React, session, ui, allowDsh } = props
    React.useEffect(() => {
      if (allowDsh) runtime.startDsh()
    }, [allowDsh])
    const [target, setTarget] = React.useState(session.id)
    const [picker, setPicker] = React.useState(false)
    const choices = [...new Set([session.id, ...Object.keys(targets), ...Object.keys(previews)])]
    const [cursor, setCursor] = React.useState(0)
    const choose = () => { setCursor(choices.indexOf(target)); setPicker(true) }
    ui.useInput((input, key) => {
      if (!picker) return
      if (key.escape || input === 'q') setPicker(false)
      else if (key.upArrow || input === 'k') setCursor(i => Math.max(0, i - 1))
      else if (key.downArrow || input === 'j') setCursor(i => Math.min(choices.length - 1, i + 1))
      else if (key.return) { setTarget(choices[cursor]!); setPicker(false) }
    })
    if (picker) return <ui.Box flexDirection="column" paddingX={1}>
      <ui.Text bold>选择管理目标 · 不切换会话</ui.Text>
      {choices.map((id, i) => <ui.Text key={id} bold={i === cursor}>
        {i === cursor ? '❯ ' : '  '}{label(id)}{id === session.id ? ' · 当前会话' : ''}{id === target ? ' · 当前目标' : ''}{id === 'dsh' && allowDsh ? '' : id !== 'dsh' && isTarget(id) && isTarget(session.id) ? ' · 技能与 MCP' : ' · 只读'}
      </ui.Text>)}
      <ui.Text>↑↓ 选择 · Enter 确定 · Esc 返回</ui.Text>
    </ui.Box>
    if (target === 'dsh' && allowDsh) return <Dsh {...props} backendPicker={{
      options: choices.map(id => ({ id, label: label(id), hint: id === 'dsh' ? '当前会话 · 当前目标' : isPreview(id) ? '技能目录只读' : '技能管理 · MCP 受管操作' })),
      select: setTarget,
    }} />
    return <Browser key={target} {...props} target={target} choose={choose} />
  }
  return function BackendScene(props: TuiSceneProps) {
    const { React } = props
    const available = dshAvailable()
    const session = sessionInfo(props.channel, available)
    return <Bound key={session.binding} {...props} session={session} allowDsh={session.id === 'dsh' && available} />
  }
}
