import type { WorkerReply } from '@/lib/resources/jobs'
import { solveFluidSimulation, type FluidSimulationInput, type FluidSimulationResult } from './FluidSimulation'

/** Transfer the worker-owned packed capture. Termination cancels the solver
 * without allowing incomplete frames to enter the document or cache. */
self.onmessage = ({ data }: MessageEvent<FluidSimulationInput>) => {
  try {
    const result = solveFluidSimulation(data)
    const reply: WorkerReply<FluidSimulationResult> = { kind: 'result', result }
    const { sampleTimesMs, frameOffsets, ids, positionsM, eventTicks, eventIds, eventKinds } = result
    self.postMessage(reply, { transfer: [sampleTimesMs, frameOffsets, ids, positionsM, eventTicks, eventIds, eventKinds]
      .map(view => view.buffer as ArrayBuffer) })
  } catch (error) {
    const reply: WorkerReply<FluidSimulationResult> = { kind: 'error', message: error instanceof Error ? error.message : String(error) }
    self.postMessage(reply)
  }
}
