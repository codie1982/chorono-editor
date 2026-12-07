import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import { newRectLayer, newSplineLayerFromData } from '@/lib/defaults'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import { createRectangleSpline, mergeSplineData, translateSplineData } from '@/lib/spline'
import type { ChronoScene } from '@/lib/types'
import type { FracturePoint2D, FractureRegionGeneration } from '@/lib/types/fracture'
import {
  clickDestructionButton, destructionButton, destructionPanel, exportFractureEditorPng, fractureCompositionClient,
  fractureSceneFixture, fractureTextureColors, fractureViewportSamples, openDestructionDock, requestFracturePointer,
  saveFractureEditorScene, selectDestructionSource, texturedFractureSceneFixture,
} from './destructionBrowserHarness'

const results: string[] = []
const encode = (value: unknown) => JSON.stringify(value)
const textureSource = 'texture-wall'
const textureSize = { width: 120, height: 80 }
const textureSamples = [[95, 67], [180, 65], [103, 114], [172, 112]]
const existingGlassCenter = 'f5-existing-glass-point'
const near = (a: number, b: number) => Math.abs(a - b) <= .00001
const candidate = () => Array.from(document.querySelectorAll<SVGPathElement>('[data-destruction-preview] path'))
  .map(path => ({ id: path.dataset.destructionFragment, d: path.getAttribute('d') }))
const fields = {
  pattern: 'Fracture pattern', columns: 'Pattern columns', rows: 'Pattern rows', angle: 'Pattern angle',
  bands: 'Pattern bands', count: 'Pattern count', stretch: 'Pattern stretch', spokes: 'Pattern spokes',
  center: 'Glass center',
}
type Pattern = 'grid' | 'brick' | 'angled' | 'wood' | 'glass'

async function select(label: string, value: string) {
  const control = destructionPanel()?.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
  assert(control && !control.disabled && Array.from(control.options).some(option => option.value === value),
    'Unavailable fracture choice ' + label + ' · ' + value)
  control.value = value
  control.dispatchEvent(new Event('change', { bubbles: true }))
  await frames()
}

async function preview(expected?: number) {
  await clickDestructionButton('Preview')
  await until(() => destructionButton('Apply Fracture')?.disabled === false || destructionPanel()?.querySelector('[role="alert"]'),
    'The pattern worker did not finish its preview')
  const parts = candidate()
  assert(parts.length > 0 && (expected === undefined || parts.length === expected),
    'Unexpected realized part count · ' + destructionPanel()?.textContent)
  return parts
}

async function captureViewport(label: string) {
  check.dataset.screenshotRequest = label
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture the native pattern viewport')
}

async function apply() {
  await clickDestructionButton('Apply Fracture')
  await until(() => destructionPanel()?.textContent?.includes('Fracture applied.'), 'Pattern Apply did not finish')
  return saveFractureEditorScene()
}

function generation(scene: ChronoScene, sourceId: string, pattern: Pattern): FractureRegionGeneration {
  const record = scene.physics?.fractureGenerations?.find(item => item.source.ownerId === sourceId)
  assert(record?.schemaVersion === 2 && record.geometryAuthoring?.pattern?.kind === pattern,
    'Missing portable ' + pattern + ' geometry manifest')
  assert(!scene.physics?.rigidBakes.length, 'Geometry pattern started physics bake')
  return record
}

function assertAreas(record: FractureRegionGeneration, expected: readonly number[]) {
  const areas = record.fragments.map(part => part.areaPx2).sort((a, b) => a - b)
  const sorted = [...expected].sort((a, b) => a - b)
  assert(areas.length === sorted.length && areas.every((area, index) => near(area, sorted[index])),
    `Wrong ${record.geometryAuthoring?.pattern?.kind} areas · ${areas.join(', ')}`)
}

function assertTotal(record: FractureRegionGeneration, expected: number) {
  assert(near(record.fragments.reduce((sum, fragment) => sum + fragment.areaPx2, 0), expected),
    `Pattern topology does not cover the full source area of ${expected} px²`)
}

function assertTextureUv(record: FractureRegionGeneration) {
  for (const { geometry: { positions, uvs } } of record.fragments) {
    assert(uvs.length === positions.length, 'Clipping omitted image UV vertices')
    for (let index = 0; index < positions.length; index += 2) {
      assert(near(uvs[index], positions[index] / textureSize.width)
        && near(uvs[index + 1], positions[index + 1] / textureSize.height),
      'Pattern fragment lost the original image UV transform')
    }
  }
}

async function undoPattern() {
  await clickEditorControl('↶')
  assert((await inspectEditorScene()).layers.find(layer => layer.id === textureSource)?.hidden !== true,
    'One Undo did not restore source artwork')
}

