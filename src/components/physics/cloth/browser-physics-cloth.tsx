import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import {
  editorTabHost, fractureCompositionClient, fractureSceneFixture, fractureTextureColors, fractureViewportSamples,
  requestFracturePointer, saveFractureEditorScene, seekEditorFixtureTimeline, texturedFractureSceneFixture,
} from '@/components/destruction/destructionBrowserHarness'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { newRectLayer } from '@/lib/defaults'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d'
import { setMesh2DTexture } from '@/lib/mesh2d/Mesh2DAuthoring'
import { MeshDeformationBinaryCodec, type MeshDeformationClip } from '@/lib/mesh2d/deformation'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import type { ChronoScene, Layer } from '@/lib/types'
import type { Mesh2DGeometry } from '@/lib/types/mesh2d'

const results: string[] = []
const fixtureId = 'g2-cloth-physics'
const clothId = 'g2-textured-mesh'
const pinActorId = 'reference'
const groundId = 'g2-cloth-ground'
const windId = 'g2-cloth-wind'
const dimensions = { width: 160, height: 100, columns: 8, rows: 5 }
const durationMs = 1200
const groundY = 112
const radiusPx = 2
const lastTopVertex = dimensions.columns
const pins = ['grid:0:0', 'grid:0:8']
const textureTriangles = [[1, 1], [1, 6], [3, 1], [4, 6]]
const encode = (value: unknown) => JSON.stringify(value)
const near = (a: number, b: number, tolerance = .002) => Math.abs(a - b) <= tolerance
const panel = () => document.querySelector<HTMLElement>('[aria-label="Cloth simulation"]')
const outline = () => document.querySelector<SVGPathElement>('[data-cloth-preview-outline]')
const timeReadout = () => document.querySelector<HTMLElement>('[data-cloth-preview-time]')

/** Prepare an ordinary, editable structured mesh with identity source-to-
 * composition matrix, asymmetric texture, and unlinked Physics helpers. */
function fixture(): ChronoScene {
  const base = texturedFractureSceneFixture(fixtureId, dimensions)
  const mesh = newStructuredGridMesh2DLayer()
  const authored = setMesh2DTexture({
    ...mesh, id: clothId, name: 'Four-tone cloth source', size: { width: dimensions.width, height: dimensions.height },
    transform: { ...mesh.transform, x: 0, y: 0, anchorX: 0, anchorY: 0 },
    mesh2d: new StructuredGridMesh2DGenerator().generate(dimensions),
  }, 'four-tones', 'nearest')
  return {
    ...base, composition: { ...base.composition, durationMs }, layers: [authored, ...base.layers.slice(1)],
    editorGuides: { version: 1, guides: [], helpers: [
      { id: groundId, kind: 'ground', points: [{ x: -40, y: groundY }, { x: 500, y: groundY + 30 }] },
      { id: windId, kind: 'wind', points: [{ x: 350, y: 150 }, { x: 420, y: 150 }], physics: { magnitude: 3 } },
    ] },
    timelines: base.timelines.map(timeline => ({
      ...timeline, durationMs, layerIds: timeline.layerIds?.map(id => id === 'texture-wall' ? clothId : id),
      tracks: [...timeline.tracks, {
        target: `layers.${pinActorId}.transform.x`,
        keyframes: [
          { id: 'cloth-actor-start', timeMs: 0, value: 500, easing: { type: 'linear' as const } },
          { id: 'cloth-actor-end', timeMs: durationMs, value: 524, easing: { type: 'linear' as const } },
        ],
      }],
    })),
  }
}

function mesh(scene: ChronoScene): Layer & { mesh2d: NonNullable<Layer['mesh2d']> } {
  const layer = scene.layers.find(item => item.id === clothId)
  assert(layer?.type === 'mesh2d' && layer.mesh2d, 'The original textured Mesh2D disappeared')
  return { ...layer, mesh2d: layer.mesh2d }
}

/** One known face in each UV quadrant. A face centroid is away from mesh
 * seams, so the actual Canvas must sample its opaque original color. */
function materialPoints(geometry: Mesh2DGeometry, positions: ArrayLike<number>) {
  return textureTriangles.map(([row, column]) => {
    const start = (row * dimensions.columns + column) * 6
    const indices = geometry.topology.triangleIndices.slice(start, start + 3)
    return [0, 1].map(axis => indices.reduce((sum, index) => sum + positions[index * 2 + axis], 0) / 3)
  })
}

