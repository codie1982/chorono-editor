import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const bytes = 1920 * 1080 * 16
const digest = data => createHash('sha256').update(data).digest('hex')

/** Read a single measure-production.ts results directory. Recheck the frame
 * size and digest before counting a completed trial. Only the five numbered
 * samples of one job and machine enter the nearest-rank percentiles. A warmup
 * is a separate process and does not establish the state of OS disk caches.
 * Reference frames use different seeds and are counted separately.
 * Throw on inconsistent data. An interrupted attempt contributes no timing. */
export function summarize(root) {
  const groups = new Map(), failures = [], incomplete = [], references = []
  for (const folder of readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!folder.isDirectory() || !/^(night|ada|foliage)-/.test(folder.name)) continue
    const dir = join(root, folder.name)
    const files = readdirSync(dir)
    const json = name => JSON.parse(readFileSync(join(dir, name), 'utf8'))
    for (const file of files.filter(name => /^run-\d+\.json$/.test(name))) {
      if (!files.includes(file + '.metrics')) incomplete.push(join(folder.name, file))
      else if (!json(file + '.metrics').complete) failures.push(join(folder.name, file))
    }
    if (!files.includes('result.json')) {
      incomplete.push(folder.name)
      continue
    }
    const receipt = json('result.json')
    const { identity, trial, job } = JSON.parse(receipt.fingerprint)
    const { scene, spp, bounces, role, index } = trial
    assert.equal([scene, spp, bounces, role, index].join('-'), folder.name)
    assert.equal(job.quality.spp, spp)
    assert.equal(job.quality.gi?.bounces ?? 0, bounces)
    assert(job.width === 1920 && job.height === 1080 && job.frameCount === 1 && job.output.format === 'rgba32fSequence')
    assert.match(receipt.attempt, /^run-\d+$/)
    assert(receipt.storage === undefined || receipt.storage === 'sha256-gzip-v1')
    assert.match(receipt.raw, /^[a-f0-9]{64}$/, 'Corrupt frame address in ' + folder.name)
    const frame = receipt.storage ? join(root, 'frames', receipt.raw + '.gz')
      : join(dir, receipt.attempt, 'frame_000000.rgba32f')
    const size = statSync(frame).size
    assert(receipt.storage ? size <= bytes + 65536 && size === receipt.compressedBytes : size === bytes)
    const pixels = receipt.storage ? gunzipSync(readFileSync(frame), { maxOutputLength: bytes }) : readFileSync(frame)
    assert.equal(pixels.length, bytes)
    assert.equal(digest(pixels), receipt.raw, 'Corrupt frame in ' + folder.name)
    const { elapsedMs, peakBytes, outputBytes } = receipt
    assert(receipt.complete === true && Number.isFinite(elapsedMs) && elapsedMs > 0)
    assert(peakBytes === null || (Number.isSafeInteger(peakBytes) && peakBytes > 0))
    assert(Number.isSafeInteger(outputBytes) && outputBytes >= bytes)
    if (role === 'reference') {
      assert(spp === 256 && index >= 0 && index < 16 && Number.isInteger(index))
      references.push(folder.name)
      continue
    }
    assert([32, 128].includes(spp) && [0, 1, 2, 4].includes(bounces))
    assert(role === 'warmup' ? index === 0 : role === 'sample' && Number.isInteger(index) && index >= 1 && index <= 5)
    const key = [scene, spp, bounces].join('-')
    const fingerprint = digest(JSON.stringify({ identity, job, seed: trial.seed }))
    if (!groups.has(key)) groups.set(key, { key, fingerprint, identity, warmup: null, samples: [] })
    const group = groups.get(key)
    assert.equal(group.fingerprint, fingerprint, 'Mixed machine, binary or scene settings in ' + key)
    const sample = { index, elapsedMs, peakBytes, outputBytes, raw: receipt.raw }
    if (role === 'warmup') group.warmup = sample
    else group.samples.push(sample)
  }
  const timings = [...groups.values()].map(group => {
    const times = group.samples.map(row => row.elapsedMs).sort((a, b) => a - b)
    const percentile = rank => times.length === 5 && group.warmup ? times[Math.ceil(rank * times.length) - 1] : null
    const rows = [group.warmup, ...group.samples].filter(Boolean)
    return { ...group, p50Ms: percentile(.5), p95Ms: percentile(.95),
      identicalFrames: rows.length < 2 ? null : rows.every(row => row.raw === rows[0].raw) }
  })
  assert(timings.length || references.length || incomplete.length, 'No production trials')
  return { timings, failures, incomplete, references }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  assert(process.argv.length === 3, 'Provide the measure-production results directory')
  console.log(JSON.stringify(summarize(process.argv[2]), null, 2))
}
