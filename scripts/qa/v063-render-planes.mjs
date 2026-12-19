/** Exercise actual Desktop capture, CPU tracing, persisted data and recovery.
 * Run from the editor root after building the integrated renderer. A fresh
 * folder is retained for visual QA. No user scene or application is needed. */
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { setTimeout as delay } from 'node:timers/promises'
import { Mesh, MeshStandardMaterial, PlaneGeometry, PerspectiveCamera, Scene } from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { RenderJobs } from '../../packages/desktop/render/jobs.cjs'

const require = createRequire(import.meta.url)
const root = await mkdtemp(resolve('build/qa-v063-planes-'))
const runtime = resolve(process.argv[2] ?? process.env.CHORONO_TEST_VIDEO ?? 'build/integrated-render')
const vendor = require(join(runtime, 'renderVendor.cjs'))
const target = { mode: 'visible', instanceId: '@primitive', nodeId: 'rear', name: 'Rear' }
const settings = { device: 'cpu', shader: 'toon', antiAliasing: 'standard', width: 128, height: 128,
  format: 'png', samples: 8, threads: 2, pbrProfile: 'balanced', pbrExposure: -.35, pbrAmbient: .5,
  pbrDirectional: .9, pbrEnvironment: .3, toonProfile: 'ramp' }
const layers = ['beauty', 'alpha', 'visibleMask', 'depth', 'normal', 'objectId', 'materialId', 'ao', 'dof']
globalThis.FileReader = class {
  async readAsArrayBuffer(blob) { this.result = await blob.arrayBuffer(); this.onloadend() }
}

/** Two axis-aligned surfaces at known axial distances, with an occluder
 * crossing the rear model and background around both silhouettes. */
async function pose(x) {
  const scene = new Scene()
  scene.add(new PerspectiveCamera(60, 1, .01, 50))
  for (const [id, z, size, color] of [['rear', -4, 3, 0x88bbaa], ['front', -2, .65, 0xbb8844]]) {
    const mesh = new Mesh(new PlaneGeometry(size, size), new MeshStandardMaterial({ color, metalness: .65, roughness: .4, side: 2 }))
    mesh.userData.choronoPrimitiveId = id
    mesh.material.userData.choronoToon = {family:'celToon', bands:2, threshold:.37, softness:0,
      shadow:'#787083', light:'#ffffff', specular:0, rim:0, outline:1, ink:id==='rear'?'#ff0000':'#0000ff',
      edges:{version:1, silhouette:true, depth:false, normal:false, depthPercent:1.2, normalDegrees:47}}
    mesh.position.set(id === 'rear' ? 0 : x, 0, z)
    scene.add(mesh)
  }
  return new Uint8Array(await new GLTFExporter().parseAsync(scene, { binary: true }))
}

const queue = new RenderJobs(vendor, runtime)
const poses = [await pose(0), await pose(.6)]
/** Read persisted state, including errors, instead of relying on in-memory progress. */
async function waitForJob(id) {
  for (let n = 0; n < 600; ++n) {
    const status = (await queue.list(root)).find(item => item.id === id)
    if (status?.state === 'completed') return
    if (status?.error) throw Error(status.error)
    await delay(100)
  }
  throw Error('Render timed out')
}

async function start(passes, shader = 'toon') {
  const id = await queue.begin(root, { settings: { ...settings, shader }, renderer: 'cpu-embree', passes,
    focus: passes.includes('dof') ? { distance: 2, radius: 12, protectEdges: true } : undefined,
    ao: passes.includes('ao') ? { radius: 4, samples: 128 } : undefined,
    target: passes.includes('visibleMask') ? target : undefined, startMs: 0, fps: 24, revision: 3,
    frameCount: poses.length, cameraId: 'front' })
  for (const [index, bytes] of poses.entries()) await queue.put(root, id, index, bytes)
  await queue.submit(root, id)
  await waitForJob(id)
  return id
}

