import type { ModelVector } from '../../../content/types'
import type { MeshSnapshot } from '../../poly/meshSnapshot'
import { meshFaceAreaVector } from '../../poly/meshTriangulation'

/** Unit-thickness displacement at each local-metre vertex. Normal mode uses
 * averaged incident unit face normals. Even mode minimizes sum (n·d-1)^2.
 * Modified Gram–Schmidt builds the row-space basis first, so rank-1 planes and
 * rank-2 creases obtain a minimum-norm solution without singular inversion.
 * Pivots below 1e-10 or a displacement beyond the explicit miter limit reject;
 * no clamped thickness or hidden corner distortion is published. Pure CPU. */
export function shellOffsets(mesh: MeshSnapshot, mode: 'normal' | 'even', miterLimit: number): ReadonlyMap<string, ModelVector> {
  const positions = new Map(mesh.vertices.map(vertex => [vertex.id, vertex.position]))
  const normals = new Map(mesh.vertices.map(vertex => [vertex.id, [] as number[][]]))
  for (const face of [...mesh.faces].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)) {
    const area = meshFaceAreaVector(face.corners.map(corner => positions.get(corner.vertexId)!)), length = Math.hypot(area.x, area.y, area.z)
    const normal = [area.x / length, area.y / length, area.z / length]
    for (const corner of face.corners) normals.get(corner.vertexId)!.push(normal)
  }
  return new Map(mesh.vertices.map(vertex => {
    const around = normals.get(vertex.id)!, mean = [0, 1, 2].map(axis => around.reduce((sum, normal) => sum + normal[axis], 0))
    let direction: number[]
    if (mode === 'normal') {
      const length = Math.hypot(...mean)
      if (length < 1e-10) throw new Error('Shell vertex normal cancels.')
      direction = mean.map(value => value / length)
    } else direction = fitPlanes(around)
    if (!direction.every(Number.isFinite) || Math.hypot(...direction) < 1e-8 || Math.hypot(...direction) > miterLimit) throw new Error('Shell miter limit exceeded or corner collapsed. Increase the miter limit or choose Normal mode.')
    return [vertex.id, { x: direction[0], y: direction[1], z: direction[2] }]
  }))
}

/** Solve the bounded (at most 3×3) normal equations in an orthonormal row
 * basis. Basis threshold 1e-8 is dimensionless; partial pivoting rejects
 * unstable neighborhoods. The result is a detached displacement vector. */
function fitPlanes(normals: readonly number[][]): number[] {
  const basis: number[][] = [], dot = (a: readonly number[], b: readonly number[]) => a.reduce((sum, value, i) => sum + value * b[i], 0)
  for (const normal of normals) {
    let remainder = [...normal]
    for (const vector of basis) { const projection = dot(remainder, vector); remainder = remainder.map((value, i) => value - projection * vector[i]) }
    const length = Math.hypot(...remainder)
    if (length > 1e-8 && basis.length < 3) basis.push(remainder.map(value => value / length))
  }
  const rows = normals.map(normal => basis.map(vector => dot(normal, vector))), size = basis.length
  const matrix = basis.map((_, i) => [...basis.map((_, j) => rows.reduce((sum, row) => sum + row[i] * row[j], 0)), rows.reduce((sum, row) => sum + row[i], 0)])
  for (let column = 0; column < size; column++) {
    let pivot = column
    for (let row = column + 1; row < size; row++) if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column])) pivot = row
    ;[matrix[column], matrix[pivot]] = [matrix[pivot], matrix[column]]
    const diagonal = matrix[column][column]
    if (Math.abs(diagonal) < 1e-10) throw new Error('Shell offset neighborhood is ill-conditioned.')
    for (let j = column; j <= size; j++) matrix[column][j] /= diagonal
    for (let row = 0; row < size; row++) if (row !== column) {
      const factor = matrix[row][column]
      for (let j = column; j <= size; j++) matrix[row][j] -= factor * matrix[column][j]
    }
  }
  return [0, 1, 2].map(axis => basis.reduce((sum, vector, i) => sum + vector[axis] * matrix[i][size], 0))
}
