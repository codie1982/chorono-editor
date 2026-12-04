import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { RigidBodyBakeAdapter } from '@/lib/bake/adapters/RigidBodyBakeAdapter'
import { newRectLayer } from '@/lib/defaults'
import { makeApplyVoronoiFractureBakeCmd } from '@/lib/editor/commands-voronoi-fracture-bake'
import { PhysicsBakeRecipeFactory } from '@/lib/physics/PhysicsBakeRecipeFactory'
import { ResourceBudget } from '@/lib/resources/budget'
import type { ChronoScene } from '@/lib/types'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import {
  clickDestructionButton as clickPanel, destructionButton as paneButton, destructionPanel as panel, editorTabHost as tabs,
  fractureSceneFixture as fixture, fractureTextureColors as expectedColors, fractureViewportSamples as viewportSamples,
  openDestructionDock as openDock, saveFractureEditorScene as saveScene, selectDestructionSource as selectSource,
  texturedFractureSceneFixture,
} from './destructionBrowserHarness'

const overlay = () => document.querySelector('[data-destruction-preview]')
const paths = () => Array.from(overlay()?.querySelectorAll('path') ?? [])
  .map(path => ({ id: path.dataset.destructionFragment, d: path.getAttribute('d') }))
const encode = (value: unknown) => JSON.stringify(value)
const results: string[] = []

async function preview(count: number) {
  await clickPanel('Preview')
  await until(() => !!overlay() && paneButton('Apply Fracture')?.disabled === false || panel()?.querySelector('[role="alert"]'),
    'The native Destruction worker did not finish.')
  assert(paths().length === count, 'Unexpected fragment count · ' + panel()?.textContent)
  return paths()
}

async function apply() {
  await clickPanel('Apply Fracture')
  await until(() => panel()?.textContent?.includes('Fracture applied.'), 'The editor did not publish the fracture.')
  assert(!overlay(), 'Applied fracture retained a temporary overlay.')
}

async function shapeAcceptance() {
  const shape = newRectLayer()
  const source = fixture('f1-geometry', { ...shape, id: 'wall', name: 'Wall',
    size: { width: 240, height: 90 }, style: { fill: { type: 'solid', color: '#3869ad' } },
    transform: { ...shape.transform, x: 80, y: 60, anchorX: 120, anchorY: 45 } })
  await openEditorFixture(source, 'f1-geometry.chorono.json', () => findControl('f1-geometry'))
  await selectEditorTab(tabs, 'physicsSimulations')
  const solver = document.querySelector('[role="tablist"][aria-label="Physics solver"]')
  assert(solver?.textContent?.includes('Rigid') && solver.textContent.includes('Particle')
    && !solver.textContent.includes('Fracture'), 'New fracture authoring is still exposed in the Physics solver.')
  await openDock()
  assert(!panel()?.textContent?.includes('Legacy fracture bakes'), 'A scene without legacy bakes shows compatibility controls.')
  results.push('Physics exposes its Rigid and Particle tabs. Destruction owns geometry and omits legacy controls for new scenes.')
  await selectSource('wall')
  await setEditorNumber('Fragment count', 8)
  await setEditorNumber('Seed', 42)
  const baseline = await inspectEditorScene()
  const initialHistory = document.querySelector('[aria-label="Local recovery"]')?.getAttribute('title')
  assert(baseline.timelines[0]?.tracks.length === 1, 'Reference Timeline key did not load.')
  const before = await preview(8)
  assert(encode(await inspectEditorScene()) === encode(baseline), 'Preview wrote into the native scene.')
  assert(document.querySelector('[aria-label="Local recovery"]')?.getAttribute('title') === initialHistory,
    'Preparing a preview changed editor history.')
  await setEditorNumber('Seed', 43)
  await until(() => !overlay(), 'A seed change retained the stale viewport overlay.')
  assert(paneButton('Apply Fracture')?.disabled, 'A seed change left the stale result applicable.')
  const changed = await preview(8)
  assert(encode(changed.map(item => item.d)) !== encode(before.map(item => item.d)), 'A second seed produced the first layout.')
  await clickPanel('Cancel')
  assert(!overlay() && paneButton('Apply Fracture')?.disabled, 'Cancel retained a temporary candidate.')
  assert(encode(await inspectEditorScene()) === encode(baseline), 'Cancel changed the scene.')
  await setEditorNumber('Seed', 42)
  const fresh = await preview(8)
  assert(encode(fresh) === encode(before), 'Same seed did not reproduce identical IDs and paths.')
  results.push('Real worker previews were source/history-pure, stale seed blocked Apply, Cancel removed the candidate, and eight paths repeated exactly.')

  await apply()
  const applied = await inspectEditorScene()
  const manifest = applied.physics?.fractureGenerations?.[0]
  assert(manifest?.schemaVersion === 2 && manifest.geometryAuthoring && manifest.rootSeed === 42, 'Geometry provenance was not published.')
  assert(encode(manifest.fragments.map(fragment => fragment.id)) === encode(fresh.map(fragment => fragment.id)), 'Apply regenerated component IDs.')
  const group = applied.layers.find(layer => layer.id === manifest.generationId + '-group')
  const pieces = applied.layers.filter(layer => layer.parentId === group?.id)
  assert(group?.name === 'Wall · Fracture' && pieces.length === 8 && pieces.every(layer => layer.mesh2d?.source.kind === 'authored'),
    'Fracture did not create one selectable Mesh2D group.')
  assert(applied.layers.find(layer => layer.id === 'wall')?.hidden === true, 'The retained source was drawn next to its fragments.')
  assert(encode(applied.timelines) === encode(baseline.timelines) && !applied.physics?.rigidBakes.length,
    'Geometry Apply assigned Timeline data or a rigid bake.')
  await clickEditorControl('↶')
  assert(encode(await inspectEditorScene()) === encode(baseline), 'One native Undo did not restore the source and reference key.')
  await clickEditorControl('↷')
  const redone = await inspectEditorScene()
  assert(encode(redone.physics) === encode(applied.physics) && encode(redone.layers) === encode(applied.layers),
    'Native Redo changed applied part geometry or IDs.')
  results.push('Apply published the exact eight editable pieces in one group with one Undo/Redo, no physics playback and an unchanged Timeline.')

  const portable = await saveScene()
  const blank = fixture('f1-other', { ...shape, id: 'other', name: 'Other artwork' })
  await openEditorFixture(blank, 'f1-other.chorono.json', () => findControl('f1-other'))
  await openEditorFixture(portable, 'f1-reopened.chorono.json', () => findControl('f1-geometry'))
  const reloaded = await inspectEditorScene()
  assert(reloaded.physics?.fractureGenerations?.[0]?.topologyHash === manifest.topologyHash
    && encode(reloaded.layers.map(layer => layer.id)) === encode(applied.layers.map(layer => layer.id)),
  'Portable save/reopen changed source placement, part IDs or topology.')
  results.push('Actual Save Scene JSON download reopened with the exact topology hash and part IDs.')
}