console.log(root)
const plain = await start(['beauty'])
const rich = await start([...layers,'clean','outline'])
const pbr = await start([...layers,'specular','reflection'], 'pbr')
const baseline = await start(['beauty'], 'pbr')
const reopened = new RenderJobs(vendor, runtime)
const sample = (pass, x, frame = 0, id = rich) => reopened.sample(root, id, frame, pass, x, 64)
for (const index of [0, 1]) {
  for (const ext of ['png', 'rgba32f']) {
    const path = id => join(root, id, vendor.frameName(index, ext))
    assert.ok((await readFile(path(baseline))).equals(await readFile(path(pbr))), 'Lighting changed Beauty')
    assert.ok((await readFile(path(plain))).equals(await readFile(path(rich))), 'Beauty changed with extra outputs')
  }
}
for (const job of [rich, pbr]) {
  assert.equal((await sample('depth', 64, 0, job)).value, 2)
  assert.equal((await sample('depth', 32, 0, job)).value, 4)
  assert.equal((await sample('depth', 2, 0, job)).value, 0)
  assert.deepEqual((await sample('normal', 64, 0, job)).value, [0, 0, 1])
  assert.deepEqual((await sample('normal', 2, 0, job)).value, [0, 0, 0])
  assert.equal((await sample('visibleMask', 64, 0, job)).value, 0)
  assert.equal((await sample('visibleMask', 32, 0, job)).value, 1)
  assert.equal((await sample('visibleMask', 64, 1, job)).value, 1)
  assert.deepEqual((await sample('objectId', 64, 0, job)).identity, ['@primitive', 'front'])
  assert.deepEqual((await sample('materialId', 32, 0, job)).identity, ['@primitive', 'rear', '0'])
  assert.equal((await sample('objectId', 32, 0, job)).value, (await sample('objectId', 64, 1, job)).value)
}
const line = await reopened.planeBitmap(root,rich,0,'outline')
const clean = await reopened.planeBitmap(root,rich,0,'clean')
const adjust = ink=>reopened.planeBitmap(root,rich,0,{ink})
assert.ok(line.bitmap.some((v,i)=> i%4===2 && v>0) && line.bitmap.some((v,i)=>i%4===0 && v>0))
assert.deepEqual((await adjust({opacity:0})).bitmap,clean.bitmap)
const recolored = (await adjust({opacity:1,color:'#00ff00'})).bitmap
assert.ok(!recolored.equals(clean.bitmap))
assert.equal((await sample('outline',64)).value.length,4)
for(let i=3;i<recolored.length;i+=4)assert.equal(recolored[i],clean.bitmap[i])
const both = await reopened.planeBitmap(root,rich,0,{ink:{opacity:.3},focus:{distance:2,radius:12,protectEdges:true}})
assert.ok(!both.bitmap.equals(recolored))
const baked = await reopened.planeBitmap(root, rich, 0, 'dof')
const post = distance => reopened.planeBitmap(root, rich, 0, {focus: { distance, radius: 12, protectEdges: true }})
assert.deepEqual(baked.bitmap, (await post(2)).bitmap)
assert.ok(!baked.bitmap.equals((await post(4)).bitmap))
assert.deepEqual((await sample('dof',64)).value, Array.from(new Float32Array((await readFile(join(root, rich, vendor.frameName(0,'rgba32f')))).buffer, (64*128+64)*16, 4)))
const open = (await sample('ao',64)).value
const covered = (await sample('ao',64,1)).value
const direct = (await sample('specular',64,0,pbr)).value
const env = (await sample('reflection',64,0,pbr)).value
console.log({open, covered, direct, env})
assert.equal(open, 1)
assert.ok(covered < 1 && covered > 0)
assert.ok(direct.some(x => x > 0) && env.some(x => x > 0))
assert.notDeepEqual(direct, env)
await assert.rejects(start(['beauty','specular']), /PBR/)
await assert.rejects(sample('depth', 0, 0, plain), /not rendered/)
await assert.rejects(sample('normal', 128), /pixel/)
const mask = await reopened.planeBitmap(root, rich, 0, 'visibleMask', true)
assert.ok(mask.bitmap.some((value, index) => index % 4 === 3 && value > 0 && value < 255))
for (const pass of [...layers.slice(2),'specular','reflection']) {
  const { bitmap } = await reopened.planeBitmap(root, pbr, 0, pass)
  await writeFile(join(root, pass + '.bgra'), bitmap)
}
const stale = join(root, rich, vendor.frameName(1, 'depth.f32'))
const bytes = await readFile(stale)
bytes[0] ^= 1
await writeFile(stale, bytes)
await assert.rejects(start(['beauty','specular']), /PBR/)
await assert.rejects(sample('depth', 32, 1), /changed/)
const path = join(root, rich, 'render.json')
const interrupted = JSON.parse(await readFile(path, 'utf8'))
interrupted.state = 'interrupted'
await writeFile(path, JSON.stringify(interrupted))
await queue.retry(root, rich)
await waitForJob(rich)
assert.equal((await sample('depth', 32, 1)).value, 4)
console.log({ plain, rich, pbr, verified: true })

const {channelArchive} = require('../../packages/desktop/render/channelDelivery.cjs')
const {unzipSync}=require('fflate')
const output=await reopened.completed(root,pbr)
const archive=await channelArchive(reopened,output,{passes:['objectId','specular','depth','dof','alpha','beauty'],from:1,count:1},new AbortController().signal)
const files=unzipSync(archive)
const manifest=JSON.parse(Buffer.from(files['layers.json']))
assert.equal(manifest.files.length,7)
assert.equal(manifest.rendererVersion, vendor.RENDERER_VERSIONS['cpu-embree'])
assert.equal(manifest.alpha.dof,'premultiplied')
for(const file of manifest.files){
  assert.equal(file.index,1)
  assert.equal(file.sourceFrame,1)
  assert.equal(file.cameraId,'front')
  assert.equal(file.sha256,require('node:crypto').createHash('sha256').update(files[file.path]).digest('hex'))
}
assert.ok(Buffer.from(files['depth/'+vendor.frameName(1,'f32')]).equals(await readFile(join(root,pbr,vendor.frameName(1,'depth.f32')))))
await assert.rejects(channelArchive(reopened,output,{passes:['mask']},AbortSignal.timeout(5000)),/completed/)
await assert.rejects(channelArchive(reopened,output,{passes:['dof']},AbortSignal.abort()))
console.log('Channel archive verified')
