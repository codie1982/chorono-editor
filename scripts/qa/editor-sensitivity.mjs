import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const probes = [
  ['preview', 'src/components/timeline/CurveEditor.test.ts', 'renders a legacy key without an id', /reading 'ms'/],
  ['identity', 'src/lib/timeline/__tests__/legacyKeyframeIds.test.ts', 'repairs a absent ID', /expects to receive a string, but got undefined/],
  ['history', 'src/lib/editor/__tests__/regression/checkpointHistory.test.ts', 'recovers intact source but warns about a broken history version', /expects to receive a string, but got undefined/],
]

/** Run exactly one real regression before and after a process-local Vite transform.
 * Missing test names, startup errors and failures for unrelated reasons must fail the probe. */
function check(name, file, title, expectedFailure) {
  const directory = mkdtempSync(join(tmpdir(), 'editor-qa-'))
  try {
    const output = join(directory, 'result.json')
    const args = ['node_modules/vitest/vitest.mjs', 'run', file, '-t', title, '--reporter=json', '--outputFile=' + output]
    if (expectedFailure) args.push('--config', 'scripts/qa/editor-sensitivity.config.mjs')
    const result = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', timeout: 60000,
      env: { ...process.env, EDITOR_QA_PROBE: name } })
    if (result.error) throw result.error
    assert.equal(result.status, expectedFailure ? 1 : 0, result.stderr)
    const report = JSON.parse(readFileSync(output, 'utf8'))
    const ran = report.testResults.flatMap(suite => suite.assertionResults).filter(test => ['passed', 'failed'].includes(test.status))
    assert.equal(ran.length, 1)
    assert(ran[0].fullName.includes(title))
    assert.equal(ran[0].status, expectedFailure ? 'failed' : 'passed')
    if (expectedFailure) assert.match(ran[0].failureMessages.join('\n'), expectedFailure)
  } finally { rmSync(directory, { recursive: true, force: true }) }
}

for (const [name, file, title, expected] of probes) {
  check(name, file, title)
  check(name, file, title, expected)
  console.log(name, 'passed on source and detected the isolated regression')
}
