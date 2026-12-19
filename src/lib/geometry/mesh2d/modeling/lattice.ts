import { computeMesh2DLocalBounds } from '../Mesh2DGeometryQueries'
import { MeshModelingTopology } from './MeshModelingTopology'
import { MeshBoundaryMotionGuard } from './MeshBoundaryMotionGuard'
import type { Mesh2DGeometry } from '../../../types/mesh2d'

export interface Lattice {
  columns: number
  rows: number
  offsets: readonly { x:number; y:number }[]
}

/** Normalize local XY in the current modifier's rest input, independently
 * of texture placement. The 1e−8 px threshold excludes zero-size cages. */
export function latticeBounds(input: Mesh2DGeometry) {
  const box = computeMesh2DLocalBounds(input)
  if (!box || !(box.width > 1e-8 && box.height > 1e-8)) throw new Error('FFD needs nonzero mesh width and height.')
  return box
}

/** All Bernstein weights of degree count−1, including exact endpoint values.
 * Pascal recurrence avoids factorial overflow and divisions by u or 1−u. */
function bernstein(count: number, u:number) {
  const weights = new Float64Array(count)
  weights[0] = 1
  for (let i=1;i<count;i++) {
    for (let j=i;j>0;j--) weights[j] = u*weights[j-1]+(1-u)*weights[j]
    weights[0] *= 1-u
  }
  return weights
}

/** Tensor product displacement at normalized local coordinates. Each control
 * is an offset in local px from its regular rest position. Because Bernstein
 * weights sum to one, every equal offset yields exactly that translation. */
export function latticeDelta(cage:Lattice,u:number,v:number) {
  const x = bernstein(cage.columns,u), y = bernstein(cage.rows,v)
  let dx=0,dy=0
  for (let j=0;j<y.length;j++) for(let i=0;i<x.length;i++) {
    const weight = y[j]*x[i], delta = cage.offsets[j*cage.columns+i]
    dx += weight*delta.x
    dy += weight*delta.y
  }
  return {x:dx,y:dy}
}

/** Apply the evaluated offsets in a single immutable stage. The control grid
 * is independent of the rendered tessellation. UVs, connectivity, vertex IDs
 * and unselected neighbors survive. Folded faces fail before publication. */
export function applyLattice(input:Mesh2DGeometry,cage:Lattice,scope?:ReadonlySet<number>) {
  const box = latticeBounds(input)
  if (!cage.offsets.some(d=>d.x || d.y)) return input
  const positions = [...input.positions]
  for (let i=0;i<positions.length;i+=2) {
    if (scope && !scope.has(i/2)) continue
    const delta = latticeDelta(cage,(positions[i]-box.x)/box.width,(positions[i+1]-box.y)/box.height)
    positions[i] += delta.x
    positions[i+1] += delta.y
  }
  const result = {...input,positions,textureReferenceBounds:input.textureReferenceBounds ?? box}
  const adjacency = new MeshModelingTopology().prepare(result)
  new MeshBoundaryMotionGuard(input,adjacency.boundaryEdges.length,'FFD').assert(positions)
  return result
}
