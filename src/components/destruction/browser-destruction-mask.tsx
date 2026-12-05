import { createRoot } from 'react-dom/client'
import EditorPage from '@/app/page'
import { newRectLayer, newSplineLayerFromData } from '@/lib/defaults'
import {
  assertEditorTest as assert, clickEditorControl, editorFrames as frames, findEditorControl as findControl,
  inspectEditorScene, openEditorFixture, setEditorNumber, untilEditor as until,
} from '@/lib/resources/testing/EditorSceneBrowserHarness'
import { createRectangleSpline, mergeSplineData } from '@/lib/spline'
import type { Asset, ChronoScene, Transform } from '@/lib/types'
import type { FractureRegionGeneration } from '@/lib/types/fracture'
import {
  clickDestructionButton, destructionButton, destructionPanel, exportFractureEditorPng,
  fractureSceneFixture, fractureTextureColors, fractureViewportSamples, openDestructionDock,
  requestFracturePointer, saveFractureEditorScene, selectDestructionSource, texturedFractureSceneFixture,
} from './destructionBrowserHarness'

const results: string[] = []
const size = { width: 100, height: 40 }
const textureSource = 'texture-wall'
const centerAssetId = 'f7-centered'
const thickAssetId = 'f7-thick'
const gapAssetId = 'f7-gap'
const teeAssetId = 'f7-tee'
const asymmetricAssetId = 'f7-asymmetric'
const encode = (value: unknown) => JSON.stringify(value)
const near = (a: number, b: number, tolerance = 1e-5) => Math.abs(a - b) <= tolerance
const candidate = () => Array.from(document.querySelectorAll<SVGPathElement>('[data-destruction-preview] path[data-destruction-fragment]'))
  .map(path => ({ id: path.dataset.destructionFragment, d: path.getAttribute('d') }))
const crackPaths = () => Array.from(document.querySelectorAll<SVGPathElement>('path[data-destruction-mask-crack]'))

/** Raster coordinates match the 100×40 source one-for-one. A pair of
 * adjacent center columns straddles the exact edge x=50. */
function maskAsset(id: string, name: string, draw: (canvas: CanvasRenderingContext2D) => void): Asset {
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#fff'
  draw(ctx)
  return { id, name, type: 'image', ...size, url: canvas.toDataURL('image/png') }
}

/** Generate known source artwork and separately referenced raster crack maps. */
function fixture(id: string, assets: Asset[], transform?: Partial<Transform>): ChronoScene {
  const source = texturedFractureSceneFixture(id, size)
  const [art, ...layers] = source.layers
  return {
    ...source, assets: [...source.assets, ...assets],
    layers: [{ ...art, transform: { ...art.transform, ...transform } }, ...layers],
  }
}

/** Change native menu choices, preserving the same editor event contract. */
async function select(label: string, value: string, scope: ParentNode | null = destructionPanel()) {
  const input = scope?.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)
  assert(input && !input.disabled && Array.from(input.options).some(option => option.value === value),
    'Unavailable native option ' + label + ' · ' + value)
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
  await frames()
}

async function openMask(scene: ChronoScene, mask: Asset) {
  await openEditorFixture(scene, scene.composition.id + '.chorono.json', () => findControl(scene.composition.id))
  await openDestructionDock()
  await selectDestructionSource(textureSource)
  await select('Fracture pattern', 'maskMap')
  await select('Mask image', mask.id)
}

/** Wait for the real asynchronous mask image decode and geometry worker. */
async function preview(count: number) {
  await clickDestructionButton('Preview')
  await until(() => destructionButton('Apply Fracture')?.disabled === false || destructionPanel()?.querySelector('[role="alert"]'),
    'Mask preview did not complete its image decode and geometry job')
  const parts = candidate()
  assert(parts.length === count && !!crackPaths().length,
    'Wrong Mask Map preview count or missing viewport cracks · ' + destructionPanel()?.textContent)
  return parts
}

async function stale(message: string) {
  await until(() => !!destructionButton('Apply Fracture')?.disabled && !candidate().length && !crackPaths().length, message)
}

async function capture(label: string) {
  check.dataset.screenshotRequest = label
  await until(() => !check.dataset.screenshotRequest, 'Browser did not capture the Mask Map viewport')
}

function generation(scene: ChronoScene): FractureRegionGeneration {
  const record = scene.physics?.fractureGenerations?.find(item => item.source.ownerId === textureSource)
  assert(record?.schemaVersion === 2 && record.algorithm.id === 'mask-map-region' && record.geometryAuthoring?.maskMap,
    'Missing portable Mask Map pattern and asset provenance')
  assert(!scene.physics?.rigidBakes.length, 'Mask Map geometry unexpectedly generated a physics bake')
  return record
}

