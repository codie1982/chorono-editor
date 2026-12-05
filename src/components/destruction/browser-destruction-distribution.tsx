import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { newRectLayer } from '@/lib/defaults'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import type { ChronoScene } from '@/lib/types'
import type { FracturePoint2D, FractureRegionGeneration } from '@/lib/types/fracture'
import {
  clickDestructionButton, destructionButton, destructionPanel, editorTabHost, exportFractureEditorPng,
  fractureCompositionClient, fractureSceneFixture, openDestructionDock, requestFracturePointer,
  saveFractureEditorScene, selectDestructionSource,
} from './destructionBrowserHarness'

const sourceId = 'distribution-wall'
const sourceOrigin = { x: 80, y: 50 }
const leftCenter = { x: 105, y: 120 }
const rightCenter = { x: 315, y: 120 }
const movePointer = { x: 105, y: 195 }
// Default object snapping captures the reference rectangle's top at comp Y=240.
const movedCenter = { x: 105, y: 190 }
const results: string[] = []
const encode = (value: unknown) => JSON.stringify(value)
const partPaths = () => Array.from(document.querySelectorAll<SVGPathElement>('[data-destruction-preview] path'))
  .map(path => ({ id: path.dataset.destructionFragment, d: path.getAttribute('d') }))
const guideRows = () => Array.from(destructionPanel()?.querySelectorAll<HTMLElement>('[data-fracture-guide]') ?? [])
const guideRing = (id: string) => document.querySelector<SVGCircleElement>(
  `svg[data-destruction-guides] [data-destruction-guide="${CSS.escape(id)}"] circle[data-destruction-guide-ring]`,
)
const pointHandle = (id: string, part: 'center' | 'radius') => document.querySelector<SVGCircleElement>(
  `circle[data-destruction-guide-handle="${part}"][data-helper-id="${CSS.escape(id)}"]`,
)
const siteDistance = (a: FracturePoint2D, b: FracturePoint2D) => Math.hypot(a.x - b.x, a.y - b.y)
const compPoint = (local: FracturePoint2D) => ({ x: local.x + sourceOrigin.x, y: local.y + sourceOrigin.y })

async function setChoice(label: string, value: string) {
  const field = destructionPanel()?.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
  assert(field && Array.from(field.options).some(option => option.value === value), 'Unavailable fracture option ' + label + ': ' + value)
  field.value = value
  field.dispatchEvent(new Event('change', { bubbles: true }))
  await frames()
}

async function preview(count?: number) {
  await clickDestructionButton('Preview')
  await until(() => destructionButton('Apply Fracture')?.disabled === false || destructionPanel()?.querySelector('[role="alert"]'),
    'Destruction worker did not return a valid distribution')
  const paths = partPaths()
  assert(paths.length > 1 && (count === undefined || count === paths.length),
    'Unexpected realized part count · ' + destructionPanel()?.textContent)
  return paths
}

async function addPoint(local: FracturePoint2D, expectedRows: number) {
  const known = new Set(guideRows().map(row => row.dataset.fractureGuide))
  await clickDestructionButton('Add Point')
  const point = compPoint(local)
  await requestFracturePointer(check, fractureCompositionClient(point.x, point.y))
  await until(() => guideRows().length === expectedRows, 'Canvas placement did not bind this Point into Destruction')
  const id = guideRows().find(row => !known.has(row.dataset.fractureGuide))?.dataset.fractureGuide
  assert(id, 'Point row has no source helper identity')
  return id
}

function assertRing(id: string, local: FracturePoint2D, radius: number) {
  const ring = guideRing(id)
  const center = compPoint(local)
  assert(ring && Math.abs(Number(ring.getAttribute('cx')) - center.x) < 0.6
    && Math.abs(Number(ring.getAttribute('cy')) - center.y) < 0.6
    && Math.abs(Number(ring.getAttribute('r')) - radius) < 0.6,
  'Wrong composition-space guide center or radius for ' + id + ' · '
    + [ring?.getAttribute('cx'), ring?.getAttribute('cy'), ring?.getAttribute('r')].join(', '))
}

