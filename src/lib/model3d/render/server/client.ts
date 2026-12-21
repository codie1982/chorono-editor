import type { EditorRequest } from '@/lib/editor/account/webAccount'

export type Format = 'png' | 'sequence' | 'mp4'
export type Settings = {
  gi?: import('../../renderSettings/giPreferences').DiffuseGI
  toonGI?: { quality: 'eco' | 'balanced' | 'high'; strength: number }
  project: string; width: number; height: number; shader: 'pbr' | 'toon'; samples: number
  antiAliasing: 'standard' | 'high'; frames: number; fps: number; format: Format
  videoQuality?: 'compact' | 'balanced' | 'high'
}
export type Artifact = { name: string; bytes: number; sha256: string }
export type Progress = { frames: number; fraction: number; stage: 'rendering' | 'encoding' }
export type Job = {
  jobId: string; settings: Settings; progress: Progress; artifact?: Artifact; expired?: boolean
  state: 'created' | 'ready' | 'queued' | 'rendering' | 'completed' | 'failed' | 'cancelled'
  failure?: string; createdAt: string; startedAt?: string
}
type Request = { method?: 'POST' | 'GET' | 'PUT'; key?: string; body?: string | Uint8Array<ArrayBuffer>
  cursor?: string; saveFrame?: boolean; artifact?: Artifact }
type Reply = { status: number; stream?: boolean; saved?: boolean; bytes?: Uint8Array<ArrayBuffer> }
export interface RenderBridge {
  renderRequest(owner: string, args: Request & { id: string; path: string }): Promise<Reply>
  renderRead(id: string): Promise<Uint8Array | undefined>
  renderAbort(id: string): Promise<void>
  renderReveal(owner: string, id: string): Promise<void>
}
export type Transport = (path: string, request: Request, signal: AbortSignal) => Promise<Response>

/** Desktop pulls the stream with back pressure. Native artifact responses
 * represent an already verified file in the user's download directory. */
export function desktopTransport(bridge: RenderBridge, owner: string): Transport {
  return async (path, options, signal) => {
    signal.throwIfAborted()
    const id = crypto.randomUUID()
    const stop = () => { void bridge.renderAbort(id).catch(() => {}) }
    const release = () => signal.removeEventListener('abort', stop)
    signal.addEventListener('abort', stop, { once:true })
    let live = false
    try {
      const result = await bridge.renderRequest(owner, { id, path, method: 'GET', ...options })
      signal.throwIfAborted()
      if (!result.stream) return new Response(result.bytes ?? null, { status: result.saved ? 204 : result.status })
      live = true
      return new Response(new ReadableStream({
        async pull(controller) {
          try {
            const chunk = await bridge.renderRead(id)
            if (chunk) controller.enqueue(chunk)
            else { release(); controller.close() }
          } catch (error) { release(); stop(); controller.error(error) }
        },
        cancel() { release(); stop() },
      }))
    } finally { if (!live) release() }
  }
}

/** The signed-in Editor authorizes every request, including SSE and artifacts. */
export function browserTransport(request: EditorRequest): Transport {
  return (path, options, signal) => request('/api/server-render' + path, {
    method: options.method ?? 'GET', body: options.body, signal,
    headers: { ...(options.key && { 'Idempotency-Key':options.key }), ...(options.cursor && { 'Last-Event-ID':options.cursor }),
      ...(path === '/events' && { Accept:'text/event-stream' }) },
  })
}

export class RenderError extends Error {
  constructor(readonly status: number) {
    super(({ 401:'Sign in to Chorono again.', 403:'This account does not have server render pilot access.',
      404:'This render is no longer available.', 410:'The download expired after 24 hours.',
      413:'The scene exceeds the upload limit.', 400:'Check the scene and render settings.' } as Record<number,string>)[status]
      ?? 'Render service returned HTTP ' + status + '.')
  }
}

/** Hash exactly the bytes uploaded or downloaded. */
export async function digest(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2,'0')).join('')
}

/** One immutable account transport. Job IDs and file names come from the
 * gateway, endpoint paths never come from transient event data. */
