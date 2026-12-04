import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import { selectEditorTab } from '@/components/splineEdit/__tests__/checkSplineToolsPanel'
import { newRectLayer } from '@/lib/defaults'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import type { ChronoScene, Layer } from '@/lib/types'
import type { FractureRegionGeneration } from '@/lib/types/fracture'
import {
  clickDestructionButton, destructionButton, destructionPanel, editorTabHost, exportFractureEditorPng,
  fractureCompositionClient, fractureSceneFixture, fractureTextureColors, fractureViewportSamples, openDestructionDock,
  requestFracturePointer, saveFractureEditorScene, selectDestructionSource, texturedFractureSceneFixture,
} from './destructionBrowserHarness'

const encode = (value: unknown) => JSON.stringify(value)
const results: string[] = []
const appliedOverlay = () => document.querySelector('[data-applied-fracture-overlay]')
const fragmentPaths = () => Array.from(appliedOverlay()?.querySelectorAll<SVGPathElement>('path[data-applied-fracture-fragment]') ?? [])
const topology = () => document.querySelector('[data-overlay="fragment-topology"]')
const explorerRow = (id: string) => document.querySelector<HTMLElement>(
  `[role="tree"][aria-label="Scene Explorer"] [role="treeitem"][data-virtual-row="${CSS.escape(id)}"]`,
)
const selectedFragments = () => fragmentPaths().filter(path => path.getAttribute('data-selected') === 'true')
  .map(path => path.getAttribute('data-applied-fracture-fragment'))

const settings = ['Fragment Colors', 'Fragment Topology'] as const
type Setting = typeof settings[number]

async function readSetting(label: Setting) {
  if (findControl('View options')?.getAttribute('aria-expanded') !== 'true') await clickEditorControl('View options')
  const control = document.querySelector<HTMLButtonElement>(`button[aria-pressed][aria-label="${label}"]`)
  assert(control && ['true', 'false'].includes(control.getAttribute('aria-pressed') ?? ''), 'Missing View toggle: ' + label)
  return control
}

async function closeViewOptions() {
  if (findControl('View options')?.getAttribute('aria-expanded') === 'true') await clickEditorControl('View options')
}

async function setSetting(label: Setting, enabled: boolean) {
  const control = await readSetting(label)
  if ((control.getAttribute('aria-pressed') === 'true') !== enabled) control.click()
  await frames()
  await closeViewOptions()
}

/** Exercise placement through the actual selectable dock and geometry worker. */
async function applyFracture(source: string, fragmentCount: number) {
  await openDestructionDock()
  await selectDestructionSource(source)
  await setEditorNumber('Fragment count', fragmentCount)
  await setEditorNumber('Seed', 42)
  await clickDestructionButton('Preview')
  const paths = () => Array.from(document.querySelectorAll<SVGPathElement>('[data-destruction-preview] path'))
  await until(() => destructionButton('Apply Fracture')?.disabled === false || destructionPanel()?.querySelector('[role="alert"]'),
    'Expected fracture preview for ' + source)
  assert(paths().length === fragmentCount, 'Wrong preview fragment count · ' + destructionPanel()?.textContent)
  const previewIds = paths().map(path => path.getAttribute('data-destruction-fragment')).sort()
  assert(previewIds.every(id => typeof id === 'string'), 'Preview is missing stable fragment IDs')
  await clickDestructionButton('Apply Fracture')
  await until(() => destructionPanel()?.textContent?.includes('Fracture applied.'), 'Apply did not complete for ' + source)
  assert(paths().length === 0, 'An applied generation still presents draft preview paths')
  return previewIds
}

function appliedGeneration(scene: ChronoScene, owner: string): FractureRegionGeneration {
  const generation = scene.physics?.fractureGenerations?.find(item => item.source.ownerId === owner)
  assert(generation?.schemaVersion === 2 && generation.geometryAuthoring, 'No applied geometry generation for ' + owner)
  return generation
}

