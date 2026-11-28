import type { UvPoint } from '../modelUvChannels'
import type { UvTopology } from '../uvTopology'
import { measureUvOverlap, type UvOverlapPair } from './uvOverlapReport'
import { measureUvSurface, uvAreaTotals, type UvAreaTotals, type UvMeasuredTriangle } from './uvMeasuredSurface'
import type { UvTriangleIssue } from './uvMeasureTriangle'
import type { UvPackingSource } from '../pack/uvPackingSource'
import { inspectUvStacks, type UvStackStatus } from '../pack/uvStackAdmission'

export interface UvQualityRequest {
  readonly topology: UvTopology
  readonly faceIds: readonly string[]
  readonly resolution: UvPoint
  readonly world?: readonly number[]
  readonly physical?: boolean
  readonly targetDensity?: number
  readonly anisotropyLimit: number
  readonly packing?: UvPackingSource
}

export interface UvFaceQuality extends UvAreaTotals {
  readonly id: string
  readonly island: string
  readonly issues: readonly UvTriangleIssue[]
  readonly mirrored: boolean
  readonly anisotropy?: number
  readonly areaRatio?: number
  readonly minimumSignedUvArea: number
}

export interface UvQualityReport {
  readonly units: 'metres' | 'normalized' | 'local'
  readonly faces: readonly UvFaceQuality[]
  readonly islands: readonly (UvAreaTotals & { readonly id: string; readonly faces: number })[]
  readonly totals: UvAreaTotals
  readonly overlap: { readonly pairs: readonly UvOverlapPair[]; readonly faceIds: readonly string[]; readonly complete: boolean; readonly area: number }
  readonly anisotropy?: { readonly median: number; readonly p95: number; readonly max: number; readonly aboveLimit: number }
  readonly areaDistortion?: { readonly median: number; readonly p95: number; readonly max: number }
  readonly targetDensity?: number
  readonly stacks?: readonly UvStackStatus[]
}

/** Analyze selected source faces, or the whole active channel when selection
 * is empty. Intersections include other faces as obstacles. Per-island
 * summaries and the default area reference use each complete UV island. */
