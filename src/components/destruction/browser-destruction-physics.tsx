import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { newCircleLayer, newRectLayer } from '@/lib/defaults'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import type { ChronoScene } from '@/lib/types'
import type { FractureRegionGeneration } from '@/lib/types/fracture'
import {
  clickDestructionButton, destructionButton, editorTabHost, exportFractureEditorPng, fractureSceneFixture, fractureTextureColors,
  fractureViewportSamples, openDestructionDock, saveFractureEditorScene, seekEditorFixtureTimeline, selectDestructionSource,
  texturedFractureSceneFixture,
} from './destructionBrowserHarness'

const results: string[] = []
const sceneId = 'f8-ball-and-wall'
const sourceId = 'texture-wall'
const ballId = 'f8-impact-ball'
const ballName = 'Impact ball'
const samples = [[270, 110], [348, 115], [270, 169], [351, 166]]
const impactCorrectionPx = 0.7404992595
const encode = (value: unknown) => JSON.stringify(value)
const near = (a: number, b: number, tolerance = 1e-5) => Math.abs(a - b) <= tolerance
const motionPreview = () => document.querySelector<HTMLElement>('section[aria-label="Physics simulation preview"]')
const evidence = () => motionPreview()?.querySelector('[aria-label="Fracture trigger evidence"]')?.textContent ?? ''

/** An image wall starts at x=260. A radius-10 ball starts at centre
 * x=90, y=140 and is configured later at 300 px/s without gravity/drag.
 * At 100 Hz it travels 3 px per tick and first crosses x=260 at tick 54. */
function inputScene(): ChronoScene {
  const base = texturedFractureSceneFixture(sceneId, { width: 120, height: 80 })
  const [image, ...layers] = base.layers
  const circle = newCircleLayer()
  return { ...base, layers: [
    { ...image, transform: { ...image.transform, x: 260, y: 100 } },
    ...layers,
    { ...circle, id: ballId, name: ballName, size: { width: 20, height: 20 },
      transform: { ...circle.transform, x: 80, y: 130, anchorX: 10, anchorY: 10 } },
  ] }
}

/** Drive native selector events instead of writing editor state. */
async function select(label: string, value: string) {
  const input = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
  assert(input && !input.disabled && Array.from(input.options).some(option => option.value === value),
    `Missing native option ${label} · ${value}`)
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await frames()
}

async function toggle(label: string, value: boolean) {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
  assert(input && !input.disabled, 'Missing native checkbox ' + label)
  if (input.checked !== value) input.click()
  await frames()
}

/** Geometry authoring and Physics Scene membership use the product's normal
 * docks. Bakes reuse the resulting fragment layers and their manifest. */
async function applyGeometry(timeline: ChronoScene['timelines']) {
  await openDestructionDock()
  await selectDestructionSource(sourceId)
  await select('Fracture pattern', 'grid')
  await setEditorNumber('Pattern columns', 2)
  await setEditorNumber('Pattern rows', 2)
  await clickDestructionButton('Preview')
  await until(() => destructionButton('Apply Fracture')?.disabled === false, 'Grid fracture geometry preview unavailable')
  await clickDestructionButton('Apply Fracture')
  await until(() => !!document.querySelector('[aria-label="Destruction"] [role="status"]')?.textContent?.includes('Fracture applied.'),
    'Geometry Apply did not finish')
  const scene = await inspectEditorScene()
  const generation = scene.physics?.fractureGenerations?.[0]
  assert(generation?.schemaVersion === 2 && generation.fragments.length === 4
    && generation.fragments.every(fragment => near(fragment.areaPx2, 2400)), 'Expected four existing 2,400 px² Grid fragments')
  assert(encode(scene.timelines) === encode(timeline) && !scene.physics?.rigidBakes.length,
    'Applying geometry wrote simulation tracks')
  return generation
}

async function authorWorld(generationId: string) {
  await selectEditorTab(editorTabHost, 'physicsSimulations')
  await clickEditorControl('Create Physics Scene')
  await select('Layer to add as physics body', ballId)
  await select('New physics body role', 'dynamic')
  await clickEditorControl('Add Body')
  await clickEditorControl('Edit physics body ' + ballName)
  await setEditorNumber('Velocity X (px/s)', 300)
  await setEditorNumber('Air friction', 0)
  await setEditorNumber('Solver step (Hz)', 100)
  await setEditorNumber('Bake samples (FPS)', 20)
  await setEditorNumber('Gravity Y (m/s²)', 0)
  const scene = await inspectEditorScene()
  const world = scene.physics?.world
  assert(world?.bodies.length === 1 && world.bodies[0].layerId === ballId
    && world.bodies[0].initialVelocityPxPerSecond.x === 300 && world.bodies[0].material.airFriction === 0
    && world.settings?.stepHz === 100 && world.settings.sampleFps === 20 && world.settings.gravityY === 0,
  'Editor Physics Scene did not keep the explicit circle and exact timing/force settings')
  await openDestructionDock()
  await clickEditorControl('Fracture Physics')
  await select('Applied fracture', generationId)
  return scene
}

