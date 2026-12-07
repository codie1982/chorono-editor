import { meshConnectivity } from './meshConnectivity'
import type { ModelVector } from '../../content/types'
import type { PrimitiveGeometry } from './primitiveSource'
import { assertPrimitiveSegments, hasCustomPrimitiveSegments, primitiveSegmentValue } from './primitiveSegments'
import { planarPrimitiveSegments, radialPrimitiveSegments } from './primitiveSegmentMesh'

export { primitiveFaceCount } from './primitiveSegments'

export interface MeshVertex { readonly id: string; readonly position: ModelVector; readonly outgoingHalfEdgeId?: string }
export interface MeshCorner { readonly halfEdgeId: string; readonly vertexId: string; readonly uv: readonly [number, number]; readonly normal: ModelVector }
export interface MeshFace { readonly id: string; readonly outerHalfEdgeId: string; readonly corners: readonly MeshCorner[] }
export interface MeshHalfEdge { readonly id: string; readonly edgeId: string; readonly faceId: string; readonly from: string; readonly to: string; readonly nextId: string; readonly prevId: string; readonly twinId?: string }
export interface MeshEdge { readonly id: string; readonly vertices: readonly [string, string]; readonly halfEdgeIds: readonly string[] }
/** Immutable local-metre edit topology. Corner attributes belong to faces;
 * triangles used by the GPU are deliberately absent from editable edges. */
export interface MeshSnapshot { readonly vertices: readonly MeshVertex[]; readonly edges: readonly MeshEdge[]; readonly faces: readonly MeshFace[]; readonly halfEdges: readonly MeshHalfEdge[] }
export interface PrimitiveMeshSnapshot extends MeshSnapshot {
  readonly generatorVersion: 1 | 2
  readonly sourceKind: PrimitiveGeometry['kind']
}

/** The default mesh keeps its historical IDs, corner data and fingerprint.
 * Multi-axis segment counts select the v2 generator. Legacy radialSegments
 * records retain v1 ordering, corner UVs and identities without conversion.
 * Editable conversion keeps this namespace because retained parameters are conversion provenance. */
export function primitiveMeshGeneratorVersion(geometry: PrimitiveGeometry): 1 | 2 {
  return 'radialSegments' in geometry && geometry.radialSegments !== undefined ? 1 : hasCustomPrimitiveSegments(geometry) ? 2 : 1
}

/** Build deterministic logical topology from validated source parameters.
 * IDs depend on topology indices, not dimensions, so resizing retains picks.
 * An explicit segment change creates a different topology revision. */
export function primitiveMeshSnapshot(geometry: PrimitiveGeometry): PrimitiveMeshSnapshot {
  assertPrimitiveSegments(geometry)
  const generatorVersion = primitiveMeshGeneratorVersion(geometry)
  const positions: ModelVector[] = [], loops: number[][] = []
  const radialSegments = geometry.kind === 'box' || geometry.kind === 'plane' ? 0 : primitiveSegmentValue(geometry, 'radial')
  const vertex = (x: number, y: number, z: number) => { positions.push({ x, y, z }); return positions.length - 1 }
  let sideFaceCount = radialSegments
  let cornerUvs: (readonly (readonly [number, number])[])[] | undefined
  if (generatorVersion === 2) {
    const draft = geometry.kind === 'box' || geometry.kind === 'plane'
      ? planarPrimitiveSegments(geometry) : radialPrimitiveSegments(geometry)
    positions.push(...draft.positions); loops.push(...draft.loops)
    cornerUvs = draft.cornerUvs
    sideFaceCount = draft.sideFaceCount ?? 0
  } else if (geometry.kind === 'box') {
    const x = geometry.width / 2, y = geometry.height / 2, z = geometry.depth / 2
    vertex(-x, -y, -z); vertex(x, -y, -z); vertex(x, y, -z); vertex(-x, y, -z)
    vertex(-x, -y, z); vertex(x, -y, z); vertex(x, y, z); vertex(-x, y, z)
    loops.push([4, 5, 6, 7], [1, 0, 3, 2], [5, 1, 2, 6], [0, 4, 7, 3], [7, 6, 2, 3], [0, 1, 5, 4])
  } else if (geometry.kind === 'plane') {
    const x = geometry.width / 2, z = geometry.depth / 2
    vertex(-x, 0, -z); vertex(x, 0, -z); vertex(x, 0, z); vertex(-x, 0, z)
    loops.push([0, 3, 2, 1])
  } else if (geometry.kind === 'sphere') {
    const sphereRows = primitiveSegmentValue(geometry, 'latitude')
    const top = vertex(0, geometry.radius, 0), rings: number[][] = []
    for (let j = 1; j < sphereRows; j++) {
      const theta = Math.PI * j / sphereRows, ring: number[] = []
      for (let i = 0; i < radialSegments; i++) { const a = 2 * Math.PI * i / radialSegments; ring.push(vertex(geometry.radius * Math.sin(theta) * Math.cos(a), geometry.radius * Math.cos(theta), geometry.radius * Math.sin(theta) * Math.sin(a))) }
      rings.push(ring)
    }
    const bottom = vertex(0, -geometry.radius, 0)
    for (let i = 0; i < radialSegments; i++) loops.push([top, rings[0][(i + 1) % radialSegments], rings[0][i]])
    for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < radialSegments; i++) loops.push([rings[j][(i + 1) % radialSegments], rings[j + 1][(i + 1) % radialSegments], rings[j + 1][i], rings[j][i]])
    for (let i = 0; i < radialSegments; i++) loops.push([rings.at(-1)![(i + 1) % radialSegments], bottom, rings.at(-1)![i]])
  } else {
    const top: number[] = [], bottom: number[] = [], h = geometry.height / 2
    const apex = geometry.kind === 'cone' ? vertex(0, h, 0) : -1
    for (let i = 0; i < radialSegments; i++) {
      const a = 2 * Math.PI * i / radialSegments, x = geometry.radius * Math.cos(a), z = geometry.radius * Math.sin(a)
      if (geometry.kind === 'cylinder') top.push(vertex(x, h, z))
      bottom.push(vertex(x, -h, z))
    }
    for (let i = 0; i < radialSegments; i++) {
      const next = (i + 1) % radialSegments
      loops.push(geometry.kind === 'cone' ? [apex, bottom[next], bottom[i]] : [top[next], bottom[next], bottom[i], top[i]])
    }
    if (geometry.kind === 'cylinder') loops.push([...top].reverse())
    loops.push([...bottom])
  }
  let halfEdgeOffset = 0
  const faces: MeshFace[] = loops.map((loop, index) => {
    const [a, b, c] = loop.map(i => positions[i])
    const u = subtract(b, a), v = subtract(c, a), normal = normalize(cross(u, v))
    const uAxis = normalize(u), vAxis = cross(normal, uAxis)
    const start = halfEdgeOffset; halfEdgeOffset += loop.length
    return { id: `f${index}`, outerHalfEdgeId: `h${start}`,
      corners: loop.map((i, corner) => {
        const delta = subtract(positions[i], a)
        const point = positions[i]
        const cornerNormal = geometry.kind === 'sphere' ? normalize(point)
          : geometry.kind === 'cylinder' && index < sideFaceCount ? normalize({ x: point.x, y: 0, z: point.z })
            : geometry.kind === 'cone' && index < sideFaceCount && i !== 0
              ? normalize({ x: point.x, y: geometry.radius * (generatorVersion === 1 ? geometry.radius : Math.hypot(point.x, point.z)) / geometry.height, z: point.z }) : normal
        return { halfEdgeId: `h${start + corner}`, vertexId: `v${i}`,
          uv: cornerUvs?.[index][corner] ?? [dot(delta, uAxis), dot(delta, vAxis)] as const, normal: cornerNormal }
      }) }
  })
  return { generatorVersion, sourceKind: geometry.kind, ...indexedMeshSnapshot(positions, faces) }
}

