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

  it('solves an out-of-plane pole under uniformly scaled and rotated parents', () => {
    const frame = new Group(), upper = new Bone(), lower = new Bone(), tip = new Bone()
    frame.add(upper); upper.add(lower); lower.add(tip)
    frame.position.set(1, 2, 3); frame.scale.setScalar(2); frame.rotation.y = Math.PI / 3
    lower.position.x = 1; tip.position.x = 1
    const guides = applyModelRigPreview(frame, () => tip, {
      instanceId: 'primary', revision: 'sample', rotations: {}, morphWeights: {},
      ik: { tipId: 'n2', chainLength: 2, influence: 1, targetOffset: { x: -1, y: 0, z: 1 }, poleOffset: { x: 0, y: 0, z: 1 } },
    })!
    expect(guides.status).toBe('reached')
    expect(lower.getWorldPosition(new Vector3()).distanceTo(frame.localToWorld(new Vector3(0, 0, 1)))).toBeLessThan(1e-6)
    expect(tip.getWorldPosition(new Vector3()).distanceTo(frame.localToWorld(new Vector3(1, 0, 1)))).toBeLessThan(1e-6)
  })

  it('keeps the sampled pose under nonuniform scale, shear or reflection', () => {
    for (const elements of [
      [2,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
      [1,0,0,0, .5,Math.sqrt(.75),0,0, 0,0,1,0, 0,0,0,1],
      [-1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1],
    ]) {
      const frame = new Group(), upper = new Bone(), lower = new Bone(), tip = new Bone()
      frame.matrixAutoUpdate = false; frame.matrix.fromArray(elements)
      frame.matrixWorldNeedsUpdate = true
      frame.add(upper); upper.add(lower); lower.add(tip)
      lower.position.x = 1; tip.position.x = 1
      const guides = applyModelRigPreview(frame, () => tip, {
        instanceId: 'primary', revision: 'sample', rotations: {}, morphWeights: {},
        ik: { tipId: 'n2', chainLength: 2, influence: 1, targetOffset: { x: -1, y: 1, z: 0 }, poleOffset: { x: 0, y: 1, z: 0 } },
      })!
      expect(guides.status).toBe('unsupported-transform')
      expect(upper.quaternion.toArray()).toEqual([0, 0, 0, 1])
      expect(lower.quaternion.toArray()).toEqual([0, 0, 0, 1])
    }
  })

  it('clamps an unreachable target and diagnoses a collapsed link', () => {
    const frame = new Group(), upper = new Bone(), lower = new Bone(), tip = new Bone()
    frame.add(upper); upper.add(lower); lower.add(tip)
    lower.position.x = 1; tip.position.x = 1
    const preview = { instanceId: 'primary', revision: 'sample', rotations: {}, morphWeights: {},
      ik: { tipId: 'n2', chainLength: 2 as const, influence: 1, targetOffset: { x: 2, y: 0, z: 0 }, poleOffset: { x: 0, y: 0, z: 1 } } }
    expect(applyModelRigPreview(frame, () => tip, preview)?.status).toBe('clamped')
    expect(tip.getWorldPosition(new Vector3()).toArray()).toEqual([2, 0, 0])
    lower.position.x = 0
    expect(applyModelRigPreview(frame, () => tip, preview)?.status).toBe('degenerate-chain')
    expect(upper.quaternion.toArray()).toEqual([0, 0, 0, 1])
  })
})
