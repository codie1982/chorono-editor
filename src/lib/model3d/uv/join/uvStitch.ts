import { UvCornerFans } from '../uvCornerFans'
import type { UvPin, UvPoint } from '../modelUvChannels'
import { squareUvMetric } from '../squareUvMetric'
import { uvEdgeId, type UvCorner, type UvTopology } from '../uvTopology'
import { finishUvJoin, type UvJoinPlan } from './uvJoinPlan'
import { closeUvJoinPoints, pairedUvEdges } from './uvJoinTopology'
import { assertUvJoinBias, coalesceUvJoinMembers, mixUvJoinPoint } from './uvWeld'

export interface UvStitchOptions {
  readonly anchor: 'first' | 'second'
  readonly align: boolean
  readonly scale: boolean
  readonly bias: number
  readonly weld: boolean
}

type Correspondence = { readonly a: UvCorner; readonly b: UvCorner; readonly target: UvPoint }

/** Stitch corresponding source half-edges between two UV regions. Optional
 * proper similarity aligns the islands in square texels. Bias decides how
 * far each side moves toward the shared border, with bias 0 holding the
 * anchor side. In the same island, only the chosen boundary points move.
 * Align-only retains separate point identities and explicit boundary cuts. */
export function planUvStitch(source: UvTopology, edgeIds: readonly string[], options: UvStitchOptions,
  pins: Readonly<Record<string, UvPin>>, aspect?: readonly [number, number]): UvJoinPlan {
  const { anchor, align, scale, bias, weld } = options
  assertUvJoinBias(bias)
  const edges = pairedUvEdges(source, edgeIds).filter(([a, b]) =>
    a.from.pointId !== b.to.pointId || a.to.pointId !== b.from.pointId
    || source.cuts.has(uvEdgeId(a.from.vertexId, a.to.vertexId)))
  if (!edges.length) throw new Error('Select a UV boundary with independent points to stitch.')
  const activeEdges = edges.map(([edge]) => uvEdgeId(edge.from.vertexId, edge.to.vertexId))
  const pair = anchor === 'first' ? [0, 1] as const : [1, 0] as const
  const fixedIsland = source.faceIsland.get(edges[0][pair[0]].faceId)!
  const otherIsland = source.faceIsland.get(edges[0][pair[1]].faceId)!
  const topology = new UvCornerFans(source), moved = new Map<string, UvPoint>()
  const targets = edges.flatMap(([a, b]) => {
    const aIsland = source.faceIsland.get(a.faceId), bIsland = source.faceIsland.get(b.faceId)
    let sides = [a, b] as const
    if (fixedIsland === otherIsland && aIsland === fixedIsland && bIsland === otherIsland) {
      sides = pair[0] === 0 ? [a, b] : [b, a]
    } else if (aIsland === otherIsland && bIsland === fixedIsland) {
      sides = [b, a]
    } else if (aIsland !== fixedIsland || bIsland !== otherIsland) {
      throw new Error('Select boundaries between the same two UV islands.')
    }
    const [first, second] = sides
    return [[first.from, second.to], [first.to, second.from]].map(([fixed, moving]): Correspondence =>
      ({ a: fixed, b: moving, target: mixUvJoinPoint(fixed.uv, moving.uv, bias) }))
  })

  if (align && fixedIsland !== otherIsland) {
    const metric = squareUvMetric(aspect)
    const fit = (side: 'a' | 'b', island: string) => {
      const transform = fitStitchUv(targets, side, metric, scale)
      for (const id of source.islands.get(island) ?? []) for (const corner of source.faces.get(id)!.corners) {
        const pin = pins[corner.id]
        const uv = transform(corner.uv)
        const next = pin && pin.weight === undefined && closeUvJoinPoints(uv, pin.uv, 1e-10) ? pin.uv : uv
        if (!closeUvJoinPoints(next, corner.uv, 0)) moved.set(corner.id, next)
      }
    }
    if (bias > 0) fit('a', fixedIsland)
    if (bias < 1) fit('b', otherIsland)
  }

  const byCorner = new Map<string, UvPoint>()
  const members = targets.map(({ a, b, target }) => {
    const fans = [a, ...topology.fan(a), b, ...topology.fan(b)]
    for (const corner of fans) {
      const existing = byCorner.get(corner.id)
      if (existing && !closeUvJoinPoints(existing, target))
        throw new Error('The selected boundary gives a UV point conflicting stitch destinations.')
      byCorner.set(corner.id, target)
    }
    return fans
  })
  const groups = coalesceUvJoinMembers(members).map(group => ({ members: group, uv: byCorner.get(group[0].id)! }))
  return finishUvJoin(topology, groups, moved, pins, activeEdges, weld, bias === 0 || bias === 1)
}

/** Fit translation and a proper 2D rotation, optionally with uniform scale.
 * Retain the selected coordinate metric. Collinear chains are admissible,
 * but collapsed correspondence has no direction and cannot be aligned. */
function fitStitchUv(pairs: readonly Correspondence[], side: 'a' | 'b', [mu, mv]: UvPoint, scale: boolean) {
  const distinct = Array.from(new Map(pairs.map(pair => [`${pair[side].uv.join(',')}/${pair.target.join(',')}`, pair])).values())
  const count = distinct.length
  const origin = meanStitchUv(distinct.map(pair => pair[side].uv))
  const target = meanStitchUv(distinct.map(pair => pair.target))
  let real = 0, imaginary = 0, sourcePower = 0
  for (const pair of distinct) {
    const [x, y] = [(pair[side].uv[0] - origin[0]) * mu, (pair[side].uv[1] - origin[1]) * mv]
    const [u, v] = [(pair.target[0] - target[0]) * mu, (pair.target[1] - target[1]) * mv]
    real += x * u + y * v
    imaginary += x * v - y * u
    sourcePower += x * x + y * y
  }
  const magnitude = Math.hypot(real, imaginary)
  if (count < 2 || !(sourcePower > 1e-20 && magnitude > 1e-20))
    throw new Error('The stitch boundary would collapse. Change the bias or disable island alignment.')
  const factor = scale ? sourcePower : magnitude
  const a = real / factor, b = imaginary / factor
  return ([u, v]: UvPoint): UvPoint => {
    const x = (u - origin[0]) * mu, y = (v - origin[1]) * mv
    return [target[0] + (a * x - b * y) / mu, target[1] + (b * x + a * y) / mv]
  }
}

/** Stable equal-weight centroid of matching seam termini. */
function meanStitchUv(points: readonly UvPoint[]): UvPoint {
  let u = 0, v = 0
  for (const point of points) { u += point[0]; v += point[1] }
  return [u / points.length, v / points.length]
}
