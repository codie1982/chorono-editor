import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { emptyScene } from '../../src/lib/defaults'
import { newModelLayer } from '../../src/lib/model3d/source/modelDefaults'
import { emptyModelSceneDocument } from '../../src/lib/model3d/source/emptyModelScene'
import { addPrimitive } from '../../src/lib/model3d/modeling/poly/primitiveSource'
import { appendPolyEdit } from '../../src/lib/model3d/modeling/poly/editPolyActions'
import type { EditPolySource } from '../../src/lib/model3d/modeling/poly/editPolySource'
import { evaluatePolyObject } from '../../src/lib/model3d/modeling/poly/evaluatePolyObject'
import { editPolyModifierStack as edit } from '../../src/lib/model3d/modeling/stack/polyStackActions'
import type { PolyStackEdit } from '../../src/lib/model3d/modeling/stack/polyStackActions'
import { topologyFingerprint } from '../../src/lib/model3d/modeling/stack/contracts'
import { polyStackEvaluator } from '../../src/lib/model3d/modeling/stack/PolyStackEvaluator'
import { editPrimitiveUv } from '../../src/lib/model3d/uv/primitiveUvChannels'
import { editPrimitiveMaterial } from '../../src/lib/model3d/modeling/poly/primitiveMaterialSlots'
import { autoNativeWeights } from '../../src/lib/model3d/modeling/organic/nativeSkinBinding'
import type { NativeSkinSource } from '../../src/lib/model3d/modeling/organic/nativeSkinSource'
import { primitiveRenderGeometry } from '../../src/lib/model3d/modeling/poly/PrimitiveRenderGeometry'
import { modelBakeFrames } from '../../src/lib/model3d/render/modelBakeTangents'
import { makeModel3DStackCommand } from '../../src/lib/editor/geometryAuthoring/Model3DStackActions'
import { parseSceneJson } from '../../src/lib/format/scene/SceneJsonConverter'
import type { ChronoScene } from '../../src/lib/types'
import '../../src/lib/registry/bootstrap'

const assetBytes = Buffer.from(JSON.stringify(emptyModelSceneDocument()))
const inventory = { revision: createHash('sha256').update(assetBytes).digest('hex'), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }
const names = ['Mirror', 'Shell', 'Bevel', 'Array', 'Bend', 'Sweep', 'Lathe', 'Path', 'Skin', 'Inset'] as const
type Name = typeof names[number]

/** Deterministic integration fixtures; every mesh carries two UV channels and
 * a face material. All lengths are metres. No user's scene or GPU is touched. */
function fixture(name: Name): ChronoScene {
  let model = addPrimitive(newModelLayer('model', 'asset', name).model3d!, inventory, name === 'Shell' || name === 'Inset' ? 'plane' : 'box', 'shape')
  const object = model.modeling!.objects[0]
  model = { ...model, modeling: { ...model.modeling!, objects: [editPrimitiveUv(object, evaluatePolyObject(object).uv, { kind: 'duplicate', channelId: 'uv_default', id: 'uv_second' }).object] } }
  model = editPrimitiveMaterial(model, 'shape', { faceIds: ['f0'] }, { kind: 'new', id: 'pbr_test', name: 'Acceptance surface' }).data
  const add = (type: Extract<PolyStackEdit, { kind: 'add' }>['type'], id = 'mod') => { model = edit(model, 'shape', { kind: 'add', type, id }) }
  const update = (settings: Readonly<Record<string, unknown>>) => { model = edit(model, 'shape', { kind: 'update', id: 'mod', settings }) }
  if (name === 'Mirror') { add('mirror'); update({ offset: 0, axes: ['x', 'z'], bisect: true, merge: true }) }
  if (name === 'Shell') add('shell')
  if (name === 'Bevel') { add('bevel'); update({ segments: 3 }) }
  if (name === 'Array') { add('array'); update({ count: 3, stepX: 1.5 }) }
  if (name === 'Bend' || name === 'Path') {
    add('splineExtrude', 'generator'); model = edit(model, 'shape', { kind: 'update', id: 'generator', settings: { steps: 8 } })
    add(name === 'Bend' ? 'bend' : 'pathDeform'); update({ start: 0, end: 2 })
  }
  if (name === 'Sweep') add('sweep')
  if (name === 'Lathe') { add('lathe'); update({ angle: 270 }) }
  if (name === 'Skin') {
    add('subdivision', 'prefix'); add('skin')
    const source = model.modeling!.objects[0].modifierStack!.modifiers.at(-1)!.settings.source as NativeSkinSource
    const mesh = evaluatePolyObject(model.modeling!.objects[0], 1).mesh, weighted = autoNativeWeights(mesh, source)
    update({ source: { ...weighted, morphs: [{ id: 'corrective_test', name: 'Acceptance corrective', space: 'bind', weight: .5, deltas: { [mesh.vertices[0].id]: { x: .01, y: 0, z: 0 } } }] } })
  }
  if (name === 'Inset') {
    model = appendPolyEdit(model, 'shape', { kind: 'inset-face', mode: 'polygon', selectionIds: ['f0'], parameters: { distance: .05 } }, 'inset')
    add('editPoly') // Adopt legacy Edit Poly, then remove the empty tail.
    model = edit(model, 'shape', { kind: 'remove', id: 'mod' })
  }
  const mesh = evaluatePolyObject(model.modeling!.objects[0]).mesh
  const limits = (axis: 'x' | 'y' | 'z') => { const values = mesh.vertices.map(v => v.position[axis]); return [Math.min(...values), Math.max(...values)] }
  const [x, y, z] = [limits('x'), limits('y'), limits('z')]
  model = { ...model, camera: { ...model.camera, targetX: (x[0]+x[1])/2, targetY: (y[0]+y[1])/2, targetZ: (z[0]+z[1])/2, distance: Math.max(2, 3*Math.max(x[1]-x[0], y[1]-y[0], z[1]-z[0])) } }
  const scene = emptyScene()
  return { ...scene, composition: { ...scene.composition, width: 480, height: 360 }, layers: [{ ...newModelLayer('model', 'asset', name), model3d: model }],
    assets: [{ id: 'asset', name: 'Empty 3D Scene', type: 'model3d', url: `data:model/gltf+json;base64,${assetBytes.toString('base64')}` }] }
}

