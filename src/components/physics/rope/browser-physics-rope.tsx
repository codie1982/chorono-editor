import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import {
  editorTabHost, fractureCompositionClient, fractureSceneFixture, fractureViewportSamples,
  requestFracturePointer, saveFractureEditorScene, seekEditorFixtureTimeline,
} from '@/components/destruction/destructionBrowserHarness'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { newRectLayer } from '@/lib/defaults'
import { layerTransformMatrix } from '@/lib/geometry/layerTransformMatrix'
import { MeshDeformationBinaryCodec, type MeshDeformationClip } from '@/lib/mesh2d/deformation'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import type { ChronoScene, Layer } from '@/lib/types'
import type { PhysicsRopeAuthoring } from '@/lib/types/physics'

const results: string[] = []
const fixtureId = 'g1-rope-physics'
const actorId = 'rope-anchor-actor'
const groundId = 'g1-rope-ground'
const ropeColor = [224, 160, 84, 255]
const white = [255, 255, 255, 255]
const encode = (value: unknown) => JSON.stringify(value)
const near = (a: number, b: number, tolerance = .002) => Math.abs(a - b) <= tolerance
const ropePanel = () => document.querySelector<HTMLElement>('[data-physics-rope-panel]')
const outline = () => document.querySelector<SVGPathElement>('[data-rope-preview-outline]')
const previewTime = () => document.querySelector<HTMLElement>('[data-rope-preview-time]')

/** Import a plain 640×360 composition, one normally keyed anchor and one
 * detached Ground helper. The Rope itself must be authored in the editor. */
function fixture(): ChronoScene {
  const rect = newRectLayer()
  const anchor = { ...rect, id: actorId, name: 'Animated Rope anchor', size: { width: 10, height: 10 },
    transform: { ...rect.transform, x: 115, y: 95, anchorX: 5, anchorY: 5 } }
  const scene = fractureSceneFixture(fixtureId, anchor)
  return { ...scene,
    editorGuides: { version: 1, guides: [], helpers: [
      { id: groundId, kind: 'ground', points: [{ x: 40, y: 230 }, { x: 500, y: 250 }] },
    ] },
    timelines: scene.timelines.map(timeline => ({ ...timeline, tracks: [...timeline.tracks, {
      target: `layers.${actorId}.transform.x`,
      keyframes: [
        { id: 'anchor-start', timeMs: 0, value: 115, easing: { type: 'linear' as const } },
        { id: 'anchor-end', timeMs: 1000, value: 155, easing: { type: 'linear' as const } },
      ],
    }] })),
  }
}

async function select(label: string, value: string) {
  const input = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
  assert(input && !input.disabled && Array.from(input.options).some(option => option.value === value),
    `Missing native option ${label} · ${value}`)
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await frames()
}

async function solverTab(name: 'Rope' | 'Rigid') {
  const tab = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Physics solver"] [role="tab"]'))
    .find(button => button.textContent?.trim() === name)
  assert(tab, 'Missing Physics Scene solver tab ' + name)
  tab.click()
  await frames()
}

function sourceRope(scene: ChronoScene): { rope: PhysicsRopeAuthoring; layer: Layer } {
  const rope = scene.physics?.world?.ropes?.[0]
  const layer = scene.layers.find(candidate => candidate.id === rope?.layerId)
  assert(rope && layer?.mesh2d && layer.type === 'mesh2d' && scene.physics?.world?.ropes?.length === 1,
    'Expected one authored Rope with one editable Mesh2D companion')
  return { rope, layer }
}

/** Exercise native helper Capture without registering a duplicate helper.
 * A trusted Escape cancels a drag; the next placement takes two clicks. */
