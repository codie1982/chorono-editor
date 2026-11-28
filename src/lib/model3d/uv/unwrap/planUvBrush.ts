import type { UvCornerEdit } from '../uvCornerEdit'
import { UvCornerFans } from '../uvCornerFans'
import type { UvPin, UvPoint } from '../modelUvChannels'
import type { UvTopology } from '../uvTopology'
import { uvFaceTriangles } from '../uvWinding'
import { relaxModelUv } from './relaxModelUv'
import { uvBrushFalloff, uvTriangleAtPoint, type UvBrushFalloff } from './uvBrushStroke'
import { sameUvPoint } from './uvPinTargets'

export interface UvBrushSettings {
  readonly mode: 'relax' | 'unfold'
  readonly radius: number
  readonly falloff: UvBrushFalloff
  readonly strength: number
  readonly preserveBoundary: boolean
}

export interface UvBrushRequest {
  readonly topology: UvTopology
  readonly faceIds: readonly string[]
  readonly pins: Readonly<Record<string, UvPin>>
  readonly resolution: UvPoint
  readonly settings: UvBrushSettings
  readonly samples: readonly UvPoint[]
}

export interface UvBrushResult extends UvCornerEdit {
  readonly island: string
  readonly pointCount: number
  readonly limited: boolean
}

/** Plan one detached brush stroke on the island picked by its first UV
 * sample. Nonempty `faceIds` further restrict eligibility. Linked owners
 * outside the chosen scope, zero-weight samples, hard pins and selected
 * borders are fixed. The parameterization solver validates every accepted
 * step against full-layout winding, collapse and overlap. */
export function planUvBrush({ topology, faceIds, pins, resolution, settings, samples }: UvBrushRequest): UvBrushResult {
  const { mode, radius, falloff, strength, preserveBoundary } = settings
  if (mode !== 'relax' && mode !== 'unfold') throw new Error('Choose Relax or Unfold for the UV brush.')
  const weightAt = uvBrushFalloff(samples, resolution, radius, falloff)
  const selected = new Set(faceIds)
  const eligible = (id: string) => !selected.size || selected.has(id)
  const hit = Array.from(topology.faces.values()).find(face => eligible(face.id) && uvFaceTriangles(face)
    .some(triangle => uvTriangleAtPoint(triangle, samples[0])))
  if (!hit) throw new Error('Start the UV brush on an eligible face in the atlas.')
  const island = topology.faceIsland.get(hit.id)!
  const faces = topology.islands.get(island)!.filter(eligible).map(id => topology.faces.get(id)!)
  const allowedCorners = new Set(faces.flatMap(face => face.corners.map(corner => corner.id)))
  const fans = new UvCornerFans(topology), weights = new Map<string, number>()
  const sampledPoints = new Map<string, number>()
  for (const face of faces) for (const corner of face.corners) {
    if (weights.has(corner.id)) continue
    const fan = fans.fan(corner)
    let weight = 1
    for (const member of fan) {
      if (!allowedCorners.has(member.id)) { weight = 0; break }
      let sample = sampledPoints.get(member.pointId)
      if (sample === undefined) {
        sample = weightAt(member.uv)
        sampledPoints.set(member.pointId, sample)
      }
      weight = Math.min(weight, sample)
      if (!weight) break
    }
    for (const member of fan) weights.set(member.id, weight)
  }
  const affected = faces.filter(face => face.corners.some(corner => (weights.get(corner.id) ?? 0) > 0))
  if (!affected.length) throw new Error('The stroke does not reach an editable UV point.')
  const result = relaxModelUv({ topology, faceIds: affected.map(face => face.id), pins, aspect: resolution, weights,
    options: { goal: mode === 'relax' ? 'shape' : 'conformal', iterations: mode === 'relax' ? 6 : 1, strength, preserveBoundary } })
  const points: Record<string, UvPoint> = {}
  for (const [id, uv] of Object.entries(result.corners)) {
    const point = fans.corners.get(id)!.pointId
    if (points[point]) continue
    if (fans.owners.get(point)!.some(corner => !sameUvPoint(result.corners[corner.id] ?? corner.uv, uv)))
      throw new Error('The brush cannot split a UV point shared by separate regions.')
    points[point] = uv
  }
  const pointCount = Object.keys(points).length
  if (!pointCount) throw new Error(result.limited ? 'No brush step could preserve the UV layout.' : 'The stroke found no movable UVs that improve the layout.')
  return { corners: result.corners, points, island, pointCount, limited: result.limited }
}
