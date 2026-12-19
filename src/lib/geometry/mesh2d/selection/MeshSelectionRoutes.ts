import { meshEdgeKey, type MeshEditFace } from './MeshFaceTopology'
import { meshStripRoutes } from '@/lib/selection/meshSelectionPath'

export type MeshPathMode = 'auto' | 'ring' | 'loop'
export type MeshRouteResult =
  | { readonly status: 'found'; readonly ids: readonly string[] }
  | { readonly status: 'none' | 'ambiguous' }

type Edge = { readonly id: string; readonly a: number; readonly b: number }
type FaceSide = { readonly face: MeshEditFace; readonly side: number }

const noRoute: MeshRouteResult = { status: 'none' }
const ambiguous: MeshRouteResult = { status: 'ambiguous' }

/** Build logical-face routes for a fixed topology once per range request.
 * Screenspace orientation and renderer diagonals do not participate. */
export class MeshSelectionRoutes {
  private readonly edges: ReadonlyMap<string, Edge>
  private readonly edgesById: ReadonlyMap<string, Edge>
  private readonly incident = new Map<number, Edge[]>()
  private readonly faces: ReadonlyMap<string, MeshEditFace>
  private readonly sides = new Map<string, FaceSide[]>()

  constructor(edges: readonly Edge[], faces: readonly MeshEditFace[]) {
    this.edges = new Map(edges.map(edge => [meshEdgeKey(edge.a, edge.b), edge]))
    this.edgesById = new Map(edges.map(edge => [edge.id, edge]))
    this.faces = new Map(faces.map(face => [face.id, face]))
    for (const edge of edges) for (const index of [edge.a, edge.b]) {
      const incident = this.incident.get(index) ?? []
      incident.push(edge)
      this.incident.set(index, incident)
    }
    for (const face of faces) face.vertices.forEach((a, side) => {
      const key = meshEdgeKey(a, face.vertices[(side + 1) % face.vertices.length])
      const owners = this.sides.get(key) ?? []
      owners.push({ face, side })
      this.sides.set(key, owners)
    })
  }

  /** Find all opposite edges reachable across quads from one picked edge.
   * Connect validates that this set is one continuous open strip. */
  quadRing(id: string) {
    const edge = this.edgesById.get(id)
    if (!edge) throw new Error('Select one current logical edge.')
    const ring = new Set([edge])
    ring.forEach(item => {
      for (const { face, side } of this.sidesFor(item)) {
        if (face.kind === 'quad') ring.add(this.edgeAt(face,side+2)!)
      }
    })
    if (ring.size < 2) throw new Error('Loop Cut needs a continuous quad strip. Use Split Edge on triangles.')
    return Array.from(ring, item => item.id)
  }

  /** Return a shortest unambiguous chain including both ends. A quad Ring
   * crosses opposite sides; a Loop follows opposite edges at regular interior
   * vertices and perimeter continuation at boundaries. Auto chooses the uniquely
   * shortest route across both kinds. A triangle or nonregular vertex ends the corresponding walk. */
  edgeRange(fromId: string, toId: string, mode: MeshPathMode): MeshRouteResult {
    const from = this.edgesById.get(fromId), to = this.edgesById.get(toId)
    if (!from || !to) return noRoute
    if (from === to) return { status: 'found', ids: [from.id] }
    const ring = () => this.walkEdges(from, to, edge => this.sidesFor(edge).flatMap(({ face, side }) =>
      face.kind === 'quad' ? [this.edgeAt(face, side + 2)!] : []))
    const loop = () => this.walkEdges(from, to, edge => [edge.a, edge.b].flatMap(index => {
      const next = this.loopAt(edge, index)
      return next ? [next] : []
    }))
    if (mode === 'ring') return shortestUnique(ring())
    if (mode === 'loop') return shortestUnique(loop())
    return shortestUnique([...ring(), ...loop()])
  }

  /** Select a straight quad strip by exiting each face through the side
   * opposite the entrance. Ends can lie on a border, including next to a hole. */
  faceRange(fromId: string, toId: string): MeshRouteResult {
    const from = this.faces.get(fromId), to = this.faces.get(toId)
    if (!from || !to) return noRoute
    if (from === to) return { status: 'found', ids: [from.id] }
    if (from.kind !== 'quad' || to.kind !== 'quad') return noRoute
    const findNext = (face: MeshEditFace, side: number) =>
      this.sidesFor(this.edgeAt(face, side)!).find(item => item.face !== face && item.face.kind === 'quad')
    const routes: string[][] = []
    for (let side = 0; side < 4; side++) {
      const path = [from.id], visited = new Set(path)
      let next = findNext(from, side)
      while (next && !visited.has(next.face.id)) {
        const { face, side } = next
        path.push(face.id)
        if (face === to) { routes.push(path); break }
        visited.add(face.id)
        next = findNext(face, side + 2)
      }
    }
    return shortestUnique(routes)
  }

  private sidesFor(edge: Edge): readonly FaceSide[] {
    return this.sides.get(meshEdgeKey(edge.a, edge.b)) ?? []
  }

  private edgeAt(face: MeshEditFace, side: number): Edge | undefined {
    const count = face.vertices.length
    return this.edges.get(meshEdgeKey(face.vertices[side % count], face.vertices[(side + 1) % count]))
  }

  private loopAt(edge: Edge, vertex: number): Edge | undefined {
    const incident = this.incident.get(vertex) ?? [], sides = this.sidesFor(edge)
    if (sides.length === 1 && incident.length <= 3) {
      const other = incident.filter(item => item !== edge && this.sidesFor(item).length === 1)
      return other.length === 1 ? other[0] : undefined
    }
    if (sides.length !== 2 || incident.length !== 4 ||
      incident.some(item => this.sidesFor(item).length !== 2 || this.sidesFor(item).some(({ face }) => face.kind !== 'quad'))) return undefined
    const adjacent = new Set(sides.map(({ face }) => face.id))
    return incident.find(item => item !== edge && this.sidesFor(item).every(({ face }) => !adjacent.has(face.id)))
  }

  private walkEdges(from: Edge, to: Edge, neighbors: (edge: Edge) => readonly Edge[]): string[][] {
    return meshStripRoutes(from.id, to.id, id => neighbors(this.edgesById.get(id)!).map(edge => edge.id))
  }
}

/** Closed routes select their uniquely shorter arc. Equal-length alternatives
 * are ambiguous and the original selection should remain available. */
function shortestUnique(routes: string[][]): MeshRouteResult {
  routes.sort((a, b) => a.length - b.length)
  if (!routes.length) return noRoute
  if (routes[0].length === routes[1]?.length) return ambiguous
  return { status: 'found', ids: routes[0] }
}
