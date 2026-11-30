import type { UvPoint, UvWinding } from './modelUvChannels'
import type { UvTopology } from './uvTopology'
import { type UvLayoutTriangle, type UvOverlapAllowance, validateUnwrappedUv } from './validateUvLayout'
import { expectedUvWinding, uvFaceTriangles } from './uvWinding'

/** Check moved triangles against untouched obstacles. Keep existing winding
 * expectations, with explicit per-face overrides only for a deliberate mirror. */
export function validateUvCoordinateEdit(topology: UvTopology, corners: Readonly<Record<string, UvPoint>>,
  winding: Readonly<Record<string, UvWinding>> = {}, allowPair?: UvOverlapAllowance): void {
  const expected = expectedUvWinding(topology)
  const edited: UvLayoutTriangle[] = [], fixed: UvLayoutTriangle[] = []
  for (const face of Array.from(topology.faces.values())) {
    if (Object.hasOwn(winding, face.id) || face.corners.some(corner => Object.hasOwn(corners, corner.id)))
      edited.push(...uvFaceTriangles(face, corner => corners[corner.id] ?? corner.uv, winding[face.id] ?? expected.get(face.id)))
    else fixed.push(...uvFaceTriangles(face))
  }
  validateUnwrappedUv(edited, fixed, allowPair)
}
