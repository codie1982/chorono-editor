import type { UvPin, UvPoint } from '../modelUvChannels'
import { signedUvDoubleArea, validateUnwrappedUv } from '../validateUvLayout'
import { uvChartLayout, type UvDiskChart } from './uvDiskCharts'
import { UvLocalGlobalSystem, uvChartGradients } from './UvLocalGlobalSystem'
import { SlimUvSystem } from './SlimUvSystem'
import { uvLayoutStepLimit } from './uvStepLimit'
import { uvPinTargets } from './uvPinTargets'
import { solveConvexUv } from './solveConvexUv'
import type { PreparedLscmChart } from './solveLscm'
import type { UvSolveQuality } from './sparseLeastSquares'

const FINAL_PASSES = 96
const INTERACTIVE_PASSES = 8
const MIN_STEP = 1 / 256

/** Refine a detached disk chart in square texels. Both profiles borrow the
 * validated LSCM/Tutte seed, pin handling and line search. ARAP fits proper
 * rotations at the seed's chart scale. SLIM reweights that fit and bounds
 * the step before any triangle can collapse. The caller validates placement
 * across charts; a limited solve may return its last valid candidate. */
export function refineUvDisk(chart: UvDiskChart, lscm: PreparedLscmChart,
  pins: Readonly<Record<string, UvPin>>, metric: UvPoint, quality: UvSolveQuality, profile: 'arap' | 'slim') {
  const { fixed, soft } = uvPinTargets(chart, pins)
  const seed = validRefinementSeed(chart, lscm, pins, metric, profile)
  let points: readonly UvPoint[] = seed.points
  if (!fixed.size && !soft.length) fixed.set(0, points[0])
  const triangles = uvChartGradients(chart)
  const surfaceArea = triangles.reduce((sum, triangle) => sum + triangle.doubleArea, 0)
  const uvArea = uvChartLayout(chart, points).reduce((sum, triangle) => sum + signedUvDoubleArea(triangle.uv), 0)
  const referenceScale = Math.sqrt(uvArea * metric[0] * metric[1] / surfaceArea)
  if (!(referenceScale > 0) || !Number.isFinite(referenceScale)) throw new Error(`${profile.toUpperCase()} needs a finite nonzero UV scale.`)
  const options = { fixed, soft, metric, origin: points[0], referenceScale }
  const fit = profile === 'slim' ? new SlimUvSystem(triangles, { ...options, orientation: 1 })
    : new UvLocalGlobalSystem(triangles, points.length, { ...options, orientation: 1, goal: 'shape' })
  const initialEnergy = fit.energy(points)
  const tolerance = Math.max(1e-28, initialEnergy * 1e-8)
  let energy = initialEnergy
  let passes = 0, converged = false
  const budget = quality === 'final' ? FINAL_PASSES : INTERACTIVE_PASSES
  for (; passes < budget; passes++) {
    const proposal = fit.propose(points)
    const proposalEnergy = fit.energy(proposal)
    const start = profile === 'slim'
      ? uvLayoutStepLimit(uvChartLayout(chart, points), uvChartLayout(chart, proposal)) : 1
    if (start === 1 && Math.abs(energy - proposalEnergy) <= tolerance) {
      converged = true
      break
    }
    let accepted = false
    for (let step = start; step > 0 && step >= start * MIN_STEP; step /= 2) {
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

/** Find a valid detached starting map for a local/global solve, preserving the supplied pin
 * targets. Attempt the convex seed only when the conformal seed fails. */
function validRefinementSeed(chart: UvDiskChart, lscm: PreparedLscmChart,
  pins: Readonly<Record<string, UvPin>>, metric: UvPoint, profile: 'arap' | 'slim') {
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
      throw new Error(`${profile.toUpperCase()} needs a valid seed. LSCM: ${message(primary)} Convex: ${message(secondary)}`)
    }
  }
}
