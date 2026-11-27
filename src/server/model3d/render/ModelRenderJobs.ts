import { randomUUID } from 'node:crypto'
import { assertModelRenderSettings, type ModelRenderSettings } from '../../../lib/model3d/renderSettings/modelRenderSettings'
import { writeArtifact } from '../../../lib/mcp/storage'
import { renderModelGlb } from './ChoronoRenderServiceClient'

type JobState = 'rendering' | 'complete' | 'failed' | 'cancelled'
interface Job { id: string; ownerId: string; sessionId: string; layerId: string; revision: number; timeMs: number;
  state: JobState; startedAt: number; controller: AbortController; path?: string; bytes?: number; sha256?: string;
  warnings?: string; error?: string }
const globalJobs = globalThis as typeof globalThis & { __choronoModelRenderJobs?: Map<string, Job> }
const jobs = globalJobs.__choronoModelRenderJobs ??= new Map<string, Job>()
const MAX_JOBS = 12
const RETAIN_MS = 60 * 60_000

/** Bound in-memory job history and cancel abandoned work before releasing its
 * owner. An MCP restart keeps active jobs only while the editor server lives. */
function cleanup(): void {
  for (const [id, job] of Array.from(jobs)) if (Date.now() - job.startedAt > RETAIN_MS) {
    if (job.state === 'rendering') job.controller.abort()
    jobs.delete(id)
  }
  // Keep a bounded recent history without imposing a per-hour render quota.
  for (const [id, job] of Array.from(jobs)) {
    if (jobs.size < MAX_JOBS) break
    if (job.state !== 'rendering') jobs.delete(id)
  }
}

/** Submit one immutable, self-contained GLB. The renderer service runs outside
 * the request lifetime; a failed service or output write is visible on polling.
 * Only this module holds the native cancellation controller and image bytes. */
export function startModelRenderJob(input: { ownerId: string; sessionId: string; layerId: string; revision: number;
  timeMs: number; glb: Uint8Array; settings: ModelRenderSettings; name?: string }): ReturnType<typeof describeJob> {
  cleanup(); assertModelRenderSettings(input.settings)
  if (jobs.size >= MAX_JOBS || Array.from(jobs.values()).filter(job => job.state === 'rendering').length >= 2)
    throw new Error('Too many 3D renders are active; wait for one to finish.')
  const job: Job = { id: randomUUID(), ownerId: input.ownerId, sessionId: input.sessionId, layerId: input.layerId,
    revision: input.revision, timeMs: input.timeMs, state: 'rendering', startedAt: Date.now(), controller: new AbortController() }
  jobs.set(job.id, job)
  void (async () => {
    try {
      const output = await renderModelGlb(input.glb, input.settings, job.controller.signal)
      if (job.controller.signal.aborted) return
      const extension = input.settings.format === 'jpeg' ? '.jpg' : `.${input.settings.format}`
      const saved = await writeArtifact(input.name ?? `chorono-3d-${Date.now()}`, extension, output.bytes, false, 'exports')
      // A completed atomic write wins a simultaneous Cancel: report the file
      // that now exists instead of leaving an unreachable successful output.
      Object.assign(job, { state: 'complete', ...saved, warnings: output.warnings })
    } catch (error) {
      if (!job.controller.signal.aborted) { job.state = 'failed'; job.error = error instanceof Error ? error.message : String(error) }
    }
  })()
  return describeJob(job)
}

/** Return only the caller's job; session and client identity both scope access. */
export function getModelRenderJob(id: string, ownerId: string, sessionId: string): ReturnType<typeof describeJob> {
  cleanup()
  const job = jobs.get(id)
  if (!job || job.ownerId !== ownerId || job.sessionId !== sessionId) throw new Error('3D render job not found.')
  return describeJob(job)
}

/** Stop a caller-owned render; the remote service receives the abort signal. */
export function cancelModelRenderJob(id: string, ownerId: string, sessionId: string): ReturnType<typeof describeJob> {
  cleanup()
  const job = jobs.get(id)
  if (!job || job.ownerId !== ownerId || job.sessionId !== sessionId) throw new Error('3D render job not found.')
  if (job.state === 'rendering') { job.controller.abort(); job.state = 'cancelled' }
  return describeJob(job)
}

/** Immutable public status; no bearer token, GLB or image bytes leave here. */
function describeJob(job: Job) {
  return { jobId: job.id, state: job.state, layerId: job.layerId, revision: job.revision,
    timeMs: job.timeMs, startedAt: new Date(job.startedAt).toISOString(),
    ...(job.path ? { path: job.path, bytes: job.bytes, sha256: job.sha256, warnings: job.warnings } : {}),
    ...(job.error ? { error: job.error } : {}) }
}
