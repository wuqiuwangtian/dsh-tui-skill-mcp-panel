/** @jsxRuntime classic */
import { dirname } from 'node:path'
import type { TuiSceneProps } from '@deepseek-harness-tui/dsh-tui/scenes'
import { skillLocation, sessionInfo, targets, type Target } from '../domain/backends.js'
import { NativeError, type NativeTarget } from '../domain/mcp/native-edit.js'
import { changeGroup, deletionPreview, removeExternal, restoreExternal, skillPage, toggleExternal,
  type ExternalSkill, type SkillPage } from '../domain/skills/external.js'
import { useNativeBrowse } from './NativeBrowse.js'
import { textOffset } from './navigation.js'
import { inputTail, oneLine } from '../shared/format.js'

type Props = TuiSceneProps & {
  target: NativeTarget
  session: ReturnType<typeof sessionInfo>
  choose(): void
  go(page: 'mcp' | 'report'): void
}
type Dialog = { op: 'group'; row: ExternalSkill; value: string }
  | { op: 'delete'; row: ExternalSkill; digest: string }
  | { op: 'restore' }
  | { op: 'toggle'; row: ExternalSkill }

const display = (value: string) => value.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, '�')
const states = { present: '文件存在', disabled: '文件停用', off: '规则停用', on: '规则启用', unknown: '只读' }
const failure = (error: unknown) => error instanceof NativeError ? error.message : '操作未完成，请检查权限、原目录和回收记录'