/** Build ordered logical connectivity for indexed vN faces. Callers supply
 * validated positions in their own local units and immutable face attributes.
 * Corner IDs are unique. Topology ownership stays detached from render indices. */
export function indexedMeshSnapshot(positions: readonly ModelVector[], faces: readonly MeshFace[]): MeshSnapshot {
  return meshConnectivity(positions.map((position, i) => ({ id: `v${i}`, position })), faces, [], index => `e${index}`)
}

/** Open boundary edges; a closed solid has none. */
export function meshBorderEdges(mesh: MeshSnapshot): readonly MeshEdge[] { return mesh.edges.filter(edge => edge.halfEdgeIds.length === 1) }

/** Borrow logical topology and derive reciprocal face neighbours across
 * manifold interior edges. Open boundaries and vertex-only contact add no link. */
export function meshFaceAdjacency(mesh: MeshSnapshot): ReadonlyMap<string, ReadonlySet<string>> {
  const halves = new Map(mesh.halfEdges.map(half => [half.id, half]))
  const adjacent = new Map(mesh.faces.map(face => [face.id, new Set<string>()]))
  for (const edge of mesh.edges) if (edge.halfEdgeIds.length === 2) {
    const a = halves.get(edge.halfEdgeIds[0])!.faceId
    const b = halves.get(edge.halfEdgeIds[1])!.faceId
    adjacent.get(a)!.add(b); adjacent.get(b)!.add(a)
  }
  return adjacent
}

/** Connected face islands through shared edges, independent of triangulation. */
export function meshElements(mesh: MeshSnapshot): readonly (readonly string[])[] {
  const adjacent = meshFaceAdjacency(mesh)
  const seen = new Set<string>(), elements: string[][] = []
  for (const face of mesh.faces) {
    if (seen.has(face.id)) continue
    const pending = [face.id], island: string[] = []; seen.add(face.id)
    while (pending.length) { const id = pending.pop()!; island.push(id); for (const next of Array.from(adjacent.get(id)!)) if (!seen.has(next)) { seen.add(next); pending.push(next) } }
    elements.push(island)
  }
  return elements
}

function subtract(a: ModelVector, b: ModelVector): ModelVector { return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z } }
function cross(a: ModelVector, b: ModelVector): ModelVector { return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x } }
function dot(a: ModelVector, b: ModelVector): number { return a.x * b.x + a.y * b.y + a.z * b.z }
function normalize(v: ModelVector): ModelVector { const n = Math.hypot(v.x, v.y, v.z) || 1; return { x: v.x / n, y: v.y / n, z: v.z / n } }