async function apply(expectedIds?: ReturnType<typeof candidate>) {
  await clickDestructionButton('Apply Fracture')
  await until(() => destructionPanel()?.textContent?.includes('Fracture applied.'), 'Mask Map Apply did not publish')
  const scene = await saveFractureEditorScene()
  const record = generation(scene)
  if (expectedIds) assert(encode(record.fragments.map(part => part.id)) === encode(expectedIds.map(part => part.id)),
    'Mask Map Apply changed the previewed piece identities')
  return scene
}

/** Verify local area and UV independently of artwork transform and raster. */
function assertFragments(record: FractureRegionGeneration, areas: readonly number[], tolerance = 1e-5) {
  const actual = record.fragments.map(part => part.areaPx2).sort((a, b) => a - b)
  const sorted = [...areas].sort((a, b) => a - b)
  assert(actual.length === sorted.length && actual.every((area, i) => near(area, sorted[i], tolerance)),
    'Wrong Mask Map regions in local px² · ' + actual.join(', '))
  assert(near(actual.reduce((sum, area) => sum + area, 0), size.width * size.height), 'Mask Map discarded solid material')
  for (const { geometry: { positions, uvs } } of record.fragments) {
    assert(positions.length === uvs.length, 'Mask Map dropped inherited image UV')
    for (let i = 0; i < positions.length; i += 2) {
      assert(near(uvs[i], positions[i] / size.width) && near(uvs[i + 1], positions[i + 1] / size.height),
        'Mask Map refit source artwork inside each fragment')
    }
  }
}

async function undo() {
  await clickEditorControl('↶')
  const scene = await inspectEditorScene()
  assert(!scene.physics?.fractureGenerations?.length && !scene.layers.find(layer => layer.id === textureSource)?.hidden,
    'One Undo did not restore original source and remove the Mask Map generation')
  return scene
}

/** Publish a changed mask through the product's Texture View at the same asset
 * ID. The touched pixel sits on the black side, away from the crack. Its brush
 * color is below the chosen threshold, so revision changes without a cut shift. */
async function reviseTexture() {
  await clickEditorControl('Texture View')
  await clickEditorControl('Open texture Centered crack mask')
  const editor = () => document.querySelector<HTMLElement>('[aria-label="Texture Mode editor"]')
  const canvas = () => editor()?.querySelector<HTMLCanvasElement>('canvas[aria-label="Image painting canvas"]')
  const pixel = () => canvas()?.getContext('2d')?.getImageData(25, 10, 1, 1).data
  await until(() => {
    const sample = pixel()
    return sample?.[0] === 0 && sample[3] === 255
  }, 'Texture Edit did not load the original crack raster')
  await until(() => editor()?.textContent?.includes('Source ready'), 'Texture Edit source is unavailable for painting')
  const bounds = canvas()!.getBoundingClientRect()
  await requestFracturePointer(check, { x: bounds.left + bounds.width * .255, y: bounds.top + bounds.height * .2625 })
  await until(() => !!pixel()?.[0] && !!editor()?.querySelector('[aria-label="Unsaved draft"]'),
    'Trusted brush edit did not change the input raster')
  await select('Apply scope', 'shared', editor())
  await clickEditorControl('Apply & return')
  await until(() => !editor() && !!findControl('Back to scene'), 'Texture Edit did not finish publishing the revised mask')
  await clickEditorControl('Back to scene')
}

/** Validate non-mutating Preview, full export independence and exact apply,
 * then exercise same-ID texture publication and portable provenance. */
