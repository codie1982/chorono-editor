import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import { newRectLayer, newSplineLayerFromData } from '@/lib/defaults'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import { createLineSpline } from '@/lib/spline'
import type { ChronoScene, Layer } from '@/lib/types'
import type { FracturePoint2D, FractureRegionGeneration } from '@/lib/types/fracture'
import {
  clickDestructionButton, destructionButton, destructionPanel, exportFractureEditorPng, fractureCompositionClient,
  fractureSceneFixture, fractureTextureColors, fractureViewportSamples, openDestructionDock, requestFracturePointer,
  saveFractureEditorScene, selectDestructionSource, texturedFractureSceneFixture,
} from './destructionBrowserHarness'

const results: string[] = []
const encode = (value: unknown) => JSON.stringify(value)
const densitySource = 'f4-density-wall'
const densityGuide = 'f4-density-guide'
const interiorGuide = 'f4-open-interior'
const textureSource = 'texture-wall'
const cutTextureSamples = [[95, 67], [180, 65], [103, 114], [172, 112]]
const cutImage = { width: 120, height: 80 }
const candidate = () => Array.from(document.querySelectorAll<SVGPathElement>('[data-destruction-preview] path'))
const guidePath = (id: string) => document.querySelector<SVGPathElement>(
  `path[data-destruction-spline-guide="${CSS.escape(id)}"]`,
)

async function captureViewport(label: string) {
  check.dataset.screenshotRequest = label
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture the native viewport')
}

function splineLayer(id: string, name: string, from: FracturePoint2D, to: FracturePoint2D): Layer {
  return {
    ...newSplineLayerFromData(createLineSpline({ x1: from.x, y1: from.y, x2: to.x, y2: to.y }),
      { name, x: 0, y: 0 }),
    id, hidden: true,
  }
}

async function choose(label: string, value: string) {
  const select = destructionPanel()?.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
  assert(select && Array.from(select.options).some(option => option.value === value), 'Unavailable fracture option ' + label + ': ' + value)
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await frames()
}

async function toggle(label: string, enabled: boolean) {
  const toggle = destructionPanel()?.querySelector<HTMLInputElement | HTMLButtonElement>(`[aria-label="${label}"]`)
  assert(toggle && !toggle.disabled, 'Missing or disabled Spline guide toggle ' + label)
  const current = toggle instanceof HTMLInputElement ? toggle.checked : toggle.getAttribute('aria-pressed') === 'true'
  if (current !== enabled) toggle.click()
  await frames()
}

async function preview(count: number) {
  await clickDestructionButton('Preview')
  await until(() => destructionButton('Apply Fracture')?.disabled === false || destructionPanel()?.querySelector('[role="alert"]'),
    'Spline fracture preview did not complete')
  const parts = candidate()
  assert(parts.length === count, 'Unexpected realized part count · ' + destructionPanel()?.textContent)
  return parts.map(part => ({ id: part.dataset.destructionFragment, d: part.getAttribute('d') }))
}

async function apply() {
  await clickDestructionButton('Apply Fracture')
  await until(() => destructionPanel()?.textContent?.includes('Fracture applied.'), 'Apply did not finish')
  return saveFractureEditorScene()
}

function generation(scene: ChronoScene, id: string): FractureRegionGeneration {
  const record = scene.physics?.fractureGenerations?.find(item => item.source.ownerId === id)
  assert(record?.schemaVersion === 2 && record.geometryAuthoring, 'Applied fracture has no portable geometry manifest')
  return record
}

/** Normalize an SVG line independently of path traversal direction. Sample at
 * regular arc-length positions so a different starting end cannot fake shape. */
function measures(id: string, mode: 'density' | 'cut') {
  const path = guidePath(id)
  assert(path && path.getAttribute('data-guide-mode') === mode && path.getAttribute('data-guide-state') === 'prepared',
    'Missing prepared Spline guide for mode ' + mode)
  const length = path.getTotalLength()
  const points = Array.from({ length: 21 }, (_, index) => {
    const value = path.getPointAtLength(length * index / 20)
    return [Number(value.x.toFixed(3)), Number(value.y.toFixed(3))]
  })
  return encode(points[0]) < encode(points[20]) ? points : points.reverse()
}

/** Compare actual polygon vertices independently of fragment IDs, order and
 * ring traversal direction. The source rectangle has no curved SVG commands. */
