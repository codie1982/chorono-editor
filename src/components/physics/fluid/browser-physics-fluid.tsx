import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import {
  editorTabHost, exportFractureEditorPng, fractureSceneFixture, fractureViewportSamples,
  saveFractureEditorScene, seekEditorFixtureTimeline,
} from '@/components/destruction/destructionBrowserHarness'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { newRectLayer } from '@/lib/defaults'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import { FluidPlaybackClip } from '@/lib/simulation/fluid/FluidPlaybackClip'
import type { ChronoScene } from '@/lib/types'

const results: string[] = []
const fixtureId = 'g3-liquid-physics'
const groundId = 'g3-liquid-ground'
const windId = 'g3-liquid-wind'
const durationMs = 1200
const ppm = 100
const stepHz = 120
const groundY = 214
const spacingPx = 8
const drainY = 190
const liquidColor = [56, 189, 248, 255]
const white = [255, 255, 255, 255]
const encode = (value: unknown) => JSON.stringify(value)
const near = (a: number, b: number, tolerance = .002) => Math.abs(a - b) <= tolerance
const panel = () => document.querySelector<HTMLElement>('[data-physics-liquid-panel]')
const path = () => panel()?.querySelector<SVGPathElement>('[data-liquid-preview-particles]')
type Point = [number, number]

/** Authored ordinary artwork and two initially unlinked native helpers. */
function fixture(): ChronoScene {
  const art = newRectLayer()
  const base = fractureSceneFixture(fixtureId, {
    ...art, id: 'existing-art', name: 'Existing artwork', transform: { ...art.transform, x: 570, y: 310 },
  })
  return {
    ...base, composition: { ...base.composition, durationMs },
    timelines: base.timelines.map(timeline => ({ ...timeline, durationMs })),
    editorGuides: { version: 1, guides: [], helpers: [
      { id: groundId, kind: 'ground', points: [{ x: 160, y: groundY }, { x: 480, y: groundY + 16 }] },
      { id: windId, kind: 'wind', points: [{ x: 300, y: 120 }, { x: 365, y: 120 }], physics: { magnitude: 3 } },
    ] },
  }
}

/** Use the production solver tabs rather than constructing world or Fluid setup state. */
async function solverTab(name: 'Rigid' | 'Liquid') {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Physics solver"] [role="tab"]'))
    .find(tab => tab.textContent?.trim() === name)
  assert(button, 'Missing Physics Scene solver tab ' + name)
  button.click()
  await frames()
}

/** Uses native checkbox change and the normal command/history path. */
async function toggle(label: string, expected: boolean) {
  const input = Array.from(document.querySelectorAll<HTMLLabelElement>('label'))
    .find(item => item.textContent?.trim() === label)?.querySelector<HTMLInputElement>('input[type=checkbox]')
  assert(input && !input.disabled, 'Missing checkbox ' + label)
  if (input.checked !== expected) input.click()
  await frames()
}

async function setup(initial: ChronoScene) {
  assert(!(await inspectEditorScene()).physics, 'Ordinary artwork was implicitly attached to a Physics Scene')
  await selectEditorTab(editorTabHost, 'physicsSimulations')
  await solverTab('Liquid')
  assert(!findControl('Add Liquid'), 'Liquid authoring must begin with an explicit Physics Scene')
  await clickEditorControl('Create Physics Scene')
  await clickEditorControl('Add Liquid')
  await until(() => !!panel()?.querySelector<HTMLSelectElement>('select[aria-label="Liquid source"]')?.value,
    'Native Add Liquid did not create a source')
  await setEditorNumber('Emitter X', 180)
  await setEditorNumber('Emitter Y', 100)
  await setEditorNumber('Initial particles', 1)
  await setEditorNumber('Particles per second', 0)
  await setEditorNumber('Particle spacing', spacingPx)
  await setEditorNumber('Liquid seed', 42)
  await solverTab('Rigid')
  await setEditorNumber('Solver step (Hz)', stepHz)
  await setEditorNumber('Bake samples (FPS)', 30)
  await setEditorNumber('Gravity Y (m/s²)', 9.81)
  await setEditorNumber('Pixels per metre', ppm)
  await toggle(`Ground · 160, ${groundY} px`, true)
  await solverTab('Liquid')
  const before = await inspectEditorScene()
  const fluid = before.physics?.world?.fluids?.[0]
  assert(fluid && before.physics?.world?.fluids?.length === 1 && before.physics.world.helperIds?.includes(groundId)
    && before.physics.world.bodies.length === 0 && fluid.emitterPx.initialCount === 1 && fluid.emitterPx.rate === 0,
  'Native Liquid and shared Ground were not registered as distinct world source inputs')
  assert(before.layers.some(layer => layer.id === fluid.layerId && layer.simulationOutput === 'liquid')
    && !before.layers.some(layer => layer.fluidPlayback)
    && encode(initial.layers) === encode(before.layers.filter(layer => layer.simulationOutput !== 'liquid'))
    && encode(initial.timelines.flatMap(timeline => timeline.tracks)) === encode(before.timelines.flatMap(timeline => timeline.tracks)),
  'Liquid setup changed existing artwork, keys or initial asset state')
  results.push('An explicit Physics Scene and Add Liquid create one solver source and an unbaked visual layer. Shared Ground is linked by ID. Ordinary artwork and existing keys remain unchanged.')
}

