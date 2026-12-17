import { spawnSync, execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const directory = dirname(fileURLToPath(import.meta.url))
const root = resolve(directory, '../../..')
const build = join(root, 'build')
const bundle = join(root, 'dist/mcp/server.cjs')
if (!existsSync(bundle)) throw Error('Run npm run mcp:build first.')
mkdirSync(build, { recursive: true })
const output = mkdtempSync(join(build, 'qa-v063-users-'))
console.log('Evidence', output)
const env = { ...process.env, CHORONO_USER_TEST_OUTPUT: output }
const cases = []
const metadata = {
  head: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  branch: execFileSync('git', ['branch', '--show-current'], { cwd: root, encoding: 'utf8' }).trim(),
  mcpSha256: createHash('sha256').update(readFileSync(bundle)).digest('hex'),
  started: new Date().toISOString()
}

/** Run only local packaged checks, sequentially so that pointer focus stays with the active window.
 * Each process owns a disposable profile. A failed/partial group cannot report overall success. */
function exercise(name, args, timeout = 150000) {
  const result = spawnSync(process.execPath, args, { cwd: root, timeout, encoding: 'utf8', env })
  const log = [result.stdout, result.stderr, result.error?.message].filter(Boolean).join('\n')
  writeFileSync(join(output, name + '.log'), log)
  const pass = result.status === 0
  console.log(name, pass ? 'PASS' : 'FAIL')
  if (!pass) process.exitCode = 1
  return pass
}

/** Preserve individual failures in MCP groups. UI-only flows count as one end-to-end case each. */
for (const group of ['guides', 'points', 'mesh', 'path', 'canvas']) {
  const pass = exercise('mcp-' + group, [join(directory, 'scenarios.mjs'), group])
  const path = join(output, group + '-results.json')
  const rows = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : []
  if (!rows.length || (!pass && rows.every(row => row.pass))) {
    rows.push({ id: group + '-process', pass: false, title: 'Incomplete desktop test' })
    process.exitCode = 1
  }
  cases.push(...rows)
}

const ui = [
  ['U1', 'preview', '3D kamera, iptal, 100×100 kilit, piksel karşılaştırma ve MCP'],
  ['U2', 'mesh', 'İki kenar, Connect 3, UV Map, tek FFD formu ve MCP'],
  ['U3', 'navigation', 'Home, menü simgeleri, dış tıklama ve yeniden açma'],
  ['U4', 'path', 'Fare ile çizim, geçersiz SVG, taslak ve kayıt'],
  ['U5', 'viewport-helpers', 'Helper paneli, sürükleme, kopyalama ve silme'],
  ['U6', 'settings', 'Settings, Graphics & GPU, klavye ve pencere boyutları'],
  ['U7', 'document-lifecycle', 'Dosya çakışması, görsel kimliği, kopya ve otomatik kayıt'],
]
for (const [id, mode, title] of ui) {
  let args
  if (['preview', 'mesh'].includes(mode)) args = [join(directory, 'desktop.mjs'), mode]
  else if (['navigation', 'path', 'document-lifecycle'].includes(mode)) args = [join(directory, 'ui.mjs'), mode]
  else args = ['packages/desktop/smoke.mjs', '--' + mode]
  cases.push({ id, title, pass: exercise('ui-' + mode, args) })
}
const failed = cases.filter(row => !row.pass).map(row => row.id)
const totals = { total: cases.length, passed: cases.length - failed.length, failed }
writeFileSync(join(output, 'report.json'), JSON.stringify({ metadata, totals, cases }, null, 2))
console.log(totals)
if (failed.length) process.exitCode = 1
