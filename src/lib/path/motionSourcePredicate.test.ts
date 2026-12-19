import { expect, it } from 'vitest'
import { emptyScene, newPathStrokeLayer, newRectLayer } from '../defaults'
import { makeAssignMotionPathCmd } from '../editor/commands-motion-path'
import { motionSourcePredicate } from './followPathSource'

it('shares eligibility for a path stroke, rejecting both direct and mixed parent cycles', () => {
  const scene = emptyScene(), target = newRectLayer()
  const valid = newPathStrokeLayer(), child = newPathStrokeLayer(), linked = newPathStrokeLayer()
  child.parentId = target.id
  linked.followPath = { pathLayerId: child.id, progress: 0 }
  scene.layers = [target, valid, child, linked]
  expect(scene.layers.filter(motionSourcePredicate(scene.layers, target.id))).toEqual([valid])
  expect(() => makeAssignMotionPathCmd(scene, target.id, linked.id)).toThrow(/circular/)
  expect(target.followPath).toBeUndefined()
  expect(makeAssignMotionPathCmd(scene, target.id, valid.id).execute(scene).layers[0].followPath?.pathLayerId).toBe(valid.id)
})