async function drawRope() {
  await selectEditorTab(editorTabHost, 'physicsSimulations')
  await solverTab('Rope')
  await clickEditorControl('Create Physics Scene')
  const initial = await inspectEditorScene()
  const start = fractureCompositionClient(120, 100)
  const end = fractureCompositionClient(280, 100)
  const armed = () => document.body.textContent?.includes('Drag the Rope or click its start and end.')
  await clickEditorControl('Add Rope')
  await until(armed, 'Add Rope did not arm its native Canvas placement')
  await requestFracturePointer(check, start, { to: end, cancel: true })
  await until(() => !armed(), 'Escape did not disarm Rope placement')
  assert(encode(await inspectEditorScene()) === encode(initial), 'Escaped Rope placement wrote scene or history')
  await clickEditorControl('Add Rope')
  await until(armed, 'Rope did not rearm after Escape')
  await requestFracturePointer(check, start)
  assert(!findControl('Apply Rope Bake'), 'The first placement click prematurely created Rope artwork')
  await requestFracturePointer(check, end)
  await until(() => !!ropePanel()?.querySelector<HTMLSelectElement>('select[aria-label="Rope source"]')?.value,
    'Rope did not appear in the Physics Scene')
  const scene = await inspectEditorScene()
  const { rope, layer } = sourceRope(scene)
  assert(near(rope.restStartPx.x, 120) && near(rope.restStartPx.y, 100)
    && near(rope.restEndPx.x, 280) && near(rope.restEndPx.y, 100)
    && rope.startPin.kind === 'fixed' && rope.endPin.kind === 'free'
    && scene.timelines[0].layerIds?.includes(layer.id)
    && encode(scene.editorGuides) === encode(initial.editorGuides),
  'Native draw published the wrong endpoints, initial pins, membership or an extra helper')
  results.push('A trusted Escape cancels Rope drawing with no source writes. Two trusted viewport clicks add one 160 px Rope and one editable Mesh2D to the Physics Scene Timeline, with a fixed start and free end.')
}

async function preview() {
  await clickEditorControl('Rope Preview')
  await until(() => !!outline() && findControl('Apply Rope Bake')?.disabled === false
    || !!ropePanel()?.querySelector('[role="alert"]'), 'Rope Worker preview did not return')
  assert(outline() && findControl('Apply Rope Bake')?.disabled === false, 'Rope Worker preview failed · ' + ropePanel()?.textContent)
}

async function seekPreview(timeMs: number) {
  await frames(4)
  const slider = ropePanel()?.querySelector<HTMLInputElement>('input[aria-label="Rope preview time"]')
  assert(slider, 'Missing native Rope preview time control')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(timeMs))
  slider.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await until(() => Number(previewTime()?.dataset.ropePreviewTime) === timeMs, 'Rope preview scrub did not retain requested milliseconds')
}

function outlinePoints(): { x: number; y: number }[] {
  return Array.from((outline()?.getAttribute('d') ?? '').matchAll(/[ML]([^ ]+) ([^ ]+)/g),
    match => ({ x: Number(match[1]), y: Number(match[2]) }))
}

/** Render the default anchor and record source-purity through the actual
 * running/ready/stale lifecycle. Rigid Field edits share the same owner. */
async function fixedAndStale() {
  await solverTab('Rigid')
  await setEditorNumber('Solver step (Hz)', 100)
  await setEditorNumber('Bake samples (FPS)', 20)
  await setEditorNumber('Gravity Y (m/s²)', 9.81)
  await setEditorNumber('Pixels per metre', 100)
  await solverTab('Rope')
  await setEditorNumber('Rope Segments', 8)
  await setEditorNumber('Rope Damping', 0)
  const before = await inspectEditorScene()
  const start = findControl('Rope Preview')
  assert(start && !start.disabled, 'Rope Preview is unavailable')
  start.click()
  await until(() => !!findControl('Cancel Rope Preview'), 'Running Rope preview did not expose Cancel')
  await clickEditorControl('Cancel Rope Preview')
  await until(() => ropePanel()?.textContent?.includes('Bake cancelled') && !outline(), 'Native Cancel retained a Rope preview')
  assert(encode(await inspectEditorScene()) === encode(before), 'A cancelled Rope bake wrote scene state')

  await preview()
  const initial = outlinePoints()
  const indices = (x: number) => initial.flatMap((point, index) => near(point.x, x) ? [index] : [])
  const left = indices(120), right = indices(280)
  assert(left.length === 2 && right.length === 2, 'Preview strip did not render the two drawn endpoint cross-sections')
  await seekPreview(200)
  const hanging = outlinePoints()
  const center = (indices: number[]) => ({
    x: (hanging[indices[0]].x + hanging[indices[1]].x) / 2,
    y: (hanging[indices[0]].y + hanging[indices[1]].y) / 2,
  })
  const fixed = center(left), free = center(right)
  assert(near(fixed.x, 120) && near(fixed.y, 100) && free.y > 105,
    'Fixed pin moved or the free tip did not fall under Gravity')
  assert(encode(await inspectEditorScene()) === encode(before), 'Preview bound an asset or modified authored source')
  outline()?.scrollIntoView({ block: 'nearest' })
  check.dataset.screenshotRequest = 'rope-fixed-free-preview'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture fixed/free Rope preview')

  await solverTab('Rigid')
  const ground = Array.from(document.querySelectorAll<HTMLLabelElement>('label'))
    .find(label => label.textContent?.trim() === 'Ground · 40, 230 px')?.querySelector<HTMLInputElement>('input[type=checkbox]')
  assert(ground && !ground.checked, 'The detached Ground helper is unavailable')
  ground.click()
  await frames()
  await solverTab('Rope')
  await until(() => ropePanel()?.textContent?.includes('Stale preview') && !outline()
    && findControl('Apply Rope Bake')?.disabled, 'Ground membership change left the old Rope candidate publishable')
  assert((await inspectEditorScene()).physics?.world?.helperIds?.includes(groundId), 'Native helper selection lost the Ground ID')
  results.push('Cancel and fixed/free Preview preserve source. At 200 ms the fixed pin stays (120,100) while the free tip falls. Linking the Physics Scene Ground invalidates the retained candidate before Apply.')
}

