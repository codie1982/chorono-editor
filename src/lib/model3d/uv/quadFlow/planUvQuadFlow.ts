import type { UvCornerEdit } from '../uvCornerEdit'
import { validUvPin, type UvPin, type UvPoint, type UvWinding } from '../modelUvChannels'
import type { UvTopology } from '../uvTopology'
import { validateUvCoordinateEdit } from '../validateUvCoordinateEdit'
import { validateUnwrappedUv } from '../validateUvLayout'
import { expectedUvWinding, uvFaceTriangles } from '../uvWinding'
import { assembleUvChart } from '../unwrap/uvDiskCharts'
import { sameUvPoint } from '../unwrap/uvPinTargets'
import { assertRegularQuadFans, quadEdgeRingLengths, quadFlowTopology, type QuadFlowFace, type QuadFlowSide } from './quadFlowTopology'

export type QuadFlowLength = 'even' | 'length' | 'average'
export type QuadFlowDirection = 'all' | 'along' | 'across'
export interface UvQuadFlowOptions {
  readonly activeFace: string
  readonly length: QuadFlowLength
  readonly direction: QuadFlowDirection
}
export interface UvQuadFlowRequest {
  readonly topology: UvTopology
  readonly faceIds: readonly string[]
  readonly pins: Readonly<Record<string, UvPin>>
  readonly options: UvQuadFlowOptions
}
export interface UvQuadFlowResult extends UvCornerEdit {
  readonly activeFace: string
  readonly faceCount: number
  readonly length: QuadFlowLength
}

interface Placement {
  readonly face: QuadFlowFace
  readonly uv: readonly UvPoint[]
  readonly parity: number
}

/** Propagate the active quad's authored UVs through a selected logical
 * quad patch. Along follows the active face's first edge; Across follows
 * its other axis through opposite sides. Seams and cuts bound traversal.
 * Coordinates remain in authored UV units, with no tile scaling. Retain
 * exact hard pins; report poles, incompatible closures and intersections
 * before returning the detached edit. */
