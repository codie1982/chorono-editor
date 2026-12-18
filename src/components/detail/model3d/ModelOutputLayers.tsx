'use client'

import { useState } from 'react'
import type { DesktopRenderJob, RenderScope } from '@/components/desktop/desktopRender'
import { compositable, isDataPass, deliveredPasses, passNames, type RenderPass } from '@/lib/model3d/render/renderPasses'
import { ModelRenderResultDialog } from './ModelRenderResultDialog'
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
        {pass !== 'beauty' && <small>{pass === 'dof' ? 'Color · RGBA32F' : isDataPass(pass) ? compositable(pass) ? 'Coverage' : 'Data · inspect' : 'Derived'}</small>}
      </div>)}
      <small>{job.target?.mode === 'only' ? 'Object' : 'Base'} · Coverage layers start hidden.</small>
      <button type="button" className={styles.button} disabled={disabled || !selected.length} onClick={() => add(selected)}>
        Add selected ({selected.length})
      </button>
    </div>
    {preview && <ModelRenderResultDialog scope={scope} jobId={job.id} firstPass={preview} onClose={() => setPreview(undefined)} />}
  </details>
}
