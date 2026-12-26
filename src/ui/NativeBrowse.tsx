/** @jsxRuntime classic */
import type { TuiSceneProps } from '@deepseek-harness-tui/dsh-tui/scenes'
import { inputTail, wrapTextLines } from '../shared/format.js'
import { textOffset } from './navigation.js'

type Key = Parameters<Parameters<TuiSceneProps['ui']['useInput']>[0]>[1]

// Search and details own all keystrokes while open, including mutation shortcuts.
export function useNativeBrowse({ React, ui }: TuiSceneProps, columns: number, rows: number) {
  const [query, setQuery] = React.useState('')
  const [draft, edit] = React.useState<string>()
  const [details, show] = React.useState<string[]>()
  const [offset, scroll] = React.useState(0)
  const { Box, Text } = ui
  const height = Math.max(1, rows - 5)
  const lines = wrapTextLines(details ?? [], columns - 3)
  const top = Math.min(offset, Math.max(0, lines.length - height))
  const needle = query.toLowerCase()
  return {
    query,
    matches: (value: string) => !needle || value.toLowerCase().includes(needle),
    prompt: draft !== undefined ? '搜索 › ' + inputTail(draft, columns - 12) + '▏' :
      query ? '搜索 ' + inputTail(query, columns - 16) + ' · x 清除' : '',
    clear: () => setQuery(''),
    handle(input: string, key: Key, reset: () => void, describe: () => string[]) {
      if (details) {
        if (key.escape || input === 'q' || input === 'i') show(undefined)
        else scroll(textOffset(key, input, top, lines.length, height) ?? top)
        return true
      }
      if (draft !== undefined) {
        if (key.escape) edit(undefined)
        else if (key.return) { setQuery(draft.trim()); edit(undefined); reset() }
        else if (key.backspace || key.delete) edit(Array.from(draft).slice(0, -1).join(''))
        else if (!key.ctrl && !key.meta && input && !/[\p{Cc}\p{Cf}]/u.test(input) && draft.length + input.length <= 128) edit(draft + input)
        return true
      }
      if (key.ctrl || key.meta) return true
      if (input === '/') { edit(query); return true }
      if (input === 'i') {
        const content = describe()
        if (content.length) { scroll(0); show(content.map(line => line.replace(/[\u202a-\u202e\u2066-\u2069]/gu, ''))) }
        return true
      }
      return false
    },
    reader: details && <Box flexDirection="column" paddingX={1}>
      <Text bold wrap="truncate">只读详情 · {top + 1}–{Math.min(lines.length, top + height)}/{lines.length}</Text>
      {lines.slice(top, top + height).map((line, i) => <Text key={i} wrap="truncate">{line}</Text>)}
      <Text wrap="truncate">↑↓ 滚动 · PgUp/PgDn 翻页 · Esc 返回</Text>
    </Box>,
  }
}