function materialSnapshot(scene: ChronoScene, fragments: readonly string[]) {
  return scene.layers.filter(layer => fragments.includes(layer.id)).map(layer => {
    assert(layer.mesh2d, 'Applied fragment has no editable Mesh2D')
    return { id: layer.id, style: layer.style, source: layer.mesh2d.source, geometry: layer.mesh2d.geometry, appearance: layer.mesh2d.appearance }
  })
}

function paletteSnapshot() {
  return fragmentPaths().map(path => ({
    id: path.getAttribute('data-applied-fracture-fragment'),
    generation: path.getAttribute('data-fracture-generation'),
    fill: path.getAttribute('fill'),
  })).sort((a, b) => (a.id ?? '').localeCompare(b.id ?? ''))
}

async function selectCanvasFragment(local: { x: number; y: number }) {
  // Fixture is Flat 2D and the source has unit scale/zero rotation.
  await requestFracturePointer(panel, fractureCompositionClient(80 + local.x, 50 + local.y))
}

async function selectExplorerFragment(id: string) {
  const row = explorerRow(id)
  assert(row, 'Missing real Scene Explorer row ' + id)
  const name = row.querySelector('span[title]')
  assert(name, 'Fragment row has no visible Name cell')
  const rect = name.getBoundingClientRect()
  const x = rect.left + rect.width / 2, y = rect.top + rect.height / 2
  assert(name.contains(document.elementFromPoint(x, y)), 'Fragment name target is clipped')
  await requestFracturePointer(panel, { x, y })
}

