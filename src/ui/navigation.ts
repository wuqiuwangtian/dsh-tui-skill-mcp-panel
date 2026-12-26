interface NavigationKey { upArrow?: boolean; downArrow?: boolean; pageUp?: boolean; pageDown?: boolean; home?: boolean; end?: boolean }
export function textOffset(key: NavigationKey, char: string, current: number, total: number, pageRows: number, list = false): number | undefined {
  const max = Math.max(0, total - (list ? 1 : pageRows))
  const at = Math.min(current, max)
  if (key.home) return 0
  if (key.end) return max
  if (key.upArrow || char === 'k') return Math.max(0, at - 1)
  if (key.downArrow || char === 'j') return Math.min(max, at + 1)
  if (key.pageUp) return Math.max(0, at - pageRows)
  if (key.pageDown) return Math.min(max, at + pageRows)
  return undefined
}
