import type { WorkerReply } from '@/lib/resources/jobs'
import { simulatePhysicsCloth } from './ClothSimulation'
import type { PhysicsClothBakeRecipe } from './PhysicsClothBake'

/** Transfer the owned fixed-topology sample buffer back to the shared job. */
self.onmessage = async ({ data }: MessageEvent<PhysicsClothBakeRecipe>) => {
  try {
    const { positions } = await simulatePhysicsCloth(data)
    const reply: WorkerReply<Float32Array> = { kind: 'result', result: positions }
    self.postMessage(reply, { transfer: [positions.buffer as ArrayBuffer] })
  } catch (error) {
    const reply: WorkerReply<Float32Array> = { kind: 'error', message: error instanceof Error ? error.message : String(error) }
    self.postMessage(reply)
  }
}
