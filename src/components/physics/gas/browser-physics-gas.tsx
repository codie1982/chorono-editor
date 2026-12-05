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
import { GasPlaybackClip } from '@/lib/simulation/gas/GasPlaybackClip'
import type { ChronoScene } from '@/lib/types'

const fixtureId = 'g5-smoke-physics'
const groundId = 'g5-smoke-ground'
const results: string[] = []
const durationMs = 1200, ppm = 100, stepHz = 120, sampleFps = 30, ambientK = 300
const domain = { x: 160, y: 72, width: 320, height: 224 }
const ground = { x: 256, y: 216, width: 128, height: 16 }
const cellSize = 16, heatRate = 450, smokeRate = 2
const white = [255, 255, 255, 255], smokeColor = [101, 115, 138]
const encode = (value: unknown) => JSON.stringify(value)
const panel = () => document.querySelector<HTMLElement>('[data-physics-smoke-panel]')
type Point = [number, number]

/** An ordinary composition and one initially unlinked static helper. */
function fixture(): ChronoScene {
  const art = newRectLayer()
  const base = fractureSceneFixture(fixtureId, {
    ...art, id: 'existing-g5-art', name: 'Unaffected artwork', transform: { ...art.transform, x: 570, y: 310 },
  })
  return {
    ...base, composition: { ...base.composition, durationMs },
    timelines: base.timelines.map(timeline => ({ ...timeline, durationMs })),
    editorGuides: { version: 1, guides: [], helpers: [{
      id: groundId, kind: 'ground', points: [
        { x: ground.x, y: ground.y }, { x: ground.x + ground.width, y: ground.y + ground.height },
      ],
    }] },
  }
}

/** Use normal Physics solver navigation so state follows the same dock owner. */
async function solverTab(name: 'Rigid' | 'Smoke') {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Physics solver"] [role="tab"]'))
    .find(tab => tab.textContent?.trim() === name)
  assert(button, 'Missing Physics Scene solver tab ' + name)
  button.click()
  await frames()
}

/** Issue a normal form toggle and wait for its resulting source command. */
async function toggle(label: string, checked: boolean) {
  const control = document.querySelector<HTMLInputElement>(`input[type=checkbox][aria-label="${label}"]`)
    ?? Array.from(document.querySelectorAll<HTMLLabelElement>('label'))
      .find(item => item.textContent?.trim() === label)?.querySelector<HTMLInputElement>('input[type=checkbox]')
  assert(control && !control.disabled, 'Missing native Smoke checkbox ' + label)
  if (control.checked !== checked) control.click()
  await frames()
}

async function setup(initial: ChronoScene) {
  await openEditorFixture(initial, fixtureId + '.chorono.json', () => findControl(fixtureId))
  await selectEditorTab(editorTabHost, 'physicsSimulations')
  await solverTab('Smoke')
  assert(!findControl('Add Smoke'), 'Smoke must begin with an explicit Physics Scene')
  await clickEditorControl('Create Physics Scene')
  await clickEditorControl('Add Smoke')
  await until(() => !!panel()?.querySelector<HTMLSelectElement>('select[aria-label="Smoke source"]')?.value,
    'Native Add Smoke did not register the source')
  await setEditorNumber('Domain Height', domain.height)
  await setEditorNumber('Cell size', cellSize)
  await setEditorNumber('Emitter Y', 248)
  await setEditorNumber('Emitter Height', 32)
  await setEditorNumber('Ambient temperature', ambientK)
  await setEditorNumber('Smoke emission', 0)
  await setEditorNumber('Heat emission', 0)
  await setEditorNumber('Emitter velocity X', 0)
  await setEditorNumber('Emitter velocity Y', 0)
  await setEditorNumber('Smoke weight', 0)
  await setEditorNumber('Smoke decay', 0)
  await setEditorNumber('Cooling', 0)
  await setEditorNumber('Thermal lift', .17)
  await toggle('Open top boundary', false)
  await solverTab('Rigid')
  await setEditorNumber('Solver step (Hz)', stepHz)
  await setEditorNumber('Bake samples (FPS)', sampleFps)
  await setEditorNumber('Pixels per metre', ppm)
  await solverTab('Smoke')
  const scene = await inspectEditorScene()
  const authored = scene.physics?.world?.gases?.[0]
  assert(authored && scene.physics?.world?.gases?.length === 1 && !authored.openTop
    && encode(authored.domainPx) === encode(domain)
    && encode(authored.emitterPx) === encode({ x: 288, y: 248, width: 64, height: 32 }),
  'Native setup did not author the expected sealed domain and cell-aligned emitter')
  assert(scene.layers.some(layer => layer.id === authored.layerId && layer.simulationOutput === 'gas')
    && encode(scene.layers.filter(layer => layer.simulationOutput !== 'gas')) === encode(initial.layers),
  'Smoke must create one typed layer without altering existing artwork')
}

