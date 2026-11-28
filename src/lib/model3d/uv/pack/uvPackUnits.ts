import type { UvTopology } from '../uvTopology'
import { uvTileForPoints } from '../uvTiles'
import type { UvPackOptions } from './planUvPack'
import type { UvPackChart } from './uvPackCharts'
import { resolveUvPackGroup, selectedUvPackIslands, type ResolvedUvPackGroup, type UvPackGroup } from './uvPackGroups'
import { inspectUvStacks } from './uvStackAdmission'
import { packRectangle, scalePackShape, unionPackShapes, type PackShape } from './uvPackGeometry'
import { packHolePolicy } from './uvPackBins'
import { uvPackPivot } from './uvPackPlacement'
import type { UvPackBin, UvPackItem } from './searchUvPack'
import { packPairFits, PACK_PIXEL_TOLERANCE } from './validateUvPack'

export type UvPackProtection = NonNullable<UvPackChart['fixed']> | 'group constraint'

export interface UvPackUnit {
  readonly id: string
  readonly kind: 'island' | 'rigid' | 'stack'
  readonly members: readonly UvPackChart[]
  readonly shape: PackShape
  readonly fixed?: UvPackProtection
}

/** Expand partial selections atomically across their authored groups. Protect
 * unrelated stale groups as individual obstacles; selected stale groups need
 * repair before we can satisfy their stored membership constraints. */
export function scopeUvPackGroups(topology: UvTopology, faceIds: readonly string[], authored: readonly UvPackGroup[] = []) {
  const selected = new Set(selectedUvPackIslands(topology, faceIds)), scope = new Set(faceIds)
  const active: ResolvedUvPackGroup[] = []
  const stacks = inspectUvStacks(topology, authored)
  const validStacks = new Set(stacks.statuses.filter(status => status.valid).map(status => status.id))
  for (const group of authored) {
    const involved = !faceIds.length || group.members.some(member => member.faces.some(face => selected.has(topology.faceIsland.get(face) ?? '')))
    const resolved = resolveUvPackGroup(topology, group)
    if (!resolved || group.kind === 'stack' && !validStacks.has(group.id)) {
      if (involved) throw new Error(`UV group ${group.id} is stale. Dissolve it and regroup the current islands.`)
      continue
    }
    active.push(resolved)
    if (involved && faceIds.length) group.members.forEach(member => member.faces.forEach(face => scope.add(face)))
  }
  return { faceIds: Array.from(scope), groups: active }
}

/** Compile groups as indivisible search units. A protected member protects
 * the whole unit. The master represents an exact stack, while rigid groups
 * use the union of their distinct occupied contours. */
export function buildUvPackUnits(charts: readonly UvPackChart[], groups: readonly ResolvedUvPackGroup[]): UvPackUnit[] {
  const bodies = new Map(charts.map(chart => [chart.id, chart])), belonging = new Set<string>()
  const units: UvPackUnit[] = []
  for (const { group, islands } of groups) {
    const members = islands.map(id => bodies.get(id))
    if (members.some(chart => !chart)) throw new Error(`UV group ${group.id} contains an island with no valid area.`)
    const cohort = members as UvPackChart[]
    const fixed = cohort.find(chart => chart.fixed)?.fixed
    if (!fixed && (cohort.some(chart => chart.source.tile !== cohort[0].source.tile)
      || uvTileForPoints(cohort.flatMap(chart => chart.corners.map(corner => corner.uv))) !== cohort[0].source.tile))
      throw new Error(`UV group ${group.id} must fit in a single source tile.`)
    const shape = group.kind === 'stack' || fixed ? cohort[0].shape : unionPackShapes(cohort.map(chart => chart.shape))
    units.push({ id: group.id, kind: group.kind, members: cohort, shape, fixed })
    islands.forEach(id => belonging.add(id))
  }
  for (const chart of charts) if (!belonging.has(chart.id))
    units.push({ id: chart.id, kind: 'island', members: [chart], shape: chart.shape, fixed: chart.fixed })
  return units
}

/** Intersect member policies. Two distinct locked centers require the
 * original scale and orientation. All other locks combine independently. */
export function compileUvPackUnit(unit: UvPackUnit, destinations: readonly UvPackBin[], options: UvPackOptions): UvPackItem & { factor: number } {
  const { id, members } = unit
  const allowed = destinations.filter(({ tile }) => members.every(({ policy, source }) => (policy.tile === undefined || policy.tile === tile)
    && (!policy.allowed || policy.allowed.includes(tile)) && (!policy.position || tile === source.tile)))
  if (!allowed.length) throw new Error(`No requested tile satisfies the pack locks for UV ${unit.kind === 'island' ? 'island' : 'group'} ${id}.`)
  const pivots = members.filter(member => member.policy.position).map(({ shape }) => uvPackPivot(shape.bounds))
  const pivot = pivots[0]
  const multipleAnchors = !!pivot && pivots.some(([x, y]) => Math.hypot(x - pivot[0], y - pivot[1]) > PACK_PIXEL_TOLERANCE)
  const factor = multipleAnchors || members.some(member => member.policy.scale) ? 1 : options.scale ?? 1
  const scaled = scalePackShape(unit.shape, factor)
  const shape = options.profile === 'rectangle' ? packRectangle(scaled.bounds) : packHolePolicy(scaled, options.allowHoles)
  const anchor = pivot ? { at: pivot, from: [pivot[0] * factor, pivot[1] * factor] as const } : undefined
  const turns = options.rotate && !multipleAnchors && members.every(member => !member.policy.rotation) ? [0, 1, 2, 3] as const : [0] as const
  const eligible = unit.kind === 'rigid' ? rigidGapDestinations(members, allowed, factor, options.allowHoles) : allowed
  if (!eligible.length) throw new Error(`Rigid group ${id} violates the requested gap between its members.`)
  return { id, shape, tiles: eligible.map(({ tile }) => tile), anchor, turns, factor }
}

/** Rigid members retain their mutual spacing under the common pixel map.
 * Check each distinct destination gap once before allowing its tile. */
function rigidGapDestinations(members: readonly UvPackChart[], bins: readonly UvPackBin[], factor: number, allowHoles: boolean) {
  const pieces = members.map(member => packHolePolicy(scalePackShape(member.shape, factor), allowHoles))
  const eligibleGaps = new Set(Array.from(new Set(bins.map(({ gap }) => gap))).filter(gap =>
    pieces.every((piece, i) => pieces.slice(i + 1).every(other => packPairFits(piece, other, gap)))))
  return bins.filter(({ gap }) => eligibleGaps.has(gap))
}