async function preview() {
  await clickEditorControl('Preview Liquid')
  await until(() => !!path() && findControl('Apply Liquid Bake')?.disabled === false
    || !!panel()?.querySelector('[role="alert"]'), 'Liquid Worker did not return an admitted preview')
  assert(path() && findControl('Apply Liquid Bake')?.disabled === false,
    'Liquid Worker preview failed · ' + panel()?.textContent)
}

async function stale(message: string) {
  await until(() => panel()?.textContent?.includes('Stale preview') && !path() && findControl('Apply Liquid Bake')?.disabled, message)
}

async function seekPreview(timeMs: number) {
  const slider = panel()?.querySelector<HTMLInputElement>('input[aria-label="Liquid preview time"]')
  assert(slider, 'Missing native Liquid preview control')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(timeMs))
  slider.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await until(() => Number(panel()?.querySelector<HTMLElement>('[data-liquid-preview-time]')?.dataset.liquidPreviewTime) === timeMs,
    'Liquid preview did not display the requested fixed sample')
}

function previewPoints(): Point[] {
  return Array.from((path()?.getAttribute('d') ?? '').matchAll(/M([+\-\d.eE]+),([+\-\d.eE]+)h0\.001/g),
    match => [Number(match[1]), Number(match[2])])
}

function previewCounts() {
  const counts = panel()?.querySelector<HTMLElement>('[data-liquid-preview-counts]')?.dataset
  assert(counts, 'Missing native Liquid statistics readout')
  return [Number(counts.emitted), Number(counts.drained), Number(counts.active)]
}

function displacement(acceleration: number, ticks: number) {
  return acceleration * ppm * ticks * (ticks + 1) / (2 * stepHz ** 2)
}

/** Measure one isolated particle against semi-implicit free fall, a uniform
 * +X field and a one-way floor inset by exactly half the particle spacing. */
async function checkForces() {
  const before = await inspectEditorScene()
  await preview()
  const [[startX, startY]] = previewPoints()
  assert(near(startY, 104) && startX >= 184 && startX <= 280, 'The initial particle is not on the emitter lattice')
  await seekPreview(200)
  const [[stillX, fallingY]] = previewPoints()
  assert(near(stillX, startX) && near(fallingY - startY, displacement(9.81, 24)),
    'Measured free fall does not match the independent fixed-tick equation')
  await seekPreview(800)
  assert(previewPoints().every(([, y]) => near(y, groundY - spacingPx / 2)) && previewPoints().length === 1,
    'Shared Ground did not stop the single particle at its collision-radius inset')
  assert(encode(await inspectEditorScene()) === encode(before), 'Detached Liquid Preview changed the authored scene')
  await clickEditorControl('Discard Liquid Preview')
  assert(!path() && encode(await inspectEditorScene()) === encode(before), 'Discard changed source or retained the candidate')

  await preview()
  await seekPreview(200)
  assert(encode(previewPoints()) === encode([[stillX, fallingY]]), 'Identical seed and parameters produced a different Liquid frame')
  await solverTab('Rigid')
  await toggle('Wind · 300, 120 px', true)
  await solverTab('Liquid')
  await stale('Native Wind membership did not stale the old Liquid preview')
  assert((await inspectEditorScene()).physics?.world?.helperIds?.includes(windId), 'Wind did not link the existing shared helper ID')
  await preview()
  await seekPreview(200)
  const [[blownX, blownY]] = previewPoints()
  assert(near(blownX - stillX, displacement(3, 24)) && near(fallingY, blownY),
    'Shared Wind did not produce independently expected X displacement')
  await setEditorNumber('Liquid seed', 9876)
  await stale('Changing the seed did not stale and remove the old preview')
  await preview()
  const changed = previewPoints()
  assert(changed.length === 1 && Math.abs(changed[0][0] - startX) >= spacingPx - .001,
    'Changing the seed did not change the initial emitter lattice origin')
  await setEditorNumber('Liquid seed', 42)
  await stale('Restoring the seed did not invalidate the replacement preview')
  results.push(`At 200 ms the isolated particle falls ${(fallingY - startY).toFixed(3)} px and shared Wind adds ${(blownX - stillX).toFixed(3)} px east. Ground at y=${groundY} stops its center at y=${groundY - spacingPx / 2}. Preview/Discard are source-pure, same seed repeats, and changed seed or shared fields stale the candidate.`)
}

