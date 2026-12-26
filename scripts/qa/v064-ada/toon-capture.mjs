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
