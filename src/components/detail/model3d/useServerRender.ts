import { useEffect, useMemo, useRef, useState } from 'react'
import { useEditorAccount } from '@/components/desktop/useEditorAccount'
import { browserTransport, desktopTransport, RenderClient, type Job, type Settings } from '@/lib/model3d/render/server/client'
import { watch } from '@/lib/model3d/render/server/events'
import { captureScene, type Prepare } from '@/lib/model3d/render/server/capture'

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
  const account = useEditorAccount()
  const { api:hub, request, profile } = account
  const owner = profile?.id
  const client = useMemo(() => {
    if (hub && owner) return new RenderClient(desktopTransport(hub,owner))
    if (request) return new RenderClient(browserTransport(request))
  },[hub,owner,request])
  const [jobs,setJobs] = useState<Job[]>([])
  const [status,setStatus] = useState('')
  const [error,setError] = useState('')
  const [active,setActive] = useState(false)
  const [jobId,setJobId] = useState('')
  const [progress,setProgress] = useState<{fraction:number; frames:number; total:number}>()
  const [preview,setPreview] = useState<{url:string; index:number}>()
  const [output,setOutput] = useState<Download>()
  const operation = useRef<AbortController>()
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url) },[preview])
  useEffect(() => () => { if (output?.url) URL.revokeObjectURL(output.url) },[output])
  useEffect(() => {
    setActive(false); setError(''); setStatus(''); setPreview(undefined)
    setOutput(undefined); setProgress(undefined); setJobId(''); setJobs([])
    return () => {
      operation.current?.abort()
      operation.current = undefined
    }
  },[client])

  const [refresh,setRefresh] = useState(0)
  useEffect(() => {
    if (!client) return
    const controller = new AbortController()
    void client.jobs(controller.signal).then(list => {
      if (!controller.signal.aborted) setJobs(list.filter(j => !j.expired && ['rendering','queued','completed'].includes(j.state)))
    }).catch(e => {
      if (controller.signal.aborted) return
      setError(e.message)
    })
    return () => controller.abort()
  },[client,refresh])

  /** Submit one capture, or attach to an existing job without another upload. */
  async function run(input: { settings:Settings; startMs:number; prepare:Prepare } | { job:Job }) {
    if (operation.current || !client) return
    const ctrl = new AbortController()
    operation.current = ctrl
    const signal = ctrl.signal
    setActive(true); setStatus('Preparing…'); setError(''); setJobId('')
    setProgress(undefined); setPreview(undefined); setOutput(undefined)
    try {
      const settings = 'job' in input ? input.job.settings : input.settings
      if ('settings' in input && settings.gi) await client.requireDiffuse(settings, signal)
      const picker = (window as Window & DirectoryPicker).showDirectoryPicker
      const root = !hub && settings.format === 'sequence' && picker
        ? await picker.call(window,{ mode:'readwrite' }) : undefined
      let id: string
      if ('job' in input) id = input.job.jobId
      else {
        const scene = await captureScene(input.prepare, settings, input.startMs,signal,
          n => setStatus('Preparing frame ' + n + ' / ' + settings.frames),
          () => client.supportsPointTracks(signal))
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
    if (jobId && client) {
      try { await client.cancel(jobId,AbortSignal.timeout(10000)) }
      catch { setError('Could not confirm cancellation. Check recent jobs.') }
      setRefresh(n => n+1)
    }
  }
  return { connect:account.signIn, desktop:!!hub, connected:!!client, connecting:account.signingIn, checking:account.checking,
    name:profile?.displayName || profile?.email, jobs, run, stop, active, status, error:error || account.error, progress, preview, output,
    refresh:() => setRefresh(n => n+1),
    reveal:() => { if (hub && output && owner) void hub.renderReveal(owner,output.id).catch(e => setError(e.message)) },
  }
}
