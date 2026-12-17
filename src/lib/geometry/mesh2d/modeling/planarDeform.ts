import { signedNoise1D } from '../../../animation/noise/noise'
import type { Mesh2DGeometry } from '../../../types/mesh2d'
import { Mesh2DTopologyHasher } from '../Mesh2DTopologyHasher'
import { computeMesh2DLocalBounds } from '../Mesh2DGeometryQueries'
import { MeshModelingTopology } from './MeshModelingTopology'
import { MeshBoundaryMotionGuard } from './MeshBoundaryMotionGuard'

export type PlanarOperation = 'Bend' | 'Twist' | 'Taper' | 'Stretch' | 'Squeeze' | 'Skew'
  | 'Wave' | 'Ripple' | 'Noise' | 'Relax' | 'UVWarp' | 'Mirror'

/** Already validated, evaluated settings. Angles in degrees, spatial distance
 * in local px, relative amounts in percent, UV amplitude in texture units. */
export interface PlanarSettings {
  axis: 'x' | 'y'
  pivotX: number
  pivotY: number
  extent: number
  amount: number
  wavelength: number
  phase: number
  seed: number
  iterations: number
}

/** Quality relaxation moves selected interior points toward inverse-length
 * weighted one-ring centers. Each pass reads one snapshot and fixes the entire
 * boundary. Unlike Smooth, nearby neighbors have greater influence. */
function relax(input: Mesh2DGeometry, amount: number, iterations: number, scope?: ReadonlySet<number>) {
  const adj = new MeshModelingTopology().prepare(input)
  if (adj.edges.length * 2 * iterations > 8e6) throw new Error('Reduce Relax iterations or subdivision detail.')
  const fixed = new Set(adj.boundaryEdges.flatMap(edge => edge.vertices))
  let p = input.positions
  for (let pass = 0; pass < iterations; pass++) {
    const next = [...p]
    adj.vertexNeighbors.forEach((links, i) => {
      if (fixed.has(i) || scope && !scope.has(i)) return
      let x = 0, y = 0, weight = 0
      for (const j of links) {
        const dx = p[j*2] - p[i*2], dy = p[j*2+1] - p[i*2+1]
        const w = 1 / Math.max(1e-9, Math.hypot(dx,dy))
        x += dx*w; y += dy*w; weight += w
      }
      if (!weight) return
      next[i*2] += amount * x / weight
      next[i*2+1] += amount * y / weight
    })
    p = next
  }
  return p
}

/** Reflect the entire mesh across the requested local axis. Reverse each
 * triangle and quad while preserving diagonal, vertex IDs and UV islands.
 * This is a replacement reflection with no copy or implicit seam weld. */
function reflect(input: Mesh2DGeometry, settings: PlanarSettings): Mesh2DGeometry {
  const { topology } = input, component = settings.axis === 'x' ? 1 : 0
  const pivot = component ? settings.pivotY : settings.pivotX
  const positions = input.positions.map((v,i) => i % 2 === component ? 2*pivot-v : v)
  const reverse = (indices: readonly number[], size: number) => indices.map((v,i) =>
    i%size === 1 ? indices[i+size-2] : i%size === size-1 ? indices[i-size+2] : v)
  const next = { ...topology, triangleIndices: reverse(topology.triangleIndices,3),
    ...(topology.quadIndices && { quadIndices: reverse(topology.quadIndices,4) }) }
  return { ...input, positions, topology: { ...next, topologyHash: new Mesh2DTopologyHasher().hash(next) } }
}

/** Planar section 8 of mesh2d-topology-v1. Axis-local s runs along the
 * chosen axis, v across it. Bend continues tangent to the circular section
 * outside ±extent. Half-angle evaluation keeps the zero-curvature limit stable.
 * Wave/Noise/Ripple sample absolute keyed phase, never the previous frame. */
function mapLocal(kind: PlanarOperation, s: number, v: number, p: PlanarSettings): [number,number] {
  const ratio = Math.max(-1,Math.min(1,s/p.extent))
  const amount = p.amount / 100, angle = p.amount * Math.PI / 180
  const phase = p.phase * Math.PI / 180, k = 2 * Math.PI / p.wavelength
  switch (kind) {
    case 'Bend': {
      const curvature = angle / p.extent
      if (Math.abs(curvature) < 1e-12) return [s,v]
      const a = ratio * angle, remainder = s-ratio*p.extent
      return [Math.sin(a)*(1/curvature-v)+Math.cos(a)*remainder,
        2*Math.sin(a/2)**2/curvature+v*Math.cos(a)+Math.sin(a)*remainder]
    }
    case 'Twist': {
      const a = angle*Math.max(0,1-Math.hypot(s,v)/p.extent)
      return [s*Math.cos(a)-v*Math.sin(a),v*Math.cos(a)+s*Math.sin(a)]
    }
    case 'Taper': return [s,v*(1+amount*ratio)]
    case 'Squeeze': return [s,v*(1-amount*(1-ratio**2))]
    case 'Stretch': return [s+amount*ratio*p.extent,v]
    case 'Skew': return [s,v+amount*ratio*p.extent]
    case 'Wave': case 'UVWarp': return [s,v+p.amount*Math.sin(k*s+phase)]
    case 'Noise': return [s+p.amount*signedNoise1D(v/p.wavelength+phase,p.seed),
      v+p.amount*signedNoise1D(s/p.wavelength+phase,p.seed+97)]
    case 'Ripple': {
      const r = Math.hypot(s,v)
      const scale = r < 1e-9 ? 1 : 1+p.amount*Math.sin(k*r+phase)/r
      return [s*scale,v*scale]
    }
    default: throw new Error('Expected a point-wise planar operation.')
  }
}

/** Evaluate only the selected stable vertex set. Never mutate source arrays.
 * Topology validation rejects locally inverted faces and the boundary guard
 * rejects crossed rings. UV Warp leaves all position/topology data untouched. */
export function deformPlanar(input: Mesh2DGeometry, kind: PlanarOperation, p: PlanarSettings, scope?: ReadonlySet<number>): Mesh2DGeometry {
  if (kind === 'Mirror') return reflect(input,p)
  if (p.amount === 0) return input
  const moved = [...input.positions], uv = kind === 'UVWarp' ? [...input.uvs] : undefined
  const swap = p.axis === 'y', offset = swap ? 1 : 0
  if (kind !== 'Relax') input.topology.vertexIds.forEach((_,i) => {
    if (scope && !scope.has(i)) return
    const dx = input.positions[i*2] - p.pivotX, dy = input.positions[i*2+1] - p.pivotY
    const [s,v] = mapLocal(kind,swap ? dy : dx,swap ? dx : dy,p)
    if (uv) uv[2*i+1-offset] += v-(swap ? dx : dy)
    else {
      moved[2*i] = (swap ? v : s) + p.pivotX
      moved[2*i+1] = (swap ? s : v) + p.pivotY
    }
  })
  if (uv) return { ...input, uvs: uv }
  const positions = kind === 'Relax' ? relax(input,p.amount/100,p.iterations,scope) : moved
  const result = { ...input, positions, textureReferenceBounds: input.textureReferenceBounds ?? computeMesh2DLocalBounds(input) ?? undefined }
  const adjacency = new MeshModelingTopology().prepare(result)
  if (kind !== 'Relax') new MeshBoundaryMotionGuard(input, adjacency.boundaryEdges.length, kind).assert(positions)
  return result
}