export class RenderClient {
  constructor(private readonly send: Transport) {}
  async request(path: string, signal: AbortSignal, options: Request = {}) {
    signal.throwIfAborted()
    const response = await this.send(path, options, signal)
    if (!response.ok) { await response.body?.cancel(); throw new RenderError(response.status) }
    return response
  }
  /** Probe the authenticated host before capturing any bytes for a new method. */
  async requireDiffuse(settings: Settings, signal: AbortSignal) {
    if ('transport' in settings) throw Error('Transport v2 requires local Desktop CPU PBR.')
    if (!settings.gi) return
    const caps = await (await this.request('/capabilities', signal)).json()
    if (caps?.engine !== 'cpu-embree' || caps.diffuseGI?.version !== 1 ||
        !Array.isArray(caps.diffuseGI.shaders) || !caps.diffuseGI.shaders.includes(settings.shader) ||
        !Array.isArray(caps.diffuseGI.bounces) || !caps.diffuseGI.bounces.includes(settings.gi.bounces))
      throw Error('This server does not support the selected Diffuse GI method. Use local CPU or disable GI.')
  }
  /** Never send moving lights to a worker that would silently freeze them. */
  async supportsPointTracks(signal: AbortSignal) {
    const caps = await (await this.request('/capabilities', signal)).json()
    return caps?.engine === 'cpu-embree' && caps.pointTracks?.version === 1
  }
  async jobs(signal: AbortSignal): Promise<Job[]> { return (await this.request('/jobs', signal)).json() }
  async read(id: string, signal: AbortSignal): Promise<Job> { return (await this.request('/jobs/' + id, signal)).json() }
  async cancel(id: string, signal: AbortSignal) { await this.request('/jobs/' + id + '/cancel', signal, { method:'POST' }) }

  /** Only create a queue entry once its immutable GLB has arrived. Cancel
   * incomplete drafts on failure. A lost submit response can be recovered in Jobs. */
  async submit(settings: Settings, scene: Uint8Array<ArrayBuffer>, signal: AbortSignal, onCreated: (id: string) => void) {
    if ('transport' in settings) throw Error('Transport v2 requires local Desktop CPU PBR.')
    if (scene.length > 256 * 1024 ** 2) throw Error('The scene exceeds 256 MiB.')
    const caps = await (await this.request('/capabilities', signal)).json()
    const budget = caps?.resourceBudget
    if (budget?.version === 1 && (!Number.isSafeInteger(budget.uploadBytes) || scene.length > budget.uploadBytes))
      throw Error('The render server has insufficient storage. Try again later or render locally.')
    const input = { type:'glb', bytes:scene.length, sha256:await digest(scene) }
    const options = { method:'POST' as const, key:crypto.randomUUID(),
      body:JSON.stringify({ ...settings, engine:'cpu-embree', startFrame:1, input, acceptWarnings:true }) }
    const job: Job = await (await this.request('/jobs',signal,options)).json()
    onCreated(job.jobId)
    const path = '/jobs/' + job.jobId
    try { await this.request(path + '/inputs/0',signal,{ method:'PUT',body:scene }) }
    catch (error) { await this.cancel(job.jobId,AbortSignal.timeout(10000)).catch(() => {}); throw error }
    await this.request(path + '/submit',signal,{ method:'POST' })
    return job.jobId
  }

  /** Returns undefined for a verified native download, a Blob for a verified web file. */
  async download(id: string, artifact: Artifact, signal: AbortSignal) {
    if (!/^(video\.mp4|frames\.zip|frame_\d{6}\.png)$/.test(artifact.name)) throw Error('Invalid render filename.')
    const response = await this.request('/jobs/' + id + '/artifacts/' + artifact.name, signal, { artifact })
    if (response.status === 204) return
    const bytes = new Uint8Array(await response.arrayBuffer())
    if (bytes.length !== artifact.bytes || await digest(bytes) !== artifact.sha256) throw Error('Render download verification failed.')
    signal.throwIfAborted()
    return new Blob([bytes], { type:artifact.name.endsWith('.png') ? 'image/png' : artifact.name.endsWith('.mp4') ? 'video/mp4' : 'application/zip' })
  }
}
