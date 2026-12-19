/** Prepare a 30-second CPU Toon stress test from a self-contained, trusted
 * animated GLB. Capture only the first native clip, at constant speed, in
 * an exclusively created directory. The original model is never modified.
 * Run v063-animated-sequence.mjs --poses before spending time on a render. */
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import paths from '../../packages/desktop/render/toolPaths.cjs'
import { verifyRenderRevision } from '../../packages/desktop/render/revision.mjs'

const [, , glb, target] = process.argv
assert(glb && target && glb.toLowerCase().endsWith('.glb'), 'Provide a GLB and a new output directory')
const root = resolve(target)
const runtime = resolve(process.env.CHORONO_TEST_VIDEO || 'build/integrated-render')
await verifyRenderRevision(runtime)
const vendor = createRequire(import.meta.url)(join(runtime, 'renderVendor.cjs'))
await mkdir(root)
const work = new vendor.DesktopWorkspace(join(root, 'source'), paths.nativeTool(runtime, 'chorono-render'))
const input = await work.open(resolve(glb), undefined, new AbortController().signal)
const file = join(root, 'source', input.id, 'source-record.json')
const record = JSON.parse(await readFile(file, 'utf8'))
const scene = record.layer.scene
assert.equal(scene.clips.length, 1, 'Expected one rig binding')
const [clip] = scene.clips
assert.equal(clip.sourceAnimation, '/animations/0')
assert.equal(clip.mode, 'clamp')
assert.equal(clip.startSeconds, 0)
const sourceSeconds = clip.outSeconds - clip.inSeconds
assert(sourceSeconds > 0)
clip.speed = sourceSeconds / 30
scene.timelineEndSeconds = 30
await writeFile(file, JSON.stringify(record))
const renderer = 'cpu-embree'
const { prepared } = await work.prepareAsync(input.id, {
  renderer, rendererVersion: vendor.RENDERER_VERSIONS[renderer], device: 'cpu',
  renderMode: 'animation', shader: 'toon', style: 'toon', toonProfile: vendor.RAMP_TOON_PROFILE,
  antiAliasing: 'standard', format: 'png', startFrame: 0, frameCount: 720, fps: 24,
  spp: 2, threads: 2, width: 320, height: 180, acceptWarnings: true,
}, null)
const archive = join(root, 'package.zip')
await writeFile(archive, prepared.zip)
await vendor.extractZip(archive, join(root, 'package'))
await writeFile(join(root, 'job.json'), JSON.stringify(prepared.job))
console.log(JSON.stringify({ root, sourceSeconds, speed: clip.speed, warnings: input.warnings }))
