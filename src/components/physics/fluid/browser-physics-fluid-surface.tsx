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

const fixtureId = 'g4-liquid-surface'
const results: string[] = []
const width = 640, height = 360, durationMs = 1200, separation = 24
const cyan = [56, 189, 248, 255], white = [255, 255, 255, 255]
const encode = (value: unknown) => JSON.stringify(value)
const panel = () => document.querySelector<HTMLElement>('[data-physics-liquid-panel]')
type Point = [number, number]

/** Apply one ordinary native Liquid bake for two known emitter-lattice centers. */
async function bake() {
  const art = newRectLayer()
  const fixture = fractureSceneFixture(fixtureId, {
    ...art, id: 'existing-g4-art', name: 'Unaffected artwork', transform: { ...art.transform, x: 570, y: 300 },
  })
  await openEditorFixture({
    ...fixture, composition: { ...fixture.composition, durationMs },
    timelines: fixture.timelines.map(timeline => ({ ...timeline, durationMs })),
  }, fixtureId + '.chorono.json', () => findControl(fixtureId))
  await selectEditorTab(editorTabHost, 'physicsSimulations')
  const tab = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Physics solver"] [role="tab"]'))
    .find(candidate => candidate.textContent?.trim() === 'Liquid')
  assert(tab, 'Missing native Liquid tab')
  tab.click()
  await frames()
  await clickEditorControl('Create Physics Scene')
  await clickEditorControl('Add Liquid')
  await setEditorNumber('Particle spacing', separation)
  await setEditorNumber('Initial particles', 2)
  await setEditorNumber('Particles per second', 0)
  await clickEditorControl('Preview Liquid')
  await until(() => !!panel()?.querySelector('[data-liquid-preview-particles]') && findControl('Apply Liquid Bake')?.disabled === false
    || !!panel()?.querySelector('[role="alert"]'), 'Native Liquid Worker did not return')
  assert(findControl('Apply Liquid Bake')?.disabled === false, 'Native preview failed · ' + panel()?.textContent)
  await clickEditorControl('Apply Liquid Bake')
  await until(() => panel()?.textContent?.includes('Baked playback is current'), 'Native Apply did not publish a liquid cache')
  return readBake(await saveFractureEditorScene())
}

/** Lift out the raw physics asset published by the editor's actual Save Scene JSON. */
async function readBake(scene: ChronoScene) {
  const layer = scene.layers.find(item => item.simulationOutput === 'liquid')
  const binding = layer?.fluidPlayback
  const asset = scene.assets.find(item => item.id === binding?.assetId)
  assert(layer && binding && asset?.type === 'fluidPlayback' && asset.url.startsWith('data:'),
    'The portable scene did not retain the raw Liquid cache')
  const bytes = await (await fetch(asset.url)).arrayBuffer()
  return { scene, layer, binding, bytes: new Uint8Array(bytes), clip: FluidPlaybackClip.decode(bytes) }
}

function changeSurface(active: boolean) {
  const checkbox = panel()?.querySelector<HTMLInputElement>('[type="checkbox"][aria-label="Metaball surface"]')
    ?? Array.from(panel()?.querySelectorAll<HTMLLabelElement>('label') ?? [])
      .find(item => item.textContent?.trim() === 'Metaball surface')?.querySelector<HTMLInputElement>('input[type=checkbox]')
  assert(checkbox && !checkbox.disabled, 'Missing native Metaball surface switch')
  if (checkbox.checked !== active) checkbox.click()
  return frames()
}

/** Particle centers are always read from raw world-meter playback. */
function pair(clip: FluidPlaybackClip, timeMs: number): { a: Point; b: Point; middle: Point } {
  const frame = clip.frameAt(timeMs)
  assert(frame.ids.length === 2 && frame.ids[0] === 1 && frame.ids[1] === 2, 'Expected the two original stable particle IDs')
  const p = Array.from(frame.positionsM, value => clip.header.pixelsPerMeter * value)
  return { a: [p[0], p[1]], b: [p[2], p[3]], middle: [(p[0] + p[2]) / 2, (p[1] + p[3]) / 2] }
}

function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a.length === b.length && a.every((value, i) => b[i] === value)
}

/** Full-resolution mask of the fixture's only cyan artwork. */
function exactCyanImageMask(image: ImageData) {
  const pixels = image.data
  const mask = new Uint8Array(image.width * image.height)
  let count = 0
  for (let index = 0; index < mask.length; index++) {
    const offset = index * 4
    if (pixels[offset] === cyan[0] && pixels[offset + 1] === cyan[1] && pixels[offset + 2] === cyan[2] && pixels[offset + 3] === cyan[3]) {
      mask[index] = 1
      count++
    }
  }
  return { mask, count }
}