async function centeredTexture(mask: Asset) {
  const scene = fixture('f7-image-mask', [mask])
  await openMask(scene, mask)
  const samples = [[95, 57], [163, 57], [100, 80], [158, 81]]
  await until(() => encode(fractureViewportSamples(samples)) === encode(fractureTextureColors), 'Known source colors did not render')
  const before = await inspectEditorScene()
  const clean = await exportFractureEditorPng()
  const initial = await preview(2)
  await capture('centered-mask-preview')
  const previewExport = await exportFractureEditorPng()
  assert(encode(await inspectEditorScene()) === encode(before), 'Mask Preview mutated the scene, asset or Timeline')
  assert(clean.length === previewExport.length && clean.every((byte, i) => byte === previewExport[i]),
    'Crack or fragment overlays leaked into actual PNG output')
  const applied = await apply(initial)
  const record = generation(applied)
  assertFragments(record, [2000, 2000])
  assert(encode(applied.timelines) === encode(before.timelines), 'Mask Map Apply wrote Timeline channels')
  const originalRevision = record.geometryAuthoring?.maskMap?.assetRevision
  assert(originalRevision, 'Imported mask raster lacks a revision')
  await until(() => encode(fractureViewportSamples(samples)) === encode(fractureTextureColors), 'Applied Mask Map lost source colors')
  await undo()
  results.push(`The imported 100×40 raster produces exactly two 2,000 px² fragments. Source UV and Timeline stay intact, and all ${clean.length} exported PNG bytes match with preview on and off.`)

  await preview(2)
  await setEditorNumber('Mask threshold', .7)
  await stale('Threshold change retained stale fragment Apply or the extracted crack')
  await preview(2)
  await reviseTexture()
  await stale('Publication at the same Mask image ID did not invalidate the old candidate')
  assert(destructionPanel()?.querySelector<HTMLSelectElement>('[aria-label="Mask image"]')?.value === mask.id,
    'Same-ID Texture Edit publication lost the Mask image binding')
  const revisedSource = await inspectEditorScene()
  const editableMask = revisedSource.assets.find(asset => asset.id === mask.id)?.editableImage
  assert(editableMask, 'Published the revised mask without the editable Texture Edit document')
  const revised = await preview(2)
  const revisedScene = await apply(revised)
  const revisedRecord = generation(revisedScene)
  assertFragments(revisedRecord, [2000, 2000])
  const map = revisedRecord.geometryAuthoring?.maskMap
  assert(map?.assetId === mask.id && map.threshold === .7 && map.assetRevision !== originalRevision,
    'Recomputed Apply did not record the registered revised mask with the active threshold')
  const undone = await undo()
  assert(encode(undone.layers) === encode(revisedSource.layers)
    && encode(undone.timelines) === encode(revisedSource.timelines)
    && encode(undone.assets.find(asset => asset.id === mask.id)?.editableImage) === encode(editableMask),
  'Geometry Undo did not preserve the prior Texture Edit publication')
  await openEditorFixture(fractureSceneFixture('f7-scratch', { ...newRectLayer(), id: 'other' }),
    'f7-scratch.chorono.json', () => findControl('f7-scratch'))
  await openEditorFixture(revisedScene, 'f7-reopened.chorono.json', () => findControl('f7-image-mask'))
  const reopened = await inspectEditorScene()
  const after = generation(reopened)
  assert(encode(after.geometryAuthoring?.maskMap) === encode(map) && after.topologyHash === revisedRecord.topologyHash,
    'Save Scene JSON and reopen changed the recorded Texture Edit revision, UV or fracture topology')
  assert(encode(reopened.assets.find(asset => asset.id === mask.id)?.editableImage) === encode(editableMask),
    'Reopen lost the exact Texture Edit document')
  await until(() => encode(fractureViewportSamples(samples)) === encode(fractureTextureColors), 'Reopened fracture did not preserve source colors')
  results.push('Threshold and a trusted brush revision in Texture View each invalidate the old candidate. Apply keeps the same mask asset ID, Undo restores the prior artwork, and real Save/reopen preserves the editable mask and fracture provenance.')
}

/** Look for pixel-to-geometry errors in thick, disconnected and branched maps. */
async function topologyMasks(thick: Asset, gap: Asset, tee: Asset) {
  await openMask(fixture('f7-mask-topology', [thick, gap, tee]), thick)
  await preview(2)
  assertFragments(generation(await apply()), [2000, 2000])
  const intact = await undo()

  await select('Mask image', gap.id)
  await setEditorNumber('Mask gap', 0)
  await clickDestructionButton('Preview')
  await until(() => destructionPanel()?.querySelector('[role="alert"]'), 'Unbridged open-end crack did not report a diagnostic')
  assert(destructionButton('Apply Fracture')?.disabled && !candidate().length
    && encode(await inspectEditorScene()) === encode(intact), 'Unbridged opens published a partial split')
  await setEditorNumber('Mask gap', 5)
  await preview(2)
  assertFragments(generation(await apply()), [2000, 2000])
  await undo()

  await select('Mask image', tee.id)
  await setEditorNumber('Mask gap', 0)
  await preview(3)
  const topology = generation(await apply())
  assertFragments(topology, [1000, 1000, 2000], 2)
  results.push('A thick, soft-edged stripe removes zero material. A gapped crack refuses Apply at zero tolerance and splits after closing the gap. A T junction produces three regions with the full 4,000 px² conserved.')
}

/** A 20×10 void straddles this 100×40 plate's center. The straight
 * crack meets both sides of the hole; each piece loses exactly half the void. */
