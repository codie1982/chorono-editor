import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { readFileSync, unlinkSync, linkSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { summarize } from './v063-production-summary.mjs'

/** Share a single temporary 1080p frame across five samples and one warmup.
 * The runner owns separate frames. Only the report's file reader is under test. */
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'production-report-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const pixels = Buffer.alloc(1920 * 1080 * 16)
  writeFileSync(join(root, 'source'), pixels)
  const raw = createHash('sha256').update(pixels).digest('hex')
  function record(index, elapsedMs, binary = 'engine', hash = raw) {
    const role = index ? 'sample' : 'warmup'
    const trial = { scene: 'ada', spp: 32, bounces: 0, role, index, seed: 42 }
    const dir = join(root, 'ada-32-0-' + role + '-' + index)
    mkdirSync(join(dir, 'run-1'), { recursive: true })
    linkSync(join(root, 'source'), join(dir, 'run-1/frame_000000.rgba32f'))
    const job = { width: 1920, height: 1080, frameCount: 1, output: { format: 'rgba32fSequence' }, quality: { spp: 32 } }
    const fingerprint = JSON.stringify({ identity: { binary }, trial, job })
    writeFileSync(join(dir, 'result.json'), JSON.stringify({ fingerprint, attempt: 'run-1', complete: true,
      raw: hash, elapsedMs, peakBytes: null, outputBytes: pixels.length }))
  }
  return { root, record }
}

test('verifies compact frame contents even after removal of the timed copy', t => {
  const { root, record } = fixture(t)
  record(1, 10)
  const dir = join(root, 'ada-32-0-sample-1')
  const path = join(dir, 'result.json'), receipt = JSON.parse(readFileSync(path))
  const raw = join(dir, 'run-1/frame_000000.rgba32f')
  const data = gzipSync(readFileSync(raw))
  mkdirSync(join(root, 'frames'))
  const file = join(root, 'frames', receipt.raw + '.gz')
  writeFileSync(file, data)
  writeFileSync(path, JSON.stringify({ ...receipt, storage: 'sha256-gzip-v1', compressedBytes: data.length }))
  unlinkSync(raw)
  assert.equal(summarize(root).timings.length, 1)
  data[data.length - 6] ^= 1
  writeFileSync(file, data)
  assert.throws(() => summarize(root))
})

test('excludes warmup from nearest-rank p50 and p95 and withholds estimates for a partial run', t => {
  const { root, record } = fixture(t)
  record(0, 700)
  record(1, 5)
  assert.equal(summarize(root).timings[0].p50Ms, null)
  for (const [i, value] of [30, 9, 12, 2].entries()) record(i + 2, value)
  const [report] = summarize(root).timings
  assert.equal(report.p50Ms, 9)
  assert.equal(report.p95Ms, 30)
  assert.equal(report.identicalFrames, true)
})

test('separates failed attempts from unmeasured jobs and rejects mixed engines', t => {
  const { root, record } = fixture(t)
  const dir = join(root, 'night-32-0-sample-1')
  mkdirSync(dir)
  writeFileSync(join(dir, 'run-1.json'), '{}')
  writeFileSync(join(dir, 'run-1.json.metrics'), '{"complete":false}')
  assert.deepEqual(summarize(root).incomplete, ['night-32-0-sample-1'])
  assert.equal(summarize(root).failures.length, 1)
  record(0, 3)
  record(1, 4, 'other')
  assert.throws(() => summarize(root), /Mixed machine/)
})

test('refuses a corrupted frame even if its size matches', t => {
  const { root, record } = fixture(t)
  record(0, 2, 'engine', 'bad')
  assert.throws(() => summarize(root), /Corrupt frame/)
})
