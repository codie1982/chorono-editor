import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const hooksDirectory = fileURLToPath(new URL('../../.githooks', import.meta.url))

/** Install the tracked development guard for all worktrees in this repository.
 * The absolute hook path resolves through this version checkout even when an old
 * branch lacks the guard. Repeated setup is safe; existing custom hook settings
 * or executable default hooks are preserved and reported instead of replaced.
 * The version checkout must remain available; rerun setup after moving it.
 */
export function installBranchHooks(cwd = process.cwd()) {
  const existing = spawnSync('git', ['config', '--get', 'core.hooksPath'], { cwd, encoding: 'utf8' })
  if (existing.status !== 0 && existing.status !== 1) throw new Error(existing.stderr.trim() || 'Cannot inspect Git hook configuration.')
  const configured = existing.stdout.trim()
  if (configured && configured !== hooksDirectory) throw new Error(`Existing core.hooksPath preserved: ${configured}. Integrate the branch guard with those hooks.`)
  if (!configured) {
    const defaultHooks = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-path', 'hooks'], { cwd, encoding: 'utf8' }).trim()
    const active = existsSync(defaultHooks) ? readdirSync(defaultHooks).filter(name => !name.endsWith('.sample')
      && statSync(join(defaultHooks, name)).isFile() && (statSync(join(defaultHooks, name)).mode & 0o111)) : []
    if (active.length) throw new Error(`Existing Git hooks preserved: ${active.join(', ')}. Integrate the branch guard with those hooks.`)
  }
  chmodSync(join(hooksDirectory, 'pre-commit'), 0o755)
  execFileSync('git', ['config', '--local', 'core.hooksPath', hooksDirectory], { cwd })
  return hooksDirectory
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(`Development branch hook installed: ${installBranchHooks()}`) }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