export function planUvQuadFlow({ topology, faceIds, pins, options }: UvQuadFlowRequest): UvQuadFlowResult {
  const { activeFace, length, direction } = options
  if (!['even', 'length', 'average'].includes(length) || !['all', 'along', 'across'].includes(direction))
    throw new Error('Choose a Quad Flow length and direction.')
  if (Object.values(pins).some(pin => !validUvPin(pin))) throw new Error('Invalid UV pins.')
  const { faces, joins, seams } = quadFlowTopology(topology, faceIds)
  const seed = faces.get(activeFace)
  if (!seed) throw new Error('Select an active quad inside the Quad Flow selection.')
  const expected = expectedUvWinding(topology)
  const orientation = expected.get(activeFace)!
  validateUnwrappedUv(uvFaceTriangles(seed.source, corner => corner.uv, orientation))
  const ringLengths = length === 'average' ? quadEdgeRingLengths(Array.from(faces.values())) : undefined
  const sideLength = (side: QuadFlowSide) => length === 'even' ? 1 : ringLengths?.get(side.key) ?? side.length
  const first: Placement = { face: seed, uv: seed.source.corners.map(corner => corner.uv), parity: 0 }
  const queue = [first], placed = new Map([[activeFace, first]])
  for (let i = 0; i < queue.length; i++) {
    const source = queue[i]
    for (const side of source.face.sides) {
      const neighbor = side.neighbor
      if (!neighbor) continue
      const axis = (side.index % 2) ^ source.parity
      if (direction === 'along' && axis === 0 || direction === 'across' && axis === 1) continue
      const id = neighbor.face.source.id
      if (placed.has(id)) continue
      const next = { face: neighbor.face, parity: axis ^ (neighbor.index % 2),
        uv: extendQuad(source, side, neighbor.face, neighbor.index, sideLength) }
      placed.set(id, next)
      queue.push(next)
    }
  }
  if (queue.length < 2) throw new Error('Select a neighboring quad in the chosen direction.')
  if (direction === 'all' && queue.length !== faces.size) throw new Error('Quad Flow requires one connected selection between seams.')
  const reached = queue.map(({ face }) => face)
  assertRegularQuadFans(reached)

  const inside = ({ uses: [a, b] }: (typeof joins)[number]) => placed.has(a.faceId) && placed.has(b.faceId)
  const connected = joins.filter(inside)
  // Check every revisit, including an orthogonal edge between reached faces.
  for (const { id, uses: [a, b] } of connected) {
    const from = placed.get(a.faceId)!, to = placed.get(b.faceId)!
    const side = from.face.sides[from.face.source.edges.indexOf(id)], toSide = to.face.source.edges.indexOf(id)
    const inferred = extendQuad(from, side, to.face, toSide, sideLength)
    const parity = from.parity ^ (side.index % 2) ^ (toSide % 2)
    if (to.parity !== parity || inferred.some((point, i) => !nearUv(point, to.uv[i])))
      throw new Error(`Quad Flow closure conflict at edge ${id}. Add a seam or change the length mode.`)
  }

  const { chart } = assembleUvChart(reached.map(face => face.source), connected)
  const candidate = new Map(queue.flatMap(({ face, uv }) => face.source.corners.map((corner, i) => [corner.id, uv[i]] as const)))
  const anchors = new Set(seed.source.corners.map(corner => corner.id))
  const corners: Record<string, UvPoint> = {}
  for (const fan of chart.vertices) {
    let point = candidate.get(fan[0].id)!
    let fixed = fan.some(corner => anchors.has(corner.id))
    for (const corner of fan) {
      const pin = pins[corner.id]
      if (!pin || pin.weight !== undefined) continue
      if (fixed ? !sameUvPoint(pin.uv, point) : !nearUv(pin.uv, point))
        throw new Error(`Quad Flow would move the hard pin at ${corner.id}.`)
      point = pin.uv
      fixed = true
    }
    for (const corner of fan) if (!sameUvPoint(point, corner.uv)) corners[corner.id] = point
  }
  const winding: Record<string, UvWinding> = {}
  for (const { source } of reached) if (expected.get(source.id) !== orientation) winding[source.id] = orientation
  const cuts = seams.filter(inside).map(seam => seam.id)
  if (!Object.keys(corners).length && !Object.keys(winding).length && !cuts.length)
    throw new Error('The selected quads already match the flow.')
  validateUvCoordinateEdit(topology, corners, winding)
  return { activeFace, faceCount: queue.length, length, corners, cuts, winding }
}

/** Extend the two transverse edge vectors through the common edge.
 * Per-side ratios use unique mesh edges, opposite-side ring averages or 1.
 * The shared endpoints keep their exact coordinates and reversed order. */
function extendQuad(source: Placement, side: QuadFlowSide, target: QuadFlowFace, j: number,
  length: (side: QuadFlowSide) => number): readonly UvPoint[] {
  const i = side.index
  const a = source.uv[i], b = source.uv[(i + 1) % 4]
  const fromA = source.uv[(i + 3) % 4], fromB = source.uv[(i + 2) % 4]
  const scaleA = length(target.sides[(j + 1) % 4]) / length(source.face.sides[(i + 3) % 4])
  const scaleB = length(target.sides[(j + 3) % 4]) / length(source.face.sides[(i + 1) % 4])
  const uv: UvPoint[] = []
  uv[j] = b
  uv[(j + 1) % 4] = a
  uv[(j + 2) % 4] = [a[0] + (a[0] - fromA[0]) * scaleA, a[1] + (a[1] - fromA[1]) * scaleA]
  uv[(j + 3) % 4] = [b[0] + (b[0] - fromB[0]) * scaleB, b[1] + (b[1] - fromB[1]) * scaleB]
  return uv
}

/** Compare two independent traversal paths in the UV adjacency tolerance. */
function nearUv(a: UvPoint, b: UvPoint): boolean {
  return Math.abs(a[0] - b[0]) <= 1e-7 && Math.abs(a[1] - b[1]) <= 1e-7
}