async function preview() {
  await clickEditorControl('Preview Smoke')
  await until(() => !!panel()?.querySelector('[data-smoke-preview-grid]') && findControl('Apply Smoke Bake')?.disabled === false
    || !!panel()?.querySelector('[role="alert"]'), 'Smoke Worker did not return a preview')
  assert(findControl('Apply Smoke Bake')?.disabled === false, 'Smoke Worker preview failed · ' + panel()?.textContent)
}

async function seekPreview(timeMs: number) {
  const slider = panel()?.querySelector<HTMLInputElement>('input[aria-label="Smoke preview time"]')
  assert(slider, 'Missing native Smoke preview time')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(timeMs))
  slider.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await until(() => Number(panel()?.querySelector<HTMLElement>('[data-smoke-preview-time]')?.dataset.smokePreviewTime) === timeMs,
    'Smoke Preview did not hold the requested exact sample')
}

function readout(name: 'density' | 'temperature') {
  const element = panel()?.querySelector<HTMLElement>(`[data-smoke-preview-${name}]`)
  assert(element, 'Missing native preview readout for ' + name)
  const raw = element.getAttribute(`data-smoke-preview-${name}`) || element.textContent
  const number = Number(raw?.match(/[+\-]?\d+(?:\.\d+)?(?:e[+\-]?\d+)?/i)?.[0])
  assert(Number.isFinite(number), 'Missing numeric readout for ' + name)
  return number
}

/** Read the editor's own portable Save Scene JSON output, including the encoded grid. */
async function readBake(scene: ChronoScene) {
  const layer = scene.layers.find(item => item.simulationOutput === 'gas')
  const binding = layer?.gasPlayback
  const asset = scene.assets.find(item => item.id === binding?.assetId)
  assert(layer && binding && asset?.type === 'gasPlayback' && asset.url.startsWith('data:'),
    'Portable scene does not embed an applied Smoke cache')
  const bytes = new Uint8Array(await (await fetch(asset.url)).arrayBuffer())
  assert(new TextDecoder().decode(bytes.subarray(0, 8)) === 'CHGS2D01', 'Unexpected Smoke wire profile')
  const clip = GasPlaybackClip.decode(bytes.buffer)
  assert(clip.header.columns === 20 && clip.header.rows === 14 && clip.sampleCount === 37
    && clip.header.durationMs === durationMs && clip.header.stepHz === stepHz && clip.header.pixelsPerMeter === ppm
    && clip.header.recipeHash === binding.recipeHash && clip.header.generationId === binding.generationId,
  'Saved grid dimensions, time, scale or generation do not match the native source')
  return { scene, layer, binding, bytes, clip }
}

async function apply() {
  await clickEditorControl('Apply Smoke Bake')
  await until(() => panel()?.textContent?.includes('Baked playback is current'), 'Native Smoke Apply did not bind the candidate')
  return readBake(await saveFractureEditorScene())
}

/** Measure the mass-weighted center in composition coordinates independently of the renderer. */
function measure(clip: GasPlaybackClip, time: number) {
  const frame = clip.frameAt(time)
  const { columns } = clip.header
  let sum = 0, weightedY = 0, peak = 0, peakCell = 0
  for (let index = 0; index < frame.smoke.length; index++) {
    const density = frame.smoke[index]
    sum += density
    weightedY += density * (domain.y + (Math.floor(index / columns) + .5) * cellSize)
    if (density > peak) { peak = density; peakCell = index }
  }
  return {
    mass: sum * (cellSize / ppm) ** 2, meanY: weightedY / sum, peak,
    peakPoint: [domain.x + (peakCell % columns + .5) * cellSize,
      domain.y + (Math.floor(peakCell / columns) + .5) * cellSize] as Point,
    peakK: Math.max(...Array.from(frame.temperature)),
  }
}

/** Blank solver baseline, followed by a stationary cold source with exactly
 * eight full emitter cells and a closed domain. The expected injection is
 * area × density rate × elapsed time, in kg per meter of slab depth. */
