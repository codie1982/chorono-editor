import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { capture } from './toon-capture.mjs'

const root=process.argv[2]
assert.ok(root,'Pass the directory containing Before, Replay and After')
const width=1280, height=720

/** Read the two auxiliary render-data layers next to verified Beauty.
 * The fixed rectangles below refer to the unmodified 720p night camera.
 * Alpha in the ink layer is projected coverage, not display luminance. */
function read(name) {
  const dir=join(root,name), frame=capture(dir)
  assert.equal(frame.settings.width,width)
  assert.equal(frame.settings.height,height)
  assert.equal(frame.settings.quality.spp,4)
  const clean=readFileSync(join(dir,'clean.f32'))
  const ink=readFileSync(join(dir,'outline.f32'))
  for (const layer of [clean,ink]) assert.equal(layer.length,frame.bytes.length)
  return {...frame,clean,ink}
}

/** Test connected coverage in the mouth with eight-neighbour adjacency.
 * Requiring a path guards against isolated spots in successive columns.
 * Both endpoints are inside the lip, away from its fading tips. */
function connected(ink) {
  const pixels=[], seen=new Set()
  for(let y=492;y<504;y++) pixels.push([490,y])
  for(let i=0;i<pixels.length;i++) {
    const [x,y]=pixels[i],p=y*width+x
    if(x<490||x>528||y<492||y>=504||seen.has(p))continue
    seen.add(p)
    if(ink.readFloatLE(p*16+12)<.5)continue
    if(x===528)return true
    for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++)pixels.push([x+j,y+k])
  }
  return false
}

/** Integrate alpha inside fixed half-open rectangles, in pixel units.
 * Check that paint stays inside the current camera coverage on every tap. */
function area(frame,[left,top,right,bottom]) {
  let total=0, emptyColumns=0
  for(let x=left;x<right;x++) {
    let column=0
    for(let y=top;y<bottom;y++) {
      const k=16*(width*y+x)+12
      const alpha=frame.clean.readFloatLE(k), value=frame.ink.readFloatLE(k)
      assert.ok(value>=0 && value<=alpha && alpha<=1)
      assert.equal(frame.bytes.readFloatLE(k),alpha)
      column+=value
    }
    if(!column)emptyColumns++
    total+=column
  }
  return {total,emptyColumns}
}

const before=read('Before'), replay=read('Replay'), after=read('After')
assert.deepEqual(before.settings,replay.settings)
assert.equal(after.engine,replay.engine)
for(const key of ['clean','ink','bytes']) assert.ok(before[key].equals(replay[key]),'Legacy replay changed '+key)
assert.ok(before.clean.equals(after.clean),'The uninked render changed')
for(const frame of [replay,after]) {
  assert.deepEqual(frame.scene,before.scene)
  assert.equal(frame.sceneHash,before.sceneHash)
}
assert.deepEqual(after.settings,{...before.settings,quality:{...before.settings.quality,contourVersion:'continuous-ink-v1'}})
assert.ok(after.algorithms.some(a=>a.name==='contour'&&a.version==='continuous-ink-v1'))
const fields={frame:[0,0,width,height],mouth:[488,492,531,504],hair:[368,200,684,384],lamp:[772,24,1212,640]}
const regions={}
for(const [name,bounds] of Object.entries(fields)) {
  const a=area(before,bounds), b=area(after,bounds)
  regions[name]={bounds,before:a,after:b,coverageRatio:b.total/a.total}
}
const mouth={before:connected(before.ink),after:connected(after.ink)}
assert.ok(!mouth.before && mouth.after,'Expected a new continuous lip path')
assert.equal(regions.mouth.after.emptyColumns,0)
console.log(JSON.stringify({before:before.sha256,after:after.sha256,sceneHash:before.sceneHash,
  replayIdentical:true,cleanIdentical:true,mouth,regions},null,2))
