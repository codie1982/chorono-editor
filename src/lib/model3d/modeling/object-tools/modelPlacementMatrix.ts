import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { ModelVector } from '../../content/types'

/** Detached CPU TRS matrix for validated native placement: local metres, XYZ
 * Euler degrees and positive uniform scale. No renderer/GPU ownership. The
 * caller supplies any additional scene/parent transform explicitly. */
export function modelPlacementMatrix(value: { readonly position: ModelVector; readonly rotation: ModelVector; readonly scale: number }): Matrix4 {
  const p = value.position, r = value.rotation
  return new Matrix4().compose(new Vector3(p.x, p.y, p.z), new Quaternion().setFromEuler(new Euler(r.x * Math.PI / 180, r.y * Math.PI / 180, r.z * Math.PI / 180, 'XYZ')), new Vector3(value.scale, value.scale, value.scale))
}
