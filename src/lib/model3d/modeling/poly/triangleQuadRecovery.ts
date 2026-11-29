import { Vector3 } from 'three'
import type { ModelVector } from '../../content/types'

type Triangle = readonly [number, number, number]
const edgeKey = (a: number, b: number) => a < b ? `${a}/${b}` : `${b}/${a}`

/** Recover logical quad candidates from a consistently wound triangle stream.
 * Both triangles must uniquely prefer their common interior edge as the
 * longest diagonal. Nearly coplanar, convex pairs merge; caps, seams and
 * ambiguous diagonals keep their triangles. Only the edit graph is changed. */
export function recoverTriangleQuads(positions: readonly ModelVector[], triangles: readonly Triangle[]): readonly (readonly number[])[] {
  const points = positions.map(p => new Vector3(p.x, p.y, p.z))
  const uses = new Map<string, { triangle: number; a: number; b: number; opposite: number; preferred: boolean }[]>()
  triangles.forEach((triangle, index) => {
    const sides = triangle.map((a, i) => points[a].distanceToSquared(points[triangle[(i + 1) % 3]]))
    triangle.forEach((a, i) => {
      const b = triangle[(i + 1) % 3], key = edgeKey(a, b), list = uses.get(key) ?? []
      list.push({ triangle: index, a, b, opposite: triangle[(i + 2) % 3],
        preferred: sides[i] > 1.00001 * Math.max(sides[(i + 1) % 3], sides[(i + 2) % 3]) })
      uses.set(key, list)
    })
  })
  const pairs = new Map<number, readonly number[]>(), replaced = new Set<number>()
  for (const list of Array.from(uses.values())) {
    if (list.length !== 2) continue
    const [a, b] = list
    if (!a.preferred || !b.preferred || a.a !== b.b || a.opposite === b.opposite) continue
    const face = [a.a, b.opposite, a.b, a.opposite]
    const normals = face.map((id, i) => points[face[(i + 1) % 4]].clone().sub(points[id])
      .cross(points[face[(i + 2) % 4]].clone().sub(points[face[(i + 1) % 4]])).normalize())
    if (normals.some(normal => normal.dot(normals[0]) < .8)) continue
    pairs.set(a.triangle, face)
    replaced.add(b.triangle)
  }
  return triangles.flatMap((triangle, index) => replaced.has(index) ? [] : [pairs.get(index) ?? triangle])
}