/** Configure a drain above Ground with two births separated by 60 solver
 * ticks. Each particle therefore crosses the drain without touching another. */
async function checkEventsPreview() {
  await setEditorNumber('Particles per second', 2)
  await toggle('Enable drain', true)
  await setEditorNumber('Drain X', 161)
  await setEditorNumber('Drain Y', drainY)
  await setEditorNumber('Drain Width', 318)
  await setEditorNumber('Drain Height', 12)
  await preview()
  const drain = panel()?.querySelector('[data-liquid-bounds="drain"]')
  assert(drain?.getAttribute('y') === String(drainY) && drain?.getAttribute('width') === '318',
    'Drain diagram omitted the native edited composition-space bounds')
  await seekPreview(400)
  assert(encode(previewCounts()) === '[1,0,1]', 'At 400 ms the initial particle should still be active')
  await seekPreview(500)
  assert(encode(previewCounts()) === '[2,1,1]' && previewPoints().length === 1,
    'At exactly 500 ms the initial particle must have drained and the new birth must be visible')
  await seekPreview(800)
  panel()?.querySelector<HTMLInputElement>('[aria-label="Liquid preview time"]')?.scrollIntoView({ block: 'nearest' })
  check.dataset.screenshotRequest = 'liquid-sampled-preview'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture the Liquid preview')
}

/** Decode native Save Scene JSON bytes with independent tick and lattice mass expectations. */
async function readBake(scene: ChronoScene) {
  const layer = scene.layers.find(item => item.simulationOutput === 'liquid')
  const binding = layer?.fluidPlayback
  const asset = scene.assets.find(item => item.id === binding?.assetId)
  assert(binding?.recipeHash && asset?.type === 'fluidPlayback' && asset.url.startsWith('data:'),
    'Save Scene JSON omitted the applied portable Liquid cache')
  const buffer = await (await fetch(asset.url)).arrayBuffer()
  assert(new TextDecoder().decode(buffer.slice(0, 8)) === 'CHFL2D01', 'Liquid portable cache format changed')
  const clip = FluidPlaybackClip.decode(buffer)
  assert(clip.sampleCount === 37 && clip.header.stepHz === stepHz && clip.header.durationMs === durationMs
    && clip.header.generationId === binding.generationId && clip.header.recipeHash === binding.recipeHash
    && clip.header.pixelsPerMeter === ppm,
  'Portable Liquid dimensions, clock or provenance differ from the authored fixture')
  return { clip, bind: binding, buffer }
}

/** Sum the 2D Poly6 stencil weights at H = 2ℓ on an interior square lattice.
 * Relative W weights are 1, four (3/4)^3, and four (1/2)^3. */
function particleMassKg() {
  return 1000 * Math.PI * (spacingPx / ppm) ** 2 / (1 + 4 * .75 ** 3 + 4 * .5 ** 3)
}

/** A particle is isolated and free-falling until it crosses the drain's
 * upper edge. Its sampled birth row independently fixes the initial y. */
function drainAgeTicks(startY: number) {
  let tick = 0
  while (startY + displacement(9.81, tick) < drainY) tick++
  return tick
}

function pointFrom(clip: FluidPlaybackClip, time: number): Point {
  const frame = clip.frameAt(time)
  assert(frame.ids.length === 1, 'Expected an isolated visible particle')
  return [frame.positionsM[0] * ppm, frame.positionsM[1] * ppm]
}

/** Decode final image-output bytes and read composition pixels directly. */
async function pngSamples(encoded: Uint8Array, points: Point[]): Promise<number[][]> {
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(encoded)], { type: 'image/png' }))
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    return points.map(([x, y]) => Array.from(ctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data))
  } finally { bitmap.close() }
}

