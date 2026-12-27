import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/** Read a completed single-frame native capture folder. Require
 * little-endian RGBA32F before display mapping. Reject substituted frames and
 * incomplete output rather than trying to reconstruct values from the PNG. */
export function capture(folder) {
  const read = name => JSON.parse(readFileSync(join(folder, name), 'utf8'))
  const pointer = read('job.json')
  assert.match(pointer.manifest, /^job\.g\d+\.json$/)
  const record = read(pointer.manifest)
  assert.equal(record.contentHash, pointer.contentHash)
  assert.equal(record.state, 'completed')
  assert.equal(record.completedFrames.length, 1)
  const [frame] = record.completedFrames
  const { sceneHash, jobId, ...settings } = record.job
  assert.ok(sceneHash && jobId)
  assert.equal(settings.quality.integratorVersion, 'toon-direct-v1.2')
  assert.equal(frame.format, 'rgba32f')
  assert.equal(frame.path, 'frame_000000.rgba32f')
  const bytes = readFileSync(join(folder, frame.path))
  assert.equal(bytes.length, settings.width * settings.height * 16)
  assert.equal(createHash('sha256').update(bytes).digest('hex'), frame.sha256)
  return { bytes, scene: record.sceneSnapshot, settings, engine: record.engineBuildHash, algorithms: record.algorithms, sceneHash, sha256: frame.sha256 }
}

/** Decode a captured PNG as tightly packed straight RGBA8 at its native size. */
export function rgba(path, width, height) {
  const pixels = execFileSync('ffmpeg', ['-v', 'error', '-i', path, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-'], {
    maxBuffer: width * height * 4 + 1024,
  })
  assert.equal(pixels.length, width * height * 4)
  return pixels
}

/** Preserve the entire alpha plane, including antialiased silhouettes. */
export function sameAlpha(a, b) {
  assert.equal(a.length, b.length)
  for (let i = 3; i < a.length; i += 4) if (a[i] !== b[i]) assert.fail('Alpha mismatch at pixel ' + (i - 3) / 4)
}

/** Compare two intensities or two attenuations (off minus on).
 * Squared errors weight sporadic shadow spikes more heavily than MAE. */
export function difference(width, box, a, b, offA = null, offB = null) {
  let n = 0,
    sum = 0,
    squares = 0,
    spikes = 0
  if (offA) {
    sameAlpha(a, offA)
    sameAlpha(b, offB)
  }
  for (let y = box[1]; y < box[3]; y++)
    for (let x = box[0]; x < box[2]; x++) {
      const i = 4 * (y * width + x)
      if (a[i + 3] !== 255 || b[i + 3] !== 255) continue
      let peak = 0
      for (let k = i; k < i + 3; k++) {
        const d = Math.abs((offA ? offA[k] - offB[k] : 0) - (a[k] - b[k]))
        sum += d
        squares += d * d
        peak = Math.max(peak, d)
      }
      if (peak >= 8) spikes++
      n++
    }
  assert.ok(n)
  return { pixels: n, mae: sum / (3 * n), rmse: Math.sqrt(squares / (3 * n)), peakAtLeast8: spikes }
}