interface PortableBake {
  readonly scene: ChronoScene
  readonly layer: Layer
  readonly clip: MeshDeformationClip
}

/** Read the downloadable scene's actual embedded cache, using the production
 * CHMD2D01 decoder on the portable bytes instead of an internal solver result. */
async function portableBake(scene: ChronoScene): Promise<PortableBake> {
  const { layer } = sourceRope(scene)
  const binding = layer.mesh2d?.deformation
  const asset = scene.assets.find(candidate => candidate.id === binding?.assetId)
  assert(binding?.sourceRecipeHash && asset?.type === 'meshDeformation' && asset.url.startsWith('data:'),
    'Native Save Scene JSON omitted the managed deformation asset or its source revision')
  const buffer = await (await fetch(asset.url)).arrayBuffer()
  assert(new TextDecoder().decode(buffer.slice(0, 8)) === 'CHMD2D01', 'Embedded asset is not CHMD2D01')
  const clip = new MeshDeformationBinaryCodec().decode(buffer)
  assert(clip.sampleCount === 21 && clip.vertexCount === 18 && clip.durationMs === 1000 && clip.componentCount === 2
    && clip.sourceRecipeHash === binding.sourceRecipeHash && clip.topologyHash === layer.mesh2d?.geometry.topology.topologyHash,
  'Portable Rope cache lost exact topology, sampling, time or linked revision')
  return { scene, layer, clip }
}

async function apply(before: ChronoScene) {
  await clickEditorControl('Apply Rope Bake')
  await until(() => !!findControl('Clear Rope Bake'), 'Rope Apply did not bind the managed deformation')
  const baked = await portableBake(await saveFractureEditorScene())
  assert(encode(baked.layer.mesh2d?.geometry) === encode(sourceRope(before).layer.mesh2d?.geometry)
    && encode(baked.scene.physics) === encode(before.physics) && encode(baked.scene.timelines) === encode(before.timelines),
  'Apply changed Rope rest geometry, world membership, UVs or author-owned keyframes')
  return baked
}

function vertices(baked: PortableBake, timeMs: number) {
  const pose = baked.clip.samplePositions(timeMs)
  const matrix = layerTransformMatrix(baked.layer.transform)
  return Array.from({ length: pose.length / 2 }, (_, index) => matrix.applyToPoint({ x: pose[index * 2], y: pose[index * 2 + 1] }))
}

function centers(baked: PortableBake, timeMs: number) {
  const points = vertices(baked, timeMs)
  return Array.from({ length: points.length / 2 }, (_, index) => {
    const a = points[index * 2], b = points[index * 2 + 1]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  })
}

/** Independently compare semi-implicit v+=a*h then x+=v*h, sampling before
 * contact. Later the 6 px ribbon rests on y=230 with a centerline at 227. */
async function freeFallAndGround() {
  await select('Start pin', 'free')
  const before = await inspectEditorScene()
  await preview()
  const baked = await apply(before)
  const h = .01, steps = 20
  const yExpected = 100 + 981 * h * h * steps * (steps + 1) / 2
  assert(near(yExpected, 120.601, 1e-8) && centers(baked, 200).every((point, i) => near(point.x, 120 + i * 20) && near(point.y, yExpected)),
    'All-free Ribbon cache diverged from independent semi-implicit free fall at 200 ms')
  const rows = Array.from(baked.clip.sampleTimes(), time => centers(baked, time))
  const trail = rows.slice(1).reduce((distance, row, i) => distance + Math.hypot(row[4].x - rows[i][4].x, row[4].y - rows[i][4].y), 0)
  const maxY = Math.max(...Array.from(baked.clip.sampleTimes(), time => Math.max(...vertices(baked, time).map(point => point.y))))
  const lengthError = Math.max(...rows.flatMap(row => row.slice(1).map((point, i) => Math.abs(Math.hypot(point.x - row[i].x, point.y - row[i].y) - 20))))
  assert(near(maxY, 230) && near(trail, 127) && lengthError <= .002, 'Ground penetration, center trail or distance constraints exceed the independent fixture bounds')
  await clickEditorControl('↶')
  assert(encode(await inspectEditorScene()) === encode(before), 'One Undo did not remove the exact first deformation publication')
  results.push(`Decoded CHMD2D01 has 18 vertices and 21 samples. At 200 ms all free nodes reach y=${yExpected.toFixed(3)} px. Ground stops the 6 px ribbon at y=${maxY.toFixed(3)} px, center travel is ${trail.toFixed(3)} px, and maximum 20 px segment error is ${lengthError.toFixed(5)} px.`)
}