function rowJoints(record: FractureRegionGeneration, y: number) {
  const cuts = new Set<number>()
  for (const part of record.fragments) {
    const { minX, maxX, minY, maxY } = part.boundsPx
    if (y < minY || y > maxY) continue
    for (const x of [minX, maxX]) if (x > 0.001 && x < 119.999) cuts.add(Number(x.toFixed(4)))
  }
  return Array.from(cuts).sort((a, b) => a - b)
}

function medianWidthOverHeight(record: FractureRegionGeneration) {
  const ratios = record.fragments.map(({ boundsPx: b }) => (b.maxX - b.minX) / (b.maxY - b.minY))
    .sort((a, b) => a - b)
  return (ratios[Math.floor((ratios.length - 1) / 2)] + ratios[Math.ceil((ratios.length - 1) / 2)]) / 2
}

function includesRayCenter(record: FractureRegionGeneration, center: FracturePoint2D) {
  return record.fragments.every(part => part.boundaryRings.some(ring =>
    ring.points.some(point => near(point.x, center.x) && near(point.y, center.y))))
}

async function regularPatterns(sourceBefore: ChronoScene) {
  await select(fields.pattern, 'voronoi')
  await setEditorNumber('Fragment count', 7)
  await setEditorNumber('Seed', 37)
  const voronoi = await preview(7)
  await select(fields.pattern, 'grid')
  await until(() => destructionButton('Apply Fracture')?.disabled && !candidate().length, 'Pattern change kept stale Voronoi preview')
  assert(!destructionPanel()?.querySelector('[aria-label="Fragment size distribution"],[aria-label="Fracture spline guide"]'),
    'Grid displays inactive Voronoi/Spline controls')
  await setEditorNumber(fields.columns, 4)
  await setEditorNumber(fields.rows, 2)
  await setEditorNumber(fields.angle, 0)
  const gridPreview = await preview(8)
  await captureViewport('grid-pattern-preview')
  const applied = await apply()
  const grid = generation(applied, textureSource, 'grid')
  assertAreas(grid, Array(8).fill(1200))
  assertTextureUv(grid)
  assert(encode(grid.fragments.map(part => part.id)) === encode(gridPreview.map(path => path.id))
    && encode(applied.timelines) === encode(sourceBefore.timelines), 'Grid Apply changed its preview identity or Timeline')
  await until(() => encode(fractureViewportSamples(textureSamples)) === encode(fractureTextureColors),
    'Grid Apply did not preserve original texture samples')
  await undoPattern()
  await select(fields.pattern, 'voronoi')
  assert(encode(await preview(7)) === encode(voronoi), 'Returning to Voronoi did not restore the previous Seed and count draft')
  results.push('Grid 4×2 applies the exact eight preview IDs at 1,200 px² each with image UV and Timeline preserved. One Undo and returning to Voronoi preserve its seven original seeded paths.')

  await select(fields.pattern, 'brick')
  await setEditorNumber(fields.columns, 4)
  await setEditorNumber(fields.rows, 2)
  await setEditorNumber(fields.angle, 0)
  await preview(9)
  const brick = generation(await apply(), textureSource, 'brick')
  assertAreas(brick, [600, 600, ...Array(7).fill(1200)])
  assert(encode(rowJoints(brick, 20)) === encode([30, 60, 90])
    && encode(rowJoints(brick, 60)) === encode([15, 45, 75, 105]), 'Brick alternate rows lost their half-column stagger')
  await undoPattern()
  results.push('Brick has vertical joints at 30/60/90 px above and 15/45/75/105 px below, with two 600 px² edge halves.')

  await select(fields.pattern, 'angled')
  await setEditorNumber(fields.bands, 2)
  await setEditorNumber(fields.angle, 45)
  await preview(2)
  const slanted = generation(await apply(), textureSource, 'angled')
  assertAreas(slanted, [4800, 4800])
  const internal = slanted.fragments.some(fragment => fragment.boundaryRings.some(ring => ring.points.some((a, index) => {
    const b = ring.points[(index + 1) % ring.points.length]
    const dx = b.x - a.x, dy = b.y - a.y
    return Math.abs(dx) > 10 && near(dy / dx, 1) && near(a.y - 40, a.x - 60)
  })))
  assert(internal, 'Angled pattern did not cut at 45° through the local center')
  assertTextureUv(slanted)
  await undoPattern()
  results.push('Two angled bands preserve exactly 4,800 px² each, with a measured slope of +1 through local (60,40).')
}

