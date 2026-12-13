import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { hostModule } from './host-modules.mjs'

const require = createRequire(import.meta.url)
const manifest = require.resolve('@deepseek-harness-tui/dsh-tui/package.json')
const { version } = require(manifest)
const renderer = await import(hostModule(dirname(manifest), version, 'lib/types/ui.js', 'TJ364HQO'))
export const ui = renderer.ui_exports ?? renderer
export const React = createRequire(manifest)('react')
