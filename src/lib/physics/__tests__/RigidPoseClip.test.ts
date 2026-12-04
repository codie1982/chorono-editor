import { expect, it } from 'vitest'
import type { RigidPoseCacheHeader } from '@/lib/types/physics'
import { RigidPoseClip } from '../RigidPoseClip'

it('holds only armed fragment poses until the exact realized correction', () => {
  const header: RigidPoseCacheHeader = {
    schemaVersion: 1, kind: 'rigidPose', solverId: 'matter-js', solverVersion: '0.20.0',
    sourceHash: 'source', recipeHash: 'recipe',
    coordinateSpace: 'composition-pixels-y-down', linearUnit: 'pixel', angularUnit: 'degree-unwrapped',
    timeUnit: 'millisecond', pixelsPerMeter: 100, stepHz: 100, sampleFps: 20, durationMs: 550,
    bodyIds: ['held', 'moving'], channels: ['centerX', 'centerY', 'angle'],
  }
  const holds = new Map([['held', 540]])
  const clip = new RigidPoseClip({
    header, sampleTimesMs: Float64Array.from([0, 500, 540, 550]),
    poses: Float64Array.from([0, 80, 0, 0, 160, 0, 0, 80, 0, 500, 160, 0,
      .74, 80, 0, 540, 160, 0, 1.74, 80, 0, 550, 160, 0]),
    heldUntilMsByBodyId: holds,
  })
  holds.clear()
  expect(clip.sample('held', 539.999).centerX).toBe(0)
  expect(clip.sample('held', 540).centerX).toBe(.74)
  expect(clip.sample('held', 545).centerX).toBeCloseTo(1.24, 12)
  expect(clip.sample('moving', 539.999).centerX).toBeCloseTo(539.999, 12)
  expect(clip.poseAt('held', 2).centerX).toBe(.74)
})