async function select(label: string, value: string) {
  const input = document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
  assert(input && !input.disabled && Array.from(input.options).some(option => option.value === value),
    `Missing native option ${label} · ${value}`)
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await frames()
}

async function solverTab(name: 'Rigid' | 'Cloth') {
  const tab = Array.from(document.querySelectorAll<HTMLButtonElement>('[aria-label="Physics solver"] [role="tab"]'))
    .find(button => button.textContent?.trim() === name)
  assert(tab, 'Missing Physics Scene solver tab ' + name)
  tab.click()
  await frames()
}

async function toggleHelper(label: string, state: boolean) {
  const helper = Array.from(document.querySelectorAll<HTMLLabelElement>('label'))
    .find(control => control.textContent?.trim() === label)?.querySelector<HTMLInputElement>('input[type=checkbox]')
  assert(helper && !helper.disabled, 'Missing shared Physics helper ' + label)
  if (helper.checked !== state) helper.click()
  await frames()
}

/** Select the mesh through a real native click, then use the Cloth source
 * command and existing world controls instead of manufacturing simulation state. */
async function setup(initial: ChronoScene) {
  const topology = mesh(initial).mesh2d.geometry
  await until(() => encode(fractureViewportSamples(materialPoints(topology, topology.positions))) === encode(fractureTextureColors),
    'Original structured mesh did not render the four reference colors')
  await requestFracturePointer(check, fractureCompositionClient(45, 37))
  await selectEditorTab(editorTabHost, 'physicsSimulations')
  await solverTab('Cloth')
  await clickEditorControl('Create Physics Scene')
  await clickEditorControl('Add Selected Mesh')
  await until(() => !!panel()?.querySelector<HTMLSelectElement>('select[aria-label="Cloth source"]')?.value,
    'Native Add Selected Mesh did not register the Cloth')
  await select('Cloth pin preset', 'topCorners')
  await setEditorNumber('Cloth Surface Density', 1)
  await setEditorNumber('Cloth Stretch Compliance', .01)
  await setEditorNumber('Cloth Shear Compliance', .02)
  await setEditorNumber('Cloth Bend Compliance', .04)
  await setEditorNumber('Cloth Damping', 2)
  await setEditorNumber('Cloth Iterations', 22)
  await setEditorNumber('Cloth Collision Radius', radiusPx)
  await solverTab('Rigid')
  await setEditorNumber('Solver step (Hz)', 120)
  await setEditorNumber('Bake samples (FPS)', 30)
  await setEditorNumber('Gravity Y (m/s²)', 9.81)
  await setEditorNumber('Pixels per metre', 100)
  await toggleHelper(`Ground · -40, ${groundY} px`, true)
  await solverTab('Cloth')
  const scene = await inspectEditorScene()
  const world = scene.physics?.world
  assert(world?.cloths?.length === 1 && world.cloths[0].layerId === clothId && world.helperIds?.includes(groundId)
    && encode(mesh(scene).mesh2d.pins?.vertexIds) === encode(pins),
  'Physics membership or native top-corner pins do not reference the exact source mesh')
  assert(encode(mesh(scene).mesh2d.geometry) === encode(topology)
    && encode(mesh(scene).mesh2d.appearance) === encode(mesh(initial).mesh2d.appearance)
    && encode(scene.timelines) === encode(initial.timelines),
  'Cloth setup changed the mesh texture, UVs, geometry or unrelated Timeline key')
  results.push('Native Canvas selection and Add Selected Mesh register the existing textured 8×5 grid. Top-corner pins use its original stable IDs and leave material, UVs, topology and Timeline untouched.')
}

async function preview() {
  await clickEditorControl('Cloth Preview')
  await until(() => !!outline() && findControl('Apply Cloth Bake')?.disabled === false
    || !!panel()?.querySelector('[role="alert"]'), 'Cloth Worker preview did not return')
  assert(outline() && findControl('Apply Cloth Bake')?.disabled === false,
    'Cloth Worker preview failed · ' + panel()?.textContent)
}

async function seekPreview(timeMs: number) {
  await frames(4)
  const slider = panel()?.querySelector<HTMLInputElement>('input[aria-label="Cloth preview time"]')
  assert(slider, 'Missing native Cloth preview time control')
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(timeMs))
  slider.dispatchEvent(new InputEvent('input', { bubbles: true }))
  await until(() => Number(timeReadout()?.dataset.clothPreviewTime) === timeMs, 'Cloth preview did not scrub to the requested millisecond')
}

