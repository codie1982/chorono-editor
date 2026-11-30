import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, test } from 'node:test'
import { checkDevelopmentBranch } from './check-development-branch.mjs'
import { installBranchHooks } from './install-branch-hooks.mjs'

const expected = readFileSync(new URL('../../.development-branch', import.meta.url), 'utf8').trim()
const hookDirectory = fileURLToPath(new URL('../../.githooks', import.meta.url))
const temporary = []
const env = { ...process.env, GIT_AUTHOR_NAME: 'Branch guard tests', GIT_AUTHOR_EMAIL: 'branch-test@example.invalid',
  GIT_COMMITTER_NAME: 'Branch guard tests', GIT_COMMITTER_EMAIL: 'branch-test@example.invalid' }
delete env.CHORONO_ALLOW_BRANCH

/** Run fixture Git operations in isolated repositories with a fixed local identity. */
function git(cwd, ...args) {
  return execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

/** Create a committed fixture; no host repository, hook setting or source is changed. */
function repository(branch = expected) {
  const cwd = mkdtempSync(join(tmpdir(), 'chorono branch guard '))
  temporary.push(cwd)
  git(cwd, 'init', '--quiet', '--initial-branch', branch)
  writeFileSync(join(cwd, 'source.txt'), 'initial\n')
  git(cwd, 'add', 'source.txt')
  git(cwd, '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'fixture')
  return cwd
}

afterEach(() => { for (const cwd of temporary.splice(0)) rmSync(cwd, { recursive: true, force: true }) })

test('accepts development from a checkout or a nested directory', () => {
  const cwd = repository()
  assert.deepEqual(checkDevelopmentBranch(cwd, ''), { branch: expected, overridden: false })
  assert.deepEqual(checkDevelopmentBranch(join(cwd, '.git'), ''), { branch: expected, overridden: false })
})

test('rejects main and reports the existing version worktree with spaces intact', () => {
  const cwd = repository('main'), linked = join(cwd, 'version checkout')
  git(cwd, 'branch', expected)
  git(cwd, 'worktree', 'add', '--quiet', linked, expected)
  assert.throws(() => checkDevelopmentBranch(cwd, ''), error => error.message.includes(`Use the existing worktree: ${realpathSync(linked)}`))
  assert.equal(checkDevelopmentBranch(linked, '').branch, expected)
})

test('only an exact branch override permits intentional integration or feature work', () => {
  const cwd = repository('main')
  assert.throws(() => checkDevelopmentBranch(cwd, '1'), /current branch: main/)
  assert.throws(() => checkDevelopmentBranch(cwd, expected), /current branch: main/)
  assert.deepEqual(checkDevelopmentBranch(cwd, 'main'), { branch: 'main', overridden: true })
  git(cwd, 'switch', '--quiet', '-c', 'codex/focused-feature')
  assert.deepEqual(checkDevelopmentBranch(cwd, 'codex/focused-feature'), { branch: 'codex/focused-feature', overridden: true })
})

test('detached HEAD cannot be approved by a branch override', () => {
  const cwd = repository()
  git(cwd, 'switch', '--quiet', '--detach')
  assert.throws(() => checkDevelopmentBranch(cwd, 'HEAD'), /current branch: detached HEAD/)
})

test('hook rejects a wrong-branch commit without changing HEAD or the staged content', () => {
  const cwd = repository('main')
  installBranchHooks(cwd)
  writeFileSync(join(cwd, 'source.txt'), 'work in progress\n')
  git(cwd, 'add', 'source.txt')
  const before = git(cwd, 'rev-parse', 'HEAD'), staged = git(cwd, 'write-tree')
  const result = spawnSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-m', 'must fail'], { cwd, env, encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Development belongs on/)
  assert.equal(git(cwd, 'rev-parse', 'HEAD'), before)
  assert.equal(git(cwd, 'write-tree'), staged)
  git(cwd, 'switch', '--quiet', '-c', expected)
  git(cwd, '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'correct branch')
  assert.notEqual(git(cwd, 'rev-parse', 'HEAD'), before)
})

test('hook installation is repeatable and does not replace another hook configuration', () => {
  const cwd = repository()
  assert.equal(installBranchHooks(cwd), hookDirectory)
  assert.equal(installBranchHooks(cwd), hookDirectory)
  git(cwd, 'config', '--local', 'core.hooksPath', '/custom/hooks')
  assert.throws(() => installBranchHooks(cwd), /Existing core.hooksPath preserved/)
  assert.equal(git(cwd, 'config', '--get', 'core.hooksPath'), '/custom/hooks')
})

test('hook installation preserves an existing executable default hook', () => {
  const cwd = repository(), hook = join(cwd, '.git/hooks/pre-commit')
  writeFileSync(hook, '#!/bin/sh\nexit 0\n')
  chmodSync(hook, 0o755)
  assert.throws(() => installBranchHooks(cwd), /Existing Git hooks preserved: pre-commit/)
  assert.equal(readFileSync(hook, 'utf8'), '#!/bin/sh\nexit 0\n')
})
