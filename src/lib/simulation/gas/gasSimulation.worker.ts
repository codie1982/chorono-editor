import type { WorkerReply } from '@/lib/resources/jobs'
import { solveGasSimulation, type GasSimulationInput, type GasSimulationResult } from './GasSimulation'

/** Transfer the solver's owned detached fields to the existing preview job. */
self.onmessage = ({ data }: MessageEvent<GasSimulationInput>) => {
  try {
    const result = solveGasSimulation(data)
    const reply: WorkerReply<GasSimulationResult> = { kind: 'result', result }
    const channels = [result.sampleTimesMs, result.smoke, result.temperature]
    if (result.fuel && result.emission) channels.push(result.fuel, result.emission)
    self.postMessage(reply, { transfer: channels.map(view => view.buffer as ArrayBuffer) })
  } catch (error) {
    const reply: WorkerReply<GasSimulationResult> = { kind: 'error', message: error instanceof Error ? error.message : String(error) }
    self.postMessage(reply)
  }
}
