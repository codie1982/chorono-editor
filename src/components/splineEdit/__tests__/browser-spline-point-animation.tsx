import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { materializeLayerOverrides } from '@/lib/render/materializeOverrides'
import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { prepareSetKey } from '@/lib/timeline/authoring/setKey'
import { assertSplineTopology } from '@/lib/spline/topology'
import { Subject, assert, canvas, client, click, current, drag, equal, frames, key, layer, pointer, raster, tap, world } from './splineHarness'

async function seek(timeMs: number) { flushSync(() => current().setTime(timeMs)); await frames() }
async function setKey() {
  const button = document.querySelector<HTMLButtonElement>('[aria-label="Set Key"] button')
  assert(button && !button.disabled, 'Set Key control unavailable')
  flushSync(() => button.click()); await frames()
}
function tracks(id: string) { return current().editor.getScene().timelines[0].tracks.filter(track => track.target.startsWith(`layers.spline.spline.points.${id}.`)) }
function handleTracks(id: string) { return current().editor.getScene().timelines[0].tracks.filter(track => track.target.startsWith(`layers.spline.spline.handles.${id}.`)) }
function pose(timeMs: number) {
  const scene = current().editor.getScene()
  return materializeLayerOverrides(layer(), evaluateSceneFrame(scene, timeMs).overrides).spline!
}
function position(id: string, timeMs: number) { return pose(timeMs).points[id] }

/** Native coupled handle editing through the inspector and viewport. Point
 * channels remain independent and both halves retain their stable IDs. */
async function editHandleAnimation(pointId: string) {
  const [handle, other] = Object.values(layer().spline!.handles).filter(item => item.pointId === pointId)
  assert(handle && other, 'The Bézier point needs two coupled handles')
  const setHandleKey = () => click(`Set key for ${handle.kind} handle`)
  const label = handle.kind === 'in' ? 'In handle X' : 'Out handle X'
  const input = document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)
  assert(input && !input.disabled, 'The numeric handle editor is unavailable')
  const beforeNumeric = structuredClone(current().editor.getScene()), numericX = pose(500).handles[handle.id].x - 7
  const setNumber = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  input.focus()
  flushSync(() => { setNumber.call(input, String(numericX)); input.dispatchEvent(new Event('input', { bubbles: true })) })
  input.blur(); await frames()
  equal(current().editor.getScene(), beforeNumeric, 'Manual handle input wrote source before Set Key')
  await setHandleKey()
  assert(Math.abs(pose(500).handles[handle.id].x - numericX) < .001, 'Set Key lost the numeric handle position')
  assert(handleTracks(handle.id).length === 2 && handleTracks(other.id).length === 2, 'In/Out Set Key did not author stable scalar channels')
  const initialKeys = structuredClone(tracks(pointId))
  const initial = structuredClone(current().editor.getScene())
  await seek(625.25)
  await tap(position(pointId, 625.25))
  const from = pose(625.25).handles[handle.id], anchor = position(pointId, 625.25)
  await drag(from, { x: from.x + 14, y: from.y - 19 })
  equal(current().editor.getScene(), initial, 'Manual handle drag wrote geometry or keys before Set Key')
  await setHandleKey()
  const changed = pose(625.25)
  assert(Math.abs(changed.handles[handle.id].x - from.x - 14) < .001 && Math.abs(changed.handles[handle.id].y - from.y + 19) < .001,
    'Manual Set Key lost the displayed handle position')
  assert(Math.abs(changed.handles[handle.id].x + changed.handles[other.id].x - 2 * anchor.x) < .001
    && Math.abs(changed.handles[handle.id].y + changed.handles[other.id].y - 2 * anchor.y) < .001, 'Bézier counterpart did not mirror the keyed edit')
  const mid = (500 + 625.25) / 2
  assert(Math.abs(pose(mid).handles[handle.id].x - from.x - 7) < .001, 'Persisted Bézier handle keys did not interpolate')
  equal(tracks(pointId), initialKeys, 'Handle key changed the point channels')
  const manual = structuredClone(current().editor.getScene())
  await click('Undo'); equal(current().editor.getScene(), initial, 'Handle Set Key was not one Undo')
  await click('Redo'); equal(current().editor.getScene(), manual, 'Handle Set Key Redo changed IDs or easing')

  await seek(720.5)
  await click('Auto point keys')
  await tap(position(pointId, 720.5))
  const out = pose(720.5).handles[other.id]
  await drag(out, { x: out.x - 8, y: out.y + 11 })
  assert(handleTracks(other.id).every(track => track.keyframes.some(key => key.timeMs === 720.5)), 'Auto drag did not key the opposite handle at the current time')

  await seek(800); await click('Record point keys'); await tap(position(pointId, 800))
  const recordStart = pose(800).handles[handle.id]
  const at = (dx: number, dy: number) => client(world({ x: recordStart.x + dx, y: recordStart.y + dy }))
  pointer(canvas(), 'pointerdown', at(0, 0))
  current().setRecordTime(833.333333333); pointer(window, 'pointermove', at(10, -10))
  current().setRecordTime(900); pointer(window, 'pointerup', at(20, -15)); await frames()
  assert(handleTracks(handle.id).every(track => track.keyframes.some(key => Math.abs(key.timeMs - 2500 / 3) < .001)
    && track.keyframes.some(key => key.timeMs === 900)), 'REC did not sample both handle axes on the frame clock')

  const beforeCorner = structuredClone(current().editor.getScene())
  const selectType = document.querySelector<HTMLSelectElement>('[data-panel="spline-point"] select')
  assert(selectType && !selectType.disabled, 'Keyed Bézier type is not editable')
  flushSync(() => { selectType.value = 'corner'; selectType.dispatchEvent(new Event('change', { bubbles: true })) }); await frames()
  assert(!layer().spline!.handles[handle.id] && !handleTracks(handle.id).length && !handleTracks(other.id).length,
    'Bézier to Corner left orphaned handle keys')
  equal(tracks(pointId), initialKeys, 'Bézier to Corner removed point keys')
  equal(parseSceneJson(JSON.stringify(current().editor.getScene()), true), current().editor.getScene(), 'Corner conversion failed round-trip')
  await click('Undo'); equal(current().editor.getScene(), beforeCorner, 'Corner conversion Undo did not restore handles and keys')
}