function viewportMask() {
  const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="canvas-workspace"] canvas')
  const ctx = canvas?.getContext('2d')
  assert(canvas && ctx && canvas.width === width && canvas.height === height, 'Acceptance needs real composition-pixel Canvas dimensions')
  return exactCyanImageMask(ctx.getImageData(0, 0, width, height))
}

async function pngMask() {
  const bytes = await exportFractureEditorPng()
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: 'image/png' }))
  try {
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')!
    ctx.drawImage(bitmap, 0, 0)
    return { ...exactCyanImageMask(ctx.getImageData(0, 0, bitmap.width, bitmap.height)), bytes }
  } finally { bitmap.close() }
}

function changedPixels(a: Uint8Array, b: Uint8Array) {
  return a.reduce((count, value, index) => count + Number(value !== b[index]), 0)
}

/** Native Canvas and PNG can antialias the same contour differently. Any
 * coverage difference must remain inside one composition-pixel neighborhood. */
function agreesWithinOnePixel(a: Uint8Array, b: Uint8Array) {
  for (let index = 0; index < a.length; index++) {
    if (a[index] === b[index]) continue
    const reference = a[index] ? b : a
    const x = index % width, y = Math.floor(index / width)
    let neighboringFill = false
    for (let row = Math.max(0, y - 1); row <= Math.min(height - 1, y + 1); row++) {
      for (let column = Math.max(0, x - 1); column <= Math.min(width - 1, x + 1); column++) {
        if (reference[row * width + column]) neighboringFill = true
      }
    }
    if (!neighboringFill) return false
  }
  return true
}

function assertCacheUnchanged(before: Awaited<ReturnType<typeof readBake>>, after: Awaited<ReturnType<typeof readBake>>) {
  assert(encode(after.binding) === encode(before.binding) && sameBytes(after.bytes, before.bytes)
    && after.clip.header.recipeHash === before.clip.header.recipeHash
    && encode(after.scene.physics) === encode(before.scene.physics) && encode(after.scene.timelines) === encode(before.scene.timelines),
  'Changing Liquid surface appearance modified the baked cache, physical recipe, or Timeline')
}

/** Independent normalized 2D Poly6 field at the midpoint, using the spacing
 * from the native emitter fixture. At R=20 px it is approximately .9474. */
function midpointField(radius: number, distance = separation) {
  return 2 * (64 / 51) * (separation / radius) ** 2 * Math.max(0, 1 - (distance / 2 / radius) ** 2) ** 3
}

async function checkFusion(baked: Awaited<ReturnType<typeof readBake>>) {
  const { a, b, middle } = pair(baked.clip, 0)
  assert(Math.abs(b[0] - a[0] - separation) < .002 && Math.abs(b[1] - a[1]) < .002,
    'The two raw liquid centers did not have the expected 24 px horizontal separation')
  await until(() => encode(fractureViewportSamples([a, middle, b])) === encode([cyan, white, cyan]),
    'Original particle mode should leave a visible gap')
  await changeSurface(true)
  await setEditorNumber('Surface radius', 20)
  await setEditorNumber('Viewport cell', 1)
  await setEditorNumber('Final cell', 1)
  await setEditorNumber('Iso threshold', .65)
  await until(() => encode(fractureViewportSamples([a, middle, b])) === encode([cyan, cyan, cyan]),
    'Low iso threshold did not join the two independently expected metaball centers')
  check.dataset.screenshotRequest = 'liquid-metaball-fused'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture the merged surface')
  await setEditorNumber('Iso threshold', 1.2)
  await until(() => encode(fractureViewportSamples([a, middle, b])) === encode([cyan, white, cyan]),
    'High iso threshold did not reopen the midpoint gap without erasing the two surfaces')
  await clickEditorControl('↶')
  await until(() => encode(fractureViewportSamples([middle])) === encode([cyan]), 'Undo did not restore the fused shape')
  await clickEditorControl('↷')
  await until(() => encode(fractureViewportSamples([middle])) === encode([white]), 'Redo did not restore the separated shape')
  await setEditorNumber('Iso threshold', .65)
  const edge: Point = [a[0] - 8, a[1]]
  await until(() => encode(fractureViewportSamples([edge])) === encode([cyan]), 'Initial outside-lobe radius probe is wrong')
  await setEditorNumber('Surface radius', 32)
  await until(() => encode(fractureViewportSamples([edge])) === encode([white]), 'Changing the normalized surface radius did not move the outer contour')
  await setEditorNumber('Surface radius', 20)
  assertCacheUnchanged(baked, await readBake(await saveFractureEditorScene()))
  results.push(`Two native particles 24 px apart give an independently calculated midpoint field of ${midpointField(20).toFixed(6)} at radius 20 px. At iso .65 Canvas fuses the drops and at 1.2 it displays a gap. Undo/Redo restores the exact visible states and radius changes move the outside contour without replacing the physical cache.`)
}

