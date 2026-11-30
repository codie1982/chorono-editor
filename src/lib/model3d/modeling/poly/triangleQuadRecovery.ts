import { Vector3 } from 'three'
import type { ModelVector } from '../../content/types'

type Triangle = readonly [number, number, number]
const edgeKey = (a: number, b: number) => a < b ? `${a}/${b}` : `${b}/${a}`

/** Recover logical quad candidates from a consistently wound triangle stream.
 * The legacy bind graph uses mutual longest diagonals. The optional guide
 * path can recognize a consistently consecutive polygon triangulation and
 * accept more curved corner fans. Only the edit graph changes. */
export function recoverTriangleQuads(positions: readonly ModelVector[], triangles: readonly Triangle[], preservePairOrder = false): readonly (readonly number[])[] {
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
  const candidates = Array.from(uses.values()).filter(list => list.length === 2 && list[0].a === list[1].b && list[0].opposite !== list[1].opposite)
  // Exporters may emit both triangles of each authored polygon consecutively.
  // Use that order only when at least 90% of the stream supports it. Otherwise
  // local edge geometry remains the only available evidence.
  const sequential = preservePairOrder ? candidates.filter(([a, b]) => a.triangle % 2 === 0 && b.triangle === a.triangle + 1) : []
  const ordered = sequential.length * 2 >= triangles.length * .90 ? sequential : []
  const merge = ([a, b]: (typeof candidates)[number], dot: number) => {
    if (pairs.has(a.triangle) || replaced.has(a.triangle) || pairs.has(b.triangle) || replaced.has(b.triangle)) return
    const face = [a.a, b.opposite, a.b, a.opposite]
    const normals = face.map((id, i) => points[face[(i + 1) % 4]].clone().sub(points[id])
      .cross(points[face[(i + 2) % 4]].clone().sub(points[face[(i + 1) % 4]])).normalize())
    if (normals.some(normal => normal.dot(normals[0]) < dot)) return
    pairs.set(a.triangle, face)
    replaced.add(b.triangle)
  }
  for (const pair of ordered) merge(pair, .25)
  for (const pair of candidates) if (pair.every(use => use.preferred)) merge(pair, .8)
  return triangles.flatMap((triangle, index) => replaced.has(index) ? [] : [pairs.get(index) ?? triangle])
}
