import type { Xpbd2DCollider } from './types'

const EPSILON = 1e-12
/** Point away from a face when reconstructing velocity at this metre tolerance. */
export const XPBD_CONTACT_EPSILON_METERS = 1e-9

type Box = { readonly kind: 'box'; readonly x: number; readonly y: number;
  readonly halfX: number; readonly halfY: number; readonly cosine: number; readonly sine: number }
type Circle = { readonly kind: 'circle'; readonly x: number; readonly y: number; readonly radius: number }
type Collider = Box | Circle

export interface Contact {
  /** Signed distance from the node surface to the obstacle. */
  gap: number
  /** Outward unit normal in solver coordinates. */
  nx: number
  ny: number
}

/**
 * Own immutable precomputed obstacle transforms and one borrowed contact
 * scratch value. Circle and rounded-box sweeps use analytic time of impact.
 * Shape math stays independent from the XPBD position buffers and Matter.
 */
export class Xpbd2DColliderQueries {
  private readonly shapes: readonly Collider[]
  private lastHit = -1
  readonly contact: Contact = { gap: 0, nx: 1, ny: 0 }
  private readonly end = { x: 0, y: 0 }
  readonly nodeRadius: number

  constructor(colliders: readonly Xpbd2DCollider[], nodeRadius: number) {
    this.nodeRadius = nodeRadius
    this.shapes = colliders.map(compileCollider)
  }

  get count(): number { return this.shapes.length }

  /** Write the current signed gap and world-facing contact normal. */
  at(index: number, x: number, y: number): Contact {
    const shape = this.shapes[index]
    const dx = x - shape.x, dy = y - shape.y
    if (shape.kind === 'circle') {
      const length = Math.hypot(dx, dy)
      this.contact.gap = length - shape.radius - this.nodeRadius
      this.contact.nx = length > EPSILON ? dx / length : 1
      this.contact.ny = length > EPSILON ? dy / length : 0
      return this.contact
    }
    const localX = shape.cosine * dx + shape.sine * dy
    const localY = -shape.sine * dx + shape.cosine * dy
    boxContact(shape, localX, localY, this.nodeRadius, this.contact)
    return this.contact
  }

  /** Sweep the free prediction and use its remaining tangent motion after
   * first contact. A second sweep truncates at another obstacle. The returned
   * coordinates alias query scratch until the next prediction. */
  sweep(x: number, y: number, dx: number, dy: number): Readonly<{ x: number; y: number }> {
    const fraction = this.firstHit(x, y, dx, dy)
    this.end.x = x + fraction * dx
    this.end.y = y + fraction * dy
    if (this.lastHit < 0) return this.end
    const { nx, ny } = this.at(this.lastHit, this.end.x, this.end.y)
    const inward = Math.min(0, dx * nx + dy * ny)
    const tx = (dx - inward * nx) * (1 - fraction)
    const ty = (dy - inward * ny) * (1 - fraction)
    const slide = this.firstHit(this.end.x, this.end.y, tx, ty)
    this.end.x += slide * tx
    this.end.y += slide * ty
    return this.end
  }

  /** Record the first outside-to-inside hit and its fraction. Initial
   * penetrations are handled by projection. A boundary start may slide or leave. */
  private firstHit(startX: number, startY: number, dx: number, dy: number): number {
    this.lastHit = -1
    if (!dx && !dy) return 1
    let earliest = 1
    for (let i = 0; i < this.shapes.length; i++) {
      const shape = this.shapes[i]
      const { gap, nx, ny } = this.at(i, startX, startY)
      if (gap < -XPBD_CONTACT_EPSILON_METERS) continue
      if (gap <= XPBD_CONTACT_EPSILON_METERS) {
        if (dx * nx + dy * ny < -EPSILON) {
          this.lastHit = i
          return 0
        }
        continue
      }
      const x = startX - shape.x, y = startY - shape.y
      const hit = shape.kind === 'circle'
        ? circleEntry(x, y, dx, dy, shape.radius + this.nodeRadius)
        : boxEntry(shape, x, y, dx, dy, this.nodeRadius)
      if (hit < earliest) {
        earliest = hit
        this.lastHit = i
      }
    }
    return earliest
  }
}

