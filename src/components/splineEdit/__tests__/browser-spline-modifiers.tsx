import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { createRectangleSpline, createCircleSpline, createPolylineSpline, createDonutSpline, mergeSplineData, translateSplineData, splineToPathDefinition } from '@/lib/spline'
import { computeSplineBounds } from '@/lib/spline/geometry/computeSplineBounds'
import { modifierStackService, projectModifierLayer } from '@/lib/modifiers'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { makeRenameModifierCmd, prepareAddModifier } from '@/lib/editor/modifiers/commands'
import { modifierParameterPath } from '@/lib/modifiers/parameterAnimation'
import { prepareSetKey } from '@/lib/timeline/authoring/setKey'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { Subject, fixture, current, frames, layer, click, key, choose, assert, equal, raster, drag } from './splineHarness'
import { checkGeometryEditShortcuts } from './checkGeometryEditShortcuts'
import { exportSVG } from '@/lib/export/vector/SVGExporter'
import type { SplinePathData } from '@/lib/types/spline'

/** Disposable production scene; no connected editor or user document is read. */
async function reset(data?: SplinePathData, editing = false) {
  const scene = fixture(); if (data) scene.layers[1] = { ...scene.layers[1], spline: data }
  flushSync(() => { current().editor.resetScene(scene); current().select('spline') }); await frames()
  if (editing) { key('3'); await frames(); assert(current().geometryEdit.active, 'Edit panel did not enter Object session') }
}
async function menu(label: string) {
  const item = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"]')).find(item => item.querySelector('span.truncate')?.textContent?.trim() === label)
  assert(item && item.getAttribute('aria-disabled') !== 'true', `Missing/disabled ${label}`)
  flushSync(() => item.click()); await frames()
}
async function add(label: string) { await click('Add Spline modifiers'); await menu(label) }
async function number(label: string, value: number) {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`); assert(input, `Missing ${label}`)
  input.focus()
  flushSync(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(value)); input.dispatchEvent(new Event('input', { bubbles: true })) })
  flushSync(() => input.blur()); await frames()
}
async function check(label: string, enabled: boolean) {
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`); assert(input && !input.disabled, `Missing/disabled ${label}`)
  if (input.checked !== enabled) { flushSync(() => input.click()); await frames() }
}
function record(type: string) {
  const value = layer().modifierStack?.modifiers.find(item => item.type === type)
  assert(value, `Missing ${type}. ${document.querySelector('[aria-label="Modifier stack"] [role="alert"]')?.textContent ?? ''}`)
  return value
}
async function row(type: string) {
  const value = record(type), button = document.querySelector<HTMLButtonElement>(`[data-modifier-id="${value.id}"] button[aria-pressed]`); assert(button, `Missing row ${type}`)
  flushSync(() => button.click()); await frames()
}
const rectangle = () => createRectangleSpline({ width: 100, height: 80 })
const snapshot = () => structuredClone(current().editor.getScene())
function visualSpline(scene = current().editor.getScene()) { return projectModifierLayer(scene.layers[1], true).spline! }
function path() { return splineToPathDefinition(visualSpline()) }

