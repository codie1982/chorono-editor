/**
 * E10.5 local acceptance. Supply the corrected, 26k triangle Ada-UV-Rig.glb
 * from E9, optionally followed by Ada-Meshy-Full-Rig.glb for a negative
 * control. No user assets are rewritten. Requires no WebGL or network.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { build } from 'esbuild'
import { AnimationMixer, Vector3 } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const [corrected, full] = process.argv.slice(2)
assert.ok(corrected, 'Specify Ada-UV-Rig.glb from E9 and optionally Ada-Meshy-Full-Rig.glb.')
await build({ entryPoints:['src/lib/model3d/modeling/optimize/lod/profile.ts'],
  bundle:true, format:'esm', platform:'node', outfile:'build/qa-v063-e10/lod.mjs' })
const { buildMeshLodProfile } = await import('../../build/qa-v063-e10/lod.mjs')
const sha = bytes => createHash('sha256').update(new Uint8Array(bytes)).digest('hex')
const counts = values => values.map(target => ({mode:'count',target,error:.04}))
const fractions = [.25,.63]

/** As in the E5 reference, exclude images only on a disposable geometry copy.
 * Evaluate actual animation and skin at the two E5 sample times. Coordinates
 * stay in primitive space to compare vertices before instance placement. */
async function sample(bytes) {
  const temp = bytes.slice(0), json = new Uint8Array(temp,20,new DataView(temp).getUint32(12,true))
  const doc = JSON.parse(new TextDecoder().decode(json))
  delete doc.images
  delete doc.textures
  delete doc.materials
  delete doc.meshes[0].primitives[0].material
  json.fill(32)
  json.set(new TextEncoder().encode(JSON.stringify(doc)))
  const {scene,animations} = await new GLTFLoader().parseAsync(temp,'')
  const mesh = scene.getObjectByProperty('type','SkinnedMesh')
  const n = mesh.geometry.attributes.position.count
  const rows = Array.from({length:n},(_,i) =>
    ['position','uv','normal','skinWeight','skinIndex'].flatMap(key => {
      const {array,itemSize:s} = mesh.geometry.attributes[key]
      return Array.from(array.slice(i*s,(i+1)*s))
    }).join('/'))
  const mixer = new AnimationMixer(scene), clip = animations[0]
  mixer.clipAction(clip).play()
  const poses = fractions.map(fraction => {
    mixer.setTime(clip.duration*fraction)
    scene.updateMatrixWorld(true)
    mesh.skeleton.update()
    const points = new Float32Array(3*n), v = new Vector3()
    for (let i=0; i<n; i++) mesh.getVertexPosition(i,v).toArray(points,3*i)
    return [points]
  })
  return { rows,poses,channels:clip.tracks.length }
}

const data = new Uint8Array(await readFile(corrected)).buffer
const original = await sample(data), origin = new Map(original.rows.map((row,i)=>[row,i]))
const profile = await buildMeshLodProfile(data,{targets:counts([24000,22000,20000]),poses:original.poses},sha(data))
assert.deepEqual(profile.manifest.levels.map(level=>level.triangles),[26000,24000,22000,20000])
console.log(JSON.stringify(profile.manifest))
const view = heightMetres=>({projection:'orthographic',heightPx:1080,metresPerUnit:1,heightMetres})
const pick = heights=>profile.select({mode:'shot',views:heights.map(view)}).level
const choices = [.15,1,5].map(h=>pick([h]))
assert.deepEqual(choices,[0,2,3])
assert.equal(pick([5,.15,1]),0)
assert.equal(pick([.15,5,1]),0)
console.log({ choices, shot:0, fractions })

for (const level of [0,1,2,3]) {
  const {bytes} = profile.select({mode:'fixed',level})
  const reduced = await sample(bytes)
  assert.equal(reduced.channels,original.channels)
  let maxDelta = 0
  reduced.rows.forEach((row,i) => {
    const base = origin.get(row)
    assert.notEqual(base,undefined)
    reduced.poses.forEach(([points],t) => {
      for (let k=0; k<3; k++)
        maxDelta = Math.max(maxDelta,Math.abs(points[3*i+k]-original.poses[t][0][3*base+k]))
    })
  })
  assert.equal(maxDelta,0)
  console.log({ level, channels:reduced.channels, maxDelta, vertices:reduced.rows.length, sha256:sha(bytes) })
}

if (full) {
  const original = new Uint8Array(await readFile(full)).buffer
  await assert.rejects(buildMeshLodProfile(original,{targets:counts([26000])}),/Unsafe LOD TEXCOORD_0/)
  console.log('Full-rig to 26000 blocked by UV validation.')
}