export function ExternalSkills(props: Props) {
  const { React, ui, session, channel, target, choose, close, go } = props
  const { Box, Text, useInput, useTerminalSize } = ui
  const { columns, rows } = useTerminalSize()
  const browse = useNativeBrowse(props, columns, rows)
  const [status, setStatus] = React.useState(0)
  const [data, setData] = React.useState<SkillPage | null>()
  const [revision, reload] = React.useReducer((i: number) => i + 1, 0)
  const [index, select] = React.useState(0)
  const [filter, setFilter] = React.useState('')
  const [dialog, open] = React.useState<Dialog>()
  const [message, tell] = React.useState('')
  const busy = React.useRef(false)
  const live = React.useRef(true)
  React.useEffect(() => {
    live.current = true
    return () => { live.current = false }
  }, [])
  React.useEffect(() => {
    let active = true
    setData(undefined)
    void skillPage(target, session.cwd).then(page => {
      if (!active) return
      setData(page)
      if (filter && !page.rows.some(row => row.groups.includes(filter))) setFilter('')
    }, () => { if (active) setData(null) })
    return () => { active = false }
  }, [target, session.binding, revision])
  const current = () => live.current && sessionInfo(channel, session.id === 'dsh').binding === session.binding
  const all = data?.rows ?? []
  const groups = ['', ...new Set(all.flatMap(row => row.groups))]
  const modes = ['全部状态', '停用', '未停用', '只读', '共享']
  const files = all.filter(row => {
    const off = row.state === 'off' || row.state === 'disabled'
    const visible = [true, off, row.state === 'on' || row.state === 'present', !row.version, row.shared][status]
    return visible && (!filter || row.groups.includes(filter)) &&
      browse.matches([row.name, row.description, row.file, row.origin, ...row.groups].join(' '))
  })
  const at = Math.max(0, Math.min(index, files.length - 1))
  const selected = files[at]
  const height = Math.max(1, rows - 11)
  const offset = Math.max(0, at - height + 1)
  const codex = target === 'codex'
  const canToggle = !!selected?.version && (!codex || (!selected.disabled && data?.policyVersion))
  const perform = (operation: () => Promise<unknown>, success: string) => {
    busy.current = true
    open(undefined)
    tell('正在处理…')
    void operation().then(() => { if (current()) tell(success) }, err => {
      if (current()) tell(failure(err))
    }).finally(() => {
      busy.current = false
      if (current()) reload()
    })
  }
  const small = columns < 44 || rows < 14
  useInput((input, key) => {
    if (busy.current) return
    if (browse.reader || (dialog && dialog.op !== 'group' && input === 'i')) {
      browse.handle(input, key, () => {}, () => {
        if (!dialog) return []
        const path = dialog.op === 'restore' ? data?.undo?.dir :
          dialog.op === 'delete' ? dirname(dialog.row.file) : dialog.row.file
        return path ? ['完整操作路径', path, '退出详情后返回确认页'] : []
      })
      return
    }
    if (dialog && data) {
      if (key.escape || (dialog.op !== 'group' && input === 'n')) { open(undefined); return }
      if (small || key.ctrl || key.meta) return
      if (dialog.op === 'group') {
        if (key.return) perform(() => changeGroup(data, dialog.row, dialog.value, current), '分组已更新')
        else if (key.delete || key.backspace) open({ ...dialog, value: Array.from(dialog.value).slice(0, -1).join('') })
        else if (input && !/[\p{Cc}\p{Cf}]/u.test(input) && dialog.value.length + input.length <= 48) open({ ...dialog, value: dialog.value + input })
        return
      }
      if (input !== 'y') return
      if (dialog.op === 'restore') perform(() => restoreExternal(data, current), '已恢复到原目录')
      else if (dialog.op === 'delete') perform(() => removeExternal(data, dialog.row, dialog.digest, current), '已移入回收站 · u 恢复')
      else perform(() => toggleExternal(data, dialog.row, current), codex ? '规则已保存 · 请重启 Codex 后确认' : '文件已改名 · 会话加载情况未验证')
      return
    }
    if (browse.handle(input, key, () => select(0), () => selected ? [
      selected.name, selected.file, selected.origin ?? '', states[selected.state] + ' · 未验证实际加载',
      '分组 ' + (selected.groups.join(' / ') || '无'),
      '文件操作 · ' + skillLocation(dirname(dirname(selected.file)), session.cwd).impact,
      ...(codex ? ['Codex 规则仅针对该路径，文件不变。'] : []),
      selected.reason ?? '描述预览 · ' + selected.description,
    ] : [])) return
    if (key.escape || input === 'q') return close()
    if (key.ctrl || key.meta) return
    tell('')
    const next = textOffset(key, input, at, files.length, height, true)
    if (input === 'z') choose()
    else if (input === '2' || key.tab) go('mcp')
    else if (codex && session.id === 'codex' && input === '3') go('report')
    else if (input === 'r') reload()
    else if (input === 'x') { browse.clear(); setFilter(''); setStatus(0); select(0) }
    else if (input === 'f') { setStatus((status + 1) % modes.length); select(0) }
    else if (input === 'b') { setFilter(groups[(groups.indexOf(filter) + 1) % groups.length]!); select(0) }
    else if (next !== undefined) select(next)
    else if (data && input === 'u' && data.undo) open({ op: 'restore' })
    else if (data && selected?.version) {
      if (input === 'g' && data.groupVersion) open({ op: 'group', row: selected, value: '' })
      else if (input === ' ' && canToggle) open({ op: 'toggle', row: selected })
      else if (input === 'd') {
        busy.current = true
        tell('正在核对目录…')
        void deletionPreview(data, selected, current).then(digest => {
          if (current()) { tell(''); open({ op: 'delete', row: selected, digest }) }
        }, err => { if (current()) tell(failure(err)) }).finally(() => { busy.current = false })
      }
    }
  })
  if (browse.reader) return browse.reader
  const header = <Text bold color="accent" wrap="truncate">会话 {targets[session.id as Target]} · 查看 {targets[target]} · 技能</Text>
  if (dialog && data) {
    const restore = dialog.op === 'restore'
    const row = restore ? undefined : dialog.row
    const name = row?.name ?? data.undo?.name ?? ''
    const path = row ? row.file : data.undo?.dir ?? ''
    const location = skillLocation(dirname(row ? dirname(path) : path), session.cwd)
    const policy = dialog.op === 'toggle' && codex
    const operation = restore ? '恢复目录' : dialog.op === 'delete' ? '移入回收站' : dialog.op === 'group' ? '分组'
      : (row?.disabled || row?.state === 'off') ? '启用' : '停用'
    return <Box flexDirection="column" paddingX={1}>
      {header}
      <Text bold>{operation} · {location.origin} · {oneLine(name, columns - 28)}</Text>
      <Text>{inputTail(dialog.op === 'delete' ? dirname(path) : path, columns - 3)}</Text>
      {small ? <Text>请放大到 44×14 · Esc 取消</Text> : dialog.op === 'group' ?
        <Box flexDirection="column">
          <Text>仅当前内核和工作区 · 同名再次输入可移出</Text>
          <Text wrap="truncate">已有分组 {dialog.row.groups.join(' / ') || '无'}</Text>
          <Text>❯ {inputTail(dialog.value, columns - 6)}▏</Text>
          <Text>Enter 保存 · Esc 取消</Text>
        </Box> :
        <Box flexDirection="column">
          {policy ? <Box flexDirection="column">
            <Text>仅修改 Codex 用户配置中的路径规则。</Text>
            <Text>共享文件不变，重启 Codex 后确认。</Text>
            <Text>同一配置文件的 MCP 撤销记录可能失效。</Text>
          </Box> : <Box flexDirection="column">
            <Text>{dialog.op === 'toggle' ? (row?.disabled ? '改名为 SKILL.md' : '改名为 SKILL.md.disabled')
              : '操作整个技能目录，包含脚本和附属文件。'}</Text>
            <Text>{location.impact}</Text>
            <Text>{restore ? '原位置已被占用时不会覆盖。' : '各内核已有的配置规则保持不变。'}</Text>
          </Box>}
          <Text bold>y 确认 · Esc 取消 · i 完整路径</Text>
        </Box>}
    </Box>
  }
  return <Box flexDirection="column" paddingX={1}>
    {header}
    <Text wrap="truncate">2 MCP 配置{codex && session.id === 'codex' ? ' · 3 报告' : ''} · z 内核 · r 刷新 · q 退出</Text>
    <Text wrap="truncate">{[
      canToggle && '空格启停', selected?.version && 'd 删除',
      selected?.version && data?.groupVersion && 'g 分组', data?.undo && 'u 恢复',
    ].filter(Boolean).join(' · ')}</Text>
    <Text wrap="truncate">{browse.prompt || '/ 搜索 · x 清除 · f 状态 · b 分组 · i 详情'}</Text>
    <Text wrap="truncate">{data ? `技能文件 ${files.length}/${all.length} · ${modes[status]} · ${filter || '全部分组'} · 读取异常 ${data.unreadable}` : data === null ? '读取失败' : '正在读取…'}</Text>
    <Text wrap="truncate">{message || data?.warning || selected?.reason || (codex ? '用户配置与文件状态 · 未验证实际加载' : '按文件名启停 · 未验证实际加载')}</Text>
    {data && !files.length ? <Text>{all.length ? '没有匹配项 · x 清除筛选' : '未发现技能文件'}</Text> : null}
    {files.slice(offset, offset + height).map((row, i) => <Text key={row.file} bold={offset + i === at} wrap="truncate">
      {offset + i === at ? '❯ ' : '  '}{states[row.state]} · {row.shared ? '[共享] ' : ''}{oneLine(display(row.name), columns)}{row.groups.map(g => ' ◆' + g).join('')}
    </Text>)}
    <Text wrap="truncate">{selected?.origin ?? ''} {selected?.groups.join(' / ')}</Text>
    <Text dimColor wrap="truncate">{inputTail(display(selected?.file ?? session.cwd ?? ''), columns - 3)}</Text>
  </Box>
}