function preparedCutVertices() {
  const keys = candidate().flatMap(part => {
    const coordinates = (part.getAttribute('d') ?? '').match(/[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/gi) ?? []
    return coordinates.filter((_, index) => index % 2 === 0)
      .map((value, index) => Number(value).toFixed(3) + ',' + Number(coordinates[index * 2 + 1]).toFixed(3))
  })
  return Array.from(new Set(keys)).sort()
}

function areaMedian(record: FractureRegionGeneration, test: (point: FracturePoint2D) => boolean) {
  const ids = new Set(record.seeds.filter(test).map(seed => seed.id))
  const areas = record.fragments.filter(fragment => ids.has(fragment.seedId)).map(fragment => fragment.areaPx2).sort((a, b) => a - b)
  assert(areas.length >= 4, 'Guide test has insufficient realized cell samples')
  return (areas[Math.floor((areas.length - 1) / 2)] + areas[Math.ceil((areas.length - 1) / 2)]) / 2
}

async function densityAcceptance() {
  const rect = newRectLayer()
  const scene = fractureSceneFixture('f4-spline-density', { ...rect, id: densitySource, name: 'Gradient density wall',
    size: { width: 420, height: 240 }, style: { fill: { type: 'solid', color: '#3869ad' }, cornerRadius: 0 },
    transform: { ...rect.transform, x: 80, y: 50, anchorX: 210, anchorY: 120 } })
  const guide = splineLayer(densityGuide, 'Existing Density Spline', { x: 120, y: 170 }, { x: 460, y: 170 })
  await openEditorFixture({ ...scene, layers: [...scene.layers, guide] },
    'f4-spline-density.chorono.json', () => findControl('f4-spline-density'))
  await openDestructionDock()
  await selectDestructionSource(densitySource)
  await choose('Fracture spline guide', densityGuide)
  await choose('Spline guide mode', 'density')
  await choose('Fragment sizing', 'count')
  await setEditorNumber('Fragment count', 100)
  await setEditorNumber('Seed', 42)
  await setEditorNumber('Minimum fragment size', 10)
  await setEditorNumber('Maximum fragment size', 60)
  await setEditorNumber('Guide start size', 10)
  await setEditorNumber('Guide end size', 60)
  await setEditorNumber('Guide influence width', 100)
  const first = await preview(100)
  const guideBefore = measures(densityGuide, 'density')
  await captureViewport('spline-density-preview')
  const forward = generation(await apply(), densitySource)
  assert(forward.geometryAuthoring?.splineGuide?.layerId === densityGuide
    && forward.geometryAuthoring.splineGuide.mode === 'density'
    && forward.geometryAuthoring.splineGuide.reverse === false, 'Forward Density omitted the source Spline profile')
  const left = (point: FracturePoint2D) => point.x < 155 && Math.abs(point.y - 120) < 68
  const right = (point: FracturePoint2D) => point.x > 265 && Math.abs(point.y - 120) < 68
  const forwardLeft = areaMedian(forward, left), forwardRight = areaMedian(forward, right)
  assert(forwardLeft < forwardRight * .8, `Forward small/large guide medians disagree · ${forwardLeft} / ${forwardRight} px²`)
  await clickEditorControl('↶')
  await toggle('Reverse guide direction', true)
  const second = await preview(100)
  assert(encode(measures(densityGuide, 'density')) === encode(guideBefore)
    && encode(first.map(part => part.d)) !== encode(second.map(part => part.d)),
  'Reversal must change the density distribution and preserve the physical Spline')
  const reverse = generation(await apply(), densitySource)
  const reverseLeft = areaMedian(reverse, left), reverseRight = areaMedian(reverse, right)
  assert(reverseRight < reverseLeft * .8 && reverse.geometryAuthoring?.splineGuide?.reverse,
    `Reverse small/large guide medians or provenance disagree · ${reverseLeft} / ${reverseRight} px²`)
  for (const record of [forward, reverse]) {
    const total = record.fragments.reduce((sum, part) => sum + part.areaPx2, 0)
    assert(Math.abs(total - 100800) < .01, 'Density guide failed exact source area coverage')
  }
  results.push(`Existing Spline guides density without moving the path. Forward left/right medians ${forwardLeft.toFixed(1)}/${forwardRight.toFixed(1)} px² reverse to ${reverseLeft.toFixed(1)}/${reverseRight.toFixed(1)} px².`)
}

async function drawGuide() {
  await clickDestructionButton('Draw Guide')
  for (const y of [30, 90, 150]) await requestFracturePointer(check, fractureCompositionClient(140, y))
  await clickDestructionButton('Finish Guide')
  await until(() => {
    const value = destructionPanel()?.querySelector<HTMLSelectElement>('[aria-label="Fracture spline guide"]')?.value
    return !!value && value !== interiorGuide
  }, 'New Spline did not bind through its actual drawing entry point')
  const scene = await inspectEditorScene()
  const guide = scene.layers.find(layer => layer.spline && layer.id !== interiorGuide)
  assert(guide?.spline && guide.hidden, 'Draw Guide must create a hidden editor guide')
  const contours = Object.values(guide.spline.contours)
  assert(contours.length === 1 && !contours[0].closed && contours[0].pointIds.length === 3,
    'The trusted Draw Guide points did not publish one open three-point contour')
  return guide
}

/** The independently known 120 × 80 source is positive local UV. Every
 * clipped vertex, including the seam, should use the original texture affine. */
function verifyStraightCut(record: FractureRegionGeneration) {
  const areas = record.fragments.map(fragment => fragment.areaPx2)
  assert(areas.length === 2 && areas.every(area => Math.abs(area - 4800) < 1e-5),
    `Expected two exact 4,800 px² image parts, got ${areas.join(', ')}`)
  for (const fragment of record.fragments) {
    const { positions, uvs } = fragment.geometry
    assert(positions.length === uvs.length && positions.some((x, index) => index % 2 === 0 && Math.abs(x - 60) < 1e-7),
      'The old image UV domain or new cut seam is missing')
    for (let i = 0; i < positions.length; i += 2) {
      assert(Math.abs(uvs[i] - positions[i] / cutImage.width) < 1e-7
        && Math.abs(uvs[i + 1] - positions[i + 1] / cutImage.height) < 1e-7,
      'A cut vertex was sampled in fragment-local UV instead of the original image')
    }
  }
}

async function cutAcceptance() {
  const scene = texturedFractureSceneFixture('f4-spline-cut', cutImage)
  const interior = splineLayer(interiorGuide, 'Interior Spline', { x: 110, y: 90 }, { x: 170, y: 90 })
  await openEditorFixture({ ...scene, layers: [...scene.layers, interior] },
    'f4-spline-cut.chorono.json', () => findControl('f4-spline-cut'))
  await until(() => encode(fractureViewportSamples(cutTextureSamples)) === encode(fractureTextureColors),
    'Asymmetric source image did not render its four reference colors')
  const originalPng = await exportFractureEditorPng()
  await openDestructionDock()
  await selectDestructionSource(textureSource)
  await choose('Fracture spline guide', interiorGuide)
  await choose('Spline guide mode', 'cut')
  assert(!destructionPanel()?.querySelector('[aria-label="Fragment size distribution"],[aria-label="Reverse guide direction"]'),
    'Physical Cut exposes inactive density controls')
  const before = await inspectEditorScene()
  await clickDestructionButton('Preview')
  await until(() => destructionPanel()?.querySelector('[role="alert"]'),
    'An open Spline with both endpoints inside did not explain why it cannot cut')
  const diagnostic = destructionPanel()?.querySelector('[role="alert"]')?.textContent ?? ''
  assert(/split|endpoint|boundary|inside|open/i.test(diagnostic)
    && destructionButton('Apply Fracture')?.disabled && !candidate().length
    && encode(await inspectEditorScene()) === encode(before),
  'Interior-only Cut lacked an explicit, source-pure diagnostic')
  results.push('An existing open interior-only Spline reports why it cannot cut and leaves the scene unchanged.')

  const drawn = await drawGuide()
  await choose('Spline guide mode', 'cut')
  await preview(2)
  const straight = measures(drawn.id, 'cut')
  const straightVertices = preparedCutVertices()
  assert(straight.every(([x]) => Math.abs(x - 140) <= 0.002), 'Trusted Spline is not the intended straight x=140 composition cut')
  results.push('Three trusted viewport clicks and Finish Guide create one open, hidden Spline with a stable scene ID, automatically bound in the Destruction panel.')

  await toggle('Guide noise', true)
  await setEditorNumber('Guide noise amplitude', 6)
  await setEditorNumber('Guide noise frequency', 3)
  await setEditorNumber('Guide noise seed', 31)
  const noisy = await preview(2)
  const noiseShape = measures(drawn.id, 'cut')
  const noiseVertices = preparedCutVertices()
  assert(noiseShape.some(([x]) => Math.abs(x - 140) > 1) && encode(noiseVertices) !== encode(straightVertices),
    'Enabled Noise did not visibly bend the guide and generated part boundaries')
  await captureViewport('spline-cut-noise')
  await clickDestructionButton('Cancel')
  assert(encode(await preview(2)) === encode(noisy), 'Unchanged Noise seed did not repeat the exact cut preview')
  await choose('Spline guide mode', 'density')
  await toggle('Reverse guide direction', true)
  await choose('Spline guide mode', 'cut')
  await preview(2)
  assert(encode(measures(drawn.id, 'cut')) === encode(noiseShape)
    && encode(preparedCutVertices()) === encode(noiseVertices), 'Reverse changed the physical noisy cut line or fragments')
  const previewPng = await exportFractureEditorPng()
  assert(originalPng.length === previewPng.length && originalPng.every((byte, index) => byte === previewPng[index]),
    'Guide/fragment overlay pixels leaked into production PNG')
  results.push(`Seed 31 Noise visibly bends the guide and repeats the same preview. Reverse preserves its physical path, and all ${originalPng.length} PNG bytes match without the overlays.`)

  await toggle('Guide noise', false)
  await preview(2)
  const applied = await apply()
  const record = generation(applied, textureSource)
  verifyStraightCut(record)
  assert(record.geometryAuthoring?.splineGuide?.layerId === drawn.id
    && record.geometryAuthoring.splineGuide.mode === 'cut' && !record.geometryAuthoring.splineGuide.noise,
  'Applied Cut lost the authored Spline/contour profile')
  assert(applied.layers.find(layer => layer.id === textureSource)?.hidden && !applied.physics?.rigidBakes.length
    && encode(applied.timelines) === encode(before.timelines), 'Geometry Cut changed Timeline or retained double-drawn source')
  await until(() => encode(fractureViewportSamples(cutTextureSamples)) === encode(fractureTextureColors),
    'Source image colors changed after applying the Cut')
  await clickEditorControl('↶')
  const restored = await inspectEditorScene()
  assert(!restored.layers.find(layer => layer.id === textureSource)?.hidden
    && restored.layers.some(layer => layer.id === drawn.id) && !restored.physics?.fractureGenerations?.length,
  'One Undo did not restore source image while keeping the authored guide')
  await clickEditorControl('↷')
  const portable = await saveFractureEditorScene()
  assert(generation(portable, textureSource).topologyHash === record.topologyHash, 'Redo altered the cut topology')
  results.push('Transverse Cut applies two 4,800 px² editable parts with original vertex UVs, four exact image colors and no Timeline changes. One Undo/Redo preserves the separately authored guide.')

  await openEditorFixture(fractureSceneFixture('f4-other', { ...newRectLayer(), id: 'other' }),
    'f4-other.chorono.json', () => findControl('f4-other'))
  await openEditorFixture(portable, 'f4-reopened.chorono.json', () => findControl('f4-spline-cut'))
  const restoredScene = await inspectEditorScene()
  const reopened = generation(restoredScene, textureSource)
  verifyStraightCut(reopened)
  assert(reopened.topologyHash === record.topologyHash
    && encode(reopened.geometryAuthoring) === encode(record.geometryAuthoring)
    && encode(restoredScene.layers.find(layer => layer.id === drawn.id)?.spline) === encode(drawn.spline),
  'Portable reopen lost the applied guide profile, guide ID or topology')
  await until(() => encode(fractureViewportSamples(cutTextureSamples)) === encode(fractureTextureColors),
    'Portable reopen changed one or more image samples')
  results.push('Native Save Scene JSON and reopen preserve the guide identity, cut profile, exact topology and image samples.')
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:620px'
check.innerHTML = '<button id="run">Run Spline fracture acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
document.body.append(check)
const trigger = check.querySelector<HTMLButtonElement>('#run')!
const status = check.querySelector('#status')!
const report = check.querySelector('#report')!
trigger.onclick = async () => {
  trigger.disabled = true
  status.textContent = 'Running'
  try {
    await densityAcceptance()
    await cutAcceptance()
    report.textContent = results.join('\n')
    status.textContent = 'PASS · ' + results.length + ' checks'
  } catch (error) {
    report.textContent = results.concat(error instanceof Error ? error.stack ?? error.message : String(error)).join('\n')
    status.textContent = 'FAIL'
  }
}
