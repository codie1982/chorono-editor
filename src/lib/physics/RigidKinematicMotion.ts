import { createNumericTrackSampler } from '@/lib/evaluator'
import type { Layer, Timeline, Track } from '@/lib/types'
import type { RigidBodySnapshot, RigidKinematicSource } from '@/lib/types/physics'
import { rigidCenterFromLocalPoint, type RigidPose2D } from './RigidVisualTransform'

const kinematicPaths = ['transform.x', 'transform.y', 'transform.rotationDeg'] as const
const maxKeysPerBody = 10_000

/** Scope the fixed-step driver to the selected Timeline's three position and
 * angle channels. Static scale and anchor belong to the collider snapshot. */
export function mayDriveKinematicPath(path: string): boolean {
  return kinematicPaths.some(candidate => candidate === path)
}

/** Capture the sparse input needed to reproduce prescriptive motion. Empty
 * channels stay at the authored visual origin or angle. No sampling is saved. */
export function captureRigidKinematicSource(layer: Layer, timeline: Timeline): RigidKinematicSource {
  const paths = new Set(kinematicPaths.map(path => `layers.${layer.id}.${path}`))
  const tracks = timeline.tracks.filter(track => paths.has(track.target) && (track.keyframes.length || track.controller))
  const { x, y, rotationDeg } = layer.transform
  const source = { x, y, rotationDeg, tracks }
  assertRigidKinematicSource(source, layer.id)
  return structuredClone(source)
}

/** Admit bounded numeric native track records on import and bake preparation.
 * Procedural controllers cannot replace the explicitly authored trajectory. */
export function assertRigidKinematicSource(source: unknown, layerId: string): asserts source is RigidKinematicSource {
  if (!source || typeof source !== 'object' || Array.isArray(source)) throw new Error('Invalid rigid Kinematic source')
  const candidate = source as RigidKinematicSource
  if (![candidate.x, candidate.y, candidate.rotationDeg].every(Number.isFinite)
    || !Array.isArray(candidate.tracks) || candidate.tracks.length > kinematicPaths.length) {
    throw new Error(`Invalid Kinematic trajectory for ${layerId}`)
  }
  const validTargets = new Set(kinematicPaths.map(path => `layers.${layerId}.${path}`))
  let keyCount = 0
  for (const track of candidate.tracks) {
    if (!track || !validTargets.delete(track.target) || (track.controller && track.controller.type !== 'keyframe')
      || !Array.isArray(track.keyframes) || !track.keyframes.length) throw new Error(`Kinematic ${layerId} requires unique numeric Timeline keys`)
    keyCount += track.keyframes.length
    if (keyCount > maxKeysPerBody || track.keyframes.some((key: Track['keyframes'][number]) => !key ||
      !Number.isFinite(key.timeMs) || !Number.isFinite(key.value) || typeof key.id !== 'string'
      || !key.easing || typeof key.easing.type !== 'string')) {
      throw new Error(`Kinematic ${layerId} keys are invalid or exceed the source budget`)
    }
  }
}

/** Prepare one native Timeline sampler per channel and map results to centre
 * of mass in composition pixels. Input and output angles are clockwise degrees. */
export function prepareRigidKinematicPose(body: RigidBodySnapshot, source: RigidKinematicSource): (timeMs: number) => RigidPose2D {
  const samplers = new Map(source.tracks.map(track => [track.target, createNumericTrackSampler(track)]))
  const x = samplers.get(`layers.${body.layerId}.transform.x`)
  const y = samplers.get(`layers.${body.layerId}.transform.y`)
  const rotation = samplers.get(`layers.${body.layerId}.transform.rotationDeg`)
  const { visual } = body
  const center = visual.centerOfMassLocalPx ?? { x: visual.widthPx / 2, y: visual.heightPx / 2 }
  return timeMs => {
    const angleDeg = rotation?.(timeMs) ?? source.rotationDeg
    const pose = rigidCenterFromLocalPoint({
      x: x?.(timeMs) ?? source.x, y: y?.(timeMs) ?? source.y, angleDeg,
      localX: center.x, localY: center.y, anchorX: visual.anchorX, anchorY: visual.anchorY, uniformScale: visual.uniformScale,
    })
    return { centerX: pose.x, centerY: pose.y, angleDeg }
  }
}
