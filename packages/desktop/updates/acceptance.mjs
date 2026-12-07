import { spawnSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const branch = spawnSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' })
if (branch.status !== 0) throw new Error('An Editor Git checkout is required.')
const status = spawnSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' })
if (status.status !== 0) throw new Error('Could not read the Editor worktree state.')
const report = { version: manifest.version, commit: branch.stdout.trim(), dirty: Boolean(status.stdout.trim()),
  platform: process.platform, arch: process.arch, checks: [] }
const output = new URL('../../../build/', import.meta.url)
await mkdir(output, { recursive: true })

for (const { script, args = [], macArm64, requires } of manifest.choronoRelease.acceptance) {
  if (macArm64 && (process.platform !== 'darwin' || process.arch !== 'arm64')) {
    report.checks.push({ script, args, status: 'skipped', reason: 'Requires macOS ARM64' })
    continue
  }
  if (requires && !report.checks.some(check => check.script === requires && check.status === 'passed')) {
    report.checks.push({ script, args, status: 'skipped', reason: requires + ' did not pass' })
    continue
  }
  const result = spawnSync('npm', ['run', script, ...(args.length ? ['--', ...args] : [])], { cwd: root, stdio: 'inherit' })
  report.checks.push({ script, args, status: result.status === 0 ? 'passed' : 'failed', exitCode: result.status })
  if (result.status !== 0) process.exitCode = 1
}
await writeFile(new URL('desktop-release-acceptance.json', output), JSON.stringify(report, null, 2) + '\n')
