// Dev-only imports. 0.21.1 bundles these formerly separate modules into chunks.
// Review these paths along with admission-pin.json on every host upgrade.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

export function hostModule(root, version, legacyPath, chunk) {
  const file = version === '0.21.1' ? `lib/bundle/chunks/chunk-${chunk}.js` : legacyPath
  return pathToFileURL(join(root, file)).href
}