async function holedMask(mask: Asset) {
  const data = mergeSplineData(createRectangleSpline(size), createRectangleSpline({ width: 20, height: 10 }))
  data.fillRule = 'evenodd'
  const plate = { ...newSplineLayerFromData(data, { name: 'Holed plate', x: 200, y: 125 }), id: textureSource,
    style: { fill: { type: 'solid' as const, color: '#3869ad' } } }
  await openMask(fractureSceneFixture('f7-mask-hole', plate, [mask]), mask)
  const points = [[200, 125], [170, 118], [230, 135]]
  const colors = [[255, 255, 255, 255], [56, 105, 173, 255], [56, 105, 173, 255]]
  await until(() => encode(fractureViewportSamples(points)) === encode(colors), 'Holed source artwork did not show a 20×10 void')
  await preview(2)
  const record = generation(await apply())
  assert(near(record.source.areaPx2, 3800) && record.fragments.every(fragment => near(fragment.areaPx2, 1900)),
    'Mask cut filled an opening or dropped material at the hole crossings')
  await until(() => encode(fractureViewportSamples(points)) === encode(colors), 'Mask Map filled the visible source hole after Apply')
  results.push('A centered crack across a 20×10 source hole produces two 1,900 px² pieces. The hole remains empty in the rendered artwork.')
}

/** A 90° source rotation turns a local vertical crack into a horizontal one.
 * At center (210,120), local x=30 and x=70 map to comp y=90 and y=150. */
async function flippedMask(mask: Asset) {
  const scene = fixture('f7-mask-flip', [mask], { x: 160, y: 100, rotationDeg: 90, scaleX: 1.5, scaleY: .75 })
  await openMask(scene, mask)
  await preview(2)
  const y = () => {
    const path = crackPaths()[0]
    return path.getPointAtLength(path.getTotalLength() / 2).y
  }
  assert(near(y(), 90, 1), 'Viewport crack did not use the source layer transform')
  const flip = destructionPanel()?.querySelector<HTMLInputElement>('input[aria-label="Flip mask X"]')
  assert(flip && !flip.checked, 'Missing independent horizontal mask flip')
  flip.click()
  await stale('Horizontal mask flip retained a candidate for the previous transform')
  const mirrored = await preview(2)
  assert(near(y(), 150, 1), 'Mirrored viewport crack did not move from local x=30 to x=70')
  await capture('transformed-mask-preview')
  const applied = generation(await apply(mirrored))
  assertFragments(applied, [1200, 2800])
  const splitX = applied.fragments.map(piece => piece.boundsPx.maxX).sort((a, b) => a - b)[0]
  assert(near(splitX, 70) && applied.geometryAuthoring?.maskMap?.transform.flipX,
    'Mirrored mask did not persist an exact x=70 local cut and flip settings')
  const samples = [[219.75, 67.5], [219.75, 169.5], [202.5, 75], [201.75, 162]]
  await until(() => encode(fractureViewportSamples(samples)) === encode(fractureTextureColors),
    'Independent mask flip changed the transformed source artwork UV')
  results.push('A 90° rotated, nonuniformly scaled source keeps its artwork UV. Horizontal mask flip moves the local cut from x=30 to x=70 and the viewport crack from y=90 to y=150, splitting 1,200/2,800 px².')
}

async function run() {
  const centered = maskAsset(centerAssetId, 'Centered crack mask', ctx => ctx.fillRect(49, 0, 2, 40))
  const thick = maskAsset(thickAssetId, 'Soft and thick mask', ctx => {
    ctx.fillStyle = '#666'
    ctx.fillRect(42, 0, 16, 40)
    ctx.fillStyle = '#fff'
    ctx.fillRect(46, 0, 8, 40)
  })
  const gap = maskAsset(gapAssetId, 'Open crack mask', ctx => {
    ctx.fillRect(49, 0, 2, 19)
    ctx.fillRect(49, 21, 2, 19)
  })
  const tee = maskAsset(teeAssetId, 'T junction mask', ctx => {
    ctx.fillRect(49, 0, 2, 40)
    ctx.fillRect(50, 19, 50, 2)
  })
  const asymmetric = maskAsset(asymmetricAssetId, 'Asymmetric mask', ctx => ctx.fillRect(29, 0, 2, 40))
  await centeredTexture(centered)
  await topologyMasks(thick, gap, tee)
  await holedMask(centered)
  await flippedMask(asymmetric)
}

createRoot(document.getElementById('app')!).render(<EditorPage />)
const check = document.createElement('aside')
check.style.cssText = 'position:fixed;left:60px;bottom:20px;z-index:100000;background:#111827;color:#f3f4f6;padding:10px;max-width:620px'
check.innerHTML = '<button id="run">Run Mask Map acceptance</button> <output id="status">Ready</output><pre id="report" style="white-space:pre-wrap"></pre>'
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