async function emptyAndCold() {
  const before = await inspectEditorScene()
  await preview()
  await seekPreview(800)
  assert(readout('density') === 0 && Math.abs(readout('temperature') - ambientK) < .01,
    'The closed zero-source domain did not stay blank at ambient Kelvin')
  assert(encode(await inspectEditorScene()) === encode(before), 'The detached Smoke preview mutated the authored scene')
  await setEditorNumber('Smoke emission', smokeRate)
  await until(() => panel()?.textContent?.includes('Stale preview') && findControl('Apply Smoke Bake')?.disabled,
    'Changing emission did not invalidate the ready empty preview')
  await preview()
  const cold = await apply()
  const terminal = measure(cold.clip, durationMs)
  const expectedMass = (64 / ppm) * (32 / ppm) * smokeRate * (durationMs / 1000)
  assert(Math.abs(terminal.mass - expectedMass) < 1e-5
    && Math.abs(cold.clip.diagnostics.injectedSmokeKgPerMeter - expectedMass) < 1e-6 && terminal.peakK === ambientK
    && Math.abs(terminal.meanY - 264) < .001,
  `Sealed cold emitter violates exact mass, support or ambient baseline. Mass ${terminal.mass}, mean y ${terminal.meanY}.`)
  results.push(`Empty native Smoke stays exactly 0 kg/m³ at ${ambientK} K. Editing emission stales its detached candidate. With a closed domain the stationary cold source holds ${terminal.mass.toFixed(6)} kg per metre at y=${terminal.meanY.toFixed(3)}, equal to independent area × rate × time.`)
  return cold
}

async function hotPlume(cold: Awaited<ReturnType<typeof readBake>>) {
  await setEditorNumber('Heat emission', heatRate)
  await until(() => panel()?.textContent?.includes('Baked playback is older than the Smoke source'),
    'Source heating did not preserve and identify the old applied Smoke bake')
  await preview()
  await seekPreview(800)
  assert(readout('temperature') > ambientK && readout('density') > 0, 'Hot preview omitted smoke or heating')
  const channel = panel()?.querySelector<HTMLSelectElement>('select[aria-label="Smoke preview channel"]')
  const temperature = Array.from(channel?.options ?? []).find(option => option.textContent?.trim() === 'Temperature')
  assert(channel && temperature, 'Missing native Temperature visualization')
  channel.value = temperature.value
  channel.dispatchEvent(new Event('change', { bubbles: true }))
  await until(() => !!panel()?.querySelector('[data-smoke-preview-grid="temperature"]'),
    'Switching to Temperature did not change the native preview channel')
  panel()?.querySelector('[data-smoke-preview-grid="temperature"]')?.scrollIntoView({ block: 'center' })
  await frames()
  check.dataset.screenshotRequest = 'smoke-heated-preview'
  await until(() => !check.dataset.screenshotRequest, 'Chrome did not capture the heated preview')
  const hot = await apply()
  const cool = measure(cold.clip, 800), warm = measure(hot.clip, 800)
  assert(warm.peakK > ambientK + 25 && cool.meanY - warm.meanY > 4 && hot.clip.diagnostics.divergenceBefore > 0
    && hot.clip.diagnostics.divergenceAfter < hot.clip.diagnostics.divergenceBefore
    && hot.clip.diagnostics.relativePressureResidual <= 1e-4,
  `Heated grid did not produce upward buoyancy and pressure projection. Cold/warm y ${cool.meanY}/${warm.meanY}.`)
  results.push(`At 800 ms heating reaches ${warm.peakK.toFixed(2)} K and lifts the smoke centroid ${(cool.meanY - warm.meanY).toFixed(3)} px over the stationary cold source. Native pressure projection reduces reported divergence to ${hot.clip.diagnostics.divergenceAfter.toExponential(3)} s⁻¹.`)
  return hot
}

function terrainCells(clip: GasPlaybackClip) {
  const { columns, rows } = clip.header
  return Array.from({ length: columns * rows }, (_, index) => {
    const x = domain.x + (index % columns + .5) * cellSize
    const y = domain.y + (Math.floor(index / columns) + .5) * cellSize
    return { index, solid: x > ground.x && x < ground.x + ground.width && y > ground.y && y < ground.y + ground.height }
  }).filter(cell => cell.solid).map(cell => cell.index)
}

