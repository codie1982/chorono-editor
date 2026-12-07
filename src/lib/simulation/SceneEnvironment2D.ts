import type { ChronoScene } from '../types'
import type { Vec2 } from '../geometry/CoordinateSystem'
import { assertSceneGuides } from '../geometry/guides/sceneGuideData'
import { isAccelerationHelperKind, isPhysicsHelperKind } from '../geometry/guides/physicsHelper'
import type { PhysicsHelperKind } from '../geometry/guides/ViewportMeasurement'

interface Bounds { readonly min: Vec2; readonly max: Vec2 }
export type EnvironmentCollider2D = { readonly id: string; readonly kind: 'ground' | 'collider' } & (
  | { readonly source: 'rectangle'; readonly boundsPx: Bounds; readonly boundsMeters: Bounds }
  | { readonly source: 'layer'; readonly layerId: string }
)
export interface EnvironmentAcceleration2D {
  readonly id: string
  readonly kind: 'gravity' | 'wind'
  readonly originMeters: Vec2
  readonly acceleration: Vec2
  readonly radiusMeters?: number
}
export interface SceneEnvironment2D {
  readonly colliders: readonly EnvironmentCollider2D[]
  readonly accelerations: readonly EnvironmentAcceleration2D[]
}

/** Read stable environment references without copying source layers. Geometry
 * is X-right/Y-down composition px and is converted once to scene metres.
 * Acceleration already uses m/s². Hidden helpers retain physical meaning.
 * Unknown IDs, changed kinds and missing linked layers produce diagnostics;
 * no layer or helper is substituted by name, location or index. */
export function resolveSceneEnvironment2D(scene: Pick<ChronoScene, 'layers' | 'editorGuides'>,
  requests: readonly { readonly id: string; readonly kinds?: readonly PhysicsHelperKind[] }[], metersPerPixel: number): SceneEnvironment2D {
  if (!Number.isFinite(metersPerPixel) || metersPerPixel <= 0) throw new Error('Metres per pixel must be positive.')
  if (!requests.length) return { colliders: [], accelerations: [] }
  assertSceneGuides(scene.editorGuides)
  const helpers = new Map(scene.editorGuides?.helpers?.map(helper => [helper.id, helper]))
  const layerIds = new Set(scene.layers.map(layer => layer.id))
  const used = new Set<string>()
  const colliders: EnvironmentCollider2D[] = [], accelerations: EnvironmentAcceleration2D[] = []
  const metres = (point: Vec2) => ({ x: point.x * metersPerPixel, y: point.y * metersPerPixel })
  for (const { id, kinds } of requests) {
    if (used.has(id)) throw new Error(`Physics helper is bound more than once: ${id}.`)
    used.add(id)
    const helper = helpers.get(id)
    if (!helper) throw new Error(`Physics helper is missing: ${id}.`)
    if (!isPhysicsHelperKind(helper.kind) || kinds && !kinds.includes(helper.kind)) throw new Error(`Physics helper has the wrong type: ${id}.`)
    const [a, b] = helper.points
    if (isAccelerationHelperKind(helper.kind)) {
      const { magnitude, radiusPx } = helper.physics!
      const dx = b.x - a.x, dy = b.y - a.y, length = Math.hypot(dx, dy)
      accelerations.push({ id, kind: helper.kind, originMeters: metres(a), acceleration: { x: magnitude! * dx / length, y: magnitude! * dy / length },
        ...(radiusPx === undefined ? {} : { radiusMeters: radiusPx * metersPerPixel }) })
    } else if (helper.kind === 'ground' || helper.kind === 'collider') {
      const layerId = helper.physics?.layerId
      if (layerId) {
        if (!layerIds.has(layerId)) throw new Error(`Collider helper ${id} references a missing layer: ${layerId}.`)
        colliders.push({ id, kind: helper.kind, source: 'layer', layerId })
      } else {
        const min = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) }, max = { x: Math.max(a.x, b.x), y: Math.max(a.y, b.y) }
        colliders.push({ id, kind: helper.kind, source: 'rectangle', boundsPx: { min, max }, boundsMeters: { min: metres(min), max: metres(max) } })
      }
    }
  }
  return { colliders, accelerations }
}

const zero: Vec2 = Object.freeze({ x: 0, y: 0 })

/** Uniform SI acceleration inside the closed influence circle, or everywhere
 * when no radius is authored. This immutable sample may be borrowed by kernels. */
export function sampleEnvironmentAcceleration2D(field: EnvironmentAcceleration2D, positionMeters: Vec2): Vec2 {
  return environmentAccelerationContains2D(field, positionMeters.x, positionMeters.y) ? field.acceleration : zero
}

/** Radius membership for scalar/tuple-based kernels without temporary points. */
export function environmentAccelerationContains2D(field: EnvironmentAcceleration2D, xMeters: number, yMeters: number): boolean {
  if (field.radiusMeters === undefined) return true
  const dx = xMeters - field.originMeters.x, dy = yMeters - field.originMeters.y
  return dx * dx + dy * dy <= field.radiusMeters * field.radiusMeters
}
