import { randomUUID } from 'node:crypto'
import { writeArtifact } from '../storage'
import type { DesktopRenderRef, submitDesktopRender } from './desktopRender'
import type { JsonObject } from '../protocol'

interface Handle {
  owner: string
  session: string
  ref: DesktopRenderRef
  name: string
  created: number
  summary: JsonObject
  saved?: Awaited<ReturnType<typeof writeArtifact>>
}

/** Private MCP handles for native outputs. Desktop owns the files, queue and
 * cancellation. A caller cannot use a native output ID or another connection's
 * handle as authorization. Readbacks share one immutable exported PNG per still. */
export class DesktopRenderHandles {
  private readonly jobs = new Map<string, Handle>()

  /** Bound references for one hour without removing any user-visible output. */
  register(owner: string, session: string, result: Awaited<ReturnType<typeof submitDesktopRender>>, name?: string) {
    for (const [key, job] of Array.from(this.jobs)) if (Date.now() - job.created >= 3600000) this.jobs.delete(key)
    if (this.jobs.size >= 128) this.jobs.delete(this.jobs.keys().next().value!)
    const { desktop, ...settings } = result
    const jobId = randomUUID(), created = Date.now()
    const summary = { jobId, source: 'desktop', layerId: desktop.layerId, startedAt: new Date(created).toISOString(), ...settings }
    this.jobs.set(jobId, { owner, session, ref: desktop, summary, created, name: name ?? 'chorono-3d-' + jobId })
    return { ...summary, state: 'rendering' }
  }

  /** Only return active handles of the requesting connection and editor. */
  owned(owner:string,session:string) {
    return Array.from(this.jobs.values()).filter(job=>job.owner===owner && job.session===session && Date.now()-job.created<3600000)
  }

  /** Missing handles may belong to the older loopback service. */
  find(id: string, owner: string, session: string) {
    const job = this.jobs.get(id)
    if (job && (job.owner !== owner || job.session !== session || Date.now() - job.created >= 3600000))
      throw new Error('3D render job not found.')
    return job
  }

  /** Resolve progress through the paired editor. Never expose private scope
   * identifiers. Session serialization prevents duplicate export writes. */
  async inspect(job: Handle, cancel: boolean, send: (args: JsonObject) => Promise<JsonObject>, previewIndex?: number, previewPass?: string, pixel?: {x: number; y: number}) {
    if (pixel && !previewPass) throw Error('Select a data previewPass for pixel readback.')
    const { data, ...status } = await send({ ref: job.ref, cancel, previewPass, pixel, previewIndex: previewIndex ?? (previewPass ? 0 : undefined), download: !job.saved && job.summary.frameCount === 1 })
    if (status.state === 'complete' && data && !job.saved) {
      const bytes = Buffer.from(data, 'base64')
      if (!bytes.length || bytes.length > 32 * 1024 * 1024) throw new Error('Invalid desktop render size.')
      job.saved = await writeArtifact(job.name, '.png', bytes, false, 'exports')
    }
    return { ...job.summary, ...status, ...job.saved }
  }
}