async function woodPattern() {
  await select(fields.pattern, 'wood')
  await setEditorNumber(fields.angle, 0)
  await setEditorNumber('Seed', 42)
  await setEditorNumber(fields.count, 2)
  await setEditorNumber(fields.stretch, 4)
  await preview(2)
  const pair = generation(await apply(), textureSource, 'wood')
  assertTotal(pair, 9600)
  assertTextureUv(pair)
  const [left, right] = pair.fragments.map(part => part.boundaryRings.flatMap(ring => ring.points))
  const [a, b] = pair.seeds
  assert(left && right && a && b, 'Two-site Wood did not publish both cells and their seed positions')
  const shared = left.filter(p => right.some(q => near(p.x, q.x) && near(p.y, q.y)))
  // Independent squared distance in a 4× grain-aligned metric.
  const distance = (point: FracturePoint2D, seed: FracturePoint2D) =>
    ((point.x - seed.x) / 4) ** 2 + (point.y - seed.y) ** 2
  assert(shared.length >= 2 && shared.every(point => near(distance(point, a), distance(point, b))),
    'Two-site Wood does not meet on the exact grain-aligned bisector')
  await undoPattern()
  results.push('Wood count 2, stretch 4, seed 42 produces two valid image parts covering 9,600 px², with every shared vertex on the grain-aligned bisector.')

  await setEditorNumber(fields.count, 18)
  await setEditorNumber(fields.stretch, 1)
  await preview(18)
  const relaxed = generation(await apply(), textureSource, 'wood')
  assertTotal(relaxed, 9600)
  await undoPattern()

  await setEditorNumber(fields.stretch, 4)
  const seeded = await preview(18)
  await captureViewport('wood-pattern-preview')
  await clickDestructionButton('Cancel')
  assert(encode(await preview(18)) === encode(seeded), 'Same Wood seed did not repeat its realized parts')
  const grained = generation(await apply(), textureSource, 'wood')
  assertTotal(grained, 9600)
  await undoPattern()

  await setEditorNumber(fields.angle, 90)
  await preview(18)
  const rotated = generation(await apply(), textureSource, 'wood')
  assertTotal(rotated, 9600)
  const normal = medianWidthOverHeight(relaxed), horizontal = medianWidthOverHeight(grained), vertical = medianWidthOverHeight(rotated)
  assert(horizontal > normal * 1.35 && vertical < horizontal / 1.6,
    `Wood stretch or direction had no measured effect · ${normal}/${horizontal}/${vertical}`)
  assertTextureUv(grained)
  await undoPattern()
  results.push(`Wood seed 42 repeats the same paths. Median width/height is ${normal.toFixed(2)} at stretch 1, ${horizontal.toFixed(2)} at horizontal stretch 4, and ${vertical.toFixed(2)} after a 90° rotation.`)
}

async function glassPattern(sourceBefore: ChronoScene) {
  await select(fields.pattern, 'glass')
  await setEditorNumber(fields.spokes, 4)
  await setEditorNumber(fields.angle, 0)
  await select(fields.center, existingGlassCenter)
  await preview(4)
  const centered = generation(await apply(), textureSource, 'glass')
  assertAreas(centered, Array(4).fill(2400))
  assert(includesRayCenter(centered, { x: 60, y: 40 }), 'Glass rays did not meet at the selected scene Point')
  await undoPattern()

  await clickDestructionButton('Add Position')
  await requestFracturePointer(check, fractureCompositionClient(125, 102))
  const centerValue = () => destructionPanel()?.querySelector<HTMLSelectElement>(`select[aria-label="${fields.center}"]`)?.value
  await until(() => !!centerValue() && centerValue() !== existingGlassCenter, 'Placed glass center did not bind its new Point')
  const id = centerValue()
  assert(id, 'Glass center lacks a stable Point identity')
  const movedSource = await inspectEditorScene()
  const helper = movedSource.editorGuides?.helpers?.find(item => item.id === id)
  assert(helper?.kind === 'point' && near(helper.points[0].x, 125) && near(helper.points[0].y, 102), 'Glass center has the wrong composition coordinates')
  await preview(4)
  await captureViewport('glass-pattern-preview')
  const applied = await apply()
  const offcenter = generation(applied, textureSource, 'glass')
  assertAreas(offcenter, [1260, 2100, 2340, 3900])
  assert(includesRayCenter(offcenter, { x: 45, y: 52 }), 'Physical spokes did not follow the new Point')
  assert(offcenter.geometryAuthoring?.pattern?.kind === 'glass' && offcenter.geometryAuthoring.pattern.center?.helperId === id
    && encode(applied.timelines) === encode(sourceBefore.timelines), 'Glass profile lost the bound Point or modified Timeline')
  assertTextureUv(offcenter)
  await until(() => encode(fractureViewportSamples(textureSamples)) === encode(fractureTextureColors), 'Glass clipping lost source artwork colors')
  results.push('Four Glass rays meet at the chosen Point. Centered glass gives four 2,400 px² quadrants. One trusted Add Position click gives 1,260/2,100/2,340/3,900 px², preserving image samples and UV.')

  await openEditorFixture(fractureSceneFixture('f5-other', { ...newRectLayer(), id: 'other' }), 'f5-other.chorono.json', () => findControl('f5-other'))
  await openEditorFixture(applied, 'f5-reopened.chorono.json', () => findControl('f5-patterns'))
  const reopenedScene = await inspectEditorScene()
  const reopened = generation(reopenedScene, textureSource, 'glass')
  assert(reopened.topologyHash === offcenter.topologyHash
    && encode(reopened.geometryAuthoring?.pattern) === encode(offcenter.geometryAuthoring?.pattern)
    && encode(reopenedScene.editorGuides?.helpers) === encode(applied.editorGuides?.helpers),
  'Portable reopen changed Glass pattern, bound helpers or topology')
  await until(() => encode(fractureViewportSamples(textureSamples)) === encode(fractureTextureColors),
    'Portable Glass did not render the same source image')
  results.push('Native Save Scene JSON and reopen preserve the Glass profile, Point identities, exact topology and image.')
}