async function run() {
  const status = document.getElementById('status')!, report = document.getElementById('report')!, checks: string[] = []
  status.textContent = 'Running'
  try {
    await frames()
    const data = layer().spline!, corners = Object.values(data.points).filter(point => point.type === 'corner')
    const [a,b] = corners
    await click('Spline point mode')
    await tap(a); await tap(b, { shiftKey: true }); await setKey()
    assert(tracks(a.id).length === 2 && tracks(b.id).length === 2, 'Set Key did not create two position channels per selected point')
    assert(current().editor.getScene().timelines[0].tracks.length === 5, 'Set Key also wrote layer transform/property channels')

    await seek(500)
    const initial = structuredClone(current().editor.getScene()), baselinePixels = await raster()
    await drag(a, { x: a.x + 45, y: a.y + 20 })
    equal(current().editor.getScene(), initial, 'Manual point drag wrote keys or a source pose before Set Key')
    await setKey()
    const motion = structuredClone(current().editor.getScene())
    assert(tracks(a.id).every(track => track.keyframes.length === 2), 'Manual Set Key did not commit both positions')
    assert(Math.abs(position(a.id, 500).x - position(a.id, 0).x) > 30, 'New key stores authored baseline rather than the dragged pose')
    assert(Math.abs(position(a.id, 250).x - (position(a.id, 0).x + position(a.id, 500).x) / 2) < .001, 'Mid-frame shape does not interpolate')
    const at500 = await raster(); await seek(0)
    assert(at500.some((value, index) => value !== baselinePixels[index]), 'Animated point made no raster change')
    await click('Undo'); equal(current().editor.getScene(), initial, 'Set Key was not one Undo')
    await click('Redo'); equal(current().editor.getScene(), motion, 'Set Key Redo changed animation')
    checks.push('Native toolbar Set Key scopes to selected points, Manual drag stages without keys, interpolation changes the rendered geometry, and Undo/Redo is exact')

    await seek(600)
    key('Escape'); await frames(); await tap(position(a.id, 600))
    const axis = document.querySelector<HTMLElement>('[data-transform-axis="x"]')
    assert(axis, 'Point selection did not show the native X-axis gizmo')
    const box = axis.getBoundingClientRect()
    const start = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
    const beforeAxis = world(position(a.id, 600))
    pointer(axis, 'pointerdown', start); await frames()
    pointer(window, 'pointermove', { x: start.x + 27, y: start.y + 20 }); await frames()
    pointer(window, 'pointerup', { x: start.x + 27, y: start.y + 20 }); await frames()
    equal(current().editor.getScene(), motion, 'Manual axis drag wrote source or keys')
    await setKey()
    const afterAxis = world(position(a.id, 600))
    assert(afterAxis.x > beforeAxis.x + 15 && Math.abs(afterAxis.y - beforeAxis.y) < .001, 'Animated point X gizmo did not constrain world Y')
    await click('Undo'); equal(current().editor.getScene(), motion, 'Axis-authored key was not one Undo')

    const numeric = document.querySelector<HTMLInputElement>('[aria-label="Spline selection x"]')
    assert(numeric, 'Point selection did not show the numeric transform')
    const setNumber = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
    flushSync(() => { setNumber.call(numeric, '16'); numeric.dispatchEvent(new Event('input', { bubbles: true })) }); await frames()
    const beforeNumeric = position(a.id, 600)
    await click('Apply selection transform'); equal(current().editor.getScene(), motion, 'Numeric transform wrote directly to the keyed spline source')
    await setKey()
    assert(Math.abs(position(a.id, 600).x - beforeNumeric.x - 16) < .001, 'Numeric transform did not stage keyed point coordinates')
    await click('Undo'); equal(current().editor.getScene(), motion, 'Numeric-authored key was not one Undo')
    checks.push('Keyed Point X gizmo uses the captured scene axis under a non-uniform parent and numeric local transforms stage for explicit Set Key')

    await seek(500)
    key('Escape'); await frames()
    await tap(position(a.id, 500)); await frames()
    const type = document.querySelector<HTMLSelectElement>('[data-panel="spline-point"] select')
    assert(type && !type.disabled, 'Animated point type cannot be edited')
    flushSync(() => { type.value = 'bezier'; type.dispatchEvent(new Event('change', { bubbles: true })) }); await frames()
    const converted = layer().spline!, handle = Object.values(converted.handles).find(h => h.pointId === a.id)!
    assert(converted.points[a.id].type === 'bezier' && handle, 'Point type source was not converted')
    const frame = materializeLayerOverrides(layer(), evaluateSceneFrame(current().editor.getScene(), 500).overrides).spline!
    assert(Math.abs(frame.handles[handle.id].x - frame.points[a.id].x - (handle.x - converted.points[a.id].x)) < 1e-6, 'Bézier handles did not follow the animated point')
    equal(current().editor.getScene().timelines, motion.timelines, 'Point type conversion changed position keys')
    const beforeDelete = structuredClone(current().editor.getScene())
    key('Delete'); await frames()
    const removed = current().editor.getScene()
    assertSplineTopology(layer().spline!)
    assert(!layer().spline!.points[a.id] && !tracks(a.id).length && tracks(b.id).length === 2, 'Deleting a point did not remove only its own tracks')
    equal(parseSceneJson(JSON.stringify(removed), true), removed, 'Animated spline failed scene round-trip')
    await click('Undo'); equal(current().editor.getScene(), beforeDelete, 'Point and its keys were not restored together')
    checks.push('Point type stays editable, attached Bézier handle offsets follow the pose, and Delete prunes only that stable point’s keys with exact Undo')

    await tap(position(a.id, 500))
    await editHandleAnimation(a.id)
    checks.push('In/Out handles support explicit Set Key, Manual staging, Auto and REC in the viewport. Bézier mirroring, interpolation, Corner key pruning, Undo and portability pass.')

    await seek(700); await tap(position(b.id, 700))
    await click('Auto point keys')
    const bStart = position(b.id, 700)
    await drag(bStart, { x: bStart.x + 32, y: bStart.y + 30 })
    assert(tracks(b.id).every(track => track.keyframes.some(key => key.timeMs === 700)), 'Auto drag did not write selected point keys')
    checks.push('Auto drag keys selected spline point coordinates at the pinned playhead')

    await seek(0); await click('Record point keys'); await tap(position(b.id, 0))
    const origin = position(b.id, 0)
    const clientAt = (x: number, y: number) => client(world({ x: origin.x + x, y: origin.y + y }))
    pointer(canvas(), 'pointerdown', clientAt(0, 0))
    current().setRecordTime(200); pointer(window, 'pointermove', clientAt(20, 15))
    current().setRecordTime(400); pointer(window, 'pointermove', clientAt(40, 24))
    current().setRecordTime(600); pointer(window, 'pointerup', clientAt(55, 33)); await frames()
    assert(tracks(b.id).every(track => track.keyframes.some(key => key.timeMs === 200)
      && track.keyframes.some(key => key.timeMs === 400) && track.keyframes.some(key => key.timeMs === 600)), 'Record did not sample point positions on successive frames')
    checks.push('REC records sampled spline point coordinates at multiple frame-aligned times')

    const legacy = corners[2], legacyTarget = `layers.spline.spline.points.${legacy.id}`
    const initialVector = prepareSetKey(current().editor.getScene(), { timelineId: 'main', layerIds: ['spline'], timeMs: 0,
      keyset: 'selected', selectedTargets: new Set([legacyTarget]) })
    assert(initialVector.command, 'Could not create a legacy Vec2 coordinate channel')
    flushSync(() => current().editor.dispatchCommand(initialVector.command!))
    await frames(); await tap(legacy)
    const legacyClient = (x: number, y: number) => client(world({ x: legacy.x + x, y: legacy.y + y }))
    pointer(canvas(), 'pointerdown', legacyClient(0, 0))
    current().setRecordTime(200); pointer(window, 'pointermove', legacyClient(27, 24))
    current().setRecordTime(400); pointer(window, 'pointerup', legacyClient(0, 0)); await frames()
    const vectorTrack = current().editor.getScene().timelines[0].tracks.find(track => track.target === legacyTarget)!
    assert(vectorTrack.keyframes.length === 3 && vectorTrack.keyframes[1].timeMs === 200 && vectorTrack.keyframes[2].timeMs === 400
      && !tracks(legacy.id).length, 'REC did not retain and sample the existing Vec2 channel')
    checks.push('REC retains legacy Vec2 positions and captures an intermediate pose when release returns to the initial point')
    status.textContent = 'PASS'
  } catch (error) { status.textContent = 'FAIL'; checks.push(String(error)) }
  finally { report.textContent = JSON.stringify(checks, null, 2) }
}

document.body.innerHTML = '<style>body{margin:16px;background:#101827;color:#e5e7eb;font:14px system-ui}nav button,#run{padding:8px;border:1px solid #475569;border-radius:5px;margin:4px}#host{max-width:1280px}pre{white-space:pre-wrap}</style><h1>Spline point animation acceptance</h1><button id="run">Run point animation checks</button><p id="status">Ready</p><section id="host"></section><pre id="report">No checks run</pre>'
createRoot(document.getElementById('host')!).render(<Subject animatePoints />)
document.getElementById('run')!.onclick = () => void run()
