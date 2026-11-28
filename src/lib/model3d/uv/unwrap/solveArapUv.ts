import type { UvPin, UvPoint } from '../modelUvChannels'
import { signedUvDoubleArea, validateUnwrappedUv } from '../validateUvLayout'
import { uvChartLayout, type UvDiskChart } from './uvDiskCharts'
import { UvLocalGlobalSystem, uvChartGradients } from './UvLocalGlobalSystem'
import { uvPinTargets } from './uvPinTargets'
import { solveConvexUv } from './solveConvexUv'
import type { PreparedLscmChart } from './solveLscm'
import type { UvSolveQuality } from './sparseLeastSquares'

const FINAL_PASSES = 96
const INTERACTIVE_PASSES = 8
const MIN_STEP = 1 / 256

/** Optimize one orientable disk in square texels. Begin with a validated LSCM
 * or Tutte embedding, then fit proper rotations at a common chart scale
 * derived from seed area. Hard pins are exact and soft pins are energy rows.
 * A free chart only fixes translation; its boundary can move. Halve steps
 * that cross a flip or overlap. Return the best valid result even when the
 * pass budget or a geometric constraint stops progress. Caller owns placement
 * and whole-layout validation. https://cs.harvard.edu/~sjg/papers/arap.pdf */
export function solveArapUv(chart: UvDiskChart, lscm: PreparedLscmChart,
  pins: Readonly<Record<string, UvPin>>, metric: UvPoint, quality: UvSolveQuality) {
  const { fixed, soft } = uvPinTargets(chart, pins)
  const seed = validArapSeed(chart, lscm, pins, metric)
  let points: readonly UvPoint[] = seed.points
  if (!fixed.size && !soft.length) fixed.set(0, points[0])
  const triangles = uvChartGradients(chart)
  const surfaceArea = triangles.reduce((sum, triangle) => sum + triangle.doubleArea, 0)
  const uvArea = uvChartLayout(chart, points).reduce((sum, triangle) => sum + signedUvDoubleArea(triangle.uv), 0)
  const referenceScale = Math.sqrt(uvArea * metric[0] * metric[1] / surfaceArea)
  if (!(referenceScale > 0) || !Number.isFinite(referenceScale)) throw new Error('ARAP needs a finite nonzero UV scale.')
  const fit = new UvLocalGlobalSystem(triangles, points.length, {
    fixed, soft, metric, origin: points[0], orientation: 1, goal: 'shape', referenceScale,
  })
  const initialEnergy = fit.energy(points)
  const tolerance = Math.max(1e-28, initialEnergy * 1e-8)
  let energy = initialEnergy
  let passes = 0, converged = false
  const budget = quality === 'final' ? FINAL_PASSES : INTERACTIVE_PASSES
  for (; passes < budget; passes++) {
    const proposal = fit.propose(points)
    const proposalEnergy = fit.energy(proposal)
    if (Math.abs(energy - proposalEnergy) <= tolerance) {
      converged = true
      break
    }
    let accepted = false
    for (let step = 1; step >= MIN_STEP; step /= 2) {
      const trial = step === 1 ? proposal : points.map(([u, v], i): UvPoint =>
        [u + step * (proposal[i][0] - u), v + step * (proposal[i][1] - v)])
      const next = step === 1 ? proposalEnergy : fit.energy(trial)
      if (!Number.isFinite(next) || energy - next <= tolerance) continue
      try { validateUnwrappedUv(uvChartLayout(chart, trial)) }
      catch { continue }
      points = trial
      energy = next
      accepted = true
      break
    }
    if (!accepted) break
  }
  return { points, iterations: seed.iterations + passes, pinned: seed.pinned, converged }
}

/** Find a valid detached starting map for ARAP, preserving the supplied pin
 * targets. Attempt the convex seed only when the conformal seed fails. */
function validArapSeed(chart: UvDiskChart, lscm: PreparedLscmChart,
  pins: Readonly<Record<string, UvPin>>, metric: UvPoint) {
  try {
    const seed = lscm.solve(pins, metric, 'final')
    validateUnwrappedUv(uvChartLayout(chart, seed.points))
    return seed
  } catch (primary) {
    try {
      const seed = solveConvexUv(chart, pins, metric)
      validateUnwrappedUv(uvChartLayout(chart, seed.points))
      return seed
    } catch (secondary) {
      const message = (error: unknown) => error instanceof Error ? error.message : String(error)
      throw new Error(`ARAP needs a valid seed. LSCM: ${message(primary)} Convex: ${message(secondary)}`)
    }
  }
}
