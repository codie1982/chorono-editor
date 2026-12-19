/** Verify a native 30 s, 24 fps single-rig acceptance fixture. Independently
 * sample the source skeleton before counting rendered frames. Resampling a
 * slower source is supported and reported. This cannot certify artistic motion. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { AnimationMixer, LoopOnce } from 'three'
import { loadRig } from './v063-rig.mjs'

const [, , root, option] = process.argv
assert(root && (!option || option === '--poses'), 'Specify the capture folder and optionally --poses')
const read = async file => JSON.parse(await readFile(join(root, file), 'utf8'))
const scene = await read('package/scene.json')
const job = await read('job.json')
const [clip] = scene.clips
assert.equal(scene.clips.length, 1)
assert.equal(clip.sourceAnimation, '/animations/0')
assert.equal(clip.mode, 'clamp')
assert.equal(clip.startSeconds, 0)
assert.deepEqual([job.fps.numerator, job.fps.denominator, job.frameCount, job.startFrame], [24, 1, 720, 0])
const source = scene.assets.find(asset => asset.id === clip.assetId)
assert.equal(source.path, 'assets/model.glb')
const file = join(root, 'package', source.path)
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
assert.equal(digest(await readFile(file)), source.sha256)
const rig = await loadRig(file, true)
const mixer = new AnimationMixer(rig.scene)
const action = mixer.clipAction(rig.animations[0])
action.clampWhenFinished = true
action.setLoop(LoopOnce, 1).play()
const poses = new Set(), images = new Set()
let bytes = 0
for (let i = 0; i < job.frameCount; i++) {
  const t = clip.inSeconds + i / 24 * clip.speed
  assert(t >= clip.inSeconds && t < clip.outSeconds && t < rig.animations[0].duration)
  mixer.setTime(t)
  rig.scene.updateMatrixWorld(true)
  rig.mesh.skeleton.update()
  // Ignore sub-micrometre matrix variations to avoid counting solver noise.
  poses.add(digest(JSON.stringify(Array.from(rig.mesh.skeleton.boneMatrices, v => Math.round(v * 1e6)))))
  if (option) continue
  const stem = join(root, 'frames', 'frame_' + String(i).padStart(6, '0'))
  const raw = await readFile(stem + '.rgba32f')
  assert.equal(raw.length, job.width * job.height * 16)
  const rgba = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4)
  assert(rgba.every(Number.isFinite))
  assert(rgba.some((v, j) => j % 4 === 3 && v > 0), 'No visible subject at frame ' + i)
  const png = await readFile(stem + '.png')
  assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [job.width, job.height])
  images.add(digest(raw))
  bytes += raw.length + png.length
}
console.log(JSON.stringify({ seconds: 30, sourceSeconds: clip.outSeconds - clip.inSeconds,
  speed: clip.speed, bones: rig.bones.size, poses: poses.size, distinctBuffers: images.size, bytes }))
assert.equal(poses.size, job.frameCount, 'Repeated skeleton pose')
if (!option) assert.equal(images.size, job.frameCount, 'Repeated frame')
