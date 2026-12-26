/** @jsxRuntime classic */
import type { TuiSceneProps } from '@deepseek-harness-tui/dsh-tui/scenes'
import { sessionInfo, targets } from '../domain/backends.js'
import { newRow, validServerName, type NativeAction, type NativeTarget } from '../domain/mcp/native-edit.js'
import { commitNative, nativeMessage, type NativeAccess } from '../domain/mcp/native-write.js'
import { inputTail, oneLine } from '../shared/format.js'

export type NativeRequest =
  | { kind: 'add' }
  | { kind: 'edit'; name: string; transport: 'stdio' | 'HTTP' }
  | { kind: 'delete'; name: string }
  | { kind: 'toggle'; name: string; enable: boolean }
  | { kind: 'undo' }
interface Props extends TuiSceneProps {
  target: NativeTarget
  session: ReturnType<typeof sessionInfo>
  request: NativeRequest
  access: NativeAccess
  finish(message?: string): void
}

export function NativeDialog({ React, ui, channel, session, access, request, finish, target }: Props) {
  const { Box, Text, useInput, useTerminalSize } = ui
  const { columns, rows } = useTerminalSize()
  const [action, setAction] = React.useState<NativeAction | undefined>(request.kind === 'add' || request.kind === 'edit' ? undefined : request)
  const [value, setValue] = React.useState('')
  const [error, setError] = React.useState('')
  const [name, setName] = React.useState('')
  const [command, setCommand] = React.useState<string>()
  const [busy, setBusy] = React.useState(false)
  const submitted = React.useRef(false)
  const live = React.useRef(true)
  React.useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  const small = columns < 44 || rows < 13
  const edit = request.kind === 'edit' ? request : undefined
  const keepArgs = edit?.transport === 'stdio'
  const step = !name ? (edit ? '新名称 · 留空保留原名称' : '服务器名称')
    : command === undefined ? '可执行程序或 HTTP(S) 地址' + (edit ? ' · 留空保留原值' : '')
    : keepArgs ? '参数 JSON 数组 · 留空保留，[] 清空' : '参数 JSON 数组，如 ["server.js"]，留空表示无参数'
  const preview = (draft: Extract<NativeAction, { kind: 'add' | 'edit' }>) => {
    try {
      if (draft.kind === 'add') newRow(target, draft)
      else if (draft.url !== undefined) newRow(target, { kind: 'add', name, url: draft.url })
      else if (draft.command || draft.args) newRow(target, {
        kind: 'add', name, command: draft.command ?? 'unchanged', args: draft.args ?? [],
      })
      else if (draft.newName === draft.name) return setError('内容没有变化，按 Esc 取消')
      setAction(draft)
      setValue('')
      setError('')
    } catch (error) { setError(nativeMessage(error)) }
  }
  const submitField = () => {
    const text = value.trim()
    if (!name) {
      const next = text || edit?.name || ''
      if (!validServerName(next)) return setError('名称限 1–64 位字母、数字、下划线或连字符，不能用保留名称')
      setName(next)
    } else if (command === undefined) {
      if (!text && !edit) return setError('请填写程序或地址')
      if (!text && edit?.transport === 'HTTP') return preview({ kind: 'edit', name: edit.name, newName: name })
      if (/^https?:\/\//iu.test(text)) return preview(edit
        ? { kind: 'edit', name: edit.name, newName: name, url: text }
        : { kind: 'add', name, url: text })
      setCommand(text)
    } else {
      try {
        const args = JSON.parse(text || '[]')
        if (!Array.isArray(args) || !args.every(item => typeof item === 'string')) throw Error()
        return preview(edit
          ? { kind: 'edit', name: edit.name, newName: name, command: command || undefined, args: !text && keepArgs ? undefined : args }
          : { kind: 'add', name, command, args })
      } catch { return setError('需要 JSON 字符串数组，如 ["-y","example"]') }
    }
    setValue('')
    setError('')
  }
  useInput((input, key) => {
    if (submitted.current) return
    if (key.escape || (action && input === 'n')) return finish()
    if (small || key.ctrl || key.meta) return
    if (!action) {
      if (key.return) submitField()
      else if (key.backspace || key.delete) setValue(v => Array.from(v).slice(0, -1).join(''))
      else if (input && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(input)) setValue(v => v + input)
      return
    }
    if (input !== 'y') return
    submitted.current = true
    setBusy(true)
    const current = () => live.current && sessionInfo(channel, session.id === 'dsh').binding === session.binding
    void commitNative(target, session.cwd, access, action, current).then(
      () => { if (live.current) finish('已保存用户配置 · 会话生效情况需另行确认') },
      reason => { if (live.current) finish(nativeMessage(reason)) },
    )
  })
  const undo = access.undo
  const summary = request.kind === 'undo' && undo
    ? ({ add: '撤销新增，移除', toggle: '撤销启停，恢复', edit: '撤销编辑，恢复', delete: '撤销删除，恢复' })[undo.kind] +
      ' ' + (undo.newName ? undo.newName + ' → ' : '') + undo.name
    : request.kind === 'toggle' ? `${request.enable ? '启用' : '停用'} ${request.name}`
    : request.kind === 'delete' ? `删除受管 MCP · ${request.name}`
    : edit ? `编辑 ${edit.name}${name === edit.name ? '' : ' → ' + name}（保存后停用）` : `新增 ${name}（默认停用）`
  const details = action?.kind === 'add' || action?.kind === 'edit' ? action : undefined
  return <Box flexDirection="column" paddingX={1}>
    <Text bold color="accent">会话 {targets[session.id as NativeTarget | 'dsh']} · 修改 {targets[target]} 用户配置</Text>
    <Text wrap="truncate">{oneLine(access.path, columns - 2)}</Text>
    {small ? <Text>请放大终端至 44×13 · Esc 取消</Text> : action ?
      <Box flexDirection="column">
        <Text bold>{summary}</Text>
        {details ? <Text wrap="truncate">{'url' in details && details.url ? 'HTTP · ' + oneLine(details.url, columns - 12)
          : 'command' in details && (details.command || details.args || keepArgs)
            ? `stdio · ${oneLine(details.command || '保留程序', columns - 22)} · ${details.args ? details.args.length + ' 个参数' : '保留参数'}`
            : '保留原连接设置'}</Text> : null}
        <Text>影响这个用户的所有项目，不切换当前会话。</Text>
        <Text>启用或恢复可能启动程序或连接服务器。</Text>
        <Text>保留私有备份。仅可撤销最近一次修改。</Text>
        <Text bold>{busy ? '正在保存…' : 'y 确认写入 · n / Esc 取消'}</Text>
      </Box> :
      <Box flexDirection="column">
        {edit ? <Text wrap="truncate">编辑 {edit.name} · {edit.transport} · 保存后停用</Text> : null}
        <Text>{step}</Text>
        <Text>❯ {inputTail(value, columns - 6)}▏</Text>
        <Text>不支持凭据，请勿输入密钥或带认证的地址。</Text>
        <Text>{error || 'Enter 下一步 · Esc 取消'}</Text>
      </Box>}
  </Box>
}
