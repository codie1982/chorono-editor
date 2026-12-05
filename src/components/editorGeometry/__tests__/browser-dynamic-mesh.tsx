import { useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { useEditorState, type EditorStateReturn } from '@/app/hooks/useEditorState'
import { emptyScene, newParticleEmitterLayer, newRectLayer } from '@/lib/defaults'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import { makeApplyParticleBakeCmd } from '@/lib/editor/commands-particle-bake'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { acquireRasterImage } from '@/lib/export/raster/RasterExportEngine'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { dynamicMeshBindings, dynamicMeshPixels, readDynamicMeshAsset } from '@/lib/mesh2d/surfaceMask/dynamicMask'
import { surfaceMaskForDocument, type SurfaceMaskController } from '@/lib/mesh2d/surfaceMask/controller'
import { measurementFrame } from '@/lib/particles/__tests__/measurementFrame'
import { createParticleBakeRecipe } from '@/lib/particles/bake/ParticleBakeAdapter'
import { ParticlePlaybackClip } from '@/lib/particles/playback/ParticlePlaybackClip'
import { ParticlePlaybackCodec } from '@/lib/particles/playback/ParticlePlaybackCodec'
import { ParticleSimulationSession } from '@/lib/particles/simulation/ParticleSimulationSession'
import { ResourceBudget } from '@/lib/resources/budget'
import { createParticleSimulation } from '@/lib/particles/simulation/createParticleSimulation'
import { withParticleSimulation } from '@/lib/particles/simulation/ParticleGraphEditing'
import { evaluatedParticleSourceHash } from '@/lib/particles/simulation/ParticleSourceIdentity'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import type { Asset, ChronoScene, Layer } from '@/lib/types'
import GeometryEditPanel from '../GeometryEditPanel'

const receiverId = 'receiver', origin = 5
const stepHz = new URLSearchParams(location.search).get('hz') === '120' ? 120 : 240
const durationMs = stepHz === 120 ? 32 : 20, viewMs = durationMs - 1
const contactMs = origin + 1000 / stepHz
const stampTexel = 31 * 128 + 27, transparentTexel = 15 * 128 + 27, particleTexel = 95 * 128 + 63
const unchangedTexel = 10 * 128 + 100

/** 4×4 image assets with known alpha and color for exact output sampling. */
function image(id: string, rgb: string, half = false): Asset {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 4
  const context = canvas.getContext('2d')!
  context.fillStyle = rgb
  context.fillRect(0, 0, half ? 2 : 4, 4)
  return { id, name: id, type: 'image', url: canvas.toDataURL(), width: 4, height: 4 }
}

/** Private fixture with a nonuniformly transformed Source, one alpha-patterned
 * shape target and one applied clip. Only tick 1 of the recording touches the
 * receiver. A 60 Hz-only contact bake misses it. */
async function fixture(): Promise<ChronoScene> {
  const scene = emptyScene()
  const receiver = { ...newStructuredGridMesh2DLayer(), id: receiverId, name: 'Receiver' }
  receiver.mesh2d = new StructuredGridMesh2DGenerator().generate({ width: 64, height: 48, columns: 1, rows: 1 })
  receiver.transform = { x: 100, y: 20, scaleX: 1.25, scaleY: .75, rotationDeg: 90, anchorX: 0, anchorY: 0 }
  const stamp: Layer = { ...newRectLayer(), id: 'shape-writer', name: 'Stamp', size: { width: 8, height: 8 },
    transform: { x: 90, y: 36, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 },
    style: { fill: { type: 'solid', color: '#ffffff' }, cornerRadius: 0 } }
  const base = createParticleSimulation('trail-fixture')
  const emitter = withParticleSimulation({ ...newParticleEmitterLayer(), id: 'emitter', name: 'Trail', startMs: origin },
    { ...base, settings: { ...base.settings, stepHz, durationSeconds: 1 } })
  const source = { ...scene, composition: { ...scene.composition, width: 160, height: 120, durationMs },
    layers: [receiver, stamp, emitter], assets: [image('stamp', 'rgba(0,0,0,.5)', true), image('texture-a', '#f00000'), image('texture-b', '#0000f0')] }
  // The last recorded tick is the displayed tick at end time. No future event
  // data is available or required for the held-position contact sampler.
  const recipe = createParticleBakeRecipe(source, emitter, 0, 3, 16384)
  const identity = { ...measurementFrame(0, 1).identity, stepHz, originTimeMs: origin, sourceHash: evaluatedParticleSourceHash(recipe.sourceHash, recipe.dependencyHash) }
  const frames = Array.from({ length: 4 }, (_, tick) => {
    const frame = measurementFrame(tick, 1)
    const position = (tick === 1 ? [.73, .60] : [1.20, 1.00]) as [number, number]
    return { ...frame, identity, timeSeconds: tick / stepHz,
      particles: [{ ...frame.particles[0], ageSeconds: tick / stepHz, position, localPosition: position }] }
  })
  const clip = new ParticlePlaybackClip({ version: 1, kind: 'particle-playback', completion: 'complete', interpolation: 'previous-tick-hold',
    identity, dependencyHash: recipe.dependencyHash, firstTick: 0, frames })
  const bytes = new Uint8Array(await new ParticlePlaybackCodec().encode(clip))
  const url = 'data:application/octet-stream;base64,' + btoa(String.fromCharCode(...Array.from(bytes)))
  return makeApplyParticleBakeCmd(recipe, { id: 'accepted-particles', name: 'Trail playback', type: 'particlePlayback', url },
    'qa-generation').execute(source)
}

let live: { editor: EditorStateReturn; controller: SurfaceMaskController; setTime(time: number): void }

/** Mount the production dock and editor history against an isolated document. */
function Subject({ scene }: { scene: ChronoScene }) {
  const editor = useEditorState(scene), [time, setTime] = useState(0)
  const controller = surfaceMaskForDocument(editor)
  useLayoutEffect(() => { live = { editor, controller, setTime } })
  return <aside style={{ width: 410 }}><GeometryEditPanel view="combined" layer={editor.scene.layers[0]}
    selectedPointId={null} editTime={time} surfaceMaskController={controller}
    getScene={editor.getScene} getRevision={editor.getRevision} getDocumentSignal={editor.getDocumentSignal}
    dispatchCommand={editor.dispatchCommand} isTransactionActive={editor.isTransactionActive}
    onSelectLayer={() => {}} onClearPoint={() => {}} onLayerChange={() => {}} /></aside>
}

function assert(condition: unknown, message: string): asserts condition { if (!condition) throw new Error(message) }
function frame() { return new Promise<void>(resolve => requestAnimationFrame(() => resolve())) }

/** Wait by frame for the real component state with a bounded deadline. */
async function until(condition: () => unknown, message: string) {
  const deadline = performance.now() + 10000
  while (!condition()) {
    if (performance.now() >= deadline) throw new Error(message)
    await frame()
  }
}

function button(label: string): HTMLButtonElement {
  const node = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  assert(node && !node.disabled, `Missing or disabled ${label}`)
  return node
}

async function choose(select: HTMLSelectElement | null | undefined, value: string) {
  assert(select && Array.from(select.options).some(option => option.value === value), `Missing option ${value}`)
  flushSync(() => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })) })
  await frame()
}