async function selectGuide(id: string) {
  const row = guideRows().find(item => item.dataset.fractureGuide === id)
  const choice = row?.matches('button') ? row : Array.from(row?.querySelectorAll('button') ?? [])
    .find(item => /^Point \d+$/.test(item.textContent?.trim() ?? ''))
  assert(choice, 'Point row cannot be selected for ' + id)
  choice.click()
  await frames()
}

async function setGuideRadius(id: string, radius: number) {
  await selectGuide(id)
  await setEditorNumber('Guide radius', radius)
}

async function dragPointHandle(id: string, part: 'center' | 'radius', target: FracturePoint2D, cancel = false) {
  const handle = pointHandle(id, part)
  assert(handle, 'Bound viewport point has no direct manipulation handle')
  const rect = handle.getBoundingClientRect()
  const from = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  assert(document.elementFromPoint(from.x, from.y) === handle, 'Point handle is not the native pointer target')
  const to = compPoint(target)
  await requestFracturePointer(check, from, { to: fractureCompositionClient(to.x, to.y), cancel })
}

async function setUnrelatedHelperX(x: number) {
  if (!document.querySelector('[data-panel="viewportHelpers"][title^="Drag to rearrange"]')) {
    await clickEditorControl('Menu')
    await clickEditorControl('+ Viewport Helpers')
  } else await selectEditorTab(editorTabHost, 'viewportHelpers')
  await until(() => document.querySelector('section[aria-label="Viewport Helpers"]'), 'Viewport Helpers panel did not open')
  await setEditorNumber('Helper 1 X', x)
  await openDestructionDock()
}

function getGeneration(scene: ChronoScene) {
  const generation = scene.physics?.fractureGenerations?.find(item => item.source.ownerId === sourceId)
  assert(generation?.schemaVersion === 2 && generation.geometryAuthoring?.distribution?.kind === 'variable',
    'Apply did not publish the authored variable profile')
  return generation
}

async function apply() {
  await clickDestructionButton('Apply Fracture')
  await until(() => destructionPanel()?.textContent?.includes('Fracture applied.'), 'Apply did not finish')
  // Applied 100-part topology exceeds the source inspector's text preview limit.
  return saveFractureEditorScene()
}

function medianCellArea(generation: FractureRegionGeneration, select: (point: FracturePoint2D) => boolean) {
  const keys = new Set(generation.seeds.filter(select).map(seed => seed.id))
  const areas = generation.fragments.filter(fragment => keys.has(fragment.seedId)).map(fragment => fragment.areaPx2)
    .sort((a, b) => a - b)
  assert(areas.length >= 4, 'Too few authoritative cell samples for a neighborhood median')
  return (areas[Math.floor((areas.length - 1) / 2)] + areas[Math.ceil((areas.length - 1) / 2)]) / 2
}

function assertArea(generation: FractureRegionGeneration) {
  const total = generation.fragments.reduce((area, fragment) => area + fragment.areaPx2, 0)
  assert(generation.seeds.length === 100 && generation.fragments.length === 100
    && Math.abs(total - 100800) < 0.01008, 'Manual-count fracture lost sites or composition-local area')
}