async function run() {
  const status = document.getElementById('status')!, report = document.getElementById('report')!, checks: string[] = []
  try {
    checks.push(await checkGeometryEditShortcuts())
    await reset(rectangle(), false)
    assert(!current().geometryEdit.active, 'Reset entered Spline Edit')
    await add('Offset Path'); await number('Offset Path Distance', 5)
    assert(!Array.from(document.querySelectorAll('button')).some(button => /^(Enter|Exit) edit mode$/.test(button.textContent?.trim() ?? '')), 'Removed edit mode button is still shown')
    key('3'); await frames(); assert(current().geometryEdit.active, 'Shortcut did not enter generated Spline Edit')
    key('Escape'); await frames(); assert(!current().geometryEdit.active, 'Escape did not exit generated Spline Edit')
    equal(document.querySelector<HTMLInputElement>('[aria-label="Offset Path Distance"]')!.value, '5', 'Mode toggle lost a committed modifier setting')
    assert(Math.abs(computeSplineBounds(visualSpline()).width - 110) < 1e-8, 'Execute outside Edit failed')
    await check('Enable Offset Path 1', false); await check('Enable Offset Path 1', true)
    const outside = snapshot(); await click('Collapse stack')
    assert(!current().geometryEdit.active && !current().controller.active && !layer().modifierStack, 'Bake outside Edit started a source session')
    await click('Undo'); equal(current().editor.getScene(), outside, 'Outside Bake Undo lost stack')
    assert(!current().geometryEdit.active, 'Outside Undo entered Edit')
    checks.push('Spline modifiers work outside Edit; mode toggles retain settings and Collapse/Undo leaves Edit inactive')

    const meshScene = fixture(); meshScene.layers[1] = { ...newStructuredGridMesh2DLayer(), id: 'spline', parentId: meshScene.layers[0].id }
    flushSync(() => { current().editor.resetScene(meshScene); current().select('spline') }); await frames()
    assert(!current().geometryEdit.active && document.querySelector('[aria-label="Mesh face mode"]') && !document.querySelector('[aria-label="Mesh settings"]'), 'Mesh mode entry/stack or session-only tools are wrong outside Edit')
    await click('Add Mesh modifiers'); await menu('Smooth'); await number('Smooth Amount', .5)
    equal(record('meshSmooth').settings.strength, .5, 'Mesh modifier outside Edit did not Execute')
    await click('Collapse stack'); assert(!current().geometryEdit.active && !layer().modifierStack, 'Mesh Bake outside Edit entered source session')
    checks.push('Mesh picker, live settings and Collapse work outside an active geometry session')
    for (const mode of ['point', 'edge', 'border', 'face'] as const) {
      flushSync(() => current().geometryEdit.enter(mode)); await frames()
      assert(!document.querySelector('button[aria-label="Add Mesh modifiers"]'), `Mesh-wide modifiers were offered in ${mode} mode`)
      assert(document.querySelector('[aria-label="Modifier stack"]')?.textContent?.includes('Switch to Object mode'), `Missing mode guidance for ${mode}`)
    }
    flushSync(() => current().geometryEdit.enter('object')); await frames()
    await click('Add Mesh modifiers'); await menu('Smooth')
    assert(record('meshSmooth').enabled, 'Object mode did not restore the mesh-wide modifier picker')
    checks.push('Mesh component modes hide mesh-wide modifiers and Object mode restores them')

    await reset(rectangle(), false); await click('Add Spline modifiers')
    const labels = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"] span.truncate')).map(item => item.textContent)
    equal(labels, ['Offset Path', 'Round Corners', 'Path Simplify', 'Path Smoothing', 'Path Resample', 'Zig Zag', 'Noise', 'Pucker & Bloat', 'Repeater', 'Stroke to Path', 'Outline'], 'Chooser mixed compatibility or Mesh entries into Spline modifiers')
    assert(!Array.from(document.querySelectorAll('button')).some(button => button.textContent?.trim() === 'Execute stack'), 'Execute stack is still visible')
    key('Escape'); await frames(); checks.push('Actual chooser exposes modern Spline operations, including Noise, and omits compatibility and Mesh entries')

    key('3'); await frames()
    await click('Select spline object Rectangle')
    const original = snapshot(), originalPixels = await raster(); await add('Offset Path')
    assert(current().geometryEdit.active && current().controller.active, 'Adding a modifier closed source Edit')
    assert(Math.abs(computeSplineBounds(visualSpline()).width - 102) < 1e-8, 'Default offset failed')
    const first = snapshot(); await number('Offset Path Distance', 10)
    const ten = snapshot()
    assert(current().geometryEdit.active, 'Execute closed the modifier panel session')
    assert(Math.abs(computeSplineBounds(visualSpline()).width - 120) < 1e-8, 'Offset did not evaluate from original source')
    await click('Undo'); assert(current().geometryEdit.active, 'Undo closed the modifier panel session'); equal(current().editor.getScene(), first, 'Execute was not one Undo'); await click('Redo'); assert(current().geometryEdit.active, 'Redo closed the modifier panel session'); equal(current().editor.getScene(), ten, 'Redo changed prepared output')
    await number('Offset Path Distance', 20)
    assert(current().geometryEdit.active, 'Repeated Execute closed the modifier panel session')
    assert(Math.abs(computeSplineBounds(visualSpline()).width - 140) < 1e-8, 'Offset accumulated old result')
    equal(layer().modifierStack!.source, { kind: 'spline', spline: original.layers[1].spline }, 'Modifier replaced canonical source')
    equal(layer().transform, original.layers[1].transform, 'Offset changed layer origin/TRS')
    const offsetPixels = await raster(); assert(offsetPixels.some((channel, index) => channel !== originalPixels[index]), 'Actual PNG ignored the executed modifier')
    assert(current().geometryEdit.active, 'Raster output closed the modifier panel session')
    await check('Enable Offset Path 1', false); assert(Math.abs(computeSplineBounds(visualSpline()).width - 100) < 1e-8, 'Disable did not restore source input')
    await check('Enable Offset Path 1', true); assert(Math.abs(computeSplineBounds(visualSpline()).width - 140) < 1e-8, 'Enable lost authored settings')
    checks.push('Offset settings immediately recompute from source, preserve placement, change PNG and support exact Undo/Redo/toggle')

    await reset(rectangle()); const beforeRound = snapshot(); await add('Round Corners')
    assert(Object.values(visualSpline().segments).some(edge => edge.type === 'cubic'), 'Round Corners did not use the Fillet geometry')
    const defaultRound = snapshot(); await number('Round Corners Radius', 5)
    assert(JSON.stringify(path()) !== JSON.stringify(splineToPathDefinition(visualSpline(defaultRound))), 'Radius did not change result')
    equal(layer().modifierStack!.source, { kind: 'spline', spline: beforeRound.layers[1].spline }, 'Round Corners lost original points')
    await click('Undo'); equal(current().editor.getScene(), defaultRound, 'Row Execute was not one Undo')
    checks.push('Round Corners radius applies immediately while keeping its original source')

    await click('Collapse stack'); await frames()
    const bakedCorners = snapshot(); await add('Round Corners')
    assert(record('roundCorners').enabled, 'Already rounded Corner points added the new modifier disabled')
    await check('Enable Round Corners 1', false)
    await number('Round Corners Radius', 20)
    await check('Enable Round Corners 1', true)
    assert(!current().geometryEdit.active, 'Updating baked corners entered Edit')
    assert(Object.values(visualSpline().points).some(p => Math.abs(p.x + 30) < 1e-6 && Math.abs(p.y + 40) < 1e-6), 'Radius 20 did not replace the baked radius')
    const largeCorners = snapshot(), largePixels = await raster()
    await number('Round Corners Radius', 2)
    assert(Object.values(visualSpline().points).some(p => Math.abs(p.x + 48) < 1e-6 && Math.abs(p.y + 40) < 1e-6), 'Smaller radius did not replace the same original rounded corner')
    const smallPixels = await raster(); assert(smallPixels.some((value, index) => value !== largePixels[index]), 'Radius replacement did not affect the actual PNG')
    equal(layer().modifierStack!.source, { kind: 'spline', spline: bakedCorners.layers[1].spline }, 'Rounding replaced its baked source')
    equal(layer().transform, bakedCorners.layers[1].transform, 'Radius replacement changed layer TRS')
    await click('Undo'); equal(current().editor.getScene(), largeCorners, 'Baked radius Execute was not one exact Undo')
    await click('Redo'); assert(!current().geometryEdit.active, 'Radius Redo entered Edit')
    checks.push('Baked Bézier Corner arcs accept larger/smaller absolute radii outside Edit, re-enable saved disabled rows, retain source/TRS and change PNG with individual Undo/Redo')

    await reset(createCircleSpline({ radius: 40 }), false); const resampleSource = snapshot(); await add('Path Resample')
    assert(record('pathResample').enabled && Object.values(visualSpline().segments).every(edge => edge.type === 'line'), 'Resample did not produce an explicit polyline')
    const coarseCount = Object.keys(visualSpline().points).length, coarseSampling = snapshot()
    await number('Path Resample Max spacing', 3)
    assert(Object.keys(visualSpline().points).length > coarseCount, 'Resample spacing did not add arc samples')
    equal(layer().modifierStack!.source, { kind: 'spline', spline: resampleSource.layers[1].spline }, 'Resample discarded source curves')
    await click('Undo'); equal(current().editor.getScene(), coarseSampling, 'Resample Execute was not one Undo'); await click('Redo')
    checks.push('Path Resample has its own settings, emits bounded polyline detail, retains source curves and executes with independent Undo/Redo outside Edit')

    await reset(createPolylineSpline([{ x: -100, y: 0 }, { x: 100, y: 0 }], false), false); const zigSource = snapshot(); await add('Zig Zag')
    const oldZigPixels = await raster(); await number('Zig Zag Amplitude', 12)
    assert(Object.values(visualSpline().points).some(point => Math.abs(point.y) === 12), 'Zig Zag amplitude settings were ignored')
    const newZigPixels = await raster(); assert(newZigPixels.some((value, index) => value !== oldZigPixels[index]), 'Zig Zag did not change actual PNG')
    const endpoints = Object.values(zigSource.layers[1].spline!.points)
    for (const point of endpoints) equal(visualSpline().points[point.id], point, 'Zig Zag moved an endpoint')
    checks.push('Zig Zag has sharp alternating peaks, its own amplitude field, pinned open endpoints and a verified PNG change')
    await number('Zig Zag Randomness', 70); await number('Zig Zag Seed', 42)
    const seededPath = path()
    await number('Zig Zag Seed', 43)
    assert(JSON.stringify(path()) !== JSON.stringify(seededPath), 'A new seed did not change randomized Zig Zag')
    await number('Zig Zag Seed', 42)
    equal(path(), seededPath, 'Restoring the Zig Zag seed did not reproduce its geometry')
    const modifierId = record('zigZag').id, name = 'Electrical wave'
    const editor = current().editor
    flushSync(() => editor.dispatchCommand(makeRenameModifierCmd(editor.getScene(), layer().id, modifierId, name))); await frames()
    const settings = document.querySelector('[role="group"][aria-label="Zig Zag settings"]')
    equal(settings?.querySelector('h4')?.textContent, name, 'Custom name is missing in modifier settings')
    assert(settings?.querySelector('h4 + div span')?.textContent === 'Zig Zag', 'Modifier type disappeared after rename')
    checks.push('Zig Zag Seed reproduces randomized geometry and a custom name retains a visible type')

    const target = `layers.${layer().id}.${modifierParameterPath(modifierId, 'amplitudePx')}`
    for (const [timeMs, value] of [[0, 2], [800, 10]]) {
      const plan = prepareSetKey(editor.getScene(), { timelineId: 'main', timeMs, layerIds: [layer().id], keyset: 'selected',
        selectedTargets: new Set([target]), authoredValues: new Map([[target, value]]) })
      assert(plan.command && !plan.diagnostics.length, 'Could not author the animated modifier fixture')
      flushSync(() => editor.dispatchCommand(plan.command!)); await frames()
    }
    flushSync(() => current().setTime(400)); await frames()
    const keyedStack = snapshot(), keyedPixels = await raster()
    await click('Collapse stack at playhead')
    assert(!layer().modifierStack, 'Animated Collapse did not create editable source')
    equal(editor.getScene().timelines[0].tracks, zigSource.timelines[0].tracks, 'Animated Collapse removed an unrelated track')
    const collapsedPixels = await raster()
    assert(collapsedPixels.every((value, index) => value === keyedPixels[index]), 'Animated Collapse changed the rendered playhead')
    await click('Undo'); equal(editor.getScene(), keyedStack, 'Animated Collapse Undo did not restore the recipe and keys')
    flushSync(() => current().setTime(0)); await frames()
    checks.push('Animated Collapse freezes the current rendered frame, keeps unrelated animation and restores its exact recipe and keys with Undo')

    const scopedSource = rectangle()
    await reset(scopedSource, true)
    const [top, right, bottom, left] = Object.values(scopedSource.contours)[0].segmentIds
    flushSync(() => current().controller.enter('edge', [top, bottom])); await frames()
    await click('Add Spline modifiers')
    equal(Array.from(document.querySelectorAll<HTMLElement>('[role="menuitem"] span.truncate')).map(item => item.textContent),
      ['Zig Zag', 'Noise'], 'Edge modifier chooser included other modes')
    await menu('Zig Zag')
    equal(record('zigZag').settings.segmentIds, [top, bottom], 'Modifier did not capture both selected edges')
    for (const retained of [right, left]) equal(visualSpline().segments[retained], scopedSource.segments[retained], 'Unselected edge changed')
    assert(!visualSpline().segments[top] && !visualSpline().segments[bottom], 'Selected edges were not re-evaluated')
    await click('Edit Spline · Source')
    assert(current().controller.active && current().controller.mode === 'point', 'Source row did not open Point mode')
    const point = Object.values(scopedSource.points)[0], beforeDrag = snapshot(), previousPath = path()
    await drag(point, { x: point.x - 25, y: point.y })
    assert(layer().spline!.points[point.id].x < point.x - 10, 'Modifier source point did not move')
    assert(JSON.stringify(path()) !== JSON.stringify(previousPath), 'Evaluated modifier did not follow drag')
    await click('Undo'); equal(current().editor.getScene(), beforeDrag, 'Source drag Undo changed the modifier recipe')
    checks.push('Edge filter and selected-edge scope preserve untouched edges; source row opens Point and drags re-evaluate live with one Undo')

    await reset(createPolylineSpline([{ x: -100, y: 0 }, { x: 100, y: 0 }], false), false)
    await add('Noise')
    const defaultNoise = path(), noisePixels = await raster()
    await number('Noise Seed', 42)
    assert(record('splineNoise').settings.seed === 42, 'Noise seed did not commit')
    assert(JSON.stringify(path()) !== JSON.stringify(defaultNoise), 'New seed did not regenerate Noise')
    const changedNoisePixels = await raster()
    assert(changedNoisePixels.some((value, index) => value !== noisePixels[index]), 'Noise seed did not affect PNG output')
    await number('Noise Seed', 1)
    equal(path(), defaultNoise, 'Restored seed did not reproduce Noise geometry')
    checks.push('Noise seed edits change the actual viewport geometry and PNG, and restoring the seed reproduces the curve')

    await reset(createDonutSpline({ outerRadius: 50, innerRadius: 20 }), false); const puckerSource = snapshot(); await add('Pucker & Bloat')
    assert(computeSplineBounds(visualSpline()).width > 100, 'Positive Bloat did not grow source geometry')
    await number('Pucker & Bloat Amount', -25)
    assert(computeSplineBounds(visualSpline()).width < 100, 'Negative Pucker did not shrink source geometry')
    equal(Object.keys(visualSpline().contours), Object.keys(puckerSource.layers[1].spline!.contours), 'Pucker lost hole contours')
    equal(layer().transform, puckerSource.layers[1].transform, 'Pucker changed real layer transform')
    checks.push('Pucker & Bloat uses signed radial amount with retained holes, control connectivity and fixed layer TRS')

    await reset(createDonutSpline({ outerRadius: 25, innerRadius: 10 }), false); await add('Repeater')
    assert(Object.keys(visualSpline().subShapes).length === 3 && Object.keys(visualSpline().contours).length === 6, 'Linear Repeater lost independent Object/hole copies')
    await choose('Repeater Layout', 'polar'); await number('Repeater Count', 4)
    assert(Object.keys(visualSpline().subShapes).length === 4 && Object.keys(visualSpline().contours).length === 8, 'Polar Repeater ignored its own settings')
    assert(current().editor.getScene().layers.length === 2, 'Spline Repeater created scene layers')
    checks.push('Repeater exposes linear/polar controls and independent same-spline copies/holes without extra scene layers')

    await reset(rectangle(), false); const phase1Source = snapshot(), phase1BasePixels = await raster()
    for (const label of ['Path Resample', 'Zig Zag', 'Pucker & Bloat', 'Repeater']) await add(label)
    await number('Repeater Count', 2)
    assert(Object.keys(visualSpline().subShapes).length === 2, 'Combined Phase 1 pipeline did not execute in order')
    await check('Enable Repeater 4', false); assert(Object.keys(visualSpline().subShapes).length === 1, 'Combined toggle did not restore prefix result')
    await check('Enable Repeater 4', true); await click('Move Repeater up 4')
    equal(layer().modifierStack!.modifiers.map(row => row.type), ['pathResample', 'zigZag', 'splineRepeater', 'puckerBloat'], 'Combined stage reorder failed')
    const portable = snapshot(), parsed = parseSceneJson(JSON.stringify(portable), true)
    equal(parsed.layers[1].modifierStack, layer().modifierStack, 'Combined portable recipe changed on load')
    const svg = exportSVG(parsed, { timeMs: 0, precision: 5 }); assert(svg.warnings.length === 0 && svg.svg.includes('<path'), 'Phase 1 SVG output failed')
    const svgDocument = new DOMParser().parseFromString(svg.svg, 'image/svg+xml'); assert(!svgDocument.querySelector('parsererror'), 'Invalid SVG output')
    document.getElementById('portable-output')!.textContent = JSON.stringify(portable)
    document.getElementById('svg-output')!.textContent = svg.svg
    await click('Collapse stack'); assert(!layer().modifierStack, 'Combined Bake did not release generated source')
    await click('Undo'); equal(current().editor.getScene(), portable, 'Combined Bake was not one Undo')
    flushSync(() => current().editor.resetScene(parsed)); await frames()
    equal(layer().modifierStack, parsed.layers[1].modifierStack, 'Actual source reload did not restore modifier stack')
    equal(layer().transform, phase1Source.layers[1].transform, 'Combined stack changed layer TRS')
    const phase1Pixels = await raster(); assert(phase1Pixels.some((value, index) => value !== phase1BasePixels[index]), 'Combined modifiers did not change actual raster output')
    checks.push('All four compose and support reorder/toggle/Bake/Undo, actual portable reload, static SVG and raster while preserving layer identity/TRS')

    await reset(createCircleSpline({ radius: 40 })); await add('Round Corners'); assert(!record('roundCorners').enabled, 'Unsupported default was published as active geometry')
    const disabled = snapshot(); await check('Enable Round Corners 1', true); equal(current().editor.getScene(), disabled, 'Invalid activation wrote geometry/history')
    assert(document.querySelector('[role="alert"]')?.textContent?.includes('No sharp'), 'No-corner diagnostic missing')
    checks.push('Unsupported Round Corners defaults stay disabled with a real diagnostic; invalid activation is atomic')

    const noise = createPolylineSpline(Array.from({ length: 21 }, (_, index) => ({ x: -160 + index * 5, y: -40 + Math.sin(index) * .1 })), false)
    Object.values(noise.subShapes)[0].name = 'Noise'
    const donut = translateSplineData(createDonutSpline({ outerRadius: 60, innerRadius: 25 }), 90, 0)
    Object.values(donut.subShapes)[0].name = 'Ring'
    await reset(mergeSplineData(noise, donut), true); await click('Select spline object Noise'); await add('Path Simplify')
    equal(record('pathSimplify').settings.objectIds, Object.keys(noise.subShapes), 'Add ignored the selected Object')
    const coarse = snapshot(); assert(Object.keys(visualSpline().points).length < Object.keys(noise.points).length + Object.keys(donut.points).length, 'Simplify did not reduce anchors')
    equal(record('pathSimplify').settings.objectIds, Object.keys(noise.subShapes), 'Explicit Object target was not captured')
    await number('Path Simplify Tolerance', .001)
    assert(Object.keys(visualSpline().points).length > Object.keys(visualSpline(coarse).points).length, 'Fine tolerance did not recover original anchors')
    for (const point of Object.values(donut.points)) equal(visualSpline().points[point.id], point, 'Simplify changed unselected hole geometry')
    checks.push('Object selection immediately scopes Simplify, preserves unrelated holes and recovers anchors at finer tolerance')

    await reset(undefined, true); await click('Select spline object Donut B'); const smoothSource = snapshot(); await add('Path Smoothing'); await add('Offset Path'); await row('pathSmoothing')
    await check('Path Smoothing target Rectangle A', true); await check('Path Smoothing target Donut B', false)
    const scoped = snapshot(), rectangleId = Object.values(smoothSource.layers[1].spline!.subShapes).find(object => object.name === 'Rectangle A')!.id
    equal(record('pathSmoothing').settings.objectIds, [rectangleId], 'Stage-input scope was not stored')
    const stage = modifierStackService.evaluator.execute(layer().modifierStack!, { layerId: layer().id }, 1); assert(stage.kind === 'spline', 'Wrong stage output')
    for (const p of Object.values(smoothSource.layers[1].spline!.points)) assert(stage.spline.points[p.id].x === p.x && stage.spline.points[p.id].y === p.y, 'Smoothing moved an anchor')
    await click('Collapse stack'); assert(!layer().modifierStack && current().controller.active && current().controller.mode === 'object', 'Bake did not re-enter editable Object mode')
    await click('Undo'); equal(current().editor.getScene(), scoped, 'Bake was not one exact Undo')
    equal(parseSceneJson(JSON.stringify(scoped), true).layers[1].modifierStack, scoped.layers[1].modifierStack, 'Recipe save/load changed')
    checks.push('Path Smoothing exposes actual stage-input Objects while generated, fixes anchors, supports live scoped settings, portable save and Collapse/Undo re-entry')

    await reset(rectangle()); await add('Offset Path'); await add('Round Corners'); const ordered = snapshot()
    await click('Move Round Corners up 2'); assert(JSON.stringify(path()) !== JSON.stringify(splineToPathDefinition(visualSpline(ordered))), 'Stack ignored operation order')
    const moved = snapshot(); await click('Remove Round Corners modifier 1'); equal(layer().modifierStack!.modifiers.map(item => item.type), ['offsetPath'], 'Could not remove non-tail modifier')
    await click('Undo'); equal(current().editor.getScene(), moved, 'Removal was not one Undo')
    checks.push('Actual stack rows reorder noncommuting operations and remove an arbitrary row with exact Undo')

    await reset(rectangle()); const old = prepareAddModifier(current().editor.getScene(), layer().id, 'offset')
    flushSync(() => current().editor.dispatchCommand(old.command)); await frames()
    assert(document.querySelector('[data-modifier-id="' + old.modifierId + '"]'), 'Combined panel lost the existing legacy row')
    await add('Offset Path')
    equal(layer().modifierStack!.modifiers.map(item => item.type), ['offset', 'offsetPath'], 'New operation rewrote legacy record')
    const pixels = await raster(); assert(pixels.some(channel => channel > 0), 'Actual output is empty')
    checks.push('Existing legacy rows retain type and order in the combined panel; adding a modern modifier still produces valid raster output')
    flushSync(() => current().editor.resetScene(parsed)); await frames(); await row('splineRepeater')
    assert(!current().geometryEdit.active, 'Final Phase 1 display entered Edit')
    const stack = document.querySelector('[aria-label="Modifier stack"]')!; stack.scrollIntoView({ block: 'center' })
    status.textContent = `PASS · ${checks.length} groups`; report.textContent = JSON.stringify({ passed: true, checks }, null, 2)
  } catch (error) { status.textContent = 'FAIL'; report.textContent = JSON.stringify({ passed: false, error: String(error), checks }, null, 2) }
}
document.body.innerHTML = '<style>body{margin:16px;background:#101827;color:#e5e7eb;font:14px system-ui}nav button,#run{padding:8px;border:1px solid #475569;border-radius:5px;margin:4px}#host{max-width:1350px}pre{white-space:pre-wrap}</style><h1>Static spline modifier acceptance</h1><p>Disposable production Edit dock, viewport, native commands and raster output.</p><button id="run">Run checks</button><p id="status">Ready</p><section id="host"></section><pre id="report">No checks run</pre><script id="portable-output" type="application/json"></script><script id="svg-output" type="text/plain"></script>'
createRoot(document.getElementById('host')!).render(<Subject strictPanel combinedPanel />)
document.getElementById('run')!.onclick = () => void run()
if (new URL(location.href).searchParams.has('autorun')) void frames().then(run)
