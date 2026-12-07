import { Vector3 } from 'three'
import type { PolyStage } from '../stack/polyStackSource'
import type { MeshHalfEdge, MeshSnapshot } from './meshSnapshot'
import { meshFaceAreaVector } from './meshTriangulation'
import { appendSurfacePatch, polyToolIds, type SurfacePatchFace } from './meshSurfacePatch'
import { selectedBoundaryLoops, selectedOpenChain } from './boundaryEditTargets'

export type BoundaryDirection = 'normal' | 'x' | 'y' | 'z'

/** B01 fill one planar open loop with a reversed n-gon, preserving its original
 * boundary vertex/edge IDs. The generated face has a planar UV island and the
 * slot of the boundary's first incident face. Invalid caps reject atomically. */
export function capBorder(input: PolyStage, ids: readonly string[], operation: string): PolyStage {
  const loops = selectedBoundaryLoops(input.mesh, ids)
  if (loops?.length !== 1) throw new Error('Cap requires one closed open boundary.')
  const loop = loops[0]
  return appendSurfacePatch(input, [], [{ role: 'cap', vertices: loop.map(half => half.from).reverse(),
    parent: loop[0].faceId }], operation, 'Cap', { planar: true })
}

/** B02 extrude one open edge chain or one complete border. Distance in signed
 * object-local metres. Automatic direction is the adjacent face-area normal for
 * an edge chain or the reversed ring normal for a border. An explicit positive
 * local axis overrides it. Original vertices stay fixed and connected to
 * a sewn strip, with one clone per distinct vertex and seam-normalized UVs. */
export function extrudeBoundary(input: PolyStage, ids: readonly string[], distance: number, direction: BoundaryDirection,
  border: boolean, operation: string): PolyStage {
  const loops = border ? selectedBoundaryLoops(input.mesh, ids) : undefined
  const selected = border ? loops?.length === 1 ? loops[0] : undefined : selectedOpenChain(input.mesh, ids)
  if (!selected) throw new Error(border ? 'Border Extrude requires one closed open boundary.' : 'Edge Extrude requires one continuous chain of open edges.')
  if (Math.abs(distance) <= 1e-9) return input
  const points = new Map(input.mesh.vertices.map(({ id, position: p }) => [id, new Vector3(p.x, p.y, p.z)]))
  const idsInOrder = [...selected.map(half => half.from), selected.at(-1)!.to]
  const baseIds = Array.from(new Set(idsInOrder))
  const axis = extrusionAxis(input.mesh, points, selected, baseIds, direction, border)
  const label = border ? 'Border Extrude' : 'Edge Extrude'
  const vertexIds = polyToolIds(operation, border ? 'poly-border-extrude-v1' : 'poly-edge-extrude-v1', input)('v', baseIds)
  const vertices = baseIds.map(id => {
    const p = points.get(id)!.clone().addScaledVector(axis, distance)
    return { id: vertexIds.get(id)!, position: { x: p.x, y: p.y, z: p.z } }
  })
  const lengths = selected.map(half => points.get(half.from)!.distanceTo(points.get(half.to)!))
  const total = lengths.reduce((sum, value) => sum + value, 0)
  let u = 0
  const patches: SurfacePatchFace[] = selected.map((half, i) => {
    const next = u + lengths[i] / total
    const face: SurfacePatchFace = { role: half.edgeId, vertices: [half.to, half.from, vertexIds.get(half.from)!, vertexIds.get(half.to)!],
      parent: half.faceId, uv: [[next, 0], [u, 0], [u, 1], [next, 1]] }
    u = next
    return face
  })
  const mask = input.mask && [...input.mask, ...input.mask.flatMap(id => vertexIds.has(id) ? [vertexIds.get(id)!] : [])]
  return appendSurfacePatch(input, vertices, patches, operation, label, { mask })
}

/** Resolve the explicit local axis or a stable oriented source normal. */
function extrusionAxis(mesh: MeshSnapshot, points: ReadonlyMap<string, Vector3>, selected: readonly MeshHalfEdge[],
  base: readonly string[], direction: BoundaryDirection, border: boolean): Vector3 {
  if (direction !== 'normal') return new Vector3(Number(direction === 'x'), Number(direction === 'y'), Number(direction === 'z'))
  const ids = new Set(selected.map(half => half.faceId))
  const faces = border ? [[...base].reverse()] : mesh.faces.filter(face => ids.has(face.id)).map(face => face.corners.map(corner => corner.vertexId))
  const axis = new Vector3()
  for (const face of faces) {
    const area = meshFaceAreaVector(face.map(id => points.get(id)!))
    axis.add(new Vector3(area.x, area.y, area.z))
  }
  if (axis.lengthSq() <= 1e-18) throw new Error('Automatic extrusion direction is ambiguous. Choose a local axis.')
  return axis.normalize()
}
