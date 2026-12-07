import type { UvPoint, UvWinding } from './modelUvChannels'
import type { UvTopology } from './uvTopology'
import { type UvLayoutTriangle, type UvOverlapAllowance, uvTriangleInteriorsOverlap, validateUnwrappedUv } from './validateUvLayout'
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

/** Admit only face pairs that already overlapped before a manual affine
 * repair. Check candidate pairs lazily so editing a face does not scan the
 * untouched atlas. A face can never overlap its own triangulation. */
export function existingUvFaceOverlaps(topology: UvTopology): UvOverlapAllowance {
  const originals = new Map<string, UvLayoutTriangle[]>()
  const triangles = (id: string) => {
    const existing = originals.get(id)
    if (existing) return existing
    const face = topology.faces.get(id)
    const result = face ? uvFaceTriangles(face) : []
    originals.set(id, result)
    return result
  }
  return (first, second) => {
    if (first === second) return false
    const a = triangles(first), b = triangles(second)
    return a.some(source => b.some(target => uvTriangleInteriorsOverlap(source.uv, target.uv)))
  }
}
