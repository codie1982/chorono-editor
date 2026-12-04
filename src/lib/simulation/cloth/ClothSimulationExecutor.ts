import type { BakePreparationContext } from '@/lib/bake/BakeContracts'
import { OneShotWorkerClient } from '@/lib/resources/jobs'
import { simulatePhysicsCloth } from './ClothSimulation'
import type { PhysicsClothBakeRecipe } from './PhysicsClothBake'

export { XPBD_CLOTH_SOLVER_VERSION } from './ClothSimulation'

const worker = new OneShotWorkerClient<PhysicsClothBakeRecipe, Float32Array>({
  label: 'Cloth', timeoutMs: 25_000,
  createWorker: () => new Worker(new URL('./clothSimulation.worker.ts', import.meta.url)),
})

/** Prefer isolated fixed-step sampling. Non-worker consumers use the same
 * numerical solver through its cooperative cancellation contract. */
export async function runPhysicsCloth(recipe: PhysicsClothBakeRecipe, context: BakePreparationContext): Promise<Float32Array> {
  if (typeof Worker === 'function') return worker.execute(recipe, context.signal)
  const result = await simulatePhysicsCloth(recipe, { signal: context.signal, onProgress: fraction =>
    context.reportProgress({ phase: 'simulate', value: .1 + .64 * fraction, message: 'Simulating Cloth constraints.' }) })
  return result.positions
}