async function applyAndReopen() {
  const before = await inspectEditorScene()
  await clickEditorControl('Apply Liquid Bake')
  await until(() => panel()?.textContent?.includes('Baked playback is current'), 'Native Liquid Apply did not commit the managed cache')
  const applied = await saveFractureEditorScene()
  const { clip, bind, buffer } = await readBake(applied)
  const tick = drainAgeTicks(104)
  const secondTick = 60 + drainAgeTicks(pointFrom(clip, 500)[1])
  const events = Array.from({ length: clip.eventCount }, (_, i) => clip.eventAt(i))
  assert(encode(events) === encode([
    { tick: 0, id: 1, kind: 1 }, { tick, id: 1, kind: 2 }, { tick: 60, id: 2, kind: 1 },
    { tick: secondTick, id: 2, kind: 2 }, { tick: 120, id: 3, kind: 1 },
  ]), 'Saved IDs and events did not follow the exact independent fluid schedule · ' + encode(events))
  assert(near(clip.massKg, particleMassKg(), 1e-9) && near(clip.statisticsAt(500).massKg, particleMassKg(), 1e-9)
    && encode(clip.frameAt(800).ids) === encode(Uint32Array.of(2))
    && clip.statisticsAt(1200).emitted - clip.statisticsAt(1200).drained === clip.statisticsAt(1200).active,
  'Portable mass, birth/death accounting or frame identity failed')
  assert(encode(applied.physics) === encode(before.physics) && encode(applied.timelines) === encode(before.timelines),
    'Applying Liquid modified the source world settings or unrelated Timeline tracks')
  await clickEditorControl('↶')
  assert(encode(await inspectEditorScene()) === encode(before), 'One Undo did not restore the exact pre-bake authored scene')
  await clickEditorControl('↷')
  const redone = await saveFractureEditorScene()
  assert(redone.layers.find(layer => layer.simulationOutput === 'liquid')?.fluidPlayback?.assetId === bind.assetId,
    'One Redo did not restore the same accepted Liquid cache reference')

  await openEditorFixture(redone, fixtureId + '-reopened.chorono.json', () => findControl(fixtureId))
  const reopened = await saveFractureEditorScene()
  const replay = await readBake(reopened)
  const raw = new Uint8Array(buffer), replayed = new Uint8Array(replay.buffer)
  assert(raw.length === replayed.length && raw.every((value, index) => value === replayed[index]),
    'Open Scene JSON changed physical playback bytes')
  const from = pointFrom(replay.clip, 0), to = pointFrom(replay.clip, 800)
  assert(Math.hypot(from[0] - to[0], from[1] - to[1]) > 30, 'Baked playback did not separate the initial and moved color probes')
  await seekEditorFixtureTimeline(check, 0, durationMs)
  await until(() => encode(fractureViewportSamples([from, to])) === encode([liquidColor, white]), 'Reopened initial Liquid did not render at its cached center')
  await seekEditorFixtureTimeline(check, 800, durationMs)
  await until(() => encode(fractureViewportSamples([from, to])) === encode([white, liquidColor]), 'Real Timeline did not paint the moved Liquid center')
  const png = await exportFractureEditorPng()
  assert(encode(await pngSamples(png, [from, to])) === encode([white, liquidColor]),
    'Final PNG did not paint the same held sample as the actual Canvas')
  check.dataset.screenshotRequest = 'liquid-baked-playback'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture the applied Liquid playback')
  await seekEditorFixtureTimeline(check, 0, durationMs)
  await until(() => encode(fractureViewportSamples([from, to])) === encode([liquidColor, white]),
    'Backward scrub did not restore the previous cache frame')
  results.push(`Native CHFL2D01 has 37 exact samples, five ordered events, and ${clip.massKg.toFixed(6)} kg per particle. The first two particles drain at independently predicted ticks ${tick} and ${secondTick}. ID 2 is painted at 800 ms. Preview Apply is one Undo/Redo transaction and native Save/Open retains all bytes.`)
  results.push('Trusted 0→800→0 ms Timeline scrubs after reopen move the cyan particle between measured centers. Final PNG returns the same cyan and white pixels as the Canvas at 800 ms.')
}

async function run() {
  const initial = fixture()
  await openEditorFixture(initial, fixtureId + '.chorono.json', () => findControl(fixtureId))
  await setup(initial)
  await checkForces()
  await checkEventsPreview()
  await applyAndReopen()
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:640px'
check.innerHTML = '<button id="run">Run Liquid acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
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
