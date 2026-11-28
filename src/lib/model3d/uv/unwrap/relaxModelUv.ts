import { validUvPin, type UvPin, type UvPoint } from '../modelUvChannels'
import { affineUvPositions } from '../uvMetricSpace'
import { RelaxUvRegion, type UvLocalGoal } from './RelaxUvRegion'
import { extractUvEditRegions } from './uvDiskCharts'
import { sameUvPoint } from './uvPinTargets'
import { squareUvMetric } from '../squareUvMetric'
import type { UvUnwrapScope } from './unwrapModelUv'
import { validateUnwrappedUv } from '../validateUvLayout'
import { uvFaceTriangles } from '../uvWinding'

export interface UvRelaxOptions {
  readonly goal: UvLocalGoal
  readonly strength: number
  readonly iterations: number
  readonly preserveBoundary: boolean
  readonly density?: number
}

export interface UvRelaxRequest extends Omit<UvUnwrapScope, 'autoCut'> {
  readonly pins: Readonly<Record<string, UvPin>>
  readonly options: UvRelaxOptions
  /** Column-major affine transform into scene metres for a physical density target. */
  readonly world?: readonly number[]
  /** Brush mobility per corner in [0, 1]. Missing corners are fixed. Ordinary Relax moves all unconstrained points. */
  readonly weights?: ReadonlyMap<string, number>
}

export interface UvRelaxResult {
  readonly corners: Readonly<Record<string, UvPoint>>
  readonly iterations: number
  readonly limited: boolean
  readonly energyBefore: number
  readonly energyAfter: number
  readonly density?: number
}

/** Relax an already valid local or whole-island layout without changing UV
 * ownership, cuts or pin metadata. Hard pins and continuous selection borders
 * stay fixed. Reject or halve steps that flip, collapse, overlap, or fail to
 * improve the requested energy. Return only moved source corner coordinates. */
export function relaxModelUv({ topology, faceIds, aspect, pins, options, world, weights }: UvRelaxRequest): UvRelaxResult {
  const { goal, strength, iterations, preserveBoundary, density } = options
  if ((goal !== 'shape' && goal !== 'angles' && goal !== 'conformal') || !Number.isFinite(strength) || strength <= 0 || strength > 1
    || !Number.isInteger(iterations) || iterations < 1 || iterations > 24 || typeof preserveBoundary !== 'boolean')
    throw new Error('Relax requires strength above 0 and at most 1, and 1–24 iterations.')
  if (Object.values(pins).some(pin => !validUvPin(pin))) throw new Error('Invalid UV pins.')
  if (weights && Array.from(weights.values()).some(weight => !Number.isFinite(weight) || weight < 0 || weight > 1))
    throw new Error('UV brush mobility must be between 0 and 1.')
  if (density !== undefined && (!(Number.isFinite(density) && density > 0) || goal !== 'shape'))
    throw new Error('A positive target density requires the Shape goal.')
  const resolution = aspect ?? [1024, 1024]
  const metric = squareUvMetric(resolution)
  const toMetres = density === undefined ? undefined : affineUvPositions(world)
  const targetScale = density === undefined ? undefined : density / Math.min(...resolution)
  const regions = extractUvEditRegions(topology, faceIds).map(region =>
    new RelaxUvRegion(region, pins, metric, preserveBoundary, goal, targetScale, toMetres, weights))
  const activeFaces = new Set(faceIds)
  const obstacles = Array.from(topology.faces.values()).filter(face => !activeFaces.has(face.id)).flatMap(face => uvFaceTriangles(face))
  let points = regions.map(region => region.startingPoints)
  const validate = (candidate: typeof points) => validateUnwrappedUv(regions.flatMap((region, i) => region.layout(candidate[i])), obstacles)
  validate(points)
  const energy = (candidate: typeof points) => regions.reduce((sum, region, i) => sum + region.fit.energy(candidate[i]), 0)
  const before = energy(points)
  let after = before, passes = 0, limited = false
  for (; passes < iterations; passes++) {
    const proposal = regions.map((region, i) => region.fit.propose(points[i]))
    let accepted = false
    for (let step = strength; step >= strength / 256; step /= 2) {
      const trial = points.map((group, i) => group.map((point, j): UvPoint => {
        const [u, v] = proposal[i][j]
        const move = step * regions[i].mobility[j]
        return !move || sameUvPoint(point, proposal[i][j]) ? point : [point[0] + move * (u - point[0]), point[1] + move * (v - point[1])]
      }))
      const next = energy(trial)
      if (!Number.isFinite(next) || after - next <= Math.max(1e-28, before * 1e-12)) {
        if (weights) continue
        break
      }
      try { validate(trial) }
      catch { limited = true; continue }
      points = trial
      after = next
      accepted = true
      break
    }
    if (!accepted) break
  }
  const corners: Record<string, UvPoint> = {}
  regions.forEach((region, i) => region.region.vertices.forEach((refs, id) => {
    for (const corner of refs) {
      const uv = region.cornerUv(corner, id, points[i])
      if (!sameUvPoint(uv, corner.uv)) corners[corner.id] = uv
    }
  }))
  let measured: number | undefined
  if (density !== undefined && targetScale !== undefined) {
    const uvArea = regions.reduce((sum, region, i) => sum + region.uvDoubleArea(points[i]), 0)
    const surfaceArea = regions.reduce((sum, region) => sum + region.surfaceDoubleArea, 0)
    measured = Math.sqrt(uvArea * resolution[0] * resolution[1] / surfaceArea)
  }
  return { corners, iterations: passes, limited, energyBefore: before, energyAfter: after, density: measured }
}