async function textureAcceptance() {
  const scene = texturedFractureSceneFixture('f1-texture')
  await openEditorFixture(scene, 'f1-texture.chorono.json', () => findControl('f1-texture'))
  await until(() => encode(viewportSamples()) === encode(expectedColors), 'The native viewport did not display the original four-tone texture.')
  const before = viewportSamples()
  await openDock()
  await selectSource('texture-wall')
  await setEditorNumber('Fragment count', 8)
  await setEditorNumber('Seed', 42)
  await preview(8)
  await apply()
  await until(() => encode(viewportSamples()) === encode(before), 'The assembled texture changed the native viewport samples.')
  const saved = await saveScene()
  const blank = fixture('f1-texture-other', { ...newRectLayer(), id: 'other' })
  await openEditorFixture(blank, 'f1-texture-other.chorono.json', () => findControl('f1-texture-other'))
  await openEditorFixture(saved, 'f1-texture-reopened.chorono.json', () => findControl('f1-texture'))
  await until(() => encode(viewportSamples()) === encode(before), 'The portable texture save did not reproduce the same samples.')
  results.push('Four independent native viewport RGBA samples matched the original texture after Apply and portable reopen.')
}

async function openLegacySection() {
  await openDock()
  const summary = Array.from(panel()?.querySelectorAll('summary') ?? [])
    .find(item => item.textContent?.trim() === 'Legacy fracture bakes')
  assert(summary, 'Legacy Destruction workflow is missing for the imported record.')
  if (!summary.closest('details')?.open) summary.click()
  await frames()
}

async function waitForLegacyReplacement() {
  await until(() => paneButton('Replace bake')?.disabled === false || panel()?.querySelector('[role="alert"]'),
    'Legacy replacement preview did not finish.')
  assert(paneButton('Replace bake')?.disabled === false, 'Legacy replacement preview failed · ' + panel()?.textContent)
}

/** Build a portable legacy scene with the original combined solver and
 * publication path so relocation covers real owned tracks and layer IDs. */
