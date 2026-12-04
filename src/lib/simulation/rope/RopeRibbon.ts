import { DEFAULT_TRANSFORM } from '@/lib/defaults'
import { Mesh2DTopologyHasher } from '@/lib/geometry/mesh2d'
import type { Layer } from '@/lib/types'
import type { Mesh2DGeometry, Mesh2DTopology } from '@/lib/types/mesh2d'
import type { PhysicsRopeAuthoring } from '@/lib/types/physics'

/** Create the editable artwork using the same fixed-topology Mesh2D path as
 * other authored meshes. The rope's two vertices per node carry stable IDs. */
export function createRopeLayer(rope: PhysicsRopeAuthoring): Layer {
  return { id: rope.layerId, name: 'Rope', type: 'mesh2d', mode: '2danimation',
    transform: { ...DEFAULT_TRANSFORM, x: 0, y: 0 }, opacity: 1, style: { fill: { type: 'solid', color: '#e0a054' } },
    mesh2d: { schemaVersion: 1, source: { kind: 'authored', schemaVersion: 1 },
      geometry: buildRopeRestGeometry(rope), appearance: { schemaVersion: 1, kind: 'solid', sampling: 'linear' } } }
}

/** Generate stable fixed-topology straight rest geometry. X/Y and radius use
 * source-local pixels. The connectivity and u/v strip are independent of
 * rigid placement, solver sampling and source rest length. */
export function buildRopeRestGeometry(rope: PhysicsRopeAuthoring): Mesh2DGeometry {
  const { restStartPx: start, restEndPx: end, segments, id, widthPx } = rope
  const vertexIds: string[] = [], triangleIndices: number[] = [], uvs: number[] = []
  const centers: number[] = []
  for (let node = 0; node <= segments; node++) {
    const u = node / segments
    centers.push(start.x + (end.x - start.x) * u, start.y + (end.y - start.y) * u)
    vertexIds.push(id + '-node-' + node + '-outer', id + '-node-' + node + '-inner')
    uvs.push(u, 1, u, 0)
    if (node < segments) {
      const a = node * 2
      triangleIndices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const base: Omit<Mesh2DTopology, 'topologyHash'> = { schemaVersion: 1, vertexIds, triangleIndices }
  const positions = new Array<number>(vertexIds.length * 2)
  writeRopeRibbon(centers, widthPx / 2, positions, 0, end.x - start.x, end.y - start.y)
  return { positions, uvs, topology: { ...base, topologyHash: new Mesh2DTopologyHasher().hash(base) } }
}

/** Write one sample's local-pixel strip into caller-owned output. Tangents
 * use the adjacent-center chord, with a one-edge then rest-direction
 * fallback at exact reversals and collapsed points. Scratch is scalar only.
 * Callers provide one finite x/y pair per node and space for twice as many. */
export function writeRopeRibbon(positions: ArrayLike<number>, radius: number, out: Float32Array | number[],
  offset: number, restDx: number, restDy: number) {
  const last = positions.length - 2
  for (let i = 0; i <= last; i += 2) {
    const before = Math.max(0, i - 2), after = Math.min(last, i + 2)
    const x = positions[i], y = positions[i + 1]
    let dx = positions[after] - positions[before], dy = positions[after + 1] - positions[before + 1]
    if (Math.hypot(dx, dy) < 1e-9) {
      dx = positions[after] - x
      dy = positions[after + 1] - y
      if (Math.hypot(dx, dy) < 1e-9) {
        dx = x - positions[before]
        dy = y - positions[before + 1]
      }
      if (Math.hypot(dx, dy) < 1e-9) { dx = restDx; dy = restDy }
    }
    const normalScale = radius / Math.hypot(dx, dy)
    const nx = -dy * normalScale, ny = dx * normalScale
    const at = offset + 2 * i
    out[at] = x + nx
    out[at + 1] = y + ny
    out[at + 2] = x - nx
    out[at + 3] = y - ny
  }
}
