import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { smoke } from '../smoke.mjs'
import { cases as curves } from './curves.mjs'
import { recovery } from './recovery.mjs'
import { bridge } from './bridge.mjs'
import { editing } from './editing.mjs'
import { storage } from './storage.mjs'
import { lifecycle } from './lifecycle.mjs'

const cases = { ...curves, ...recovery, ...editing, ...bridge, ...storage, ...lifecycle }
const expected = Array.from({ length: 32 }, (_, i) => String(i + 1).padStart(2, '0'))
assert.deepEqual(Object.keys(cases).sort(), expected)

const output = process.env.CHORONO_QA_REPORT || 'build/regression'
const requested = process.argv.slice(2)
const suite = Object.entries(cases).filter(([id]) => !requested.length || requested.includes(id))
  .sort(([a], [b]) => Number(a) - Number(b))
if (requested.some(id => !Object.hasOwn(cases, id)) || !suite.length) throw Error('Unknown regression case number')
await mkdir(output, { recursive: true })
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const run = { commit: git('rev-parse', 'HEAD'), dirty: Boolean(git('status', '--porcelain')),
  platform: process.platform, arch: process.arch, version: manifest.version, fixtureVersion: 1, ids: suite.map(([id]) => id) }
await writeFile(join(output, 'run.json'), JSON.stringify(run, null, 2) + '\n')
await writeFile(join(output, 'results.json'), '[]\n')
const results = []
for (const [id, check] of suite) {
  const start = performance.now()
  const result = { id, name: check.name, passed: false }
  try {
    await smoke(async ctx => {
      ctx.page.setDefaultTimeout(12000)
      try {
        await check(Object.assign(ctx, { output, result }))
        await ctx.page.getByRole('navigation', { name: 'Application menu' }).waitFor()
        assert.equal(await ctx.page.getByText(/Application error: a client-side exception/).count(), 0)
      } catch (error) {
        await ctx.page.screenshot({ path: join(output, id + '-failed.png'), timeout: 2000 }).catch(() => {})
        throw error
      }
    })
    result.passed = true
  } catch (error) {
    console.error(id, error.message.slice(0, 1250))
    result.error = error.message.split('\n')[0]
    process.exitCode = 1
  }
  result.elapsedMs = Math.round(performance.now() - start)
  results.push(result)
  console.log(JSON.stringify(result))
  await writeFile(join(output, 'results.json'), JSON.stringify(results, null, 2) + '\n')
}
