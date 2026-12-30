import { verifyGeometry } from './verify.mjs'
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { decode, editorAdapters } from '../adapters.mjs'
import { digest } from '../rig.mjs'

const [, , root,destination] = process.argv
assert.ok(root && destination,'Supply the 64-02 directory and a fresh output directory.')
const load = name => readFile(join(root,name))
const bytes = await load('Ada-Face64.glb'), project = await load('Ada-Face64.chorono.json')
const filmHash = 'ff61093922189a9e11bca12ada516a39fbdc775169c885b2ca036acaee96b5e5'
assert.equal(digest(project),filmHash)
const api = await editorAdapters()
assert.equal(digest(bytes),api.ADA_FACE_BASE)
/** Consume the same scoped geometry exporter used by Rig → Face. */
async function derive(input,options) {
  const pin = await api.buildAdaGeometry(new Uint8Array(input).buffer,options)
  try {
    const output = Buffer.from(new Uint8Array(pin.value.output))
    return { output, report:{ ...structuredClone(pin.value.report),revision:digest(output),sourceScene:filmHash } }
  } finally { pin.release() }
}
const { report,output } = await derive(bytes)
assert.equal((await derive(bytes)).report.revision,report.revision)
assert.notEqual((await derive(bytes,{irisPercent:85,lipPercent:95})).report.revision,report.revision)
await assert.rejects(derive(output),/unmodified/)
globalThis.self = { URL }
globalThis.createImageBitmap = async () => ({ width: 2048,height: 2048,close() {} })
globalThis.ProgressEvent = Event
const original = await decode(bytes,api), copy = await decode(output,api)
for (const entry of report.mapping) {
  entry.indexedRows = 0
  copy.root.traverse(mesh => {
    if (!mesh.isSkinnedMesh) return
    const { skinIndex,skinWeight } = mesh.geometry.attributes
    for (const id of new Set(mesh.geometry.index.array))
      if ([0,1,2,3].some(k => skinIndex.getComponent(id,k) === entry.jointIndex && skinWeight.getComponent(id,k) > 0))
        entry.indexedRows++
  })
}
const film = JSON.parse(project)
const actor = film.layers.find(layer => layer.id === 'ada')
const asset = film.assets.find(entry => entry.id === actor.model3d.assetId)
assert.ok(!actor.locked)
assert.equal(digest(Buffer.from(asset.url.split(',')[1],'base64')),api.ADA_FACE_BASE)
asset.url = 'data:model/gltf-binary;base64,'+output.toString('base64')
asset.metadata.filesize = output.length
actor.name = 'Ada · Face 64-03'
actor.model3d = api.bindAdaGeometry(actor.model3d,copy.inventory,report)
assert.deepEqual(copy.inventory.clips,original.inventory.clips)
report.checks = verifyGeometry(original,copy,actor.model3d.content.instances.primary.face,api)
const standalone = api.projectCharacterScene(actor.model3d,film,'primary')
// Start the isolated modeling project in bind pose. The original body clip
// remains in the GLB and is still active in the full movie project.
delete standalone.projectModelScenes[0].model3d.content.instances.primary.native
assert.equal(digest(await load('Ada-Face64.glb')),api.ADA_FACE_BASE)
assert.equal(digest(await load('Ada-Face64.chorono.json')),filmHash)
await mkdir(destination,{recursive:false})
for (const [file,data] of [['Ada-Face64.glb',output],['Ada-Face64.chorono.json',JSON.stringify(film)],
  ['Ada-3D.chorono.json',JSON.stringify(standalone)],['rig.json',JSON.stringify(report,null,2)+'\n']])
  await writeFile(join(destination,file),data,{flag:'wx'})
console.log(report.revision,report.geometry.bodyTriangles)