async function run() {
  const shape = newRectLayer()
  const scene = fractureSceneFixture('f3-distribution', { ...shape, id: sourceId, name: 'Distribution wall',
    size: { width: 420, height: 240 }, style: { fill: { type: 'solid', color: '#3869ad' }, cornerRadius: 0 },
    transform: { ...shape.transform, ...sourceOrigin, anchorX: 210, anchorY: 120 } })
  await openEditorFixture({ ...scene, editorGuides: { version: 1, guides: [],
    helpers: [{ id: 'unrelated-f3-point', kind: 'point', points: [{ x: 290, y: 78 }] }] } },
  'f3-distribution.chorono.json', () => findControl('f3-distribution'))
  const originalPng = await exportFractureEditorPng()
  await openDestructionDock()
  await selectDestructionSource(sourceId)
  await setEditorNumber('Seed', 42)
  await setEditorNumber('Fragment count', 8)
  const uniform = await preview(8)
  await setChoice('Fragment size distribution', 'variable')
  await setChoice('Fragment size distribution', 'uniform')
  assert(encode(await preview(8)) === encode(uniform), 'Returning to Uniform changed deterministic legacy paths and IDs')
  await setChoice('Fragment size distribution', 'variable')
  await setChoice('Fragment sizing', 'count')
  await setEditorNumber('Fragment count', 100)
  await setEditorNumber('Minimum fragment size', 12)
  await setEditorNumber('Maximum fragment size', 50)
  const left = await addPoint(leftCenter, 1)
  const right = await addPoint(rightCenter, 2)
  assert(left !== right && left !== 'unrelated-f3-point' && right !== 'unrelated-f3-point', 'New viewport Points re-used an unrelated helper')
  await setChoice('Bind existing Point', 'unrelated-f3-point')
  const existing = guideRows().find(row => row.dataset.fractureGuide === 'unrelated-f3-point')
  const unbind = existing?.querySelector<HTMLButtonElement>('button[aria-label^="Unbind"]')
  assert(unbind, 'Existing Point did not bind to this fracture')
  unbind.click()
  await frames()
  assert(guideRows().length === 2 && (await inspectEditorScene()).editorGuides?.helpers
    ?.some(helper => helper.id === 'unrelated-f3-point'), 'Unbinding removed the existing Point from scene source')
  await setGuideRadius(left, 100)
  await setGuideRadius(right, 100)
  assertRing(left, leftCenter, 100)
  assertRing(right, rightCenter, 100)
  let current = await preview(100)
  const sampled = destructionPanel()?.querySelector('[data-fracture-distribution-diagnostics]')?.textContent
  assert(sampled && sampled.includes('100') && sampled.includes('px'), 'Preview omits the actual count and measured size')
  const guidePng = await exportFractureEditorPng()
  assert(originalPng.length === guidePng.length && originalPng.every((byte, index) => byte === guidePng[index]),
    'A Point marker/guide ring or fragment preview leaked into the actual export')
  results.push(`Uniform seed 42 reproduces eight exact paths. Two trusted clicks place and bind Points, existing Point unbind preserves its source, both 100 px circles are visible, and the full ${originalPng.length}-byte PNG is unchanged.`)

  await setUnrelatedHelperX(307)
  assert(destructionButton('Apply Fracture')?.disabled === false && encode(partPaths()) === encode(current),
    'Moving an unbound Point invalidated or changed the prepared fracture')
  const guides = (await inspectEditorScene()).editorGuides?.helpers
  assert(guides?.find(helper => helper.id === 'unrelated-f3-point')?.points[0].x === 307,
    'Unbound Point edit did not travel through the normal editor')
  await selectGuide(left)
  const radiusEnd = { x: leftCenter.x + 120, y: leftCenter.y }
  await dragPointHandle(left, 'radius', radiusEnd, true)
  assertRing(left, leftCenter, 100)
  assert(destructionButton('Apply Fracture')?.disabled === false && encode(partPaths()) === encode(current),
    'Esc during a radius drag changed the ready fracture or retained a transient radius')
  await dragPointHandle(left, 'radius', radiusEnd)
  await until(() => !partPaths().length, 'Changing the bound Point radius kept the old preview')
  assert(destructionButton('Apply Fracture')?.disabled, 'Changed radius left old geometry applicable')
  assertRing(left, leftCenter, 120)
  await setGuideRadius(left, 100)
  assert(encode(await preview(100)) === encode(current), 'Restoring the radius did not reproduce the exact seeded preview')

  await setChoice('Fragment sizing', 'targetSize')
  await setEditorNumber('Maximum fragment size', 100)
  await setEditorNumber('Minimum fragment size', 40)
  const targetCount = (await preview()).length
  assert(targetCount === 12, 'The 40–100 px size-led fixture should derive 12 sites, independent of the manual count of 100')
  await setChoice('Fragment sizing', 'count')
  await setEditorNumber('Minimum fragment size', 12)
  await setEditorNumber('Maximum fragment size', 50)
  assert(encode(await preview(100)) === encode(current), 'Returning to manual count changed deterministic cells')
  results.push(`An unbound Point move and canceled radius drag keep the preview. A committed bound radius drag invalidates it. The 40–100 px target mode derives ${targetCount} parts.`)

  const initialGeneration = getGeneration(await apply())
  assertArea(initialGeneration)
  const leftMedian = medianCellArea(initialGeneration, site => siteDistance(site, leftCenter) < 55)
  const rightMedian = medianCellArea(initialGeneration, site => siteDistance(site, rightCenter) < 55)
  const outsideMedian = medianCellArea(initialGeneration, site => siteDistance(site, leftCenter) >= 100 && siteDistance(site, rightCenter) >= 100)
  assert(Math.max(leftMedian, rightMedian) < outsideMedian * 0.7,
    `Expected smaller pieces near both Points · median ${leftMedian} / ${rightMedian} / ${outsideMedian} px²`)
  await clickEditorControl('↶')
  assert((await inspectEditorScene()).layers.find(layer => layer.id === sourceId)?.hidden !== true,
    'Undo did not restore the source wall after Apply')
  current = await preview(100)
  await selectGuide(left)
  await dragPointHandle(left, 'center', movePointer)
  await until(() => !partPaths().length, 'Dragging a bound center kept the old preview')
  assert(destructionButton('Apply Fracture')?.disabled, 'Moved center left old geometry applicable')
  assertRing(left, movedCenter, 100)
  assertRing(right, rightCenter, 100)
  await clickEditorControl('↶')
  assertRing(left, leftCenter, 100)
  await clickEditorControl('↷')
  assertRing(left, movedCenter, 100)
  const moved = await preview(100)
  assert(encode(moved.map(part => part.d)) !== encode(current.map(part => part.d)), 'Moving the left center did not change the realized cells')
  const movedScene = await apply()
  const movedGeneration = getGeneration(movedScene)
  assertArea(movedGeneration)
  const movedNear = medianCellArea(movedGeneration, site => siteDistance(site, movedCenter) < 45)
  const priorNear = medianCellArea(movedGeneration, site => siteDistance(site, leftCenter) < 40)
  assert(movedNear < priorNear,
    `Small-cell neighborhood did not follow the guide · moved ${movedNear} vs prior ${priorNear} px²`)
  results.push(`Applied 100 cells cover 100,800 px². Medians near left/right/outside are ${leftMedian.toFixed(1)}/${rightMedian.toFixed(1)}/${outsideMedian.toFixed(1)} px². The center drag snaps to comp Y=240 and has one Undo/Redo. Moved/old medians are ${movedNear.toFixed(1)}/${priorNear.toFixed(1)} px².`)

  const saved = await saveFractureEditorScene()
  await openEditorFixture(fractureSceneFixture('f3-other', { ...newRectLayer(), id: 'other' }),
    'f3-other.chorono.json', () => findControl('f3-other'))
  await openEditorFixture(saved, 'f3-reopened.chorono.json', () => findControl('f3-distribution'))
  const reopened = await saveFractureEditorScene()
  const portable = getGeneration(reopened)
  assert(portable.topologyHash === movedGeneration.topologyHash
    && encode(portable.geometryAuthoring) === encode(movedGeneration.geometryAuthoring)
    && encode(reopened.editorGuides?.helpers) === encode(movedScene.editorGuides?.helpers)
    && encode(reopened.timelines) === encode(movedScene.timelines),
  'Portable reopening changed the applied profile, helper identity, topology or Timeline')
  results.push('Native Save Scene JSON and reopen retain the moved Point helpers, applied variable profile, topology and Timeline.')
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:620px'
check.innerHTML = '<button id="run">Run variable fracture acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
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
