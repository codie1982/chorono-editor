import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { deriveAda, digest, sourceRevision } from './rig.mjs'
import { verifyMotion } from './verify.mjs'

/** Resolve existing editor readers and authoring contracts from this checkout.
 * The temporary adapter lives under build, outside both asset directories. */
async function editorAdapters() {
  const outfile = join(await mkdtemp(resolve('build/ada-rig-')), 'adapters.mjs')
  await build({ stdin: { resolveDir: process.cwd(), contents: `
    export { readModelDocument } from './src/lib/model3d/source/readModelDocument'
    export { encodeDerived, stream } from './src/lib/model3d/modeling/optimize/binary'
    export { setNativeInfluence } from './src/lib/model3d/modeling/organic/nativeSkinBinding'
    export { scaleSkinInfluences } from './src/lib/animation/skin/skinInfluences'
    export { withModelFace, neutralFaceValues } from './src/lib/model3d/face/modelFaceSource'
    export { applyModelFace } from './src/lib/model3d/face/applyModelFace'
    export { prepareModelSource } from './src/lib/model3d/resources/modelInventory'
    export { contentInstance, assertModelContent } from './src/lib/model3d/content/modelContent'
    export { assertInstanceInventory } from './src/lib/model3d/content/assertInstanceInventory'
  ` }, outfile, platform: 'node', target: 'node22', format: 'esm', bundle: true, packages: 'external' })
  return import(pathToFileURL(outfile).href)
}

/** Headless skeleton/clip decoding only. Actual embedded textures are tested
 * by the desktop renderer. Do not substitute this stub in a visual test. */
async function decode(bytes, api) {
  const { scene, animations, parser } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
  return api.prepareModelSource(scene, animations, parser, digest(bytes))
}

/** Start with the exact portable film, fail closed on changed source or
 * existing edits, and replace only its private embedded actor. Preserve
 * owner and primary IDs for existing timeline paths in the new document. */
function workingScene(input, output, report, inventory, api) {
  const scene = JSON.parse(input)
  const actor = scene.layers.find(layer => layer.id === 'ada')
  const model = actor.model3d, source = model.content.instances.primary
  assert.equal(source.revision, sourceRevision)
  assert.ok(!source.frozen && !source.face && !actor.locked)
  const asset = scene.assets.find(entry => entry.id === source.assetId)
  assert.equal(digest(Buffer.from(asset.url.split(',')[1], 'base64')), sourceRevision)
  asset.id = 'ada_face64_glb'
  asset.name = 'Ada-Face64.glb'
  asset.storage.originalFileName = asset.name
  asset.metadata.filesize = output.length
  asset.url = 'data:model/gltf-binary;base64,' + output.toString('base64')
  model.assetId = asset.id
  source.assetId = asset.id
  source.revision = report.revision
  source.name = 'Ada · Face 64'
  actor.name = source.name
  const authored = api.contentInstance(asset.id, inventory)
  for (const { nodeId } of report.mapping) source.nodes[nodeId] = authored.nodes[nodeId]
  actor.model3d = api.withModelFace(model, 'primary', inventory, { ...report.binding, values: api.neutralFaceValues() })
  api.assertModelContent(actor.model3d.content)
  api.assertInstanceInventory(actor.model3d.content.instances.primary, inventory)
  return scene
}

const [, , film, destination] = process.argv
assert.ok(film && destination, 'Pass original film directory and a new output directory.')
const glb = join(film, 'Ada-Toon.glb'), project = join(film, 'Ada-Toon-3D.chorono.json')
const input = await readFile(project), bytes = await readFile(glb)
const sceneHash = 'f53e333ca7818c16c0c7b5386b03d42a7951a29cce1a3f908dcf1720464d4455'
assert.equal(digest(input), sceneHash, 'Use the original film. Never replace a manually edited project.')
const api = await editorAdapters()
const { output, report } = deriveAda(bytes, api)
assert.equal(deriveAda(bytes, api).report.revision, report.revision)
assert.throws(() => deriveAda(output, api), /revision/)
globalThis.self = { URL }
globalThis.createImageBitmap = async () => ({ width: 2048, height: 2048, close() {} })
globalThis.ProgressEvent = Event
const original = await decode(bytes, api), copy = await decode(output, api)
const scene = workingScene(input, output, report, copy.inventory, api)
const face = scene.layers.find(layer => layer.id === 'ada').model3d.content.instances.primary.face
report.sourceScene = sceneHash
report.checks = verifyMotion(original, copy, face, api)
assert.equal(digest(await readFile(glb)), sourceRevision)
assert.equal(digest(await readFile(project)), sceneHash)
await mkdir(destination, { recursive: false })
for (const [file, data] of [['Ada-Face64.glb', output], ['Ada-Face64.chorono.json', JSON.stringify(scene)],
  ['rig.json', JSON.stringify(report, null, 2) + '\n']]) await writeFile(join(destination, file), data, { flag: 'wx' })
console.log(JSON.stringify(report))
