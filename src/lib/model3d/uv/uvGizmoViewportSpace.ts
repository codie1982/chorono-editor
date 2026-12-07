import { Matrix4, Vector3 } from 'three'
import type { ModelVector } from '../content/types'

interface UvViewportSpace {
  toWorld(point: ModelVector): ModelVector
  toOwner(point: ModelVector): ModelVector
}

/** Convert a projector's owned coordinates to the camera's world metres.
 * A movable selection projector already owns world coordinates. A modifier
 * borrows the selected object's current placement without rewriting its frame. */
export function uvGizmoViewportSpace(ownerMatrix?: readonly number[]): UvViewportSpace | undefined {
  if (ownerMatrix === undefined) return { toWorld: point => point, toOwner: point => point }
  if (ownerMatrix.length !== 16 || !ownerMatrix.every(Number.isFinite)) return undefined
  const forward = new Matrix4().fromArray(Array.from(ownerMatrix))
  if (Math.abs(forward.determinant()) < 1e-12) return undefined
  const inverse = forward.clone().invert()
  const apply = ({ x, y, z }: ModelVector, transform: Matrix4): ModelVector => {
    const point = new Vector3(x, y, z).applyMatrix4(transform)
    return { x: point.x, y: point.y, z: point.z }
  }
  return { toWorld: point => apply(point, forward), toOwner: point => apply(point, inverse) }
}
