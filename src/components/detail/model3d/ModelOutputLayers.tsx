'use client'

import { useState } from 'react'
import { desktopRender, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'
import { compositable, isDataPass, deliveredPasses, passNames, type RenderPass } from '@/lib/model3d/render/renderPasses'
import { ModelRenderResultDialog } from './ModelRenderResultDialog'
import { DeliveryRange, useDeliveryRange } from './DeliveryRange'
import styles from './ModelRenderWorkspace.module.css'

/** Checkboxes hold a local insertion selection. Preview never changes it or
 * the timeline. Each completed job has a fixed set of available passes. */
export function ModelOutputLayers({ job, scope, disabled, add }: {
  job: DesktopRenderJob
  scope: RenderScope
  disabled: boolean
  add(passes: RenderPass[]): void
}) {
  const passes = deliveredPasses(job)
  const [selected, setSelected] = useState<RenderPass[]>(['beauty'])
  const [files, setFiles] = useState<RenderPass[]>([])
  const range = useDeliveryRange(job.id, job.frameCount)
  const [name, setName] = useState('Layers-' + job.id.slice(0, 8))
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  /** Deliver immutable originals independently of timeline insertion. */
  async function deliver() {
    if (!files.length || busy) return
    setBusy(true)
    setStatus('Choose a destination…')
    try {
      const result = await desktopRender()!.exportOutput(...scope,job.id,'layers',0,
        { passes: files, from: range.from, count: range.count, name: name.trim() })
      setStatus(result ? 'Saved '+result.name : 'Cancelled')
    } catch (error) { setStatus((error as Error).message) }
    finally { setBusy(false) }
  }
  const [preview, setPreview] = useState<RenderPass>()
  const eligible = passes.filter(compositable)
  const all = selected.length === eligible.length
  return <details style={{ gridColumn: '1 / -1', minWidth: 0, overflowWrap: 'anywhere' }}>
    <summary className="cursor-pointer py-1">Show layers ({passes.length})</summary>
    <div className={styles.fields}>
      <small>{job.cameraName} · {job.settings.width} × {job.settings.height} · PNG</small>
      {eligible.length > 1 && <label className={styles.check}>
        <input type="checkbox" checked={all} disabled={disabled} ref={input => { if (input) input.indeterminate = !all && !!selected.length }}
          onChange={() => setSelected(all ? [] : eligible)} />Select all
      </label>}
      {passes.map(pass => <div key={pass} className="flex flex-wrap items-center gap-1">
        <input type="checkbox" aria-label={'Add ' + passNames[pass]} disabled={disabled || !compositable(pass)} checked={selected.includes(pass)}
          onChange={event => setSelected(eligible.filter(item => item === pass ? event.target.checked : selected.includes(item)))} />
        <button type="button" className={styles.button} onClick={() => setPreview(pass)}>{passNames[pass]}</button>
        {pass !== 'beauty' && <small>{['dof','clean','outline'].includes(pass) ? 'Color · RGBA32F' : isDataPass(pass) ? compositable(pass) ? 'Coverage' : 'Data · inspect' : 'Derived'}</small>}
      </div>)}
      <small>{job.target?.mode === 'only' ? 'Object' : 'Base'} · Coverage layers start hidden.</small>
      <button type="button" className={styles.button} disabled={disabled || !selected.length} onClick={() => add(selected)}>
        Add selected ({selected.length})
      </button>
      <details>
        <summary className="cursor-pointer py-1">Separate layer files</summary>
        <p className={styles.hint}>Original frames · {range.count} per layer. Includes layers.json and any required ID maps.</p>
        <label className={styles.field}>Folder name
          <input value={name} maxLength={64} disabled={busy} onChange={event=>setName(event.target.value)} />
        </label>
        {job.frameCount > 1 && <DeliveryRange range={range} fps={job.fps} disabled={busy} sequence={false} />}
        {passes.map(pass=><label className={styles.check} key={pass}>
          <input type="checkbox" disabled={busy} checked={files.includes(pass)}
            onChange={event=>setFiles(event.target.checked ? [...files,pass] : files.filter(item=>item!==pass))} />
          {passNames[pass]} · {pass==='beauty'?'PNG':pass==='objectId'||pass==='materialId'?'U32':job.raw?'F32':'U8'}
        </label>)}
        <button type="button" className={styles.button} disabled={busy||disabled||!files.length||!name.trim()}
          onClick={()=>void deliver()}>Export layers ({files.length})…</button>
        {busy && <button type="button" className={styles.button} onClick={()=>void desktopRender()?.cancelExport()}>Cancel</button>}
        {status && <p role="status" className={styles.hint}>{status}</p>}
      </details>
    </div>
    {preview && <ModelRenderResultDialog scope={scope} jobId={job.id} firstPass={preview} onClose={() => setPreview(undefined)} />}
  </details>
}
