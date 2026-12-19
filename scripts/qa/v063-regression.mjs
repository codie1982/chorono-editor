import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** Run packaged entry points sequentially. Tests sharing Electron or FFmpeg
 * must not share a live profile. Report missing licensed inputs explicitly. */
const runtime = resolve(process.env.CHORONO_TEST_VIDEO || 'build/integrated-render')
const ada = process.env.CHORONO_QA_ADA
const plan = [
  ['modeling', 'packages/desktop/smoke.mjs', '--modeling-interactions'],
  ['layers', 'scripts/qa/v063-render-planes.mjs', runtime],
  ['export', 'scripts/qa/v063-export-panel.mjs'],
  ['film', 'scripts/qa/v063-film.mjs'],
  ['character', 'scripts/qa/v063-e6.mjs', ada],
  ['ada', 'scripts/qa/v063-ada.mjs', undefined, ada, 'prepare'],
]
const list = process.argv.includes('--list')
for (const [name, entry, ...args] of plan) {
  if (!existsSync(entry)) throw Error('Missing regression entry ' + entry)
  if (list) { console.log(name, entry); continue }
  if (!ada && ['character', 'ada'].includes(name)) {
    console.warn('SKIP', name, 'Set CHORONO_QA_ADA to the portable scene.')
    continue
  }
  if (name === 'ada') args[0] = join(mkdtempSync(resolve('build/qa-ada-')), 'prepared')
  const result = spawnSync(process.execPath, [entry, ...args], { stdio: 'inherit' })
  if (result.error || result.status !== 0) {
    console.error('FAIL', name, result.error || result.status || result.signal)
    process.exitCode = 1
  } else console.log('PASS', name)
}
