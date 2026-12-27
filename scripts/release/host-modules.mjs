// Development probes only. Review chunk exports and admission-pin.json together.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const kernels = new Map([
  ['0.19.0', ['0.2.2-rc.1']],
  ['0.20.0', ['0.2.2-rc.1', '0.2.2-rc.2']],
  ['0.20.1', ['0.2.2-rc.1', '0.2.2-rc.2', '0.2.2-rc.3']],
  ['0.20.2', ['0.2.2-rc.5']],
  ['0.21.1', ['0.3.0-rc.1']],
  ['0.22.0', ['0.4.0-rc.1']],
])

export function checkProbePair(host, kernel) {
  if (!kernels.get(host)?.includes(kernel)) {
    throw new Error(`Unreviewed probe pair: dsh-TUI ${host} / DSH ${kernel}`)
  }
}

const modules = {
  ui: 'ui',
  scenes: 'dsh-adapter/scenes',
  presets: 'dsh-adapter/presets',
  definitions: 'adapter/standard/index',
  contracts: 'adapter/standard/index',
}
const chunks = {
  '0.21.1': { ui: 'TJ364HQO', scenes: 'JQNXGWL2', presets: 'V4OK6JUQ', definitions: 'O4VXPZ66', contracts: 'UR6WAFNV' },
  '0.22.0': { ui: 'SFLJYAEC', scenes: 'JQNXGWL2', presets: 'KIL2D4W7', definitions: 'ISO6RL6O', contracts: 'RM6H46ES' },
}

export function hostModule(root, version, name) {
  if (!kernels.has(version) || !Object.hasOwn(modules, name)) {
    throw new Error(`Unreviewed host module: ${version} / ${name}`)
  }
  const file = chunks[version]
    ? `lib/bundle/chunks/chunk-${chunks[version][name]}.js`
    : `lib/types/${modules[name]}.js`
  return pathToFileURL(join(root, file)).href
}