/** Drive an existing Layer's evaluated anchor exactly while the other pin
 * stays fixed. Inspect the same real recording after one Undo/Redo/reopen. */
async function animatedPinAndPlayback() {
  await select('Start pin', 'layer')
  await select('Start pin layer', actorId)
  await select('End pin', 'fixed')
  const before = await inspectEditorScene()
  await preview()
  const baked = await apply(before)
  const at500 = centers(baked, 500)
  assert(near(at500[0].x, 140) && near(at500[0].y, 100) && near(at500.at(-1)!.x, 280) && near(at500.at(-1)!.y, 100),
    'The baked moving pin did not follow its native Layer keys or moved the fixed endpoint')
  await clickEditorControl('↶')
  assert(encode(await inspectEditorScene()) === encode(before), 'Rope Apply did not undo its binding and managed asset in one step')
  await clickEditorControl('↷')
  const redone = await portableBake(await saveFractureEditorScene())
  assert(encode(redone.scene.layers) === encode(baked.scene.layers)
    && encode(Array.from(redone.clip.packedPositions())) === encode(Array.from(baked.clip.packedPositions())),
  'Rope Redo restored different geometry or cached samples')

  await openEditorFixture(fractureSceneFixture('g1-scratch', newRectLayer()), 'g1-scratch.chorono.json', () => findControl('g1-scratch'))
  await openEditorFixture(redone.scene, 'g1-rope-reopened.chorono.json', () => findControl(fixtureId))
  assert(!outline(), 'Reopening a baked Rope restarted the solver preview')
  const portable = await portableBake(await saveFractureEditorScene())
  assert(encode(Array.from(portable.clip.packedPositions())) === encode(Array.from(baked.clip.packedPositions())),
    'Native reopen changed recorded CHMD2D01 samples')
  const sag = centers(portable, 800).slice(1, -1).sort((a, b) => b.y - a.y)[0]
  assert(sag.y > 108, 'Animated pin did not produce a visible sag to verify on Canvas')
  const point = [sag.x, sag.y]
  const home = [200, 100]
  await seekEditorFixtureTimeline(check, 0)
  await until(() => encode(fractureViewportSamples([home, point])) === encode([ropeColor, white]),
    'Reopened Canvas did not show the rest Rope at the initial Timeline frame')
  await seekEditorFixtureTimeline(check, 800)
  await until(() => encode(fractureViewportSamples([point])) === encode([ropeColor]), 'Cached Rope motion did not reach its solved Canvas position')
  check.dataset.screenshotRequest = 'rope-baked-sag'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture managed Rope playback')
  await seekEditorFixtureTimeline(check, 0)
  await until(() => encode(fractureViewportSamples([home, point])) === encode([ropeColor, white]),
    'Backward Timeline scrub did not restore the same Rope rest pixels')
  results.push('At 500 ms the Layer pin follows its animated pivot to x=140 while the fixed pin stays at x=280. One Undo/Redo and portable reopen preserve the exact mesh clip. Trusted backward Timeline scrubbing restores the original Canvas pixels with no live solver.')
}

async function run() {
  await openEditorFixture(fixture(), fixtureId + '.chorono.json', () => findControl(fixtureId))
  await drawRope()
  await fixedAndStale()
  await freeFallAndGround()
  await animatedPinAndPlayback()
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:640px'
check.innerHTML = '<button id="run">Run Rope acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
document.body.append(check)
const trigger = check.querySelector<HTMLButtonElement>('#run')!
const status = check.querySelector('#status')!
const report = check.querySelector('#report')!
trigger.onclick = async () => {
  trigger.disabled = true
  status.textContent = 'Running'
  try {
    await run()
    report.textContent = results.join('\n')
    status.textContent = 'PASS · ' + results.length + ' checks'
  } catch (error) {
    report.textContent = [...results, String(error)].join('\n')
    status.textContent = 'FAIL'
    console.error(error)
  } finally {
    trigger.disabled = false
  }
}
