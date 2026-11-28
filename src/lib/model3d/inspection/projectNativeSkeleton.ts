import { Vector3, type Camera, type Matrix4 } from 'three'
import type { NativeSkinSource } from '../modeling/organic/nativeSkinSource'
import { nativeBoneMatrices } from '../modeling/organic/nativeSkinSource'
import type { ModelRigProjection } from './types'
/** Project native posed joint heads and display tails through the actual
 * object/scene matrix and inspection camera. CSS pixels/Y-down; clipped heads
 * are omitted. Guides stay runtime-only and out of GLB/raster/portable source.
 * Returned plain data is detached; no renderer resource ownership escapes. */
export function projectNativeSkeleton(source: NativeSkinSource, matrixWorld: Matrix4, camera: Camera, width: number, height: number): ModelRigProjection {
  const matrices = nativeBoneMatrices(source.bones)
  const joints: ModelRigProjection['joints'][number][] = [], fkHelpers: NonNullable<ModelRigProjection['fkHelpers']>[number][] = []
  const helpers = new Set(source.fkHelperBoneIds)
  for (const b of source.bones) {
    const matrix = matrices.get(b.id)!
    for (const [id, parentId, position] of [[b.id, b.parentId ?? undefined, new Vector3()], [`${b.id}:tail`, b.id, new Vector3(0, b.displayLength, 0)]] as const) {
      const p = position.applyMatrix4(matrix).applyMatrix4(matrixWorld).project(camera)
      if (!Number.isFinite(p.z) || p.z < -1 || p.z > 1) continue
      const joint = { id, parentId, x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2 }
      joints.push(joint)
      if (id === b.id && helpers.has(id)) fkHelpers.push({ ...joint, name: `${b.name} FK` })
    }
  }
  return fkHelpers.length ? { joints, fkHelpers } : { joints }
}
