import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname } from 'node:path'
import { checkProbePair, hostModule } from '../../scripts/release/host-modules.mjs'

const require = createRequire(import.meta.url)
const pkg = require('../../package.json')
const pin = require('../../scripts/release/admission-pin.json')

test('installed host, kernel helpers and admission pin agree', async () => {
  const root = dirname(require.resolve(pin.hostPackage + '/package.json'))
  const kernel = pkg.devDependencies['@deepseek-ai/dsh-atomic-write']
  assert.equal(pkg.devDependencies[pin.hostPackage], pin.hostVersion)
  assert.equal(require(pin.hostPackage + '/package.json').version, pin.hostVersion)
  checkProbePair(pin.hostVersion, kernel)
  for (const name of ['dsh-atomic-write', 'dsh-error']) {
    assert.equal(require('@deepseek-ai/' + name + '/package.json').version, kernel)
  }
  const ui = await import(hostModule(root, pin.hostVersion, 'ui'))
  assert.equal(typeof ui.ui_exports.renderSync, 'function')
})

test('probe admission is stricter than the published peer range', () => {
  for (const [host, kernel] of [
    ['0.19.0', '0.2.2-rc.1'], ['0.20.0', '0.2.2-rc.2'], ['0.20.1', '0.2.2-rc.3'],
    ['0.20.2', '0.2.2-rc.5'], ['0.21.1', '0.3.0-rc.1'], ['0.22.0', '0.4.0-rc.1'],
  ]) {
    checkProbePair(host, kernel)
    assert.throws(() => checkProbePair(host, 'unknown'), /Unreviewed/)
  }
  assert.throws(() => checkProbePair('0.21.1', '0.4.0-rc.1'), /Unreviewed/)
  assert.throws(() => checkProbePair('0.22.0', '0.3.0-rc.1'), /Unreviewed/)
  assert.throws(() => hostModule('.', '0.22.1', 'ui'), /Unreviewed/)
  assert.match(hostModule('.', '0.19.0', 'scenes'), /lib\/types\/dsh-adapter\/scenes\.js$/)
  assert.notEqual(hostModule('.', '0.21.1', 'ui'), hostModule('.', '0.22.0', 'ui'))
})