export function inspectUvQuality({ topology, faceIds, resolution, world, physical, targetDensity, anisotropyLimit, packing }: UvQualityRequest): UvQualityReport {
  if (!Number.isFinite(anisotropyLimit) || anisotropyLimit < 1) throw new Error('Anisotropy limit must be at least 1.')
  if (targetDensity !== undefined && (!world || physical === false || !Number.isFinite(targetDensity) || targetDensity <= 0))
    throw new Error('A density reference requires positive px/m and a mesh world transform.')
  const chosen = new Set(faceIds.length ? faceIds : Array.from(topology.faces.keys()))
  if (!chosen.size || Array.from(chosen).some(id => !topology.faces.has(id))) throw new Error('Select measurable UV faces.')
  const mesh = measureUvSurface(topology, resolution, world, packing)
  const islands = new Map(Array.from(topology.islands, ([id, ids]) => [
    id, { id, faces: ids.length, ...uvAreaTotals(ids.flatMap(face => mesh.get(face) ?? [])) },
  ]))
  const sourceIssues = uvSourceEdgeIssues(topology)
  const totalsSamples: UvMeasuredTriangle[] = []
  const picked: UvMeasuredTriangle['layout'][] = [], others: typeof picked = []
  const shape: WeightedSample[] = [], stretch: WeightedSample[] = [], faces: UvFaceQuality[] = []
  for (const [id, samples] of Array.from(mesh)) {
    const included = chosen.has(id)
    for (const sample of samples) {
      if (!sample.issues.includes('invalid UV') && !sample.issues.includes('collapsed UV'))
        (included ? picked : others).push(sample.layout)
    }
    if (!included) continue
    totalsSamples.push(...samples)
    const island = topology.faceIsland.get(id)!
    const reference = targetDensity ?? islands.get(island)?.density
    const issues = new Set(samples.flatMap(sample => sample.issues))
    for (const issue of sourceIssues.get(id) ?? []) issues.add(issue)
    let anisotropy: number | undefined, areaRatio: number | undefined, worstStretch = 0, minimumSignedUvArea = Infinity
    for (const sample of samples) {
      minimumSignedUvArea = Math.min(minimumSignedUvArea, sample.signedUvArea)
      if (sample.anisotropy !== undefined) {
        anisotropy = Math.max(anisotropy ?? 1, sample.anisotropy)
        shape.push({ value: sample.anisotropy, weight: sample.surfaceArea })
      }
      if (reference && sample.density && Number.isFinite(sample.density)) {
        const ratio = (sample.density / reference) ** 2
        const severity = Math.max(ratio, 1 / ratio)
        if (Number.isFinite(severity)) {
          stretch.push({ value: severity, weight: sample.surfaceArea })
          if (severity > worstStretch) { worstStretch = severity; areaRatio = ratio }
        }
      }
    }
    const mirrored = topology.faces.get(id)?.winding === -1 && !issues.has('folded UV') && !issues.has('collapsed UV') && !issues.has('invalid UV')
    faces.push({ id, island, mirrored, issues: Array.from(issues), anisotropy, areaRatio, minimumSignedUvArea, ...uvAreaTotals(samples) })
  }
  const involved = new Set(faces.map(face => face.island))
  const stacks = inspectUvStacks(topology, packing?.groups)
  const measuredOverlap = measureUvOverlap(picked, others, stacks.allow)
  const summary = weightedUvSamples(shape)
  return {
    units: world ? physical === false ? 'normalized' : 'metres' : 'local', faces, islands: Array.from(islands.values()).filter(island => involved.has(island.id)),
    totals: uvAreaTotals(totalsSamples), targetDensity,
    overlap: { ...measuredOverlap, area: measuredOverlap.pairs.reduce((sum, pair) => sum + pair.area, 0) },
    anisotropy: summary && { ...summary, aboveLimit: faces.filter(face => (face.anisotropy ?? 0) > anisotropyLimit).length },
    areaDistortion: weightedUvSamples(stretch),
    ...(stacks.statuses.length ? { stacks: stacks.statuses } : {}),
  }
}

interface WeightedSample { readonly value: number; readonly weight: number }

/** Use a stable area-weighted nearest-rank quantile, including the first
 * element reaching the boundary. The maximum is independent of weights. */
function weightedUvSamples(samples: WeightedSample[]) {
  if (!samples.length) return undefined
  samples.sort((a, b) => a.value - b.value)
  const total = samples.reduce((sum, sample) => sum + sample.weight, 0)
  const quantile = (q: number) => {
    let accumulated = 0
    for (const sample of samples) {
      accumulated += sample.weight
      if (accumulated >= q * total) return sample.value
    }
    return samples[samples.length - 1].value
  }
  return { median: quantile(.5), p95: quantile(.95), max: samples[samples.length - 1].value }
}

/** Attach source seam-neighborhood issues to the owning faces. UV overlap
 * and winding issues are reported independently of mesh connectivity. */
function uvSourceEdgeIssues(topology: UvTopology) {
  const issues = new Map<string, UvTriangleIssue[]>()
  for (const edge of Array.from(topology.edges.values())) {
    const [a, b] = edge.uses
    const issue = edge.uses.length > 2 ? 'nonmanifold source edge'
      : b && (a.from.vertexId !== b.to.vertexId || a.to.vertexId !== b.from.vertexId) ? 'inconsistent source winding' : undefined
    if (!issue) continue
    for (const use of edge.uses) {
      const list = issues.get(use.faceId) ?? []
      if (!issues.has(use.faceId)) issues.set(use.faceId, list)
      list.push(issue)
    }
  }
  return issues
}
