import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { newRectLayer, newTimeline } from '@/lib/defaults'
import { HistorySourceView } from '@/lib/editor/history/HistorySourceView'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import type { ChronoScene, Layer } from '@/lib/types'
import type { FractureRegionFragmentGeometry, FractureRegionGeneration } from '@/lib/types/fracture'
import { prepareSetKey } from '@/lib/timeline/authoring/setKey'
import {
  clickDestructionButton, destructionButton, destructionPanel, editorTabHost, exportFractureEditorPng,
  fractureCompositionClient, fractureSceneFixture, fractureTextureColors, fractureViewportSamples, openDestructionDock,
  requestFracturePointer, saveFractureEditorScene, selectDestructionSource, texturedFractureSceneFixture,
} from './destructionBrowserHarness'

const results: string[] = []
const encode = (value: unknown) => JSON.stringify(value)
const texture = 'texture-wall'
const size = { width: 120, height: 80 }
const origin = { x: 80, y: 50 }
const samples = [[95, 67], [180, 65], [103, 114], [172, 112]]
const siblingTimelineId = 'f6-sibling-motion'
const near = (a: number, b: number) => Math.abs(a - b) < 1e-5
const candidate = () => Array.from(document.querySelectorAll<SVGPathElement>('[data-destruction-preview] path'))
  .map(path => ({ id: path.dataset.destructionFragment, d: path.getAttribute('d') }))
const sourcePicker = () => destructionPanel()?.querySelector<HTMLSelectElement>('[aria-label="Destruction source"]')
const row = (id: string) => document.querySelector<HTMLElement>(
  `[role="tree"][aria-label="Scene Explorer"] [role="treeitem"][data-virtual-row="${CSS.escape(id)}"]`,
)

async function pattern(kind: 'grid' | 'wood') {
  const select = destructionPanel()?.querySelector<HTMLSelectElement>('[aria-label="Fracture pattern"]')
  assert(select && Array.from(select.options).some(option => option.value === kind), 'Unavailable pattern ' + kind)
  select.value = kind
  select.dispatchEvent(new Event('change', { bubbles: true }))
  await frames()
}

async function preview(count: number) {
  await clickDestructionButton('Preview')
  await until(() => destructionButton('Apply Fracture')?.disabled === false || destructionPanel()?.querySelector('[role="alert"]'),
    'Secondary fracture worker did not finish')
  const parts = candidate()
  assert(parts.length === count, 'Unexpected child or parent preview count · ' + destructionPanel()?.textContent)
  return parts
}

async function apply() {
  await clickDestructionButton('Apply Fracture')
  await until(() => destructionPanel()?.textContent?.includes('Fracture applied.'), 'Apply did not publish the authored generation')
  return saveFractureEditorScene()
}

function generation(scene: ChronoScene, owner: string): FractureRegionGeneration {
  const record = scene.physics?.fractureGenerations?.find(item => item.source.ownerId === owner)
  assert(record?.schemaVersion === 2 && record.geometryAuthoring, 'Missing authored regional generation for ' + owner)
  return record
}

async function selectTree(id: string) {
  const item = row(id)
  assert(item, 'Missing Scene Explorer row ' + id)
  item.click()
  await until(() => row(id)?.getAttribute('aria-selected') === 'true', 'Scene Explorer did not select ' + id)
}

async function expandTreeGroup(id: string) {
  const item = row(id)
  assert(item, 'Missing applied group in Scene Explorer ' + id)
  if (item.getAttribute('aria-expanded') !== 'false') return
  const expand = item.querySelector<HTMLButtonElement>('button[title="Expand"]')
  assert(expand, 'Applied fracture group cannot expand')
  expand.click()
  await frames()
}

/** Author a disposable track with the normal Set Key command, starting from
 * the first EditorPage Apply/Save source. Save envelopes index the original
 * scene, so this intentionally imports the modified source as a fresh scene. */