function pointsOnOutline() {
  return Array.from((outline()?.getAttribute('d') ?? '').matchAll(/[ML]\s*([+\-\d.eE]+)[,\s]+([+\-\d.eE]+)/g),
    match => ({ x: Number(match[1]), y: Number(match[2]) }))
}

async function stale(message: string) {
  await until(() => panel()?.textContent?.includes('Stale preview') && !outline() && findControl('Apply Cloth Bake')?.disabled, message)
}

/** Check that detached preview/discard stay source-pure, then invalidate a
 * real ready result via the shared Wind helper and a native topology-pin edit. */
async function previewAndStale() {
  const before = await inspectEditorScene()
  await preview()
  await seekPreview(600)
  const plain = pointsOnOutline()
  assert(plain.length > 10 && plain.every(point => Number.isFinite(point.x) && Number.isFinite(point.y)),
    'Preview did not expose the deformed outline')
  assert(document.querySelector('[data-cloth-preview-triangles]'), 'Cloth preview omitted original solver topology')
  const displayedPins = Array.from(document.querySelectorAll<SVGCircleElement>('[data-cloth-preview-pin]'))
  assert(encode(displayedPins.map(pin => pin.dataset.clothPreviewPin)) === encode(pins)
    && displayedPins.every((pin, index) => Number(pin.getAttribute('cx')) === index * dimensions.width
      && Number(pin.getAttribute('cy')) === 0),
  'Native Cloth preview misplaced one of the two fixed pin markers')
  assert(encode(await inspectEditorScene()) === encode(before), 'Cloth preview altered authored data')
  await clickEditorControl('Discard Cloth Preview')
  assert(!outline() && encode(await inspectEditorScene()) === encode(before), 'Discard altered source or left the preview active')
  await preview()
  await seekPreview(600)
  assert(encode(pointsOnOutline()) === encode(plain), 'Identical source did not repeat the same Cloth preview')

  await solverTab('Rigid')
  await toggleHelper('Wind · 350, 150 px', true)
  await solverTab('Cloth')
  await stale('Native Wind membership did not invalidate the old preview')
  assert((await inspectEditorScene()).physics?.world?.helperIds?.includes(windId), 'Wind did not link its exact helper identity')
  await preview()
  await seekPreview(600)
  const blown = pointsOnOutline()
  assert(blown.length === plain.length, 'Wind changed the fixed topology')
  const meanDx = blown.reduce((sum, point, i) => sum + point.x - plain[i].x, 0) / blown.length
  assert(meanDx > .2, 'The +X Wind did not move the Cloth outline eastward')
  outline()?.scrollIntoView({ block: 'nearest' })
  check.dataset.screenshotRequest = 'cloth-wind-preview'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture Cloth preview')
  await select('Cloth pin preset', 'topEdge')
  await stale('Changing stable pinned vertices did not invalidate the old preview')
  const edited = await inspectEditorScene()
  assert(mesh(edited).mesh2d.pins?.vertexIds.length === 9, 'Top Edge did not include all nine top vertices')
  await select('Cloth pin preset', 'topCorners')
  results.push(`Preview and Discard leave the source unchanged. Adding Wind invalidates the prior result and moves the outline ${meanDx.toFixed(3)} px east on average at 600 ms. Changing from two corner pins to the nine-vertex top edge also blocks Apply until a new preview.`)
}

/** Decode the actual saved deformation asset, retaining the source topology
 * and original vertex order as a separately validated native playback input. */
async function readBake(scene: ChronoScene): Promise<MeshDeformationClip> {
  const data = mesh(scene).mesh2d
  const binding = data.deformation
  const asset = scene.assets.find(candidate => candidate.id === binding?.assetId)
  assert(binding?.sourceRecipeHash && asset?.type === 'meshDeformation' && asset.url.startsWith('data:'),
    'Save Scene JSON omitted the managed portable Cloth asset')
  const buffer = await (await fetch(asset.url)).arrayBuffer()
  assert(new TextDecoder().decode(buffer.slice(0, 8)) === 'CHMD2D01', 'Cloth did not use the shared binary codec')
  const clip = new MeshDeformationBinaryCodec().decode(buffer)
  assert(clip.vertexCount === 54 && clip.sampleCount === 37 && clip.durationMs === durationMs && clip.componentCount === 2
    && clip.sourceRecipeHash === binding.sourceRecipeHash && clip.topologyHash === data.geometry.topology.topologyHash,
  'Cloth clip dimensions, topology or source identity do not match the native authoring')
  assert(encode(Array.from(clip.samplePositions(0))) === encode(data.geometry.positions),
    'Cloth sample zero did not preserve the original vertex order and rest pose')
  return clip
}

