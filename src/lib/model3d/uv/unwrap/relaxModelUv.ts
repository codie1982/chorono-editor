import { validUvPin, type UvPin, type UvPoint } from '../modelUvChannels'
import type { UvFace } from '../uvTopology'
import type { UvPosition } from '../uvProjection'
import { RelaxUvRegion, type UvRelaxGoal } from './RelaxUvRegion'
import { extractUvEditRegions } from './uvDiskCharts'
import { sameUvPoint } from './uvPinTargets'
import { squareUvMetric } from '../squareUvMetric'
import type { UvUnwrapScope } from './unwrapModelUv'
import { validateUnwrappedUv, type UvLayoutTriangle } from '../validateUvLayout'

export interface UvRelaxOptions {
  readonly goal: UvRelaxGoal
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
export function relaxModelUv({ topology, faceIds, aspect, pins, options, world }: UvRelaxRequest): UvRelaxResult {
  const { goal, strength, iterations, preserveBoundary, density } = options
  if ((goal !== 'shape' && goal !== 'angles') || !Number.isFinite(strength) || strength <= 0 || strength > 1
    || !Number.isInteger(iterations) || iterations < 1 || iterations > 24 || typeof preserveBoundary !== 'boolean')
    throw new Error('Relax requires strength above 0 and at most 1, and 1–24 iterations.')
  if (Object.values(pins).some(pin => !validUvPin(pin))) throw new Error('Invalid UV pins.')
  if (density !== undefined && (!(Number.isFinite(density) && density > 0) || goal !== 'shape'))
    throw new Error('A positive target density requires the Shape goal.')
  const resolution = aspect ?? [1024, 1024]
  const metric = squareUvMetric(resolution)
  const toMetres = density === undefined ? undefined : affineUvPositions(world)
  const targetScale = density === undefined ? undefined : density / Math.min(...resolution)
  const regions = extractUvEditRegions(topology, faceIds).map(region =>
    new RelaxUvRegion(region, pins, metric, preserveBoundary, goal, targetScale, toMetres))
  const activeFaces = new Set(faceIds)
  const obstacles = Array.from(topology.faces.values()).filter(face => !activeFaces.has(face.id)).flatMap(existingUvTriangles)
  let points = regions.map(region => region.startingPoints)
  const validate = (candidate: typeof points) => validateUnwrappedUv(regions.flatMap((region, i) => region.layout(candidate[i])), obstacles)
  validate(points)
  const energy = (candidate: typeof points) => regions.reduce((sum, region, i) => sum + region.energy(candidate[i]), 0)
  const before = energy(points)
  let after = before, passes = 0, limited = false
  for (; passes < iterations; passes++) {
    const proposal = regions.map((region, i) => region.propose(points[i]))
    let accepted = false
    for (let step = strength; step >= strength / 256; step /= 2) {
      const trial = points.map((group, i) => group.map((point, j): UvPoint => {
        const [u, v] = proposal[i][j]
        return sameUvPoint(point, proposal[i][j]) ? point : [point[0] + step * (u - point[0]), point[1] + step * (v - point[1])]
      }))
      const next = energy(trial)
      if (!Number.isFinite(next) || after - next <= Math.max(1e-28, before * 1e-12)) break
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

/** Unselected UVs participate only as obstacles. Preserve source triangle order. */
function existingUvTriangles(face: UvFace): UvLayoutTriangle[] {
  return face.corners.slice(1, -1).map((corner, index) =>
    ({ faceId: face.id, uv: [face.corners[0].uv, corner.uv, face.corners[index + 2].uv] }))
}

/** Apply only the committed linear part, since tangent gradients use deltas
 * and must be independent of large scene translations. */
function affineUvPositions(matrix?: readonly number[]): (point: UvPosition) => UvPosition {
  if (!matrix || matrix.length !== 16 || !matrix.every(Number.isFinite))
    throw new Error('The mesh world transform is unavailable for target density.')
  return ([x, y, z]) => [
    matrix[0] * x + matrix[4] * y + matrix[8] * z,
    matrix[1] * x + matrix[5] * y + matrix[9] * z,
    matrix[2] * x + matrix[6] * y + matrix[10] * z,
  ]
}