async function openKeyedSibling(first: ChronoScene, sibling: Layer) {
  const source = new HistorySourceView().get(first)
  const timeline = {
    ...newTimeline(), id: siblingTimelineId, autoplay: false, layerIds: [sibling.id],
  }
  const target = `layers.${sibling.id}.transform.x`
  let fixture = { ...source, timelines: [...source.timelines, timeline] }
  for (const [timeMs, value] of [[0, sibling.transform.x], [700, sibling.transform.x + 18]]) {
    const key = prepareSetKey(fixture, {
      timelineId: timeline.id, timeMs, layerIds: [sibling.id], keyset: 'selected',
      selectedTargets: new Set([target]), authoredValues: new Map([[target, value]]),
    }).command
    assert(key, 'Normal Set Key did not author the fixture sibling position')
    fixture = key.execute(fixture)
  }
  await openEditorFixture(fixture,
    'f6-sibling-animation.chorono.json', () => findControl(siblingTimelineId))
  const actual = await inspectEditorScene()
  assert(encode(actual.timelines) === encode(fixture.timelines), 'Native open lost exact sibling Timeline keys')
  return actual
}

function assertInheritedUv(record: FractureRegionGeneration, parent: FractureRegionFragmentGeometry) {
  const area = record.fragments.reduce((sum, item) => sum + item.areaPx2, 0)
  assert(near(area, 1200) && near(area, parent.areaPx2), 'Secondary pieces do not cover exactly the parent piece')
  const { minX, maxX, minY, maxY } = parent.boundsPx
  for (const { geometry: { positions, uvs } } of record.fragments) {
    assert(positions.length === uvs.length, 'Secondary clipping dropped inherited UV vertices')
    for (let i = 0; i < positions.length; i += 2) {
      const x = positions[i], y = positions[i + 1]
      assert(x >= minX - 1e-5 && x <= maxX + 1e-5 && y >= minY - 1e-5 && y <= maxY + 1e-5,
        'Secondary clipping reaches outside the selected parent fragment')
      assert(near(uvs[i], x / size.width) && near(uvs[i + 1], y / size.height),
        'Secondary UV was normalized to the small fragment instead of the original image')
    }
  }
}

function assertUnchangedSource(before: ChronoScene, after: ChronoScene, cut: string) {
  const retained = before.layers.filter(layer => layer.id !== cut)
  assert(retained.every(layer => encode(after.layers.find(candidate => candidate.id === layer.id)) === encode(layer)),
    'One or more siblings or unrelated layers changed during secondary Apply')
  assert(encode(after.timelines) === encode(before.timelines),
    'Secondary Apply changed Timeline including existing sibling keys')
}