/** Continuous seeded parameter edits preserve topology. Rejected/adversarial
 * cases live in owning tool unit tests, not in this valid-edit count. */
function change(scene: ChronoScene, name: Name, random: number): PolyStackEdit {
  const object = scene.layers[0].model3d!.modeling!.objects[0], row = object.modifierStack!.modifiers.at(-1)!
  let settings: Readonly<Record<string, unknown>> = {}
  if (name === 'Mirror') settings = { offset: -.15 + .3 * random }
  if (name === 'Shell') settings = { inner: .02+.08*random, outer: .03+.1*random }
  if (name === 'Bevel') settings = { width: .02+.1*random }
  if (name === 'Array') settings = { stepX: 1.2+random }
  if (name === 'Bend') settings = { angle: -20+40*random }
  if (name === 'Sweep' || name === 'Path') settings = { twist: -20+40*random }
  if (name === 'Lathe') settings = { angle: 180+170*random }
  if (name === 'Skin') {
    const source = row.settings.source as NativeSkinSource
    settings = { source: { ...source, bones: source.bones.map(b => b.id === 'bone_tip' ? { ...b, poseDelta: { ...b.poseDelta, rotation: { x: 0, y: 0, z: -15+30*random } } } : b) } }
  }
  if (name === 'Inset') {
    const source = row.settings.source as EditPolySource
    settings = { source: { ...source, operations: source.operations.map(op => op.kind === 'inset-face' ? { ...op, parameters: { distance: .01+.14*random } } : op) } }
  }
  return { kind: 'update', id: row.id, settings }
}

/** Nearest-rank percentiles, in milliseconds; no outlier removal. */
function timing(samples: readonly number[]) {
  const sorted = [...samples].sort((a, b) => a-b)
  return { samples: sorted.length, p50Ms: sorted[Math.ceil(sorted.length*.5)-1], p95Ms: sorted[Math.ceil(sorted.length*.95)-1], maxMs: sorted.at(-1) }
}

/** Run 10×100 committed valid edits with seed, exact Undo/Redo, immutable
 * inputs, stable IDs, portable reopen, UV/material and finite render buffers.
 * Warm timings measure command preparation/validation, not browser/GPU FPS.
 * Heap/RSS include this Node harness and bootstrap; forced-GC endpoints are
 * reported separately. Returns detached JSON and optionally emits fixtures. */
