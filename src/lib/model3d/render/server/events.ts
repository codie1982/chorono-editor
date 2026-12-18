import { RenderClient, RenderError, type Job, type Progress } from './client'

type Update = { event: string; id?: string; data: { jobId?: string; progress?: Progress; frameIndex?: number } }

/** Decode split UTF-8 and CRLF chunks, ignoring heartbeats and retry hints.
 * Cancelling the iterator also closes the HTTP or native reader. */
export async function* events(response: Response): AsyncGenerator<Update> {
  const reader = response.body?.getReader()
  if (!reader) throw Error('No render event stream.')
  const decoder = new TextDecoder()
  let pending = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) return
      pending += decoder.decode(value, { stream:true })
      const blocks = pending.split(/\r?\n\r?\n/)
      pending = blocks.pop()!
      if (pending.length > 128 * 1024) throw Error('Invalid render event.')
      for (const block of blocks) {
        const lines = block.split(/\r?\n/)
        const field = (key: string) => lines.find(line => line.startsWith(key + ':'))?.slice(key.length + 1).trim()
        const event = field('event')
        if (!event) continue
        const body = lines.filter(line => line.startsWith('data:')).map(line => line.slice(5)).join('\n')
        yield { event, id:field('id'), data:JSON.parse(body || '{}') }
      }
    }
  } finally { await reader.cancel().catch(() => {}) }
}

/** Wait between reconnects without retaining old cancellation callbacks. */
function pause(signal: AbortSignal, ms: number) {
  signal.throwIfAborted()
  return new Promise<void>(resolve => {
    const done = () => { clearTimeout(timer); signal.removeEventListener('abort', done); resolve() }
    const timer = setTimeout(done, ms)
    signal.addEventListener('abort', done, { once:true })
  })
}

export interface Observer {
  status(label: string): void
  progress(value: Progress, total: number): void
  frame(file: Blob, index: number, job: Job): Promise<void>
}

/** Follow one job. Only durable IDs advance the cursor. REST reconciles
 * missed frames after every handshake. MP4 is fetched only after completion.
 * Sequential reads bound memory even when reconnecting to a long sequence. */
export async function watch(client: RenderClient, id: string, signal: AbortSignal, observer: Observer, delay = 3000) {
  let next = 0, cursor = '', attempt: string | undefined, retries = 0
  let job: Job
  async function update(progress: Progress, finished = false) {
    const total = job.settings.frames
    observer.progress(progress,total)
    const count = finished ? total : Math.min(total, progress.frames)
    if (job.settings.format !== 'sequence') return
    while (next < count) {
      signal.throwIfAborted()
      const response = await client.request('/jobs/' + id + '/frames/' + next, signal, { saveFrame:true })
      const file = await response.blob()
      const bytes = new Uint8Array(await file.slice(0,8).arrayBuffer())
      if (bytes.join(',') !== '137,80,78,71,13,10,26,10') throw Error('Invalid PNG frame.')
      signal.throwIfAborted()
      await observer.frame(file,next,job)
      next++
    }
  }
  async function reconcile() {
    job = await client.read(id,signal)
    if (job.jobId !== id) throw Error('Render job mismatch.')
    if (job.expired) throw new RenderError(410)
    if (job.state === 'cancelled') throw Error('Render cancelled.')
    if (job.state === 'failed') throw Error(job.failure || 'Server render failed.')
    if (job.startedAt !== attempt) { next = 0; attempt = job.startedAt }
    observer.status(job.state === 'queued' ? 'Queued' : job.state === 'completed' ? 'Downloading' : 'Rendering')
    await update(job.progress, job.state === 'completed')
    if (job.state === 'completed') {
      if (!job.artifact) throw Error('Render output missing.')
      return job.artifact
    }
  }
  while (true) {
    signal.throwIfAborted()
    try {
      const result = await reconcile()
      if (result) return result
      const stream = await client.request('/events',signal,{cursor})
      let ready = false
      for await (const { event, id:eventId, data } of events(stream)) {
        signal.throwIfAborted()
        if (eventId !== undefined) cursor = eventId
        if (event === 'render.sync') { cursor = ''; ready = false; continue }
        if (event === 'render.ready') { ready = true; retries = 0 }
        else if (!ready || data.jobId !== id) continue
        if (['render.progress','render.encoding','render.frame.completed'].includes(event) && data.progress) {
          observer.status(data.progress.stage === 'encoding' ? 'Encoding MP4' : 'Rendering')
          await update(data.progress)
        } else {
          const result = await reconcile()
          if (result) return result
        }
      }
    } catch (error) {
      signal.throwIfAborted()
      const transient = error instanceof RenderError ? error.status >= 500 || error.status === 429
        : error instanceof TypeError || /stream closed|network|fetch failed|terminated|aborted/i.test(String(error))
      if (!transient || ++retries > 8) throw error
    }
    observer.status('Reconnecting…')
    await pause(signal,delay)
  }
}
