import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { PhysicsRopeAuthoring, PhysicsRopePin } from '@/lib/types/physics'

export const MAX_ROPE_SEGMENTS = 128
export const MAX_PHYSICS_ROPES = 32

/** Start a level, unstrained rope with a fixed start and a free end. */
export function newPhysicsRope(ropeId: string, layerId: string, start: Vec2, end: Vec2): PhysicsRopeAuthoring {
  const rope: PhysicsRopeAuthoring = { schemaVersion: 1, id: ropeId, layerId,
    restStartPx: { ...start }, restEndPx: { ...end }, segments: 16, widthPx: 6,
    nodeMassKg: .1, stretchCompliance: .000005, bendCompliance: .015, dampingPerSecond: .4, iterations: 10,
    initialVelocityPxPerSecond: { x: 0, y: 0 }, startPin: { kind: 'fixed' }, endPin: { kind: 'free' } }
  assertPhysicsRope(rope)
  return rope
}

/** Validate portable source settings before authoring or allocation. Position
 * and width are local pixels, mass is per node, damping is inverse seconds,
 * and stretch/bend compliance use the distance-constraint units m/N. */
export function assertPhysicsRope(rope: PhysicsRopeAuthoring): void {
  if (!rope || rope.schemaVersion !== 1 || !id(rope.id) || !id(rope.layerId)
    || !validPoint(rope.restStartPx) || !validPoint(rope.restEndPx) || !validPoint(rope.initialVelocityPxPerSecond)) {
    throw new Error('Invalid Rope source or coordinates.')
  }
  const limits = [ [rope.widthPx, .1, 512], [rope.nodeMassKg, .000001, 100_000],
    [rope.stretchCompliance, 0, 100], [rope.bendCompliance, 0, 100], [rope.dampingPerSecond, 0, 100],
    [ropeRestLengthPx(rope), .1, 100_000] ] as const
  if (!limits.every(([value, min, max]) => Number.isFinite(value) && value >= min && value <= max)
    || !Number.isSafeInteger(rope.segments) || rope.segments < 1 || rope.segments > MAX_ROPE_SEGMENTS
    || !Number.isSafeInteger(rope.iterations) || rope.iterations < 1 || rope.iterations > 32
    || distancePx(rope.restStartPx, rope.restEndPx) < .1) {
    throw new RangeError('Rope rest length, segment count, mass, or solver settings are outside the supported range.')
  }
  assertPin(rope.startPin, rope.layerId)
  assertPin(rope.endPin, rope.layerId)
}

/** Resolve the physical total distance independently of the drawn rest span. */
export function ropeRestLengthPx(rope: PhysicsRopeAuthoring): number {
  return rope.restLengthPx ?? distancePx(rope.restStartPx, rope.restEndPx)
}

/** Validate stable authored expression-free endpoint targets. */
function assertPin(pin: PhysicsRopePin, layerId: string) {
  if (!pin || (pin.kind !== 'free' && pin.kind !== 'fixed' && pin.kind !== 'layer')
    || (pin.kind === 'layer' && (!id(pin.layerId) || pin.layerId === layerId))) {
    throw new Error('Rope pin must be Free, Fixed or linked to another layer.')
  }
}

function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128
}

function validPoint(point: unknown): point is Vec2 {
  if (point === null || typeof point !== 'object') return false
  const { x, y } = point as Partial<Vec2>
  return typeof x === 'number' && typeof y === 'number' && Math.abs(x) <= 1e6 && Math.abs(y) <= 1e6
}

function distancePx(start: Vec2, end: Vec2) {
  return Math.hypot(end.x - start.x, end.y - start.y)
}