async function previewPhysics() {
  await clickEditorControl('Physics Preview')
  await until(() => !!motionPreview() && findControl('Apply Bake')?.disabled === false,
    'Native fracture physics preview did not finish')
}

/** Drive the production physics preview time slider in milliseconds. */
async function seekPhysics(timeMs: number) {
  await frames(4)
  const slider = motionPreview()?.querySelector<HTMLInputElement>('input[aria-label="Physics preview time"]')
  assert(slider, 'The native fracture preview is missing its time control')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(timeMs))
  slider.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await until(() => Number(motionPreview()?.dataset.physicsPreviewTime) === timeMs,
    `Physics scrub did not retain requested ${timeMs} ms. Range currently reports ${slider.value} ms.`)
}

function previewOrigin(id: string) {
  const shape = motionPreview()?.querySelector(`[data-physics-body-id="rigid:${CSS.escape(id)}"]`)
  const transform = shape?.getAttribute('transform') ?? shape?.closest('g[transform]')?.getAttribute('transform') ?? ''
  const match = /translate\(([^ ]+) ([^)]+)\)/.exec(transform)
  assert(match, 'No preview body pose for ' + id)
  return { x: Number(match[1]), y: Number(match[2]) }
}

function restingPoints(generation: FractureRegionGeneration) {
  return generation.fragments.map(fragment => ({
    id: fragment.id, x: 260 + fragment.centroidPx.x, y: 100 + fragment.centroidPx.y,
  }))
}

function assertRest(generation: FractureRegionGeneration, context: string) {
  for (const { id, x, y } of restingPoints(generation)) {
    const origin = previewOrigin(id)
    assert(near(origin.x, x) && near(origin.y, y), context + ' unexpectedly moved ' + id)
  }
}

async function radialImpulse() {
  await toggle('Explosion', true)
  await setEditorNumber('Center X (px)', 310)
  await setEditorNumber('Center Y (px)', 120)
  await setEditorNumber('Radius (px)', 35)
  await setEditorNumber('Impulse (N·s)', 12)
  await setEditorNumber('Falloff (power)', 1)
}

/** Exercise exact off-grid timing before any contact. The only piece in the
 * impulse radius is centred at (290,120), 20 px from the impulse origin. */
async function timedPreview(generation: FractureRegionGeneration, source: ChronoScene) {
  await select('Fracture trigger', 'time')
  await setEditorNumber('Trigger time (ms)', 230)
  await radialImpulse()
  await previewPhysics()
  assert(evidence().includes('230 ms · tick 23'), 'Timed event was rounded onto its 50 ms regular sample grid')
  await seekPhysics(229)
  assertRest(generation, 'Before the timed topology event')
  await seekPhysics(230)
  assertRest(generation, 'At the exact timed topology event')
  await seekPhysics(240)
  for (const piece of restingPoints(generation)) {
    const origin = previewOrigin(piece.id)
    const affected = piece.x === 290 && piece.y === 120
    assert(affected ? origin.x < piece.x - .1 && near(origin.y, piece.y, .01)
      : near(origin.x, piece.x, .01) && near(origin.y, piece.y, .01),
    'Timed explosion reached a fragment outside the 35 px radius or failed to move the inside fragment')
  }
  await clickEditorControl('Discard preview')
  assert(encode(await inspectEditorScene()) === encode(source), 'Timed simulation discard altered source or Timeline')
  results.push('Timed Preview at exact solver tick 23 leaves the wall fixed through 230 ms. At 240 ms only the fragment inside the 35 px explosion radius has moved. Discard preserves source.')
}

/** A weak bonded 2×2 plate has four adjacent pairs. Native impact records one
 * rupture at the left seam. Scrub the actual applied bake to see the same
 * authored bond change from intact to broken without a live worker. */