async function distinctionBetweenProfiles() {
  const fineViewport = viewportMask(), finePng = await pngMask()
  assert(fineViewport.count > 300 && finePng.count > 300 && agreesWithinOnePixel(fineViewport.mask, finePng.mask),
    `At matching 1 px profiles the Canvas and PNG should share the same silhouette. Coverage ${fineViewport.count}/${finePng.count}.`)
  await setEditorNumber('Viewport cell', 8)
  const coarseViewport = viewportMask(), unchangedPng = await pngMask()
  const previewDelta = changedPixels(fineViewport.mask, coarseViewport.mask)
  assert(previewDelta >= 5 && sameBytes(finePng.bytes, unchangedPng.bytes),
    'Viewport cell did not independently change the displayed silhouette and preserve the fine PNG')
  await setEditorNumber('Final cell', 8)
  const unchangedViewport = viewportMask(), coarsePng = await pngMask()
  const exportDelta = changedPixels(unchangedPng.mask, coarsePng.mask)
  assert(exportDelta >= 5 && sameBytes(coarseViewport.mask, unchangedViewport.mask)
    && agreesWithinOnePixel(coarseViewport.mask, coarsePng.mask),
  'Final cell did not independently change the PNG while keeping the viewport mask')
  results.push(`Changing Viewport cell 1→8 changes ${previewDelta} opaque silhouette pixels and leaves the fine PNG unchanged. Changing Final cell 1→8 changes ${exportDelta} PNG silhouette pixels and preserves the displayed shape. At matching cells both render paths match within one composition pixel along the outline.`)
  await setEditorNumber('Viewport cell', 1)
  await setEditorNumber('Final cell', 1)
}

async function portableReplay(baked: Awaited<ReturnType<typeof readBake>>) {
  const accepted = await readBake(await saveFractureEditorScene())
  assert(encode(accepted.layer.fluidSurface) === encode({
    schemaVersion: 1, enabled: true, radiusPx: 20, threshold: .65, viewportCellPx: 1, finalCellPx: 1,
  }), 'Save Scene JSON did not retain the authored Metaball profile')
  assertCacheUnchanged(baked, accepted)
  await changeSurface(false)
  const middle = pair(accepted.clip, 0).middle
  await until(() => encode(fractureViewportSamples([middle])) === encode([white]), 'Switching back to particles did not restore the original gap')
  await changeSurface(true)
  await until(() => encode(fractureViewportSamples([middle])) === encode([cyan]), 'Metaball switch did not preserve its previous tuning')
  const original = await inspectEditorScene()
  assert(encode(original.layers.find(layer => layer.id === accepted.layer.id)?.fluidPlayback) === encode(accepted.binding),
    'Turning Metaball off and on changed its cache reference')

  await openEditorFixture(accepted.scene, fixtureId + '-reopened.chorono.json', () => findControl(fixtureId))
  const reopened = await readBake(await saveFractureEditorScene())
  assertCacheUnchanged(baked, reopened)
  assert(encode(reopened.layer.fluidSurface) === encode(accepted.layer.fluidSurface),
    'Portable reopen changed the authored Metaball profile')
  const late = pair(reopened.clip, 800)
  const lateGap = Math.hypot(late.b[0] - late.a[0], late.b[1] - late.a[1])
  const probePoints = [middle, late.a, late.middle, late.b]
  const initialColors = [cyan, white, white, white]
  assert(midpointField(20, lateGap) === 0 && Math.hypot(late.middle[0] - middle[0], late.middle[1] - middle[1]) > 40,
    'The independent late frame fixture requires a physical gap between the two cached centers')
  await seekEditorFixtureTimeline(check, 0, durationMs)
  await until(() => encode(fractureViewportSamples(probePoints)) === encode(initialColors), 'Reopened portable surface lost its first fused state')
  await seekEditorFixtureTimeline(check, 800, durationMs)
  await until(() => encode(fractureViewportSamples(probePoints)) === encode([white, cyan, white, cyan]), 'Reopened Liquid did not derive the later surface from cached positions')
  check.dataset.screenshotRequest = 'liquid-metaball-reopened'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture reopened Metaball playback')
  await seekEditorFixtureTimeline(check, 0, durationMs)
  await until(() => encode(fractureViewportSamples(probePoints)) === encode(initialColors), 'Backward scrub did not restore the earlier derived surface')
  results.push(`The native switch preserves tuning across off/on. Portable Save/Open, then trusted 0→800→0 Timeline scrubs restore the initial fusion and draw the two moved drops at their physical 800 ms centers, ${lateGap.toFixed(3)} px apart. The original cache bytes remain exact.`)
}

async function run() {
  const baked = await bake()
  await checkFusion(baked)
  await distinctionBetweenProfiles()
  await portableReplay(baked)
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:640px'
check.innerHTML = '<button id="run">Run Metaball acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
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
