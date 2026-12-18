import { useEffect, useRef, useState } from 'react'
import { desktopHub } from '@/components/desktop/desktopHub'
import { browserAccount } from '@/lib/model3d/render/server/browserAccount'
import { browserTransport, desktopTransport, RenderClient, RenderError, type Job, type Settings } from '@/lib/model3d/render/server/client'
import { watch } from '@/lib/model3d/render/server/events'
import { captureScene, type Prepare } from '@/lib/model3d/render/server/capture'

type Connection = { client: RenderClient; owner?: string }
type Download = { id:string; name:string; url?:string }
type DirectoryPicker = { showDirectoryPicker?: (options: { mode:'readwrite' }) => Promise<FileSystemDirectoryHandle> }

/** Save the current sequence to a fresh web folder where supported. Other
 * browsers still fetch every frame for preview and receive the verified ZIP. */
async function writeFrame(root: FileSystemDirectoryHandle, job: Job, index: number, file: Blob) {
  const folder = await root.getDirectoryHandle('Chorono-' + job.jobId, { create:true })
  const handle = await folder.getFileHandle('frame_' + String(index).padStart(6,'0') + '.png', { create:true })
  const writer = await handle.createWritable()
  try { await writer.write(file); await writer.close() }
  catch (error) { await writer.abort().catch(() => {}); throw error }
}

/** Own one panel's downloads and abort pending work on account changes. An
 * unmounted inspector detaches from submitted jobs without cancelling them.
 * Use the signed-in job list to resume after navigation or a restart. */
export function useServerRender() {
  const hub = desktopHub()
  const [connection,setConnection] = useState<Connection>()
  const [connecting,setConnecting] = useState(false)
  const [jobs,setJobs] = useState<Job[]>([])
  const [status,setStatus] = useState('')
  const [error,setError] = useState('')
  const [active,setActive] = useState(false)
  const [jobId,setJobId] = useState('')
  const [progress,setProgress] = useState<{fraction:number; frames:number; total:number}>()
  const [preview,setPreview] = useState<{url:string; index:number}>()
  const [output,setOutput] = useState<Download>()
  const operation = useRef<AbortController>()
  const login = useRef<AbortController>()
  const owner = useRef<string>()
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url) },[preview])
  useEffect(() => () => { if (output?.url) URL.revokeObjectURL(output.url) },[output])
  useEffect(() => {
    let disposed = false
    function change(next?: string) {
      if (disposed || owner.current === next) return
      operation.current?.abort()
      operation.current = undefined
      owner.current = next
      setActive(false); setConnecting(false); setError(''); setStatus(''); setPreview(undefined)
      setOutput(undefined); setProgress(undefined); setJobId(''); setJobs([])
      setConnection(next && hub ? { client:new RenderClient(desktopTransport(hub,next)),owner:next } : undefined)
    }
    const off = hub?.onStatus(state => {
      change(state.profile?.id)
      setConnecting(state.signingIn)
      if (state.error) setError(state.error)
    })
    void hub?.status().then(state => change(state.profile?.id)).catch(e => { if (!disposed) setError(e.message) })
    return () => { disposed = true; off?.(); operation.current?.abort(); login.current?.abort() }
  },[hub])

  /** Called directly from a button to preserve browser user activation. */
  async function connect() {
    const controller = new AbortController()
    login.current = controller
    setConnecting(true); setError('')
    try {
      if (hub) { await hub.signIn(); return }
      const token = await browserAccount(controller.signal)
      controller.signal.throwIfAborted()
      setConnection({client:new RenderClient(browserTransport(token))})
    } catch (e) { if (!controller.signal.aborted) { setConnecting(false); setError((e as Error).message) } }
    finally { if (!hub && !controller.signal.aborted) setConnecting(false) }
  }

  const [refresh,setRefresh] = useState(0)
  useEffect(() => {
    if (!connection) return
    const controller = new AbortController()
    void connection.client.jobs(controller.signal).then(list => {
      if (!controller.signal.aborted) setJobs(list.filter(j => !j.expired && ['rendering','queued','completed'].includes(j.state)))
    }).catch(e => {
      if (controller.signal.aborted) return
      setError(e.message)
      if (e instanceof RenderError && e.status === 401 && !hub) setConnection(undefined)
    })
    return () => controller.abort()
  },[connection,hub,refresh])

  /** Submit one capture, or attach to an existing job without another upload. */
  async function run(input: { settings:Settings; startMs:number; prepare:Prepare } | { job:Job }) {
    if (operation.current || !connection) return
    const { client } = connection
    const ctrl = new AbortController()
    operation.current = ctrl
    const signal = ctrl.signal
    setActive(true); setStatus('Preparing…'); setError(''); setJobId('')
    setProgress(undefined); setPreview(undefined); setOutput(undefined)
    try {
      const settings = 'job' in input ? input.job.settings : input.settings
      const picker = (window as Window & DirectoryPicker).showDirectoryPicker
      const root = !hub && settings.format === 'sequence' && picker
        ? await picker.call(window,{ mode:'readwrite' }) : undefined
      let id: string
      if ('job' in input) id = input.job.jobId
      else {
        const scene = await captureScene(input.prepare, settings, input.startMs,signal,
          n => setStatus('Preparing frame ' + n + ' / ' + settings.frames))
        signal.throwIfAborted()
        setStatus('Uploading scene…')
        id = await client.submit(settings,scene,signal,setJobId)
      }
      signal.throwIfAborted()
      setJobId(id)
      const artifact = await watch(client,id,signal,{
        status:setStatus,
        progress:(p,total) => setProgress({fraction:p.fraction,frames:p.frames,total}),
        async frame(blob,index,job) {
          if (root) await writeFrame(root,job,index,blob)
          signal.throwIfAborted()
          setPreview({url:URL.createObjectURL(blob),index})
        },
      })
      setStatus('Verifying download…')
      const file = await client.download(id,artifact,signal)
      signal.throwIfAborted()
      const url = file && URL.createObjectURL(file)
      setOutput({id,name:artifact.name,url})
      if (url && !hub) {
        const link = document.createElement('a')
        link.href = url; link.download = artifact.name; link.click()
      }
      setProgress({fraction:1,frames:settings.frames,total:settings.frames})
      setStatus(hub ? 'Saved to Downloads / Chorono' : 'Download ready')
    } catch (e) {
      if (!signal.aborted) {
        setStatus('')
        setError((e as Error).message)
        if (!hub && e instanceof RenderError && e.status === 401) setConnection(undefined)
      }
    } finally {
      if (operation.current === ctrl) {
        operation.current = undefined; setActive(false); setRefresh(n => n+1)
      }
    }
  }

  /** Stop downloads locally. Request cancellation only for a submitted render. */
  async function stop() {
    const current = operation.current
    if (!current) return
    current.abort()
    operation.current = undefined
    setActive(false); setStatus('Stopped'); setProgress(undefined)
    if (jobId && connection) {
      try { await connection.client.cancel(jobId,AbortSignal.timeout(10000)) }
      catch { setError('Could not confirm cancellation. Check recent jobs.') }
      setRefresh(n => n+1)
    }
  }
  return { connect, desktop:!!hub, connected:!!connection, connecting, jobs, run, stop, active, status, error, progress, preview, output,
    refresh:() => setRefresh(n => n+1),
    reveal:() => { if (hub && output && connection?.owner) void hub.renderReveal(connection.owner,output.id).catch(e => setError(e.message)) },
  }
}