async function bondedImpact(source: ChronoScene) {
  await select('Fracture trigger', 'impact')
  await toggle('Impact collider: ' + ballName, true)
  await setEditorNumber('Minimum impact speed (px/s)', 200)
  await toggle('Explosion', false)
  await toggle('Bonds', true)
  await setEditorNumber('Impulse strength (solver units)', .001)
  await setEditorNumber('Damage threshold (damage)', .001)
  await setEditorNumber('Speed contribution (ratio)', 1)
  await setEditorNumber('Bond variation (ratio)', 0)
  await setEditorNumber('Bond seed (integer)', 1)
  await previewPhysics()
  const cluster = () => document.querySelector<HTMLElement>('section[aria-label="Bonded cluster"]')
  assert(cluster()?.textContent?.includes('1 broken') && cluster()?.textContent?.includes('540 ms'),
    'Bonded preview did not report one break at the off-grid strike')
  await clickEditorControl('Apply Bake')
  await until(() => !!document.querySelector('[aria-label="Applied physics bakes"]'), 'Bonded bake did not open its inspector')
  const applied = await inspectEditorScene()
  const record = applied.physics?.rigidBakes[0]
  const breaks = record?.recipe.fractureBondBreakEvents
  assert(record && breaks?.length === 1 && breaks[0].tick === 54 && breaks[0].timeMs === 540
    && breaks[0].reason === 'impulse' && record.recipe.fractureClusters?.[0].graph.bonds.length === 4
    && cluster()?.textContent?.includes('1 broken') && cluster()?.textContent?.includes('540 ms'),
  'The inspector and saved record disagree about the committed bond break')
  assert(encode(applied.physics?.fractureGenerations) === encode(source.physics?.fractureGenerations),
    'Bonded bake changed the existing fracture generation')
  await select('Fracture overlay bake', record.id)
  await toggle('Show on Canvas', true)
  const overlay = () => document.querySelector<SVGSVGElement>(`[data-testid="physics-viewport-overlay"][data-record-id="${CSS.escape(record.id)}"]`)
  const bond = () => overlay()?.querySelector(`[data-bond-id="${CSS.escape(breaks[0].bondId)}"]`)
  await seekEditorFixtureTimeline(check, 500)
  await until(() => bond()?.querySelector('title')?.textContent?.startsWith('intact ·')
    && overlay()?.querySelectorAll('[data-bond-id]').length === 4,
  'Canvas did not draw the intact graph before the strike')
  check.dataset.screenshotRequest = 'bond-intact-canvas'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture intact bond diagnostics')
  await seekEditorFixtureTimeline(check, 600)
  await until(() => bond()?.querySelector('title')?.textContent?.startsWith('broken ·')
    && bond()?.querySelector('line')?.getAttribute('stroke-dasharray') === '3 4',
  'Canvas did not draw the exact broken bond after the strike')
  check.dataset.screenshotRequest = 'bond-broken-canvas'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture broken bond diagnostics')
  const withBonds = await exportFractureEditorPng()
  await toggle('Show on Canvas', false)
  assert(!overlay(), 'Disabling Canvas diagnostics left the bond overlay visible')
  const withoutBonds = await exportFractureEditorPng()
  assert(withBonds.length === withoutBonds.length && withBonds.every((byte, i) => byte === withoutBonds[i]),
    'Bond diagnostics leaked into real PNG output')
  await clickEditorControl('↶')
  assert(encode(await inspectEditorScene()) === encode(source), 'One Undo did not restore the original pre-bonded scene')
  await toggle('Bonds', false)
  await toggle('Explosion', true)
  results.push(`One of four bonds breaks on the qualifying tick 54. Preview and Apply’s inspector agree, and trusted Canvas Timeline scrubs show the same bond intact at 500 ms and broken at 600 ms. All ${withBonds.length} exported PNG bytes match with diagnostics on and off.`)
}

async function impactPreview(generation: FractureRegionGeneration, source: ChronoScene) {
  await select('Fracture trigger', 'impact')
  await toggle('Impact collider: ' + ballName, true)
  await setEditorNumber('Minimum impact speed (px/s)', 800)
  await previewPhysics()
  assert(evidence().includes('No qualifying impact'), 'An impact below threshold triggered the wall')
  await seekPhysics(900)
  assertRest(generation, 'After an unqualified impact')
  await setEditorNumber('Minimum impact speed (px/s)', 200)
  await until(() => !motionPreview() && findControl('Apply Bake')?.disabled !== false, 'Threshold change retained old Physics Preview')
  await previewPhysics()
  assert(evidence().includes('540 ms · tick 54') && evidence().includes('300 px/s'),
    'Impact must report exact normalized collider speed and independently expected tick · ' + evidence())
  await seekPhysics(539)
  assertRest(generation, 'Before the qualifying impact')
  await seekPhysics(540)
  for (const { id, x, y } of restingPoints(generation)) {
    const origin = previewOrigin(id)
    assert(near(origin.x, x + impactCorrectionPx) && near(origin.y, y),
      'The exact impact pose lost the solver correction for ' + id)
  }
  check.dataset.screenshotRequest = 'impact-physics-preview'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture the live physics preview')
  assert(encode(await inspectEditorScene()) === encode(source), 'Physics Preview wrote source or Timeline')
  results.push('300 px/s impact does not trigger at threshold 800. At threshold 200 it qualifies at off-grid tick 54 (540 ms). The wall stays fixed before the impact and keeps the exact 0.740499 px solver correction at that tick.')
}

