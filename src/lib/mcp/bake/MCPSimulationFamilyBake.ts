import type { BakeJobSnapshot } from '@/lib/bake'
import { MeshDeformationBakePreview } from '@/lib/bake/adapters/MeshDeformationBakeAdapter'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { SimulationFamily, SimulationFamilyBakeRequest } from '@/lib/editor/physics/SimulationFamilyActions'
import { PhysicsFluidBakePreview } from '@/lib/simulation/fluid/PhysicsFluidBake'
import { PhysicsGasBakePreview } from '@/lib/simulation/gas/PhysicsGasBake'

type Preview = MeshDeformationBakePreview | PhysicsFluidBakePreview | PhysicsGasBakePreview
interface FamilyController {
  getSnapshot(): BakeJobSnapshot<Preview> | undefined
  start(id: string): void
  cancel(): void
  discard(): void
  apply(publish: (command: EditorCommand) => void): Promise<void>
}

export type SimulationFamilyBakeHost = Readonly<Record<SimulationFamily, FamilyController>>
type AttachedJob = { jobId: string; localId: string; family: SimulationFamily }
const attachment = new WeakMap<AbortSignal, Partial<Record<SimulationFamily, AttachedJob>>>()
const prefix = 'bake-sim-family-'

/** Route a family job to the same document owner as the Physics panel. */
export const isMCPSimulationFamilyBake = (jobId: string) => jobId.startsWith(prefix)

/** Capture the exact native job identity so UI replacement cannot redirect a remote Apply. */
export function startMCPSimulationFamilyBake(
  host: SimulationFamilyBakeHost, signal: AbortSignal, request: SimulationFamilyBakeRequest,
) {
  const controller = host[request.family]
  const current = controller.getSnapshot()
  if (current && ['queued', 'running', 'preview-ready', 'committing'].includes(current.status))
    throw new Error('Apply or discard the current simulation preview first.')
  controller.start(request.id)
  const snapshot = controller.getSnapshot()
  if (!snapshot) throw new Error('The simulation preview did not start.')
  const job: AttachedJob = { jobId: prefix + crypto.randomUUID(), localId: snapshot.id, family: request.family }
  const jobs = attachment.get(signal) ?? {}
  jobs[request.family] = job
  attachment.set(signal, jobs)
  return status(job, snapshot)
}

/** Read a bounded native preview or act on the authorized existing job. A document
 * switch, local replacement or discard invalidates the remote job identity. */
export async function controlMCPSimulationFamilyBake(
  host: SimulationFamilyBakeHost, signal: AbortSignal, jobId: string, method: string, timeMs: number,
  publish: (command: EditorCommand) => void,
) {
  const jobs = attachment.get(signal)
  const job = Object.values(jobs ?? {}).find(job => job.jobId === jobId)
  if (!job || signal.aborted) throw new Error('The simulation bake was replaced or discarded.')
  const controller = host[job.family]
  const before = controller.getSnapshot()
  if (!before || before.id !== job.localId) throw new Error('The simulation bake was replaced or discarded.')
  switch (method) {
    case 'get_bake_job': return { bakeJob: status(job, before) }
    case 'preview_bake_job':
      if (before.status !== 'preview-ready' || !before.preview) throw new Error('Simulation preview is not ready.')
      return { preview: { jobId, family: job.family, ...sample(before.preview, timeMs, job.family) } }
    case 'cancel_bake_job':
      controller.cancel()
      return { bakeJob: status(job, controller.getSnapshot() ?? before) }
    case 'commit_bake_job':
      await controller.apply(publish)
      return { bakeJob: status(job, controller.getSnapshot() ?? before) }
    case 'discard_bake_job':
      controller.discard()
      delete jobs![job.family]
      return { discarded: true, bakeJob: status(job, before) }
    default: throw new Error('Unknown simulation bake operation.')
  }
}

function status(job: AttachedJob, snapshot: BakeJobSnapshot<Preview>) {
  const { label, source, status, progress, error, preview } = snapshot
  return { jobId: job.jobId, mode: job.family, label, sourceId: source.ownerId, sourceRevision: source.revision,
    status, progress, ...(error ? { error } : {}), ...(preview ? { report: preview.report } : {}) }
}

/** Sample at clip-local ms. Summaries avoid transferring retained mesh or field buffers. */
function sample(preview: Preview, timeMs: number, family: SimulationFamily) {
  if (preview instanceof MeshDeformationBakePreview) {
    const time = Math.min(timeMs, preview.clip.durationMs)
    const positions = preview.clip.samplePositions(time)
    const n = preview.report.componentCount
    const center = (offset: number) => [
      (positions[offset] + positions[offset + n]) / 2,
      (positions[offset + 1] + positions[offset + n + 1]) / 2,
    ]
    return { timeMs: time, vertexCount: preview.report.vertexCount,
      firstPositionPx: Array.from(positions.subarray(0, n)), lastPositionPx: Array.from(positions.subarray(-n)),
      ...(family === 'rope' ? { startCenterPx: center(0), endCenterPx: center(positions.length - 2 * n) } : {}) }
  }
  if (preview instanceof PhysicsFluidBakePreview) {
    const time = Math.min(timeMs, preview.clip.header.durationMs)
    const frame = preview.clip.frameAt(time)
    return { timeMs: time, sampleTimeMs: frame.timeMs, ...preview.clip.statisticsAt(time), sampleParticleCount: frame.ids.length,
      ...(frame.ids.length ? { firstParticle: { id: frame.ids[0], positionM: Array.from(frame.positionsM.subarray(0, 2)) } } : {}) }
  }
  const time = Math.min(timeMs, preview.clip.header.durationMs)
  const frame = preview.clip.frameAt(time)
  let maximumSmokeKgM3 = 0, maximumTemperatureK = 0, maximumEmission = 0
  for (let i = 0; i < frame.smoke.length; i++) {
    maximumSmokeKgM3 = Math.max(maximumSmokeKgM3, frame.smoke[i])
    maximumTemperatureK = Math.max(maximumTemperatureK, frame.temperature[i])
    maximumEmission = Math.max(maximumEmission, frame.emission?.[i] ?? 0)
  }
  return { timeMs: time, sampleTimeMs: frame.timeMs, columns: preview.clip.header.columns, rows: preview.clip.header.rows,
    maximumSmokeKgM3, maximumTemperatureK, ...(frame.emission ? { maximumEmission } : {}) }
}
