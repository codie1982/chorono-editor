import type { WorkerReply } from '@/lib/resources/jobs'
import type { PhysicsRopeBakeRecipe } from './PhysicsRopeBake'
import { simulatePhysicsRope } from './RopeSimulation'

/** The owning job terminates this isolated sample generator on cancellation. */
self.onmessage = async ({ data }: MessageEvent<PhysicsRopeBakeRecipe>) => {
  try {
    const { positions } = await simulatePhysicsRope(data)
    const reply: WorkerReply<Float32Array> = { kind: 'result', result: positions }
    self.postMessage(reply, { transfer: [positions.buffer as ArrayBuffer] })
  } catch (error) {
    const reply: WorkerReply<Float32Array> = { kind: 'error', message: error instanceof Error ? error.message : String(error) }
    self.postMessage(reply)
  }
}
