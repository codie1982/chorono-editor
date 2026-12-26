import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { capture } from './toon-capture.mjs'

const hd = process.argv[2] === '--hd'
const [directory, native, scene] = process.argv.slice(hd ? 3 : 2)
const scale = hd ? 4 : 1, referenceBudget = hd ? 32 : 128
const referenceName = hd ? 'Reference720' : 'Reference'
assert.ok(directory && Boolean(native) === Boolean(scene), 'Expected OUTPUT [NATIVE NIGHT_PACKAGE]')
const root = resolve(directory)
const seeds = [1, 19, 64, 132]
const old = 'stratified-hash-v2', current = 'toon-tent-v1'
const regions = { frame:[0,0,320,180], hair:[92,50,171,96], face:[108,96,152,126], lamp:[193,6,303,160] }
const cases = hd ? [[4,[1]]] : [[4, seeds], [2,[1]], [8,[1]], [16,[1]]]

/** Use a fresh directory only. Both sequences run on the same executable
 * when regenerating. An archived run can also use the previous binary
 * for the old sequence. Reject any change in the frozen scene or settings. */
if (native) {
  mkdirSync(root)
  const job = JSON.parse(readFileSync(join(scene,'job.json'),'utf8'))
  assert.equal(job.width,320*scale)
  assert.equal(job.height,180*scale)
  /** Change only the three sampling fields in a scratch job. Keep the
   * source package read-only. A native error stops the capture immediately. */
  function render(name, spp, seed, samplerVersion) {
    const path = join(root, name+'.json')
    writeFileSync(path, JSON.stringify({...job, quality:{...job.quality, spp, seed, samplerVersion}}))
    execFileSync(native, ['render', scene, path, join(root,name)], {stdio:['ignore','ignore','inherit']})
  }
  render(referenceName,referenceBudget,912642,old)
  for (const [spp, values] of cases) for (const seed of values) {
    render('Before'+suffix(spp,seed),spp,seed,old)
    render('After'+suffix(spp,seed),spp,seed,current)
  }
}

/** Map the primary 4 SPP pair and the auxiliary budgets to capture folders. */
function suffix(spp,seed) {
  if (hd) return '720'
  if (spp !== 4) return spp+'s'
  return seed === 1 ? '' : '-'+seed
}

const ref = capture(join(root,referenceName))
const base = ref.settings
assert.ok(base.width === 320*scale && base.height === 180*scale && base.quality.seed === 912642)
assert.ok(base.quality.spp === referenceBudget && base.quality.samplerVersion === old)
assert.equal(base.device,'cpu')
assert.equal(base.quality.filter.kind,'tent')
assert.equal(base.quality.filter.radius,1)
const engines = { Reference:ref.engine }
const bounds = Object.fromEntries(Object.entries(regions).map(([name,rect]) => [name,rect.map(n => n*scale)]))

/** Verify identity, actual sampler, and every non-sampling field before scoring. */
function checked(label,spp,seed,samplerVersion) {
  const frame = capture(join(root,label+suffix(spp,seed)))
  assert.equal(frame.sceneHash,ref.sceneHash)
  assert.deepEqual(frame.scene,ref.scene)
  assert.deepEqual(frame.settings,{...base, quality:{...base.quality, spp, seed, samplerVersion}})
  assert.equal(frame.algorithms.find(a => a.name === 'sampler').version,samplerVersion)
  engines[label] ??= frame.engine
  assert.equal(frame.engine,engines[label])
  return frame
}

/** Mean absolute and signed error and RMSE in linear premultiplied RGB.
 * Rectangles use top-left integer pixel coordinates and exclusive maxima. */
function score(frames,[left,top,right,bottom]) {
  let n=0, abs=0, signed=0, squared=0, total=0
  for (const {bytes} of frames) for (let y=top;y<bottom;y++) for (let x=left;x<right;x++) {
    const index=16*(base.width*y+x)
    for (let i=index;i<index+12;i+=4) {
      const reference=ref.bytes.readFloatLE(i)
      total+=reference
      const delta=bytes.readFloatLE(i)-reference
      signed+=delta
      abs+=Math.abs(delta)
      squared+=delta*delta
      n++
    }
  }
  assert.ok(Number.isFinite(squared))
  return {mae:abs/n, bias:signed/n, meanRgbChangePercent:total ? 100*signed/total : null, rmse:Math.sqrt(squared/n)}
}

const results = cases.map(([spp, values]) => {
  const before = values.map(seed => checked('Before',spp,seed,old))
  const after = values.map(seed => checked('After',spp,seed,current))
  const scores = {}
  for (const [name,rect] of Object.entries(bounds)) {
    const a = score(before,rect), b = score(after,rect)
    assert.ok(b.mae < a.mae, name+' did not improve at '+spp+' SPP')
    scores[name] = {before:a, after:b, maeReductionPercent:100*(1-b.mae/a.mae)}
  }
  return {spp, seeds:values, uniqueAfterFrames:new Set(after.map(f=>f.sha256)).size, scores}
})
console.log(JSON.stringify({sceneHash:ref.sceneHash, reference:ref.sha256, referenceBudget, engines, regions:bounds, results},null,2))
