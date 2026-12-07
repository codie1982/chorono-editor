import type { BakePreparationContext } from '@/lib/bake/BakeContracts'
import { OneShotWorkerClient } from '@/lib/resources/jobs'
import type { PhysicsRopeBakeRecipe } from './PhysicsRopeBake'
import { simulatePhysicsRope } from './RopeSimulation'

export { XPBD_ROPE_SOLVER_VERSION } from './RopeSimulation'

const worker = new OneShotWorkerClient<PhysicsRopeBakeRecipe, Float32Array>({
  label: 'Rope', timeoutMs: 25_000,
  createWorker: () => new Worker(new URL('./ropeSimulation.worker.ts', import.meta.url)),
})

/** Run the shared one-shot worker. Non-Worker runtimes cooperatively yield
 * between fixed-step batches; a failed or aborted worker is not restarted. */
export async function runPhysicsRope(recipe: PhysicsRopeBakeRecipe, context: BakePreparationContext): Promise<Float32Array> {
  if (typeof Worker === 'function') return worker.execute(recipe, context.signal)
  const result = await simulatePhysicsRope(recipe, { signal: context.signal, onProgress: fraction =>
    context.reportProgress({ phase: 'simulate', value: .1 + .64 * fraction, message: 'Simulating Rope constraints.' }) })
  return result.positions
}