async function terrainAndHistory(hot: Awaited<ReturnType<typeof readBake>>) {
  await solverTab('Rigid')
  await toggle(`Ground · ${ground.x}, ${ground.y} px`, true)
  await solverTab('Smoke')
  const before = await inspectEditorScene()
  assert(before.physics?.world?.helperIds?.includes(groundId)
    && before.layers.find(layer => layer.id === hot.layer.id)?.gasPlayback?.assetId === hot.binding.assetId,
  'Linking a shared Ground should preserve the preceding baked Smoke until Apply')
  await preview()
  const attached = await apply()
  const cells = terrainCells(attached.clip)
  const blocked = attached.clip.frameAt(1000), unblocked = hot.clip.frameAt(1000)
  assert(cells.length === 8 && cells.every(index => blocked.smoke[index] === 0 && blocked.temperature[index] === ambientK)
    && cells.some(index => unblocked.smoke[index] > .0001)
    && attached.clip.diagnostics.clippedEmitterFraction === 0,
  `Shared terrain did not block the reached eight cells with ambient-temperature solid samples. Unblocked peak ${Math.max(...cells.map(index => unblocked.smoke[index]))}.`)
  assert(encode(attached.scene.physics) === encode(before.physics) && encode(attached.scene.timelines) === encode(before.timelines),
    'Apply changed the underlying setup or unrelated keys')
  await clickEditorControl('↶')
  const undone = await readBake(await saveFractureEditorScene())
  assert(undone.binding.assetId === hot.binding.assetId, 'One Undo did not restore the exact earlier Smoke bake')
  await clickEditorControl('↷')
  const redone = await readBake(await saveFractureEditorScene())
  assert(redone.binding.assetId === attached.binding.assetId
    && redone.bytes.length === attached.bytes.length && redone.bytes.every((byte, index) => byte === attached.bytes[index]),
  'One Redo did not restore the identical accepted terrain bake')
  results.push('A linked shared Ground excludes smoke and keeps ambient temperature in all eight occupied cells. The same cells contain smoke in the unobstructed bake. One Undo restores the previous bake and one Redo restores the exact terrain cache.')
  return redone
}

/** Compare the native raster, an independent optical equation, and the PNG. */
async function portableRaster(saved: Awaited<ReturnType<typeof readBake>>) {
  await openEditorFixture(saved.scene, fixtureId + '-reopened.chorono.json', () => findControl(fixtureId))
  const reopened = await readBake(await saveFractureEditorScene())
  assert(reopened.binding.assetId === saved.binding.assetId && reopened.bytes.length === saved.bytes.length
    && reopened.bytes.every((byte, index) => byte === saved.bytes[index]),
  'Portable save/reopen changed Smoke physics bytes or generation binding')
  const { peak, peakPoint } = measure(reopened.clip, 800)
  const outside: Point = [135, 140]
  const look = reopened.layer.gasLook
  const alpha = 1 - Math.exp(-(look?.extinctionM2Kg ?? 3) * (look?.depthM ?? .5) * peak)
  const expected = [...smokeColor.map(value => Math.round(255 + (value - 255) * alpha)), 255]
  assert(alpha > .15, 'Fixture needs visible nontrivial optical absorption')
  await seekEditorFixtureTimeline(check, 0, durationMs)
  await until(() => encode(fractureViewportSamples([peakPoint, outside])) === encode([white, white]), 'Reopened zero sample is not visually blank')
  await seekEditorFixtureTimeline(check, 800, durationMs)
  await until(() => {
    const [inside, background] = fractureViewportSamples([peakPoint, outside])
    return inside?.every((value, index) => Math.abs(value - expected[index]) <= 4) && encode(background) === encode(white)
  }, 'Smoke Canvas opacity did not match the independent Beer–Lambert probe')
  const viewport = fractureViewportSamples([peakPoint, outside])
  const png = await exportFractureEditorPng()
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(png)], { type: 'image/png' }))
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    const pixels = [peakPoint, outside].map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data))
    assert(pixels.every((sample, i) => sample.every((channel, j) => Math.abs(channel - viewport[i][j]) <= 2)),
      'Portable Smoke does not agree between editor Canvas and final image export')
  } finally { bitmap.close() }
  check.dataset.screenshotRequest = 'smoke-reopened-playback'
  await until(() => !check.dataset.screenshotRequest, 'Chrome did not capture portable Smoke')
  await seekEditorFixtureTimeline(check, 0, durationMs)
  await until(() => encode(fractureViewportSamples([peakPoint, outside])) === encode([white, white]), 'Backward Timeline scrub lost the raw held zero sample')
  results.push(`Save/Open retains exact CHGS2D01 bytes for 20×14 cells and 37 samples. The trusted 0→800→0 ms Timeline returns to a blank frame. At 800 ms the Canvas and PNG match the probe predicted with Beer–Lambert alpha ${alpha.toFixed(4)}.`)
}

async function run() {
  await setup(fixture())
  const cold = await emptyAndCold()
  const hot = await hotPlume(cold)
  const cached = await terrainAndHistory(hot)
  await portableRaster(cached)
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:640px'
check.innerHTML = '<button id="run">Run Smoke acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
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
