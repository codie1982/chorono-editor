import { expect, it } from 'vitest'
import { emptyScene, newSplineLayerFromData } from '../../defaults'
import { createPolylineSpline, createRectangleSpline, mergeSplineData, setSplinePointType } from '../../spline'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import type { SplineSourceOperation } from '../../editor/spline/operations/types'
import type { SplineEditFrameOptions } from '../../editor/spline/operations/editFrameScene'
import type { ChronoScene } from '../../types'
import { fakeEditor } from './support/fakeEditor'

/** Apply the public MCP spline plan with a fresh scene read and plan token. */
async function applySpline(editor: ReturnType<typeof fakeEditor>, operation: SplineSourceOperation, frame: SplineEditFrameOptions = {}) {
  const before = editor.host.editor.getScene()
  const source = await editor.call('get_scene')
  const plan = await editor.rawCall('prepare_spline_edit', { layerId: 'spline', operation, ...frame, previewWidth: 0,
    expectedRevision: source.revision, readToken: source.readToken })
  expect(editor.host.editor.getScene()).toBe(before)
  const applied = await editor.rawCall('apply_spline_edit', { planId: plan.planId, readToken: plan.readToken, expectedRevision: plan.revision })
  expect(applied.result).toEqual(plan.result)
  return applied.result
}

/** The same source operation crosses the isolated QuickJS plan/apply bridge. */
async function applyScript(editor: ReturnType<typeof fakeEditor>, code: string) {
  const before = editor.host.editor.getScene()
  const plan = await editor.call('run_script', { dryRun: true, code })
  expect(editor.host.editor.getScene()).toBe(before)
  await editor.rawCall('apply_script_plan', { planId: plan.planId, readToken: plan.readToken, expectedRevision: plan.revision })
}

function fixture(spline = createRectangleSpline({ width: 160, height: 120 })): ChronoScene {
  return { ...emptyScene(), layers: [{ ...newSplineLayerFromData(spline), id: 'spline' }],
    timelines: [{ id: 'main', durationMs: 1000, loop: false, autoplay: false, tracks: [], layerIds: [] }] }
}

/** Compare the same operation through both real transports and verify exact
 * source Undo. New element IDs are generated independently for each run. */
async function checkParity<T>(scene: ChronoScene, operation: SplineSourceOperation, measure: (scene: ChronoScene) => T, frame: SplineEditFrameOptions = {}) {
  const editor = fakeEditor()
  try {
    editor.replaceDocument(scene)
    await applySpline(editor, operation, frame)
    const mcp = measure(editor.host.editor.getScene())
    expect(editor.historyLength()).toBe(1)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(scene)
    await applyScript(editor, `scene.get('spline').spline.edit(${JSON.stringify(operation)},${JSON.stringify(frame)})`)
    const script = measure(editor.host.editor.getScene())
    expect(script).toEqual(mcp)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(scene)
    return mcp
  } finally { await editor.close() }
}

it('shares four-distinct-point Auto Close and the explicit legacy policy', async () => {
  const scene = fixture()
  const [a, b, c, d] = [{ x: 0, y: 0 }, { x: 30, y: 0 }, { x: 30, y: 15 }, { x: 0, y: 15 }]
  const closed = (current: ChronoScene) => Object.values(current.layers[0].spline!.contours).at(-1)!.closed
  for (const [points, autoClose, expected] of [
    [[a,b,c], true, false], [[a,b,c,b], true, false], [[a,b,c,d], true, true], [[a,b,c,d], false, false],
  ] as const) expect(await checkParity(scene, { kind: 'draw', points: [...points], autoClose }, closed)).toBe(expected)
  expect(await checkParity(scene, { kind: 'draw', points: [a, b, c], autoClose: true, autoClosePolicy: 'legacy-three-anchor' }, closed)).toBe(true)
}, 15000)

