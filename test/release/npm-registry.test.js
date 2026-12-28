import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'

function simulate(scenario) {
  // Advance Bash's clock without sleeping, and keep every request offline.
  const result = spawnSync('bash', ['-c', `
    set -euo pipefail
    unset SECONDS
    SECONDS=0
    source .github/npm-registry.sh
    sleep() { SECONDS=$((SECONDS + $1)); }
    curl() {
      local url=\${!#}
      echo "request $url" >&2
      case "$url" in
        delayed) if (( SECONDS < 315 )); then echo 404; else echo 200; fi ;;
        unavailable) echo 503 ;;
        forbidden) echo 403 ;;
        timeout) if (( SECONDS < 10 )); then return 28; else echo 200; fi ;;
        success) echo 200 ;;
        *) return 3 ;;
      esac
    }
    ${scenario}
  `], { encoding: 'utf8' })
  assert.ifError(result.error)
  return result
}

test('npm verification tolerates cached 404s and transient network timeouts', () => {
  for (const url of ['delayed', 'timeout']) {
    const result = simulate(`registry_download ${url} unused`)
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stderr, /retrying/)
  }
})

test('registry downloads share one ten-minute deadline', () => {
  const result = simulate('registry_download delayed unused; registry_download unavailable unused; echo unexpected')
  assert.equal(result.status, 1)
  assert.match(result.stderr, /timed out after 10 minutes waiting for unavailable/)
  assert.doesNotMatch(result.stdout, /unexpected/)
  const count = result.stderr.match(/request /g).length
  assert.equal(count, 41, result.stderr)
})

test('permanent registry errors fail immediately', () => {
  for (const url of ['forbidden', 'invalid']) {
    const result = simulate(`registry_download ${url} unused`)
    assert.equal(result.status, 1)
    assert.doesNotMatch(result.stderr, /retrying/)
  }
})
