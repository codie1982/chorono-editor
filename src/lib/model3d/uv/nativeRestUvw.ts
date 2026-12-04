import { Vector3 } from 'three'
import type { MeshSnapshot } from '../modeling/poly/meshSnapshot'
import { topologyFingerprint } from '../modeling/stack/contracts'
import { uvGizmoMatrix, uvGizmoSize, type UvProjectionFrame } from './uvProjectionFrame'

type UvwPoint = readonly [number, number, number]

/** Captured at the owning modifier's input. Values are measured in procedural
 * checker cell units and follow stable vertices through later deformation.
 * This CPU stage record is derived and never serialized as 2D UV points. */
export interface NativeRestUvw {
  readonly vertices: ReadonlyMap<string, UvwPoint>
  readonly faces: ReadonlySet<string>
  readonly fingerprint: string
  readonly bakeUvSet: number
}

/** Generate a separate object-local XYZ coordinate stream without altering
 * any UV channel. A full gizmo extent equals the selected number of cells. */
export function nativeRestUvw(mesh: MeshSnapshot, faces: ReadonlySet<string>, frame: UvProjectionFrame, cells: number, bakeUvSet: number): NativeRestUvw {
  const inverse = uvGizmoMatrix(frame).invert(), dimensions = uvGizmoSize(frame)
  const point = new Vector3(), vertices = new Map<string, UvwPoint>()
  for (const { id, position: { x, y, z } } of mesh.vertices) {
    point.set(x, y, z).applyMatrix4(inverse)
    vertices.set(id, [
      point.x / dimensions.x * cells * (frame.tile?.[0] ?? 1) + (frame.offset?.[0] ?? 0),
      point.y / dimensions.y * cells * (frame.tile?.[1] ?? 1) + (frame.offset?.[1] ?? 0),
      point.z / dimensions.z * cells,
    ])
  }
  return { vertices, faces, bakeUvSet, fingerprint: topologyFingerprint(mesh) }
}