it('welds independently in world-space groups, reverses Target Weld and emits the requested Edge Connect count', async () => {
  const horizontal = createPolylineSpline([{ x: 0, y: 0 }, { x: 40, y: 0 }], false)
  const vertical = createPolylineSpline([{ x: 1, y: 0 }, { x: 1, y: 35 }], false)
  const back = createPolylineSpline([{ x: 41, y: 0 }, { x: 41, y: 35 }], false)
  const data = mergeSplineData(mergeSplineData(horizontal, vertical), back), scene = fixture(data)
  const [left, right] = Object.keys(horizontal.points), firstOther = Object.keys(vertical.points)[0], secondOther = Object.keys(back.points)[0]
  const weldIds = [left, right, firstOther, secondOther]
  const points = (current: ChronoScene) => Object.fromEntries(Object.values(current.layers[0].spline!.points).map(point => [point.id, [point.x, point.y]]))
  const group = await checkParity(scene, { kind: 'topology', selection: { mode: 'point', ids: weldIds }, action: { kind: 'weldGroup', radiusPx: 2 } }, points)
  expect(group[left]).toEqual([.5, 0])
  expect(group[right]).toEqual([40.5, 0])
  expect(group[firstOther]).toBeUndefined()
  expect(group[secondOther]).toBeUndefined()
  const target = await checkParity(scene, { kind: 'topology', selection: { mode: 'point', ids: [left, firstOther] },
    action: { kind: 'targetWeld', pointIds: [left, firstOther], reverse: true } }, points)
  expect(target[left]).toBeUndefined()
  expect(target[firstOther]).toEqual([1, 0])

  const edges = Object.keys(data.segments)
  const bridges = await checkParity(scene, { kind: 'topology', selection: { mode: 'edge', ids: edges.slice(1) },
    action: { kind: 'edgeConnect', count: 3 } }, current => {
    const value = current.layers[0].spline!
    expect(edges.map(id => value.segments[id])).toEqual(edges.map(id => data.segments[id]))
    return Object.values(value.segments).filter(edge => !data.segments[edge.id]).map(edge => [value.points[edge.fromPointId].y, value.points[edge.toPointId].y])
  })
  expect(bridges).toEqual([[8.75, 8.75], [17.5, 17.5], [26.25, 26.25]])
}, 15000)

it.each(['trim', 'extend'] as const)('resolves %s by stable boundary layer+edge with native owner semantics', async kind => {
  const source = createPolylineSpline([{ x: 0, y: 0 }, { x: kind === 'trim' ? 100 : 10, y: 0 }], false)
  const scene = fixture(source)
  const vertices = kind === 'trim' ? [{ x: 20, y: -20 }, { x: 80, y: -20 }, { x: 80, y: 20 }, { x: 20, y: 20 }]
    : [{ x: 80, y: -20 }, { x: 80, y: 20 }]
  const cutter = createPolylineSpline(vertices, kind === 'trim')
  const nearer = createPolylineSpline([{ x: 30, y: -30 }, { x: 30, y: 30 }], false)
  scene.layers.push({ ...scene.layers[0], id: 'cutter', spline: cutter }, { ...scene.layers[0], id: 'nearer', spline: nearer })
  const cutterX = scene.layers[1].transform.x
  scene.timelines[0].tracks.push({ target: 'layers.cutter.transform.x', keyframes: [
    { id: 'a', timeMs: 0, value: cutterX, easing: { type: 'linear' } },
    { id: 'b', timeMs: 1000, value: cutterX + 20, easing: { type: 'linear' } },
  ] })
  const edgeId = Object.keys(source.segments)[0]
  const xs = await checkParity(scene, { kind: 'topology', selection: { mode: 'edge', ids: [edgeId] },
    action: { kind, edgeId, t: kind === 'trim' ? .5 : 1, boundary: { layerId: 'cutter', edgeId: Object.keys(cutter.segments)[0] } } },
  current => {
    expect(current.layers.slice(1)).toEqual(scene.layers.slice(1))
    return Object.values(current.layers[0].spline!.points).map(point => Math.round(point.x)).sort((a, b) => a - b)
  }, { timeMs: 500, timelineIds: ['main'] })
  expect(xs).toEqual(kind === 'trim' ? [0, 30, 90, 100] : [0, 10, 90])
}, 15000)