async function runInspection() {
  const scene = texturedFractureSceneFixture('f2-inspection')
  const rect = newRectLayer()
  const singleColor: Layer = { ...rect, id: 'plain-wall', name: 'Single-color wall',
    size: { width: 240, height: 90 }, style: { fill: { type: 'solid', color: '#3869ad' }, cornerRadius: 0 },
    transform: { ...rect.transform, x: 80, y: 240, anchorX: 120, anchorY: 45 } }
  await openEditorFixture({ ...scene, layers: [...scene.layers, singleColor] },
    'f2-inspection.chorono.json', () => findControl('f2-inspection'))
  await until(() => encode(fractureViewportSamples()) === encode(fractureTextureColors), 'Original viewport texture samples disagree')
  const textureIds = await applyFracture('texture-wall', 8)
  const plainIds = await applyFracture('plain-wall', 6)
  const applied = await inspectEditorScene()
  const texture = appliedGeneration(applied, 'texture-wall')
  const plain = appliedGeneration(applied, 'plain-wall')
  const allIds = [...textureIds, ...plainIds]
  const material = materialSnapshot(applied, allIds)
  assert(encode(fractureViewportSamples()) === encode(fractureTextureColors), 'Applied pieces changed the texture colors')

  assert((await readSetting('Fragment Colors')).getAttribute('aria-pressed') === 'false'
    && (await readSetting('Fragment Topology')).getAttribute('aria-pressed') === 'false', 'Applied inspection settings changed the clean default canvas')
  await closeViewOptions()
  assert(!appliedOverlay() && !topology(), 'Applied diagnostics appeared with both controls off')
  const originalPng = await exportFractureEditorPng()
  await setSetting('Fragment Colors', true)
  await until(() => fragmentPaths().length === 14, 'Applied fragment colors did not appear')
  const palette = paletteSnapshot()
  assert(palette.every(part => part.generation === texture.generationId || part.generation === plain.generationId)
    && new Set(palette.filter(part => part.generation === plain.generationId).map(part => part.fill)).size === 6
    && encode(palette.map(part => part.id).sort()) === encode([...allIds].sort()),
  'Color overlay did not distinguish all plain fragments or use the applied IDs')
  assert(!topology(), 'Fragment Colors unexpectedly enabled topology')
  assert(encode(fractureViewportSamples()) === encode(fractureTextureColors), 'SVG colors leaked into the texture artwork canvas')
  results.push('Eight textured and six same-color parts use applied IDs. Fragment Colors makes them distinct as an editor overlay.')

  await selectEditorTab(editorTabHost, 'sceneExplorer')
  const groupId = texture.generationId + '-group'
  const group = explorerRow(groupId)
  assert(group && group.textContent?.includes('Four tones · Fracture'), 'Source-named fragment group is absent in Scene Explorer')
  if (group.getAttribute('aria-expanded') === 'false') {
    const expand = group.querySelector<HTMLButtonElement>('button[title="Expand"]')
    assert(expand, 'Real fracture group has no expand control')
    expand.click()
    await frames()
  }
  const first = texture.fragments[0]
  const second = texture.fragments[texture.fragments.length - 1]
  assert(explorerRow(first.id) && explorerRow(second.id), 'Fragment children are missing from Scene Explorer')
  await selectCanvasFragment(first.centroidPx)
  await until(() => explorerRow(first.id)?.getAttribute('aria-selected') === 'true',
    'Trusted viewport click did not select the exact visible fragment in Scene Explorer')
  assert(encode(selectedFragments()) === encode([first.id]), 'Viewport did not highlight its selected fragment')
  await selectExplorerFragment(second.id)
  await until(() => encode(selectedFragments()) === encode([second.id]), 'Selecting the Scene Explorer row did not update viewport highlight')
  assert(explorerRow(second.id)?.getAttribute('aria-selected') === 'true'
    && appliedOverlay()?.querySelector(`[data-fracture-selection-outline="${CSS.escape(second.id)}"]`),
  'Scene Explorer and the visible highlight did not use the same selected fragment ID')
  results.push('Trusted viewport and Scene Explorer clicks select the exact same fragment in both directions.')

  await setSetting('Fragment Topology', true)
  await until(topology, 'Independent topology toggle produced no overlay')
  assert(encode(paletteSnapshot()) === encode(palette), 'Topology changed active fragment hues')
  await setSetting('Fragment Colors', false)
  assert(topology() && paletteSnapshot().every(part => part.fill === 'none' || part.fill === null),
    'Topological inspection lost its visibility or retained color when colors were switched off')
  await setSetting('Fragment Colors', true)
  assert(topology(), 'Fragment Colors unexpectedly cleared topology')
  const inspectedPng = await exportFractureEditorPng()
  assert(originalPng.length === inspectedPng.length && originalPng.every((byte, index) => byte === inspectedPng[index]),
    'Applied fragment diagnostics changed at least one byte in the actual PNG export')
  results.push(`Independent Topology toggle; actual 640×360 PNG with both overlays and selection matches all ${originalPng.length} bytes.`)

  const saved = await saveFractureEditorScene()
  const blank = fractureSceneFixture('f2-other', { ...newRectLayer(), id: 'other' })
  await openEditorFixture(blank, 'f2-other.chorono.json', () => findControl('f2-other'))
  await openEditorFixture(saved, 'f2-reopened.chorono.json', () => findControl('f2-inspection'))
  await setSetting('Fragment Colors', true)
  await until(() => fragmentPaths().length === 14, 'Portable reopen lost fragment inspection identities')
  assert(encode(paletteSnapshot()) === encode(palette), 'Portable reopen changed generation, part identity or hue')
  assert(encode(materialSnapshot(await inspectEditorScene(), allIds)) === encode(material),
    'Fragment inspection or portable reopen changed mesh UV geometry/material')
  await until(() => encode(fractureViewportSamples()) === encode(fractureTextureColors), 'Portable reopen changed one or more source texture samples')
  results.push('Portable save/reopen preserves the two generation palettes, every UV/material record and four independent texture samples.')
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const panel = document.createElement('aside')
panel.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:600px'
panel.innerHTML = '<button id="run">Run fragment inspection acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
document.body.append(panel)
const trigger = panel.querySelector<HTMLButtonElement>('#run')!
const status = panel.querySelector('#status')!
const report = panel.querySelector('#report')!
trigger.onclick = async () => {
  trigger.disabled = true
  status.textContent = 'Running'
  try {
    await runInspection()
    report.textContent = results.join('\n')
    status.textContent = 'PASS · ' + results.length + ' checks'
  } catch (error) {
    report.textContent = results.concat(error instanceof Error ? error.stack ?? error.message : String(error)).join('\n')
    status.textContent = 'FAIL'
  }
}
