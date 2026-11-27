import { describe, expect, it } from 'vitest'
import { Bone, Group, Vector3 } from 'three'
import { applyModelRigPreview } from './applyModelRigPreview'

describe('viewport-only rig IK', () => {
  it('reaches the goal using the pole plane and preserves both segment lengths', () => {
    const frame = new Group(), upper = new Bone(), lower = new Bone(), tip = new Bone()
    frame.add(upper); upper.add(lower); lower.add(tip)
    lower.position.x = 1; tip.position.x = 1
    const guides = applyModelRigPreview(frame, id => id === 'n2' ? tip : undefined, {
      instanceId: 'primary', revision: 'sample', rotations: {}, morphWeights: {},
      ik: { tipId: 'n2', chainLength: 2, influence: 1, targetOffset: { x: -1, y: 1, z: 0 }, poleOffset: { x: 0, y: 1, z: 0 } },
    })!
    const position = tip.getWorldPosition(new Vector3()), elbow = lower.getWorldPosition(new Vector3())
    expect(position.distanceTo(guides.target)).toBeLessThan(1e-6)
    expect(elbow.y).toBeCloseTo(1)
    expect(position.distanceTo(elbow)).toBeCloseTo(1)
    expect(elbow.length()).toBeCloseTo(1)
  })

  it('returns guides with zero influence and preserves the baseline pose', () => {
    const frame = new Group(), upper = new Bone(), tip = new Bone()
    frame.add(upper); upper.add(tip); tip.position.y = 1
    const guides = applyModelRigPreview(frame, () => tip, { instanceId: 'primary', revision: 'sample', rotations: {}, morphWeights: {},
      ik: { tipId: 'n1', chainLength: 1, influence: 0, targetOffset: { x: 1, y: 0, z: 0 }, poleOffset: { x: 0, y: 0, z: 1 } },
    })!
    expect(guides.target.toArray()).toEqual([1, 1, 0])
    expect(tip.getWorldPosition(new Vector3()).toArray()).toEqual([0, 1, 0])
  })
})