async function legacyAcceptance() {
  const shape = newRectLayer()
  const scene = fixture('f1-legacy', { ...shape, id: 'legacy-wall', name: 'Legacy wall',
    size: { width: 240, height: 90 }, style: { fill: { type: 'solid', color: '#3869ad' }, cornerRadius: 0 } })
  const { recipe, generation } = new PhysicsBakeRecipeFactory().compileVoronoi(scene, {
    sourceLayerId: 'legacy-wall', timelineId: 'f1-legacy', durationMs: 1000, fractureTimeMs: 500,
    fragmentCount: 4, seed: 42, generationId: 'old-wall', gravity: { x: 0, y: 0 },
  })
  const recordId = 'old-wall-combined'
  const prepared = await new RigidBodyBakeAdapter({ allocator: new ResourceBudget({ maxBytes: 32 * 1024 ** 2 }) })
    .prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
  let portable: ChronoScene
  try {
    portable = makeApplyVoronoiFractureBakeCmd({
      generation, recipe, tracks: prepared.tracks, sampleCount: prepared.report.sampleCount, recordId,
    }).execute(scene)
  } finally { prepared.release() }
  await openEditorFixture(portable, 'f1-legacy.chorono.json', () => findControl('f1-legacy'))
  await selectEditorTab(tabs, 'physicsSimulations')
  await clickEditorControl('Inspect Bake')
  const rigidInspector = document.querySelector('section[aria-label="Applied physics bakes"]')
  assert(rigidInspector?.textContent?.includes('No rigid bake has been applied'), 'Physics claimed the combined legacy record.')

  await openLegacySection()
  await until(() => panel()?.querySelector(`article[aria-labelledby="${recordId}-title"]`), 'Legacy record was not inspectable.')
  const before = await inspectEditorScene()
  const original = before.physics?.rigidBakes.find(record => record.id === recordId)
  assert(original?.recipe.fractureEvents?.length === 1 && original.tracks.length > 4, 'Legacy import lost fracture playback.')
  await clickPanel('Re-bake…')
  await waitForLegacyReplacement()
  await selectEditorTab(tabs, 'physicsSimulations')
  await openLegacySection()
  assert(paneButton('Replace bake')?.disabled === false && paneButton('Discard replacement')?.disabled === false,
    'Switching away from Destruction lost the retained replacement controls.')
  await clickPanel('Discard replacement')
  assert(encode(await inspectEditorScene()) === encode(before), 'Discarding the legacy replacement changed committed playback.')
  if (paneButton('Inspect Bake')) await clickPanel('Inspect Bake')
  await clickPanel('Re-bake…')
  await waitForLegacyReplacement()
  assert(encode(await inspectEditorScene()) === encode(before), 'Legacy replacement preview changed committed playback.')
  await clickPanel('Replace bake')
  await until(() => panel()?.querySelector(`article[aria-labelledby="${recordId}-title"]`), 'Legacy replacement did not return to its record.')
  const replaced = await inspectEditorScene()
  assert(replaced.physics?.rigidBakes.length === 1
    && replaced.physics.rigidBakes[0].id === recordId
    && replaced.physics.rigidBakes[0].fractureGeneration?.topologyHash === original.fractureGeneration?.topologyHash,
  'Legacy replacement duplicated the record or changed its fracture topology.')
  await clickPanel('Clear bake…')
  await clickPanel('Clear generated output')
  assert(!(await inspectEditorScene()).physics?.rigidBakes.length, 'Clearing the legacy record retained generated playback.')
  await clickEditorControl('↶')
  const restored = await inspectEditorScene()
  assert(encode(restored.physics) === encode(replaced.physics)
    && encode(restored.timelines) === encode(replaced.timelines), 'Undo did not restore the legacy bake and its tracks.')
  results.push('Imported legacy bake stays out of Physics. Re-bake survives dock switching, Discard leaves the scene intact, and Replace, Clear and Undo preserve record ownership.')
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:580px'
check.innerHTML = '<button id="run">Run Destruction acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
document.body.append(check)
const trigger = check.querySelector<HTMLButtonElement>('#run')!
const status = check.querySelector('#status')!
const report = check.querySelector('#report')!
trigger.onclick = async () => {
  trigger.disabled = true
  status.textContent = 'Running'
  try {
    await shapeAcceptance()
    await textureAcceptance()
    await legacyAcceptance()
    report.textContent = results.join('\n')
    status.textContent = 'PASS · ' + results.length + ' checks'
  } catch (error) {
    report.textContent = results.concat(error instanceof Error ? error.stack ?? error.message : String(error)).join('\n')
    status.textContent = 'FAIL'
  }
}
