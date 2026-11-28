import { Euler, Matrix4, Quaternion, Vector3 } from 'three'
import type { ModelVector } from '../../content/types'
import type { Model3DData } from '../../types'

/** Detached CPU TRS matrix for validated native placement: local metres, XYZ
 * Euler degrees and positive uniform scale. No renderer/GPU ownership. The
 * caller supplies any additional scene/parent transform explicitly. */
export function modelPlacementMatrix(value: { readonly position: ModelVector; readonly rotation: ModelVector; readonly scale: number }): Matrix4 {
  const p = value.position, r = value.rotation
  return new Matrix4().compose(new Vector3(p.x, p.y, p.z), new Quaternion().setFromEuler(new Euler(r.x * Math.PI / 180, r.y * Math.PI / 180, r.z * Math.PI / 180, 'XYZ')), new Vector3(value.scale, value.scale, value.scale))
}

/** Scene-parent placement at the explicitly supplied content time (zero when
 * absent), matching the renderer's authored TRS plus turntable rotation. No
 * wall clock or hidden playback state is consulted. Returned matrix is owned. */
export function modelScenePlacementMatrix(data: Model3DData): Matrix4 {
  const turn = data.content?.turntable
  return modelPlacementMatrix({ ...data, rotation: { ...data.rotation, y: data.rotation.y + (turn?.enabled ? turn.speed * (data.content?.timeMs ?? 0) / 1000 : 0) } })
}
