import { it, expect } from 'vitest'
import { newCircleLayer, newTimeline } from '../../defaults'
import { followPathGeometry } from '../../path/followPathSource'
import { PathSampler } from '../../path/PathSampler'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { getCapabilities } from '../catalog'

it('publishes path actions and binds in a batch with exact start, end and tangent', async () => {
  for (const toolName of ['add_path','assign_motion_path','trim_path','add_spline'])
    expect(await getCapabilities('standard', { toolName })).toMatchObject({ route: 'direct', callableInBatch: true })
  const app = fakeEditor()
  const scene = app.host.editor.getScene
  Object.assign(scene(), { layers: [{ ...newCircleLayer(), id: 'ball' }], timelines: [{ ...newTimeline(), id: 'main' }] })
  const bind = { layerId: 'ball', pathLayerId: 'guide', orientToPath: true, animateMs: 1000 }
  const guide = { id: 'guide', role: 'motion', points: [[0,0], [0,120]] }
  try {
    await expect(app.call('add_path', { ...guide, points: [[1,1],[1,1]] })).rejects.toThrow(/nonzero/)
    await expect(app.call('batch_actions', { actions: [{ name: 'add_path', arguments: guide },
      { name: 'assign_motion_path', arguments: { ...bind, layerId: 'deleted' } }] })).rejects.toThrow(/does not exist/)
    expect(scene().layers).toHaveLength(1)
    await app.call('batch_actions', { actions: [{ name: 'add_path', arguments: guide },
      { name: 'assign_motion_path', arguments: bind }] })
    const table = new PathSampler().buildLengthTable(followPathGeometry(scene().layers.find(l => l.id === 'guide')!)!)
    expect(table.pointAtProgress(0).y).toBeCloseTo(0)
    expect(table.pointAtProgress(1).y).toBeCloseTo(120)
    expect(table.pointAtProgress(.5).angle).toBeCloseTo(90)
    expect(scene().timelines[0].tracks[0].keyframes.map(k => k.value)).toEqual([0, 1])
    await app.call('add_spline', { id: 'line', kind: 'line', x1: 0, y1: 0, x2: 10, y2: 1, strokeWidth: 2 })
    await app.call('trim_path', { layerId: 'line', start: .1, end: .75 })
    expect(scene().layers.find(l => l.id === 'line')?.style?.stroke?.trim?.end).toBe(.75)
  } finally { await app.close() }
})