/** Snapshot admitted static shape units, precomputing box rotation once. */
function compileCollider(collider: Xpbd2DCollider): Collider {
  const { x, y } = collider.centerMeters
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new RangeError('XPBD collider center must be finite.')
  if (collider.kind === 'circle') {
    const radius = collider.radiusMeters
    if (!Number.isFinite(radius) || radius <= 0) throw new RangeError('XPBD circle radius must be positive.')
    return { kind: 'circle', x, y, radius }
  }
  const { x: halfX, y: halfY } = collider.halfExtentMeters
  const angle = collider.angleRadians
  if (!Number.isFinite(halfX) || halfX <= 0 || !Number.isFinite(halfY) || halfY <= 0 || !Number.isFinite(angle)) {
    throw new RangeError('XPBD box half-extents must be positive and its angle finite.')
  }
  return { kind: 'box', x, y, halfX, halfY, cosine: Math.cos(angle), sine: Math.sin(angle) }
}

/** Signed distance to rectangle Minkowski-summed with the node disk.
 * An interior point exits the nearest face. Exact ties favor the X face and
 * a centered sign favors the positive axis. */
function boxContact(box: Box, x: number, y: number, radius: number, result: Contact): void {
  const marginX = Math.abs(x) - box.halfX, marginY = Math.abs(y) - box.halfY
  const dx = Math.max(0, marginX), dy = Math.max(0, marginY)
  const length = Math.hypot(dx, dy)
  const signX = x < 0 ? -1 : 1, signY = y < 0 ? -1 : 1
  let nx = 0, ny = 0
  if (length > 0) {
    nx = signX * dx / length
    ny = signY * dy / length
  } else if (marginX >= marginY) nx = signX
  else ny = signY
  result.gap = (length || Math.max(marginX, marginY)) - radius
  result.nx = box.cosine * nx - box.sine * ny
  result.ny = box.sine * nx + box.cosine * ny
}

/** Segment–circle entry using the near-root form that avoids subtraction of
 * nearly equal values for short times of impact. Ties have zero restitution. */
function circleEntry(x: number, y: number, dx: number, dy: number, radius: number): number {
  const speedSquared = dx * dx + dy * dy
  const inward = -(x * dx + y * dy)
  if (inward <= 0 || speedSquared === 0) return 1
  const c = x * x + y * y - radius * radius
  const discriminant = inward * inward - speedSquared * c
  return discriminant < 0 ? 1 : Math.min(1, Math.max(0, c / (inward + Math.sqrt(discriminant))))
}

/** Sweep against the box's two expanded slabs and disk corner caps. */
function boxEntry(box: Box, x: number, y: number, dx: number, dy: number, radius: number): number {
  const localX = box.cosine * x + box.sine * y
  const localY = -box.sine * x + box.cosine * y
  const vx = box.cosine * dx + box.sine * dy
  const vy = -box.sine * dx + box.cosine * dy
  if (!radius) return rectangleEntry(localX, localY, vx, vy, box.halfX, box.halfY)
  let hit = Math.min(
    rectangleEntry(localX, localY, vx, vy, box.halfX + radius, box.halfY),
    rectangleEntry(localX, localY, vx, vy, box.halfX, box.halfY + radius),
  )
  for (let sx = -1; sx <= 1; sx += 2) {
    for (let sy = -1; sy <= 1; sy += 2) {
      hit = Math.min(hit, circleEntry(localX - sx * box.halfX, localY - sy * box.halfY, vx, vy, radius))
    }
  }
  return hit
}

/** Clip the segment parameter interval against an axis-aligned rectangle. */
function rectangleEntry(x: number, y: number, dx: number, dy: number, halfX: number, halfY: number): number {
  if ((!dx && Math.abs(x) > halfX) || (!dy && Math.abs(y) > halfY)) return 1
  const ax = dx ? (-halfX - x) / dx : -Infinity, bx = dx ? (halfX - x) / dx : Infinity
  const ay = dy ? (-halfY - y) / dy : -Infinity, by = dy ? (halfY - y) / dy : Infinity
  const enter = Math.max(0, Math.min(ax, bx), Math.min(ay, by))
  const exit = Math.min(1, Math.max(ax, bx), Math.max(ay, by))
  return enter <= exit ? enter : 1
}