/** The configured radius gives a maximum centre Y of groundY − radiusPx.
 * The grid's structural edges are 20 px horizontally and vertically at rest. */
function measureContact(clip: MeshDeformationClip, geometry: Mesh2DGeometry) {
  let maxY = -Infinity
  let maxStretch = 0
  const vertexColumns = dimensions.columns + 1
  for (const time of Array.from(clip.sampleTimes())) {
    const pose = clip.samplePositions(time)
    assert(pose[0] === 0 && pose[1] === 0 && pose[lastTopVertex * 2] === dimensions.width
      && pose[lastTopVertex * 2 + 1] === 0, 'A fixed corner moved under Wind or Gravity')
    for (let offset = 1; offset < pose.length; offset += 2) maxY = Math.max(maxY, pose[offset])
    const edgeLength = (a: number, b: number) => Math.hypot(pose[a * 2] - pose[b * 2], pose[a * 2 + 1] - pose[b * 2 + 1])
    for (let i = 0; i < clip.vertexCount; i++) {
      if (i % vertexColumns < dimensions.columns) maxStretch = Math.max(maxStretch, edgeLength(i, i + 1) - 20)
      if (i < clip.vertexCount - vertexColumns) maxStretch = Math.max(maxStretch, edgeLength(i, i + vertexColumns) - 20)
    }
    const triangles = geometry.topology.triangleIndices
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i] * 2, b = triangles[i + 1] * 2, c = triangles[i + 2] * 2
      const twiceArea = (pose[b] - pose[a]) * (pose[c + 1] - pose[a + 1]) - (pose[b + 1] - pose[a + 1]) * (pose[c] - pose[a])
      assert(twiceArea > 0, 'The configured fixture inverted a triangle and could not keep its visible UV material')
    }
  }
  assert(near(maxY, groundY - radiusPx, .02),
    `Cloth should reach the shared Ground without penetration. Maximum Y was ${maxY.toFixed(4)} px.`)
  assert(maxStretch <= 6.5, `Maximum structural edge stretch ${maxStretch.toFixed(3)} px exceeds this fixture's 6.5 px acceptance bound`)
  return { maxY, maxStretch }
}

/** Apply, inspect authored invariants, test one Undo/Redo and reopen a real
 * Save Scene JSON. Sample four known textures at moved barycentres on Canvas. */