it('writes a 12-point wave through MCP and QuickJS, prunes only deleted owners, and restores exact keys on Undo', async () => {
  const scene = fixture(createPolylineSpline(Array.from({ length: 12 }, (_, i) => ({ x: i * 30, y: 60 })), false))
  const pointIds = Object.keys(scene.layers[0].spline!.points)
  const [removed, untouched] = pointIds.slice(5, 7)
  const at = (index: number, time: number) => Math.round(100 * Math.sin(index * .65 + time / 185))
  const editor = fakeEditor()
  try {
    editor.replaceDocument(scene)
    const actions = pointIds.map((id, index) => ({ name: 'upsert_keyframes', arguments: {
      timelineId: 'main', layerId: 'spline', property: `spline.points.${id}.y`,
      keyframes: [0, 400, 800].map(timeMs => ({ timeMs, value: at(index, timeMs) })),
    } }))
    await editor.call('batch_actions', { actions })
    const keyed = editor.host.editor.getScene()
    const tracks = (current: ChronoScene) => current.timelines[0].tracks
    expect(tracks(keyed)).toHaveLength(12)
    expect(evaluateSceneFrame(keyed, 400).overrides.get(`layers.spline.spline.points.${untouched}.y`)).toBe(at(6, 400))
    expect(editor.historyLength()).toBe(1)
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(scene)

    const code = actions.map(({ arguments: args }) => args.keyframes.map(given =>
      `scene.timeline('main').key('spline', ${JSON.stringify(args.property)}, ${given.timeMs}, ${given.value})`).join(';')).join(';')
    await applyScript(editor, code)
    const script = editor.host.editor.getScene()
    const values = (current: ChronoScene) => tracks(current).map(track => [track.target, track.keyframes.map(key => [key.timeMs, key.value])])
    expect(values(script)).toEqual(values(keyed))
    const deletePoint: SplineSourceOperation = { kind: 'topology', selection: { mode: 'point', ids: [removed] }, action: { kind: 'delete' } }
    await applySpline(editor, deletePoint)
    const pruned = editor.host.editor.getScene()
    expect(tracks(pruned)).toEqual(tracks(script).filter(track => !track.target.includes(removed)))
    expect(parseSceneJson(JSON.stringify(pruned), true).timelines[0].tracks).toEqual(tracks(pruned))
    await editor.call('undo')
    expect(editor.host.editor.getScene()).toEqual(script)
    await applyScript(editor, `scene.get('spline').spline.edit(${JSON.stringify(deletePoint)})`)
    expect(tracks(editor.host.editor.getScene())).toEqual(tracks(pruned))
  } finally { await editor.close() }
}, 15000)

it('retains scalar anchor keys and removes only invalidated handle keys from all timelines on Corner conversion', async () => {
  const line = createPolylineSpline([{ x: 0, y: 0 }, { x: 60, y: 25 }, { x: 140, y: 0 }], false)
  const pointId = Object.values(line.contours)[0].pointIds[1]
  const curve = setSplinePointType(line, pointId, 'bezierCorner')
  const handles = Object.values(curve.handles).filter(handle => handle.pointId === pointId)
  expect(handles).toHaveLength(2)
  const scene = fixture(curve)
  scene.timelines.push({ ...scene.timelines[0], id: 'secondary' })
  const targets = [`spline.points.${pointId}.x`, ...handles.map(handle => `spline.handles.${handle.id}.x`)]
  const editor = fakeEditor()
  try {
    editor.replaceDocument(scene)
    await editor.call('batch_actions', { actions: scene.timelines.flatMap(timeline => targets.map((property, i) => ({
      name: 'upsert_keyframes', arguments: { timelineId: timeline.id, layerId: 'spline', property,
        keyframes: [{ timeMs: 300, value: 30 + i }] },
    }))) })
    const original = editor.host.editor.getScene()
    const operation: SplineSourceOperation = { kind: 'pointType', pointIds: [pointId], pointType: 'corner' }
    const remaining = original.timelines.map(timeline => timeline.tracks.filter(track => track.target.endsWith(targets[0])))
    for (const apply of [
      () => applySpline(editor, operation),
      () => applyScript(editor, `scene.get('spline').spline.edit(${JSON.stringify(operation)})`),
    ]) {
      await apply()
      const applied = editor.host.editor.getScene()
      expect(applied.timelines.map(timeline => timeline.tracks)).toEqual(remaining)
      expect(applied.layers[0].spline?.points[pointId].type).toBe('corner')
      expect(handles.every(handle => !applied.layers[0].spline!.handles[handle.id])).toBe(true)
      await editor.call('undo')
      expect(editor.host.editor.getScene()).toEqual(original)
    }
  } finally { await editor.close() }
}, 15000)
