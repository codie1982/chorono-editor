import type { RigidBodySolverEvent } from '@/lib/physics/PhysicsBackend'
import type { SimulationClock } from '@/lib/simulation/SimulationClock'
import type { RigidBodyBakeRecipe } from '@/lib/types/physics'

/** Worst-case runtime pose rows. Each applied-fracture event and each bond can
 * break once. Same-tick events share a row and the regular grid already owns
 * some ticks. Legacy bakes reserve only their ordinary sample grid. */
export function rigidSimulationSampleCapacity(recipe: RigidBodyBakeRecipe, clock: SimulationClock): number {
  if (!recipe.appliedFracture) return clock.sampleCount
  const eventCount = (recipe.fractureEvents?.length ?? 0)
    + (recipe.fractureClusters?.reduce((count, cluster) => count + cluster.graph.bonds.length, 0) ?? 0)
  const offGridTicks = clock.totalTicks - (clock.sampleCount - 1)
  return clock.sampleCount + Math.min(eventCount, offGridTicks)
}

/** Only topology changes require additional pose rows between regular frames. */
export function isRigidPoseEventSample(event: RigidBodySolverEvent): boolean {
  return event.kind === 'fracture' || event.kind === 'bond-break'
}

/** Use the existing regular timestamps exactly, including the final duration.
 * An off-grid row uses its integer tick's local simulation milliseconds. */
export function rigidPoseSampleTimeMs(clock: SimulationClock, tick: number): number {
  if (tick === clock.totalTicks) return clock.durationMs
  return clock.isSampleTick(tick)
    ? clock.sampleIndexForTick(tick) * 1000 / clock.sampleFps
    : clock.timeMsForTick(tick)
}

/** Validate the ordered union of regular and realized topology ticks without
 * allocating an additional schedule. The event payload must already have
 * been checked for tick bounds/order and fracture identity. */
export function assertRigidEventPoseSchedule(
  times: Float64Array, events: readonly RigidBodySolverEvent[], clock: SimulationClock,
): void {
  let index = 0
  let regularTick = 0
  let latestEventTick = -1
  const consume = (tick: number) => {
    if (times[index++] !== rigidPoseSampleTimeMs(clock, tick)) {
      throw new Error('Rigid worker output pose schedule does not match the simulated ticks.')
    }
  }
  for (const event of events) {
    if (!isRigidPoseEventSample(event) || event.tick === latestEventTick || clock.isSampleTick(event.tick)) continue
    while (regularTick < event.tick) {
      consume(regularTick)
      regularTick += clock.sampleStrideTicks
    }
    consume(event.tick)
    latestEventTick = event.tick
  }
  while (regularTick <= clock.totalTicks) {
    consume(regularTick)
    regularTick += clock.sampleStrideTicks
  }
  if (index !== times.length) throw new Error('Rigid worker output pose schedule has unexpected rows.')
}