/** Check Bake/Undo/Reopen and seek the real timeline on the portable scene.
 * evaluateSceneFrame has only saved tracks and no running solver to consult. */
async function playback(generation: FractureRegionGeneration, before: ChronoScene) {
  await clickEditorControl('Apply Bake')
  const saved = await saveFractureEditorScene()
  const bake = saved.physics?.rigidBakes[0]
  const event = bake?.recipe.fractureEvents?.[0]
  assert(bake?.recipe.appliedFracture?.generationId === generation.generationId && bake.sampleCount === 21
    && event?.tick === 54 && event.timeMs === 540 && event.realization?.contactBodyId === 'rigid:' + ballId,
  'Apply did not retain the exact realized impact alongside the regular portable sample count')
  assert(encode(saved.layers) === encode(before.layers) && encode(saved.physics?.fractureGenerations) === encode(before.physics?.fractureGenerations),
    'Physics Bake recreated, changed or acquired ownership over the already applied geometry')
  assert(!bake.generatedLayers?.length && !bake.fractureGeneration && !bake.fractureGenerations?.length,
    'Geometry should remain document-owned')
  const nearPiece = restingPoints(generation).find(piece => piece.x === 290 && piece.y === 120)
  assert(nearPiece, 'Missing in-radius fragment')
  const target = 'layers.' + nearPiece.id + '.transform.x'
  const track = saved.timelines[0].tracks.find(candidate => candidate.target === target)
  const authored = saved.layers.find(layer => layer.id === nearPiece.id)?.transform.x
  assert(track?.keyframes.some(key => key.timeMs === 540) && authored !== undefined
    && evaluateSceneFrame(saved, 539).overrides.get(target) === authored
    && near(Number(evaluateSceneFrame(saved, 540).overrides.get(target)), authored + impactCorrectionPx)
    && Math.abs(Number(evaluateSceneFrame(saved, 850).overrides.get(target)) - authored) > 2,
  'Native baked playback lost the off-grid key or began before the actual impact')
  assert(encode(saved.timelines[0].tracks.find(item => item.target === 'layers.reference.opacity'))
    === encode(before.timelines[0].tracks.find(item => item.target === 'layers.reference.opacity')),
  'Bake changed an unrelated authored Timeline track')

  await clickEditorControl('↶')
  assert(encode(await inspectEditorScene()) === encode(before), 'Physics Bake did not undo atomically back to the authored geometry')
  await clickEditorControl('↷')
  const redone = await inspectEditorScene()
  assert(encode(redone.physics) === encode(saved.physics) && encode(redone.timelines) === encode(saved.timelines),
    'Redo did not restore the previously authored bake and exact tracks')
  await openEditorFixture(fractureSceneFixture('f8-scratch', { ...newRectLayer(), id: 'other' }),
    'f8-scratch.chorono.json', () => findControl('f8-scratch'))
  await openEditorFixture(saved, 'f8-reopened.chorono.json', () => findControl(sceneId))
  const reopened = await inspectEditorScene()
  assert(encode(reopened.physics) === encode(saved.physics) && encode(reopened.timelines) === encode(saved.timelines),
    'Save Scene JSON and reopen changed exact bake metadata or tracks')
  assert(!motionPreview(), 'Portable scene reopened a live solver preview')
  await seekEditorFixtureTimeline(check, 0)
  await until(() => encode(fractureViewportSamples(samples)) === encode(fractureTextureColors), 'Reopened first frame did not render intact texture')
  await seekEditorFixtureTimeline(check, 850)
  await until(() => encode(fractureViewportSamples([samples[0]])) !== encode([fractureTextureColors[0]]),
    'Reopened solver-free Timeline scrub did not move the textured fragment')
  results.push('One Apply publishes editable motion keys at the verified off-grid tick and preserves the existing geometry. One Undo/Redo and native Save/reopen preserve the bake. Trusted Timeline clicks render motion without resimulation.')
}

async function run() {
  const input = inputScene()
  await openEditorFixture(input, sceneId + '.chorono.json', () => findControl(sceneId))
  const generation = await applyGeometry(input.timelines)
  const physics = await authorWorld(generation.generationId)
  results.push('Native Geometry Apply only creates four existing fragments. The circle, gravity and solver/sampling settings come from the explicit Physics Scene.')
  await timedPreview(generation, physics)
  await bondedImpact(physics)
  await impactPreview(generation, physics)
  await playback(generation, physics)
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:620px'
check.innerHTML = '<button id="run">Run fracture physics acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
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