async function run() {
  const original = texturedFractureSceneFixture('f6-hierarchy', size)
  await openEditorFixture(original, 'f6-hierarchy.chorono.json', () => findControl('f6-hierarchy'))
  await until(() => encode(fractureViewportSamples(samples)) === encode(fractureTextureColors), 'Original image did not render known samples')
  await openDestructionDock()
  await selectDestructionSource(texture)
  await pattern('grid')
  await setEditorNumber('Pattern columns', 4)
  await setEditorNumber('Pattern rows', 2)
  await setEditorNumber('Pattern angle', 0)
  await preview(8)
  const first = await apply()
  const root = generation(first, texture)
  const parent = root.fragments.find(part => near(part.boundsPx.minX, 60) && near(part.boundsPx.minY, 0))
  const sibling = root.fragments.find(part => near(part.boundsPx.minX, 0) && near(part.boundsPx.minY, 0))
  const siblingLayer = first.layers.find(layer => layer.id === sibling?.id)
  assert(parent && siblingLayer && root.generationIndex === 0, 'First Grid generation is missing the known parent/sibling')
  const keyed = await openKeyedSibling(first, siblingLayer)
  const siblingTrack = keyed.timelines.find(timeline => timeline.id === siblingTimelineId)?.tracks[0]
  assert(siblingTrack?.target === `layers.${siblingLayer.id}.transform.x`
    && siblingTrack.keyframes.length === 2
    && siblingTrack.keyframes[0].timeMs === 0 && siblingTrack.keyframes[0].value === siblingLayer.transform.x
    && siblingTrack.keyframes[1].timeMs === 700 && siblingTrack.keyframes[1].value === siblingLayer.transform.x + 18,
  'Sibling Timeline keys did not load with exact times and values')
  const baselinePng = await exportFractureEditorPng()
  const rootGroup = root.generationId + '-group'
  await openDestructionDock()
  await selectEditorTab(editorTabHost, 'sceneExplorer')
  await selectTree(rootGroup)
  await until(() => sourcePicker()?.value === '', 'Applied group should wait for an explicit descendant choice')
  const incidentOptions = Array.from(sourcePicker()?.options ?? []).map(option => option.value).filter(Boolean)
  assert(encode(incidentOptions.sort()) === encode(root.fragments.map(fragment => fragment.id).sort())
    && destructionPanel()?.textContent?.includes('Choose a fragment in'),
  'Applied group did not restrict the picker to its own fragments')
  await expandTreeGroup(rootGroup)
  // The intentionally keyed sibling cannot be replaced by static geometry.
  await selectTree(siblingLayer.id)
  assert(sourcePicker()?.value === siblingLayer.id, 'Scene Explorer did not bind the exact sibling as Source')
  await clickDestructionButton('Preview')
  await until(() => destructionPanel()?.querySelector('[role="alert"]'), 'Driven secondary source has no diagnostic')
  assert(/static|animat|key|driv/i.test(destructionPanel()?.querySelector('[role="alert"]')?.textContent ?? '')
    && destructionButton('Apply Fracture')?.disabled && !candidate().length
    && encode(await inspectEditorScene()) === encode(keyed),
  'Rejected secondary request left partial geometry or touched existing keys')
  results.push('The applied group scopes Source to its own fragments. A keyed sibling is explicitly rejected with its exact layers, manifest and Timeline intact.')

  await selectTree(rootGroup)
  assert(!document.querySelector('[data-applied-fracture-overlay]'), 'Fragment Colors must be off for plain viewport picking')
  await requestFracturePointer(check, fractureCompositionClient(origin.x + parent.centroidPx.x, origin.y + parent.centroidPx.y))
  await until(() => sourcePicker()?.value === parent.id && row(parent.id)?.getAttribute('aria-selected') === 'true',
    'Plain viewport click did not choose the exact fragment in Destruction and Scene Explorer')
  const label = destructionPanel()?.querySelector('[data-destruction-source-lineage]')?.textContent
  assert(label?.includes('Generation 1') && label.includes('Four tones'), 'Selected first fragment has no origin and generation label')
  await pattern('wood')
  await setEditorNumber('Pattern count', 4)
  await setEditorNumber('Pattern angle', 20)
  await setEditorNumber('Pattern stretch', 2)
  await setEditorNumber('Seed', 93)
  const predicted = await preview(4)
  check.dataset.screenshotRequest = 'secondary-preview'
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture secondary preview')
  assert(encode(await inspectEditorScene()) === encode(keyed), 'Secondary Preview rewrote the source or existing authoring')
  const previewPng = await exportFractureEditorPng()
  assert(previewPng.length === baselinePng.length && baselinePng.every((byte, index) => byte === previewPng[index]),
    'Secondary preview affected the actual exported artwork')
  const applied = await apply()
  const child = generation(applied, parent.id)
  assert(child.generationIndex === 1
    && child.geometryAuthoring?.lineage?.parentGenerationId === root.generationId
    && child.geometryAuthoring.lineage.parentFragmentId === parent.id
    && child.geometryAuthoring.pattern?.kind === 'wood' && child.rootSeed === 93,
  'Published sub-fracture did not retain lineage and its own Wood/seed provenance')
  assert(encode(child.fragments.map(fragment => fragment.id)) === encode(predicted.map(part => part.id))
    && applied.layers.find(layer => layer.id === parent.id)?.hidden === true
    && applied.layers.find(layer => layer.id === child.generationId + '-group')?.parentId === rootGroup,
  'Apply replaced the wrong hierarchy or published fragment IDs other than Preview')
  assertInheritedUv(child, parent)
  assertUnchangedSource(keyed, applied, parent.id)
  assert(encode(generation(applied, texture)) === encode(root), 'Parent fracture manifest changed')
  results.push(`A trusted click with Colors off picks the exact fragment. Four Wood parts from seed 93 preserve its 1,200 px² and source UV. Preview has no source change and all ${baselinePng.length} PNG bytes match. Siblings and Timeline keys stay byte-for-byte intact.`)

  await until(() => encode(fractureViewportSamples(samples)) === encode(fractureTextureColors),
    'Secondary clipping changed four known image colors')
  await clickEditorControl('↶')
  const undone = await inspectEditorScene()
  assert(encode(undone.layers) === encode(keyed.layers)
    && encode(undone.physics) === encode(keyed.physics) && encode(undone.timelines) === encode(keyed.timelines),
  'One Undo did not restore the exact first generation and sibling track state')
  await clickEditorControl('↷')
  const redone = await saveFractureEditorScene()
  assert(encode(redone.layers) === encode(applied.layers)
    && encode(redone.physics) === encode(applied.physics) && encode(redone.timelines) === encode(applied.timelines),
  'One Redo did not restore the exact secondary geometry or sibling tracks')
  results.push('One Undo restores the complete first-generation scene; one Redo restores exactly the child hierarchy, siblings and Timeline.')

  await openEditorFixture(fractureSceneFixture('f6-other', { ...newRectLayer(), id: 'other' }),
    'f6-other.chorono.json', () => findControl('f6-other'))
  await openEditorFixture(redone, 'f6-reopened.chorono.json', () => findControl(siblingTimelineId))
  const reopened = await inspectEditorScene()
  const portable = generation(reopened, parent.id)
  assertInheritedUv(portable, parent)
  assert(portable.topologyHash === child.topologyHash
    && encode(portable.geometryAuthoring?.lineage) === encode(child.geometryAuthoring?.lineage)
    && encode(reopened.timelines) === encode(keyed.timelines),
  'Portable reopen lost child lineage, editable topology or an exact sibling key')
  await until(() => encode(fractureViewportSamples(samples)) === encode(fractureTextureColors),
    'Portable secondary generation changed original raster colors')
  await openDestructionDock()
  await selectEditorTab(editorTabHost, 'sceneExplorer')
  const childGroup = child.generationId + '-group'
  await expandTreeGroup(rootGroup)
  await selectTree(childGroup)
  await until(() => sourcePicker()?.value === '', 'Reopened child group should wait for an explicit fragment choice')
  assert(encode(Array.from(sourcePicker()?.options ?? []).map(option => option.value).filter(Boolean).sort())
    === encode(child.fragments.map(fragment => fragment.id).sort()), 'Reopened child group did not restrict Source to its own descendants')
  await expandTreeGroup(childGroup)
  await selectTree(child.fragments[0].id)
  await until(() => sourcePicker()?.value === child.fragments[0].id
    && destructionPanel()?.querySelector('[data-destruction-source-lineage]')?.textContent?.includes('Generation 2'),
  'Reopened child is missing its selectable Generation 2 context')
  results.push('Native Save Scene JSON and reopen preserve explicit parent identity, child UVs, image colors and sibling keys. The reopened child group exposes only its own Generation 2 fragments.')
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:620px'
check.innerHTML = '<button id="run">Run secondary fracture acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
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
