import type { UvPoint, UvWinding } from './modelUvChannels'
import type { UvCorner, UvFace, UvTopology } from './uvTopology'
import { minimumUvDoubleArea, signedUvDoubleArea, type UvLayoutTriangle } from './validateUvLayout'

/** Read the native convex polygon fan or a decoded glTF source triangle.
 * Keep authored corner order and U-right/V-up throughout UV validation. */
export function uvFaceTriangles(face: UvFace, locate: (corner: UvCorner) => UvPoint = corner => corner.uv,
  orientation = face.winding): UvLayoutTriangle[] {
  const [first, ...rest] = face.corners
  return rest.slice(0, -1).map((corner, i) =>
    ({ faceId: face.id, uv: [locate(first), locate(corner), locate(rest[i + 1])], orientation }))
}

/** Prefer authored orientations. A legacy island uses the dominant signed
 * UV area, with positive orientation on a tie. Each explicit face value
 * remains authoritative after a later coordinate edit separates its island. */
export function expectedUvWinding(topology: UvTopology): ReadonlyMap<string, UvWinding> {
  const byFace = new Map<string, UvWinding>()
  for (const ids of Array.from(topology.islands.values())) {
    let sign: UvWinding | undefined, area = 0
    for (const id of ids) {
      const face = topology.faces.get(id)!
      sign ??= face.winding
      for (const { uv } of uvFaceTriangles(face)) area += signedUvDoubleArea(uv)
    }
    const expected = sign ?? (area < 0 ? -1 : 1)
    for (const id of ids) byFace.set(id, topology.faces.get(id)!.winding ?? expected)
  }
  return byFace
}

/** Report intentionally mirrored faces separately from local folds and
 * tiny/degenerate triangles. Legacy mirrored islands have inferred winding. */
export function inspectUvWinding(topology: UvTopology, orientations = expectedUvWinding(topology)) {
  const mirrored: string[] = [], folded: string[] = [], collapsed: string[] = []
  for (const face of Array.from(topology.faces.values())) {
    const expected = orientations.get(face.id) ?? 1
    let fold = false, collapse = false
    for (const { uv } of uvFaceTriangles(face)) {
      const area = signedUvDoubleArea(uv)
      if (Math.abs(area) <= minimumUvDoubleArea(uv)) collapse = true
      else if (expected * area < 0) fold = true
    }
    if (collapse) collapsed.push(face.id)
    if (fold) folded.push(face.id)
    if (face.winding === -1 && !fold && !collapse) mirrored.push(face.id)
  }
  return { mirrored, folded, collapsed }
}
