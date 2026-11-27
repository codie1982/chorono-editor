import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const policyFile = new URL('../../.development-branch', import.meta.url)

/** Run Git in the supplied checkout without a shell or any source mutation. */
function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

/** Check the active development branch for a checkout, including linked worktrees.
 * Reads the policy alongside this script, so an installed hook also protects older
 * worktrees without these files. An exact, command-scoped override permits an
 * already authorized release, integration or temporary feature commit. Detached
 * HEAD always fails. Returns the branch and override status; never switches,
 * stashes or changes files. A mismatch reports the registered target checkout.
 */
export function checkDevelopmentBranch(cwd = process.cwd(), allowBranch = process.env.CHORONO_ALLOW_BRANCH) {
  const expected = readFileSync(policyFile, 'utf8').trim()
  git(cwd, ['check-ref-format', '--branch', expected])
  let current
  try { current = git(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']) } catch { current = '' }
  if (current === expected) return { branch: current, overridden: false }
  if (current && allowBranch === current) return { branch: current, overridden: true }
  const records = git(cwd, ['worktree', 'list', '--porcelain', '-z']).split('\0\0')
  const target = records.map(record => record.split('\0')).find(fields => fields.includes(`branch refs/heads/${expected}`))
  const worktree = target?.find(field => field.startsWith('worktree '))?.slice('worktree '.length)
  throw new Error(`Development belongs on ${expected}; current branch: ${current || 'detached HEAD'}.\n`
    + (worktree ? `Use the existing worktree: ${worktree}` : `No worktree for ${expected}; inspect git worktree list before creating one.`)
    + '\nFor an already authorized different branch only, set CHORONO_ALLOW_BRANCH to that exact branch for this command.')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const result = checkDevelopmentBranch()
    console.log(`${result.overridden ? 'Explicit branch override' : 'Development branch'}: ${result.branch}`)
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