export function runModelingAcceptance(fixturePath?: string) {
  let seed = 0x63c0ffee, steps = 0, portable = 0, renderSamples = 0
  const random = () => { seed = (Math.imul(seed, 1664525)+1013904223) >>> 0; return seed/2**32 }
  const gc = () => (globalThis as { gc?: () => void }).gc?.()
  polyStackEvaluator.clear(); gc()
  const before = process.memoryUsage(); let peakRss = before.rss, peakHeap = before.heapUsed
  const results = [], fixtures: ChronoScene[] = []
  for (const name of names) {
    let scene = fixture(name)
    const warm: number[] = [], buffers: number[] = [], cold: number[] = []
    const source = () => scene.layers[0].model3d!.modeling!.objects[0]
    const originalTopology = topologyFingerprint(evaluatePolyObject(source()).mesh)
    for (let i = 0; i < 100; i++) {
      const serialized = JSON.stringify(scene), edit = change(scene, name, random()), start = performance.now()
      const command = makeModel3DStackCommand(scene, 'model', 'shape', edit)
      assert.ok(command); warm.push(performance.now()-start)
      const next = command.execute(scene)
      assert.equal(JSON.stringify(scene), serialized); assert.deepEqual(command.undo(next), scene); assert.deepEqual(command.execute(scene), next)
      scene = next; const stage = evaluatePolyObject(source())
      assert.equal(topologyFingerprint(stage.mesh), originalTopology)
      assert.equal(new Set(stage.mesh.vertices.map(v => v.id)).size, stage.mesh.vertices.length)
      assert.equal(stage.uv.channels.length, 2); assert.ok(Object.keys(stage.faceSlots).length)
      assert.ok(stage.mesh.vertices.every(v => Object.values(v.position).every(Number.isFinite)))
      if (i % 10 === 0) {
        const opened = parseSceneJson(JSON.stringify(scene), true); assert.deepEqual(opened.layers[0].model3d, JSON.parse(JSON.stringify(scene.layers[0].model3d))); portable++
        const start = performance.now(), geometry = primitiveRenderGeometry(stage.mesh, stage.uv, true)
        assert.ok(Array.from(modelBakeFrames(geometry, 1).tangents).every(Number.isFinite))
        assert.ok(Array.from(geometry.getAttribute('normal').array).every(Number.isFinite)); geometry.dispose()
        buffers.push(performance.now()-start); renderSamples++
      }
      const memory = process.memoryUsage(); peakRss = Math.max(peakRss, memory.rss); peakHeap = Math.max(peakHeap, memory.heapUsed); steps++
    }
    for (let i = 0; i < 10; i++) { polyStackEvaluator.clear(); const start = performance.now(); evaluatePolyObject(source()); cold.push(performance.now()-start) }
    const stage = evaluatePolyObject(source())
    results.push({ name, vertices: stage.mesh.vertices.length, edges: stage.mesh.edges.length, faces: stage.mesh.faces.length,
      warmCommand: timing(warm), coldEvaluation: timing(cold), bufferPreparation: timing(buffers) })
    fixtures.push(scene); console.log(`${name}:100 valid edits`)
  }
  if (fixturePath) {
    const scene = emptyScene(), assets = fixtures[0].assets
    const layer = { ...newModelLayer('composition_model', 'asset', 'Acceptance composite'), model3d: fixtures[0].layers[0].model3d!, size: { width: 400, height: 300 } }
    layer.transform = { ...layer.transform, x: 40, y: 30 }
    const bevelBase = edit(fixtures[2].layers[0].model3d!, 'shape', { kind: 'remove', id: 'mod' })
    const baseMesh = evaluatePolyObject(bevelBase.modeling!.objects[0]).mesh
    const corner = baseMesh.vertices.find(({ position: p }) => p.x === .5 && p.y === .5 && p.z === .5)!
    const warped = appendPolyEdit(bevelBase, 'shape', { kind: 'move-vertices', mode: 'vertex', selectionIds: [corner.id],
      parameters: { offsets: [{ x: .08, y: .16, z: .11 }] } }, 'warp_corner')
    let subdiv = bevelBase
    subdiv = edit(edit(subdiv, 'shape', { kind: 'add', id: 'mod', type: 'subdivision' }), 'shape', { kind: 'update', id: 'mod', settings: { renderLevels: 2, surface: 'limit' } })
    const project = { ...scene, assets, layers: [layer], composition: { ...scene.composition, width: 480, height: 360 },
      projectModelScenes: [...fixtures.map((f, i) => ({ id: `acceptance_${i}`, name: `Acceptance ${names[i]}`, model3d: f.layers[0].model3d! })), { id: 'acceptance_warped_bevel', name: 'Acceptance Warped Bevel', model3d: warped },
        { id: 'acceptance_subdivision', name: 'Acceptance Subdivision', model3d: subdiv }] }
    parseSceneJson(JSON.stringify(project), true); writeFileSync(fixturePath, JSON.stringify(project))
  }
  polyStackEvaluator.clear(); gc()
  const afterGc = process.memoryUsage()
  return { seed: '0x63c0ffee', steps, portableRoundTrips: portable, renderBufferChecks: renderSamples, results,
    memory: { unit: 'bytes', scope: 'Node CPU harness including bootstrap, excludes GPU', forcedGc: !!(globalThis as { gc?: unknown }).gc,
      before, afterGc, sampledPeakRss: Math.max(peakRss, afterGc.rss), sampledPeakHeapUsed: Math.max(peakHeap, afterGc.heapUsed) } }
}
