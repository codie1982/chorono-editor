import { layerTransformMatrix } from '@/lib/geometry/layerTransformMatrix'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { captureRigidKinematicSource, mayDriveKinematicPath } from '@/lib/physics/RigidKinematicMotion'
import { RigidBodySceneCompiler } from '@/lib/physics/RigidBodySceneCompiler'
import { physicsWorldSettings, resolvePhysicsWorldBody } from '@/lib/physics/worldAuthoring'
import type { LayerIndex } from '@/lib/scene/LayerIndex'
import { hasTransformDriver } from '@/lib/scene/properties/hasTransformDriver'
import type { ChronoScene, Layer, Timeline } from '@/lib/types'
import type { PhysicsWorldAuthoring, RigidKinematicSource } from '@/lib/types/physics'
import { SimulationClock } from '../SimulationClock'
import type { Xpbd2DCollider } from '../xpbd'

export type PlanarDeformationAffine = readonly [number, number, number, number, number, number]

export interface PlanarDeformationFrame {
  readonly localToWorld: PlanarDeformationAffine
  readonly worldToLocal: PlanarDeformationAffine
  readonly scale: number
}

/** Sparse native Timeline input for a root layer's XY anchor. */
export interface PlanarPinMotion {
  readonly layerId: string
  readonly anchorPx: { readonly x: number; readonly y: number }
  readonly motion: RigidKinematicSource
}

/** Capture positive-uniform static placement for absolute deformation clips.
 * The layer and its ancestor chain are authored in composition pixels. A
 * time-varying parent would apply movement a second time during playback. */
export function capturePlanarDeformationFrame(scene: ChronoScene, layer: Layer, index: LayerIndex, label: string): PlanarDeformationFrame {
  const seen = new Set<string>()
  let current: Layer | undefined = layer
  let result = Matrix2D.identity(), scale = 1
  while (current) {
    const currentId = current.id
    const basis = current.transform
    const hasKeys = scene.timelines.some(timeline => timeline.tracks.some(track => (
      track.target.startsWith(`layers.${currentId}.transform.`) && track.keyframes.length > 0)))
    if (seen.has(currentId) || hasKeys || current.instanceOf || hasOtherPlacementDriver(scene, current)
      || !(basis.scaleX > 0) || Math.abs(basis.scaleX - basis.scaleY) > 1e-9) {
      throw new Error(label + ' geometry requires a static, positive-uniform layer and parent frame.')
    }
    seen.add(currentId)
    result = layerTransformMatrix(basis).multiply(result)
    scale *= basis.scaleX
    const parent: Layer | undefined = current.parentId ? index.get(current.parentId) : undefined
    if (current.parentId && !parent) throw new Error(label + ' artwork parent is missing.')
    current = parent
  }
  return { localToWorld: affine(result), worldToLocal: affine(result.invert()), scale }
}

/** Capture independently authored root-anchor motion. Other deformation
 * outputs and live hierarchy/expressions cannot drive this preparation. */
export function capturePlanarPinMotion(scene: ChronoScene, layerId: string, timeline: Timeline,
  index: LayerIndex, label: string): PlanarPinMotion {
  const layer = index.get(layerId)
  const world = scene.physics?.world
  if (!layer || layer.parentId || hasOtherPlacementDriver(scene, layer) || layer.instanceOf
    || world?.ropes?.some(rope => rope.layerId === layer.id) || world?.cloths?.some(cloth => cloth.layerId === layer.id)) {
    throw new Error('Link ' + label + ' pins to an independent root layer with authored XY motion.')
  }
  const prefix = `layers.${layer.id}.`
  if (scene.timelines.some(item => item.tracks.some(track => track.target.startsWith(prefix + 'transform.')
    && (track.keyframes.length || track.controller)
    && (item.id !== timeline.id || !mayDriveKinematicPath(track.target.slice(prefix.length)))))) {
    throw new Error(label + ' pin motion must use XY and rotation keys on the Physics Scene Timeline.')
  }
  return { layerId: layer.id, anchorPx: { x: layer.transform.anchorX, y: layer.transform.anchorY },
    motion: captureRigidKinematicSource(layer, timeline) }
}

/** Reuse Physics Scene rigid geometry and helper fields at the one-way
 * planar-solver boundary. Static boxes/circles become SI collider snapshots.
 * Time remains composition milliseconds on the designated Timeline. */
export function capturePlanarDeformationWorld(scene: ChronoScene, physics: PhysicsWorldAuthoring, index: LayerIndex) {
  const world = physicsWorldSettings(scene)
  const timeline = scene.timelines.find(item => item.id === world.timelineId)
  if ((scene.mode ?? '2danimation') !== '2danimation' || !timeline || world.startTimeMs + world.durationMs > timeline.durationMs) {
    throw new Error('Choose a valid Physics Scene Timeline range in the 2D editor.')
  }
  const clock = new SimulationClock(world)
  const { pixelsPerMeter: ppm } = world
  const bodies = physics.bodies.filter(body => body.motionType === 'static').map(body => {
    const source = index.get(body.layerId)
    if (!source) throw new Error(`Static Physics Scene member is missing: ${body.layerId}`)
    return resolvePhysicsWorldBody(body, source, ppm)
  })
  const environment = new RigidBodySceneCompiler().captureWorldBodies(scene, {
    ...world, bodies, environmentHelperIds: physics.helperIds,
  })
  const colliders = environment.bodies.map((body): Xpbd2DCollider => {
    const centerMeters = { x: body.centerPx.x / ppm, y: body.centerPx.y / ppm }
    return body.collider === 'circle' ? { kind: 'circle', centerMeters, radiusMeters: body.widthPx / (2 * ppm) } : {
      kind: 'box', centerMeters, halfExtentMeters: { x: body.widthPx / (2 * ppm), y: body.heightPx / (2 * ppm) },
      angleRadians: body.angleDeg * Math.PI / 180,
    }
  })
  return { world, timeline, clock, colliders, accelerations: environment.environment?.accelerations ?? [] }
}

function hasOtherPlacementDriver(scene: ChronoScene, layer: Layer) {
  return hasTransformDriver(scene, layer) || !!(layer.pivotLink2d || layer.twoBoneIK2d || layer.strand2d || layer.footContact2d
    || layer.depth25d?.z || layer.depth25d?.tiltXDeg || layer.depth25d?.tiltYDeg)
}

function affine(matrix: Matrix2D): PlanarDeformationAffine {
  return [matrix.a, matrix.b, matrix.c, matrix.d, matrix.e, matrix.f]
}