function status(name: string) { return live.controller.getSnapshot()?.status === name }
function source() { return live.editor.getScene() }
function assetId() { return dynamicMeshBindings(source().layers[0])[0]?.assetId }

/** Draw the applied result through the raster exporter without writers painted
 * on top of their own marks. Read back the real PNG in composition pixels. */
async function rendered(scene: ChronoScene) {
  const lease = await acquireRasterImage({ ...scene, layers: [scene.layers[0]] }, new Map(), { format: 'png', timeMs: viewMs })
  try {
    const image = await createImageBitmap(lease.value.blob)
    const canvas = document.createElement('canvas')
    canvas.width = image.width; canvas.height = image.height
    try { canvas.getContext('2d')!.drawImage(image, 0, 0) } finally { image.close() }
    return canvas
  } finally { lease.release() }
}

async function run() {
  const scene = await fixture()
  const host = document.createElement('div')
  document.body.append(host)
  flushSync(() => createRoot(host).render(<Subject scene={scene} />))
  await frame()
  flushSync(() => button('Add Mesh modifiers').click())
  const entry = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(item => item.textContent?.includes('Dynamic Mesh'))
  assert(entry, 'Dynamic Mesh menu entry missing')
  flushSync(() => entry.click())
  await frame()
  const panel = () => document.querySelector('[aria-label="Dynamic Mesh contact map"]')
  const select = (name: string) => panel()?.querySelector<HTMLSelectElement>(`select[aria-label="${name}"]`)
  const resolution = () => Array.from(panel()!.querySelectorAll('label')).find(label => label.textContent?.startsWith('Map resolution'))?.querySelector('select')
  const textureFields = () => Array.from(panel()!.querySelectorAll<HTMLSelectElement>('fieldset label select')).slice(-2)
  await choose(select('Add contact target'), 'shape-writer')
  await choose(select('Stamp contact pattern'), 'stamp')
  await choose(select('Add contact target'), 'emitter')
  await choose(resolution(), '128')
  await choose(textureFields()[0], 'texture-a')
  await choose(textureFields()[1], 'texture-b')
  const preparedScene = source()
  const checks: string[] = []
  flushSync(() => button('Prepare contact map').click())
  await until(() => status('preview-ready') || status('failed'), 'Contact bake did not finish')
  const clip = live.controller.getSnapshot()?.preview
  assert(clip?.version === 2, live.controller.getSnapshot()?.error || 'Missing contact clip')
  assert(source() === preparedScene && !assetId(), 'Preparing the preview changed scene source')
  const intensity = (index: number, time: number) => dynamicMeshPixels(clip, time, true)[index * 4]
  const stampSamples = [intensity(stampTexel, 0), intensity(transparentTexel, 0), intensity(unchangedTexel, viewMs)]
  assert(stampSamples[0] === 127 && stampSamples[1] === 255 && stampSamples[2] === 255,
    `Object stamp samples at expected transformed Source UVs: ${stampSamples}`)
  const beforeContact = contactMs - .001
  assert(intensity(particleTexel, beforeContact) === 255 && intensity(particleTexel, contactMs) === 0
    && intensity(particleTexel, viewMs) === 0 && intensity(particleTexel, beforeContact) === 255,
    'Intermediate particle contact or backward seek was lost')
  assert(clip.frames.some(item => Math.abs(item.timeMs - contactMs) < 1e-9), `Missing exact ${stepHz} Hz composed contact time`)

  const session = new ParticleSimulationSession(new ResourceBudget({ maxBytes: 16 * 1024 ** 2 }))
  try {
    const emitter = preparedScene.layers.find(layer => layer.id === 'emitter')!
    const old = await session.prepareFrame(preparedScene, emitter, beforeContact)
    const touched = await session.prepareFrame(preparedScene, emitter, contactMs)
    const held = await session.prepareFrame(preparedScene, emitter, contactMs + .001)
    assert(old.tick === 0 && touched.tick === 1 && held.tick === 1 && touched.identity.originTimeMs === origin,
      'Particle playback and contact mask disagree about the held tick or scene offset')
    assert(old.particles[0].position[0] === 1.2 && touched.particles[0].particleId === '1'
      && touched.particles[0].position[0] === .73 && touched.particles[0].position[1] === .60
      && held.snapshotId === touched.snapshotId, 'Applied particle ID or world position did not match the mask')
  } finally { session.dispose() }
  checks.push(`Shape alpha and the ${stepHz} Hz ID 1 at (73, 60) px paint the correct Source UV at ${contactMs} ms. Before contact and on rewind the texel is white.`)

  flushSync(() => button('Apply contact bake').click())
  await until(() => status('completed') && !!assetId(), 'Contact apply did not publish an asset')
  const accepted = assetId(), saved = source()
  const restored = parseSceneJson(JSON.stringify(saved), true)
  assert(readDynamicMeshAsset(restored.assets.find(asset => asset.id === accepted)).frames.length === clip.frames.length,
    'Portable load lost the contact frames')
  const canvas = await rendered(restored), ctx = canvas.getContext('2d')!
  const partial = ctx.getImageData(91, 37, 1, 1).data, full = ctx.getImageData(73, 59, 1, 1).data
  assert(Math.abs(partial[0] - 120) <= 5 && Math.abs(partial[2] - 120) <= 5 &&
    full[0] <= 5 && Math.abs(full[2] - 240) <= 5, `Texture blend mismatch: ${partial} / ${full}`)
  document.body.prepend(canvas)
  checks.push('Applied map reopens and produces expected partial and full A/B blend in PNG')

  flushSync(() => live.setTime(viewMs))
  await frame()
  flushSync(() => button('Save contact map as PNG asset').click())
  await until(() => source().assets.length === saved.assets.length + 1, 'Could not save the current map as PNG')
  assert(assetId() === accepted, 'Saving a PNG replaced the applied contact asset')
  flushSync(() => live.editor.undo())

  flushSync(() => button('Prepare contact map').click())
  flushSync(() => button('Cancel contact bake').click())
  await until(() => status('cancelled'), 'Re-bake cancellation did not complete')
  assert(assetId() === accepted, 'Cancelled re-bake removed the accepted map')
  flushSync(() => button('Prepare contact map').click())
  await until(() => status('preview-ready'), 'Second candidate was not ready')
  const writer = source().layers[1]
  flushSync(() => live.editor.dispatchCommand(makeUpdateLayerCmd(writer.id, { transform: { ...writer.transform, x: 92 } }, writer)))
  await until(() => status('stale'), 'Editing the source did not invalidate the candidate')
  assert(assetId() === accepted && !document.querySelector('[aria-label="Apply contact bake"]'), 'Stale candidate could replace a map')
  flushSync(() => live.editor.undo())
  flushSync(() => button('Prepare contact map').click())
  await until(() => status('preview-ready'), 'Updated bake did not prepare')
  flushSync(() => button('Apply contact bake').click())
  await until(() => status('completed') && assetId() !== accepted, 'Re-bake did not replace its map')
  flushSync(() => live.editor.undo())
  assert(assetId() === accepted && source().assets.some(asset => asset.id === accepted), 'Undo did not restore the previous map and asset')
  checks.push('PNG save, cancellation, stale-source refusal, one-step re-bake and exact old asset restoration')
  return { passed: true, checks }
}

const report = document.createElement('pre')
report.id = 'report'
document.body.append(report)
void run().then(
  result => { report.textContent = JSON.stringify(result, null, 2) },
  error => { report.textContent = JSON.stringify({ passed: false, error: String(error) }, null, 2) },
)