async function applyAndPlayback() {
  const before = await inspectEditorScene()
  await preview()
  await clickEditorControl('Apply Cloth Bake')
  await until(() => !!findControl('Clear Cloth Bake'), 'Native Cloth Apply did not publish the deformation binding')
  const applied = await saveFractureEditorScene()
  const data = mesh(applied).mesh2d
  const original = mesh(before).mesh2d
  assert(encode(data.geometry) === encode(original.geometry) && encode(data.pins) === encode(original.pins)
    && encode(data.appearance) === encode(original.appearance) && encode(applied.timelines) === encode(before.timelines)
    && encode(applied.physics) === encode(before.physics),
  'Native Cloth Apply rewrote vertex IDs, UVs, material, pin settings or Timeline')
  const clip = await readBake(applied)
  const { maxY, maxStretch } = measureContact(clip, original.geometry)
  await clickEditorControl('↶')
  assert(encode(await inspectEditorScene()) === encode(before), 'One Undo did not remove the Cloth bake and restore the exact setup')
  await clickEditorControl('↷')
  const redone = await saveFractureEditorScene()
  const redoClip = await readBake(redone)
  assert(encode(Array.from(redoClip.packedPositions())) === encode(Array.from(clip.packedPositions())),
    'Redo returned different deformation bytes')

  await openEditorFixture(fractureSceneFixture('g2-scratch', newRectLayer()), 'g2-scratch.chorono.json', () => findControl('g2-scratch'))
  await openEditorFixture(redone, 'g2-cloth-reopened.chorono.json', () => findControl(fixtureId))
  assert(!outline(), 'Portable Cloth playback restarted its simulation worker')
  const reopened = await saveFractureEditorScene()
  const savedClip = await readBake(reopened)
  assert(encode(Array.from(savedClip.packedPositions())) === encode(Array.from(clip.packedPositions()))
    && encode(mesh(reopened).mesh2d.geometry) === encode(original.geometry), 'Native reopen changed Cloth mesh or cached samples')
  const rest = materialPoints(original.geometry, original.geometry.positions)
  const moved = materialPoints(original.geometry, savedClip.samplePositions(800))
  assert(moved.some(([x, y], index) => Math.hypot(x - rest[index][0], y - rest[index][1]) > 1),
    'The baked sample did not move any measured material point')
  await seekEditorFixtureTimeline(check, 0, durationMs)
  await until(() => encode(fractureViewportSamples(rest)) === encode(fractureTextureColors), 'Reopened Canvas lost the original colors at time zero')
  await seekEditorFixtureTimeline(check, 800, durationMs)
  await until(() => encode(fractureViewportSamples(moved)) === encode(fractureTextureColors), 'Deformed Canvas lost one or more original UV colors')
  check.dataset.screenshotRequest = 'cloth-baked-playback'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture cached Cloth playback')
  await seekEditorFixtureTimeline(check, 0, durationMs)
  await until(() => encode(fractureViewportSamples(rest)) === encode(fractureTextureColors), 'Backward scrub did not restore the rest material')
  results.push(`Decoded CHMD2D01 keeps 54 vertices in their original order and 37 exact samples. Both corners stay fixed, there are no inverted triangles, and 20 px structural edges stretch at most ${maxStretch.toFixed(3)} px. Node radius ${radiusPx} px stops the cloth at y=${maxY.toFixed(3)} against Ground at y=${groundY}. Undo/Redo and save/reopen retain exact cache data; trusted 0→800→0 ms Timeline scrubs preserve all four rendered UV colors.`)
}

/** Attach both source pins to one independent actor. Its linear +24 px
 * translation over 1200 ms moves both by exactly +12 px at 600 ms. */
async function animatedPinTarget() {
  const previous = await inspectEditorScene()
  const previousBinding = mesh(previous).mesh2d.deformation
  assert(previousBinding, 'The fixed-pin bake is unavailable for replacement')
  await select('Cloth pin target', pinActorId)
  await until(() => panel()?.textContent?.includes('Baked playback is older than the Cloth source'),
    'Changing the pin target did not identify the previous bake as out of date')
  const edited = await inspectEditorScene()
  assert(encode(mesh(edited).mesh2d.deformation) === encode(previousBinding),
    'Changing the pin target discarded the previous applied playback')
  await preview()
  await seekPreview(600)
  const markers = Array.from(panel()?.querySelectorAll<SVGCircleElement>('[data-cloth-preview-pin]') ?? [])
  assert(encode(markers.map(marker => marker.dataset.clothPreviewPin)) === encode(pins)
    && markers.every((marker, index) => near(Number(marker.getAttribute('cx')), 12 + index * dimensions.width)
      && near(Number(marker.getAttribute('cy')), 0)),
  'Preview did not translate both stable pins by the exact actor delta')
  await clickEditorControl('Apply Cloth Bake')
  await until(() => panel()?.textContent?.includes('Baked playback is current'), 'Animated pin replacement did not apply')
  const applied = await saveFractureEditorScene()
  const cache = await readBake(applied)
  const frame = cache.samplePositions(600)
  assert(near(frame[0], 12) && near(frame[1], 0) && near(frame[lastTopVertex * 2], 172)
    && near(frame[lastTopVertex * 2 + 1], 0)
    && mesh(applied).mesh2d.deformation?.assetId !== previousBinding.assetId
    && encode(applied.timelines) === encode(previous.timelines),
  'Replacement Cloth cache lost the moving pin pose or changed the actor Timeline')
  results.push('A shared animated pin target moves both pins exactly +12 px at 600 ms and preserves their 160 px span. Old playback stays bound until Apply replaces it with a new cache; the original actor keys remain exact.')
}

async function run() {
  const initial = fixture()
  await openEditorFixture(initial, fixtureId + '.chorono.json', () => findControl(fixtureId))
  await setup(initial)
  await previewAndStale()
  await applyAndPlayback()
  await animatedPinTarget()
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:640px'
check.innerHTML = '<button id="run">Run Cloth acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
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
