import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { createPolylineSpline, mergeSplineData } from '@/lib/spline'
import { assertSplineTopology, extractSplineObjects } from '@/lib/spline/topology'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { newSplineLayerFromData } from '@/lib/defaults'
import type { ChronoScene } from '@/lib/types'
import { Subject, fixture, current, frames, layer, canvas, client, pointer, world, tap, click, key, reset, raster, assert, equal } from './splineHarness'

/** Verify mode operations are directly accessible in the inspector. */
async function openTopology() {
  const tools = document.querySelector(`[aria-label="${current().controller.mode} topology"]`)
  assert(tools && !tools.closest('details'), 'Topology tools are not directly visible')
}
/** Numeric input follows the browser's native controlled-input event path. */
async function number(label: string, value: number) {
  const input = document.querySelector<HTMLInputElement>(`[aria-label="${label}"]`)!; assert(input, `Missing ${label}`)
  flushSync(() => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, String(value)); input.dispatchEvent(new Event('input', { bubbles: true })) }); await frames()
}
/** Replace only this QA origin's disposable source and selection. */
async function load(scene: ChronoScene) { flushSync(() => { current().editor.resetScene(scene); current().select('spline'); current().setTime(0); current().setTool('select') }); await frames() }
/** Multi-object list toggle exercises the actual modifier event. */
async function toggleObject(name: string) {
  const button = document.querySelector<HTMLButtonElement>(`[aria-label="Select spline object ${name}"]`)!
  flushSync(() => button.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))); await frames()
}
/** Local open contours under the same animated transformed parent as regression. */
function endpoints(secondStartX = -48) {
  const scene = fixture(), first = createPolylineSpline([{ x: -130, y: -20 }, { x: -50, y: -20 }], false)
  const second = createPolylineSpline([{ x: secondStartX, y: -20 }, { x: 40, y: 30 }], false)
  scene.layers[1].spline = mergeSplineData(first, second)
  return scene
}
/** Two editable contours and one independent cutting boundary. */
function boundaryScene(extend: boolean) {
  const scene = fixture()
  const paths = [-35, 35].map(y => createPolylineSpline([{ x: -100, y }, { x: extend ? -20 : 100, y }], false))
  const boundary = createPolylineSpline([{ x: 0, y: -60 }, { x: 0, y: 60 }], false)
  scene.layers[1].spline = mergeSplineData(mergeSplineData(paths[0], paths[1]), boundary)
  return scene
}
/** Drive the actual viewport hover handler with no pressed button. */
async function hover(x: number, y: number) { pointer(canvas(), 'pointermove', client(world({ x, y })), { buttons: 0 }); await frames() }
async function run() {
  const status = document.getElementById('status')!, report = document.getElementById('report')!, run = document.getElementById('run') as HTMLButtonElement, checks: string[] = []
  run.disabled = true; status.textContent = 'Running'
  try {
    await reset(); await click('Spline edge mode'); await tap({ x: -110, y: -40 }); await openTopology()
    const beforeDivide = structuredClone(current().editor.getScene()), beforePixels = await raster(), contour = Object.values(layer().spline!.contours)[0]
    await number('Divide parts', 3); await click('Divide edges')
    assert(layer().spline!.contours[contour.id].pointIds.length === 6, 'Divide Properties did not add two anchors')
    assert(current().controller.ids.length === 3, 'Divided edges were not focused after source commit')
    assertSplineTopology(layer().spline!); equal(current().editor.getScene().timelines, beforeDivide.timelines, 'Divide rewrote human keys')
    const dividedPixels = await raster(), changedPixels = new Set<number>()
    let max = 0, sum = 0
    dividedPixels.forEach((value, index) => { const difference = Math.abs(value - beforePixels[index]); if (difference) changedPixels.add(Math.floor(index / 4)); max = Math.max(max, difference); sum += difference })
    // Native Canvas may rasterize redundant collinear joints differently. Bound
    // that difference to a few edge pixels, and independently require every
    // inserted anchor to lie on the exact original local line.
    const inserted = Object.values(layer().spline!.points).filter(point => !beforeDivide.layers[1].spline!.points[point.id])
    assert(inserted.every(point => Math.abs(point.y + 40) < 1e-10), 'Divide changed the original line geometry')
    const matrix = resolveLayerWorldMatrix(beforeDivide.layers[1], beforeDivide, 0), edge = beforeDivide.layers[1].spline!.segments[contour.segmentIds[0]]
    const from = matrix.applyToPoint(beforeDivide.layers[1].spline!.points[edge.fromPointId]), to = matrix.applyToPoint(beforeDivide.layers[1].spline!.points[edge.toPointId])
    const dx = to.x - from.x, dy = to.y - from.y, width = beforeDivide.composition.width
    for (const pixel of Array.from(changedPixels)) {
      const x = pixel % width + .5, y = Math.floor(pixel / width) + .5, t = Math.max(0, Math.min(1, ((x-from.x)*dx+(y-from.y)*dy)/(dx*dx+dy*dy)))
      assert(Math.hypot(x-from.x-t*dx, y-from.y-t*dy) < 3, 'Raster difference is outside the divided edge')
    }
    assert(changedPixels.size <= 8 && max <= 128 && sum / dividedPixels.length < .002, `Divide raster change exceeds edge-AA tolerance: pixels=${changedPixels.size}, max=${max}`)
    checks.push(`Divide raster equivalence: ${changedPixels.size} edge-AA pixels, max channel delta ${max}; exact line geometry preserved`)

    await click('Undo'); equal(current().editor.getScene(), beforeDivide, 'Divide was not one Undo'); await click('Redo'); assert(layer().spline!.contours[contour.id].pointIds.length === 6, 'Divide Redo failed'); await click('Undo')
    checks.push('Edge Divide uses Properties, focuses new IDs, preserves raster equivalence and human keys, and is one Undo/Redo')

    await tap({ x: -110, y: -40 }); key('Delete'); await frames()
    assert(!layer().spline!.contours[contour.id].closed && current().editor.getScene().layers.length === 2, 'Edge Delete removed the root or failed to cut the loop')
    assertSplineTopology(layer().spline!); await click('Undo'); equal(current().editor.getScene(), beforeDivide, 'Edge Delete Undo lost source')
    await tap({ x: -110, y: -40 }); await click('Refine edges'); assert(layer().spline!.contours[contour.id].pointIds.length === 5, 'Refine Properties failed')
    await click('Undo'); equal(current().editor.getScene(), beforeDivide, 'Refine was not one Undo')
    checks.push('Delete cuts an edge into an open contour without deleting its layer; Refine reuses curve splitting and native history')

    await click('Spline object mode'); await click('Select spline object Donut B'); const beforeCopy = structuredClone(current().editor.getScene())
    key('d', { ctrlKey: true }); await frames()
    assert(Object.keys(layer().spline!.subShapes).length === 3 && current().controller.ids.length === 1, 'Object Ctrl+D did not copy/focus only the selected Object')
    const copyId = current().controller.ids[0]; assert(!beforeCopy.layers[1].spline!.subShapes[copyId], 'Copy reused Object ID')
    assert(layer().spline!.subShapes[copyId].contourIds.length === 2, 'Copy lost donut hole')
    assertSplineTopology(layer().spline!); equal(current().editor.getScene().timelines, beforeCopy.timelines, 'Object copy rewrote root animation')
    await click('Undo'); equal(current().editor.getScene(), beforeCopy, 'Copy was not one Undo')
    checks.push('Object Ctrl+D creates fresh Object/geometry IDs with both donut contours, retaining outer animation and one Undo')

    const detachScene = fixture(); detachScene.timelines[0].tracks.push({ target: 'layers.spline.transform.rotationDeg', keyframes: [{ id: 'manual-rotation', timeMs: 0, value: 10, easing: { type: 'linear' } }] })
    await load(detachScene); await click('Spline object mode'); await click('Select spline object Donut B'); await openTopology()
    const beforeDetach = structuredClone(current().editor.getScene()); await click('Detach to new layer')
    const detachedId = current().selected!, detached = current().editor.getScene().layers.find(item => item.id === detachedId)!
    assert(detachedId !== 'spline' && current().editor.getScene().layers.length === 3, 'Detach did not select a new sibling layer')
    assert(current().controller.active && current().controller.mode === 'object' && current().controller.ids.length === 1, 'Detach did not focus moved Object')
    assert(detached.parentId === 'parent' && Object.keys(detached.spline!.contours).length === 2, 'Detach lost parent/hole')
    assert(current().editor.getScene().timelines[0].tracks.some(track => track.target === `layers.${detachedId}.transform.rotationDeg`), 'Detach lost outer animation')
    await click('Undo'); equal(current().editor.getScene(), beforeDetach, 'Detach one Undo did not restore both layer and tracks')
    checks.push('Detach selects an independent sibling, retains hole/parent and outer animation, and restores source+tracks with one Undo')

    const attachScene = fixture(); attachScene.timelines = attachScene.timelines.map(timeline => ({ ...timeline, tracks: [] }))
    const original = attachScene.layers[1]
    const source = newSplineLayerFromData(extractSplineObjects(original.spline!, Object.keys(original.spline!.subShapes).slice(0, 1)), { name: 'Attach source', x: 180, y: -45 })
    source.id = 'attach-source'; source.parentId = 'parent'; source.style = original.style; source.transform.rotationDeg = -10
    attachScene.layers.push(source); await load(attachScene); await click('Spline object mode'); await click('Select spline object Rectangle A'); await openTopology()
    const beforeAttach = structuredClone(current().editor.getScene())
    await click('Attach layer')
    const select = document.querySelector<HTMLSelectElement>('[aria-label="Attach spline source"]')!
    flushSync(() => { select.value = source.id; select.dispatchEvent(new Event('change', { bubbles: true })) }); await frames(); await click('Apply Attach')
    assert(current().editor.getScene().layers.length === 2 && Object.keys(layer().spline!.subShapes).length === 3, 'Attach did not consume only its source layer')
    assert(current().controller.ids.length === 1 && !beforeAttach.layers[1].spline!.subShapes[current().controller.ids[0]], 'Attach did not remap/focus imported ID collisions')
    assertSplineTopology(layer().spline!); equal(layer().style, original.style, 'Attach replaced target paint')
    equal(parseSceneJson(JSON.stringify(current().editor.getScene()), true), current().editor.getScene(), 'Attached source failed portable round-trip')
    await click('Undo'); equal(current().editor.getScene(), beforeAttach, 'Attach was not one Undo'); await click('Redo'); assert(current().editor.getScene().layers.length === 2, 'Attach Redo failed'); await click('Undo')
    checks.push('Attach consumes one static layer, remaps imported collisions, preserves target paint and portable source, and supports one Undo/Redo')

    await load(endpoints()); await click('Spline point mode'); await tap({ x: -50, y: -20 }); await tap({ x: -48, y: -20 }, { shiftKey: true }); await openTopology()
    const beforeConnect = structuredClone(current().editor.getScene()), first = current().controller.ids[0]
    await click('Join / Connect endpoints')
    assert(Object.keys(layer().spline!.subShapes).length === 1 && Object.keys(layer().spline!.segments).length === 3, 'Connect did not bridge selected endpoints')
    assertSplineTopology(layer().spline!); equal(current().editor.getScene().timelines, beforeConnect.timelines, 'Connect changed animation')
    await click('Undo'); equal(current().editor.getScene(), beforeConnect, 'Connect Undo lost source')
    await tap({ x: -50, y: -20 }); await tap({ x: -48, y: -20 }, { shiftKey: true }); await number('Weld radius (composition px)', 1); await click('Weld points')
    equal(current().editor.getScene(), beforeConnect, 'Rejected Weld changed source'); assert(document.querySelector('[role="alert"]')?.textContent?.includes('radius'), 'Weld rejection had no explanation')
    await number('Weld radius (composition px)', 5)
    assert(document.querySelectorAll('[data-guide="weld-radius"]').length === 2, 'Weld radius circles were not drawn for the selection')
    await click('Weld points')
    assert(Object.keys(layer().spline!.points).length === 3 && layer().spline!.points[first].x === -49, 'Weld did not keep the first endpoint ID or use the centroid')
    assertSplineTopology(layer().spline!); await click('Undo'); equal(current().editor.getScene(), beforeConnect, 'Weld Undo lost geometry')
    checks.push('Connect adds a bridge; Weld shows composition-pixel radius guides, keeps the first ID at the centroid and supports exact Undo')

    await load(endpoints()); await click('Spline point mode'); await click('Target Weld')
    const targetBefore = structuredClone(current().editor.getScene())
    const targetFirst = Object.values(layer().spline!.points).find(p => p.x === -50)!.id
    const targetSecond = Object.values(layer().spline!.points).find(p => p.x === -48)!.id
    await tap({ x: -50, y: -20 }); await hover(-48, -20)
    assert(document.querySelector('[data-guide="target-weld"]')?.getAttribute('stroke-dasharray'), 'Target Weld did not show a dashed pick guide')
    const reverse = document.querySelector<HTMLInputElement>('[aria-label="point topology"] input[type="checkbox"]')!
    assert(reverse && !reverse.checked, 'Target Weld reverse input missing')
    flushSync(() => reverse.click()); await frames(); await tap({ x: -48, y: -20 })
    assert(layer().spline!.points[targetSecond]?.x === -48 && !layer().spline!.points[targetFirst], 'Target Weld ignored the reverse direction')
    assert(current().controller.pointTool === 'targetWeld', 'Target Weld stopped after the first joint')
    key('Escape'); await frames(); assert(!current().controller.pointTool, 'Escape did not stop Target Weld')
    await click('Undo'); equal(current().editor.getScene(), targetBefore, 'Target Weld was not one exact Undo')
    checks.push('Target Weld draws a dashed guide, honors the reversed destination, remains active and commits one Undo')

    await load(endpoints(-50)); await click('Spline point mode'); await click('Target Weld')
    const coincident = structuredClone(current().editor.getScene())
    const coincidentIds = Object.values(layer().spline!.points).filter(point => point.x === -50).map(point => point.id)
    await tap({ x: -50, y: -20 }); await tap({ x: -50, y: -20 })
    assert(coincidentIds.filter(id => !!layer().spline!.points[id]).length === 1, 'Target Weld could not pick the second coincident anchor')
    assert(Object.keys(layer().spline!.subShapes).length === 1, 'Coincident Target Weld left two contours')
    key('Escape'); await frames()
    await click('Undo'); equal(current().editor.getScene(), coincident, 'Coincident Target Weld was not one Undo')

    const branch = endpoints()
    branch.layers[1].spline = mergeSplineData(branch.layers[1].spline!, createPolylineSpline([{ x: -51, y: -23 }, { x: 0, y: -75 }], false))
    await load(branch); await click('Spline point mode')
    await tap({ x: -50, y: -20 }); await tap({ x: -48, y: -20 }, { shiftKey: true }); await tap({ x: -51, y: -23 }, { shiftKey: true })
    assert(current().controller.ids.length === 3, 'Branch fixture did not select three distinct endpoints')
    await number('Weld radius (composition px)', 20); await click('Weld points')
    equal(current().editor.getScene(), branch, 'An unsupported branch left a partial source edit')
    assert(Array.from(document.querySelectorAll('[role="alert"]')).some(alert => alert.textContent?.includes('would create a branch')),
      'Unsupported Weld branch did not explain its rejection')
    assert(!current().editor.canUndo, 'An unsupported branch wrote a history entry')
    checks.push('Target Weld resolves two exactly coincident picks; a three-way branch rejects atomically with a visible reason')

    for (const mode of ['Trim', 'Extend'] as const) {
      const extend = mode === 'Extend', before = boundaryScene(extend)
      await load(before); await click('Spline edge mode'); await click(mode)
      assert(canvas().style.cursor.includes('url('), `${mode} square cursor missing`)
      for (const y of [-35, 35]) {
        const previous = structuredClone(current().editor.getScene())
        await tap({ x: extend ? -26 : -40, y }); await hover(0, y + 12)
        const original = document.querySelector('[data-guide="original"]'), result = document.querySelector('[data-guide="result"]')
        assert(original?.getAttribute('stroke-dasharray') && result?.getAttribute('stroke') !== original.getAttribute('stroke'), `${mode} source/result guides missing`)
        equal(current().editor.getScene(), previous, `${mode} hover changed source`)
        await tap({ x: 0, y: y + 12 })
        assert(current().controller.edgeTool === (extend ? 'extend' : 'trim'), `${mode} did not stay active`)
        assert(Object.values(layer().spline!.points).some(p => Math.abs(p.x) < 1e-7 && Math.abs(p.y - y) < 1e-7), `${mode} missed its selected intersection`)
      }
      key('Escape'); await frames(); assert(!current().controller.edgeTool, `Escape did not stop ${mode}`)
      await click('Undo'); await click('Undo'); equal(current().editor.getScene(), before, `${mode} history did not restore both independent edits`)
      checks.push(`${mode} square cursor and two-stage hover preview work across successive commits until Escape, with one Undo per edit`)
    }

    const connectScene = boundaryScene(false)
    await load(connectScene); await click('Spline edge mode')
    await tap({ x: -50, y: -35 }); await tap({ x: -50, y: 35 }, { shiftKey: true })
    await click('Increase Edge connections'); await click('Increase Edge connections')
    await click('Connect edges')
    const connected = layer().spline!
    const bridges = Object.values(connected.segments).filter(segment => !connectScene.layers[1].spline!.segments[segment.id])
    equal(bridges.map(segment => connected.points[segment.fromPointId].x), [-50, 0, 50], 'Connect Edges ignored the count or spacing')
    assert(Object.keys(connected.segments).length === 6 && current().controller.ids.length === 3, 'Connect Edges did not create and focus three bridges')
    assertSplineTopology(layer().spline!); await click('Undo'); equal(current().editor.getScene(), connectScene, 'Connect Edges was not one exact Undo')
    checks.push('Edge Connect uses the inspector count, spaces three like-oriented links, and restores the original contours with one Undo')

    await reset(); await click('Spline object mode'); await click('Select spline object Rectangle A'); await toggleObject('Donut B'); key('Delete'); await frames()
    assert(current().editor.getScene().layers.length === 2 && Object.keys(layer().spline!.subShapes).length === 0, 'Object Delete removed the root instead of all selected objects')
    assertSplineTopology(layer().spline!); assert(current().controller.ids.length === 0, 'Deleted Object IDs remained selected')
    await click('Undo'); assert(Object.keys(layer().spline!.subShapes).length === 2, 'Deleting all Objects did not undo')
    checks.push('Batch Object Delete clears every selected Object/contour/handle, retains the empty layer and prunes transient selections')

    await reset(true); await click('Spline edge mode'); await tap({ x: -110, y: -40 }); await openTopology(); const guarded = structuredClone(current().editor.getScene())
    await click('Divide edges'); equal(current().editor.getScene(), guarded, 'Driven topology was overwritten')
    const blocked = document.querySelector<HTMLButtonElement>('[aria-label="edge topology"] button[aria-label="Divide edges"]')
    assert(blocked?.disabled && blocked.getAttribute('aria-description')?.match(/keyed|timeline/i), 'Driven topology had no diagnostic')
    checks.push('Coordinate-driven geometry remains selectable and refuses topology changes with a visible explanation')
    await reset(); await click('Spline object mode'); await click('Select spline object Donut B'); await openTopology()
    status.textContent = `PASS · ${checks.length} groups`; report.textContent = JSON.stringify({ passed: true, checks }, null, 2)
  } catch (error) { status.textContent = 'FAIL'; report.textContent = JSON.stringify({ passed: false, error: String(error), checks }, null, 2) }
  finally { run.disabled = false }
}
document.body.innerHTML = '<style>body{margin:16px;background:#101827;color:#e5e7eb;font:14px system-ui}nav button,#run{padding:8px;border:1px solid #475569;border-radius:5px;margin:4px}#host{max-width:1280px}pre{white-space:pre-wrap}</style><h1>S2D-2 spline topology acceptance</h1><p>Actual viewport, Properties, native commands, history and raster outputs on disposable source.</p><button id="run">Run topology checks</button><p id="status">Ready</p><section id="host"></section><pre id="report">No checks run</pre>'
createRoot(document.getElementById('host')!).render(<Subject />)
document.getElementById('run')!.onclick = () => void run()