async function complexSource() {
  const ring = mergeSplineData(createRectangleSpline({ width: 120, height: 80 }), createRectangleSpline({ width: 40, height: 30 }))
  const far = translateSplineData(createRectangleSpline({ width: 20, height: 20 }), 100, 0)
  const data = mergeSplineData(ring, far)
  data.fillRule = 'evenodd'
  const shape = { ...newSplineLayerFromData(data, { name: 'Holed and disconnected Spline', x: 220, y: 140 }),
    id: 'f5-complex-spline', style: { fill: { type: 'solid' as const, color: '#3869ad' } } }
  const scene = fractureSceneFixture('f5-complex', shape)
  await openEditorFixture(scene, 'f5-complex.chorono.json', () => findControl('f5-complex'))
  const points = [[220, 140], [175, 111], [320, 145]]
  const colors = [[255, 255, 255, 255], [56, 105, 173, 255], [56, 105, 173, 255]]
  await until(() => encode(fractureViewportSamples(points)) === encode(colors), 'Holed/disconnected fixture did not render expected baseline pixels')
  const original = await exportFractureEditorPng()
  await openDestructionDock()
  await selectDestructionSource(shape.id)
  await select(fields.pattern, 'grid')
  await setEditorNumber(fields.columns, 4)
  await setEditorNumber(fields.rows, 2)
  await preview(8)
  const overlaid = await exportFractureEditorPng()
  assert(original.length === overlaid.length && original.every((byte, index) => byte === overlaid[index]),
    'Pattern preview overlays changed the actual PNG export')
  const clipped = generation(await apply(), shape.id, 'grid')
  assertTotal(clipped, 8800)
  // Each 40 px high row receives the same clipped column widths and half-hole.
  assertAreas(clipped, [200, 200, 1137.5, 1137.5, 1400, 1400, 1662.5, 1662.5])
  await until(() => encode(fractureViewportSamples(points)) === encode(colors), 'Clipping filled the hole or dropped the separate island')
  results.push(`Grid clipping preserves the 1,200 px² hole and detached 400 px² island within an exact 8,800 px² area. All ${original.length} real PNG bytes match with preview overlays on or off.`)
}

async function run() {
  const scene = texturedFractureSceneFixture('f5-patterns', textureSize)
  await openEditorFixture({ ...scene, editorGuides: { version: 1, guides: [],
    helpers: [{ id: existingGlassCenter, kind: 'point', points: [{ x: 140, y: 90 }] }] } },
  'f5-patterns.chorono.json', () => findControl('f5-patterns'))
  await until(() => encode(fractureViewportSamples(textureSamples)) === encode(fractureTextureColors), 'Original image failed four-color reference')
  const before = await inspectEditorScene()
  await openDestructionDock()
  await selectDestructionSource(textureSource)
  await regularPatterns(before)
  await woodPattern()
  await glassPattern(before)
  await complexSource()
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:620px'
check.innerHTML = '<button id="run">Run fracture pattern acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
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
    report.textContent = results.concat(error instanceof Error ? error.stack ?? error.message : String(error)).join('\n')
    status.textContent = 'FAIL'
  }
}
