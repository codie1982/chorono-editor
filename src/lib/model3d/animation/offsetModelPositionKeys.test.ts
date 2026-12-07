import { describe, expect, it } from 'vitest'
import { newTimeline } from '../../defaults'
import { newModelLayer } from '../source/modelDefaults'
import { addSceneObject, cameraFromView } from '../source/modelSceneObjects'
import { readModelChannelValue, writeModelChannelValue } from './modelChannels'
import { offsetModelPositionKeys } from './offsetModelPositionKeys'

const x = 'model3d.sceneObjects.objectsById.shot.position.x'
const roll = 'model3d.sceneObjects.objectsById.shot.roll'
const otherX = 'model3d.sceneObjects.objectsById.other.position.x'
const key = (id: string, timeMs: number, value: number) => ({ id, timeMs, value, easing: { type: 'easeIn' as const } })

/** A private clip with separately addressed objects and a mid-segment edit. */
function fixture() {
  const scene = newModelLayer('model', 'asset')
  const view = { yaw: 0, pitch: 0, roll: 0, distance: 3, targetX: 2, targetY: 0,
    targetZ: 0, fov: 45, projection: 'perspective' as const, orthoHeight: 3 }
  const base = { ...scene, model3d: addSceneObject(addSceneObject(scene.model3d!, cameraFromView('shot', view)), cameraFromView('other', view)) }
  const sampled = writeModelChannelValue(base, x, 5)
  const timeline = { ...newTimeline(), tracks: [
    { target: `layers.${base.id}.${x}`, keyframes: [key('start', 0, 2), key('end', 800.25, 8)] },
    { target: `layers.${base.id}.${otherX}`, keyframes: [key('otherStart', 0, 2)] },
  ] }
  return { base, sampled, timeline }
}

describe('manual 3D movement of animated objects', () => {
  it('offsets only the edited position in the active clip and keeps its key shape', () => {
    const { base, sampled, timeline } = fixture()
    const moved = offsetModelPositionKeys(writeModelChannelValue(base, x, 6), base, sampled, timeline, [x])
    expect(readModelChannelValue(moved.layer, x)).toBe(3)
    expect(moved.timeline.tracks[0].keyframes).toEqual([key('start', 0, 3), key('end', 800.25, 9)])
    expect(moved.timeline.tracks[1]).toBe(timeline.tracks[1])
    expect(timeline.tracks[0].keyframes).toEqual([key('start', 0, 2), key('end', 800.25, 8)])
    expect(readModelChannelValue(base, x)).toBe(2)
  })

  it('keeps the clip intact when editing a static channel and guards a keyed rotation', () => {
    const { base, sampled, timeline } = fixture()
    const next = writeModelChannelValue(base, roll, 14)
    expect(offsetModelPositionKeys(next, base, sampled, timeline, [roll])).toEqual({ layer: next, timeline })
    const withRoll = { ...timeline, tracks: [...timeline.tracks,
      { target: `layers.${base.id}.${roll}`, keyframes: [key('rotation', 0, 0)] }] }
    expect(() => offsetModelPositionKeys(next, base, sampled, withRoll, [roll])).toThrow(/Auto Key/)
    expect(readModelChannelValue(base, roll)).toBe(0)
  })

  it('preserves a keyed aim when moving a camera and its target together', () => {
    const { base, sampled, timeline } = fixture()
    const aim = 'model3d.sceneObjects.objectsById.shot.target.x'
    const next = writeModelChannelValue(writeModelChannelValue(base, x, 6), aim, 3)
    const withAim = { ...timeline, tracks: [...timeline.tracks,
      { target: `layers.${base.id}.${aim}`, keyframes: [key('aim', 0, 2)] }] }
    const moved = offsetModelPositionKeys(next, base, sampled, withAim, [x, aim])
    expect(moved.timeline.tracks.at(-1)?.keyframes).toEqual([key('aim', 0, 3)])
    expect(() => offsetModelPositionKeys(next, base, sampled, withAim, [aim])).toThrow(/Auto Key/)
  })
})
