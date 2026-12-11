'use client'

import { useEffect, useRef, useState } from 'react'
import { editorAnalytics } from '@/lib/editor/analytics'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelResourceLookup } from '@/lib/model3d/inspection/types'
import { downloadBlob } from '@/lib/export/raster/RasterExportEngine'
import { MAX_MODEL_BOX_SIDE } from '@/lib/model3d/source/modelDefaults'
import type { ModelGlbReport as GlbReport } from '@/lib/model3d/render/modelGlbReport'
import { ModelGlbReport } from './ModelGlbReport'
import { desktopRender, type RenderScope } from '@/components/desktop/desktopRender'
import styles from './ModelRenderWorkspace.module.css'

/** Export a GLB snapshot through the same prepared geometry adapter used by
 * render. The caller retains scene assets. Busy clicks cannot create duplicates. */
export function ModelExportWorkspace({ data, resource, lookup, name, width, height, disabled, scope }: {
  data: Model3DData; resource?: Model3DResource; lookup: ModelResourceLookup; name: string; width: number; height: number; disabled?: boolean
  scope?: RenderScope
}) {
  const [filename, setFilename] = useState(name.replace(/[\\/:*?"<>|]/g, '-') || 'Scene')
  const [status, setStatus] = useState(''), [busy, setBusy] = useState(false)
  const [formats, setFormats] = useState(['glb']), [format, setFormat] = useState('glb')
  const [preflight, setPreflight] = useState<{ data: Model3DData; report?: GlbReport; error?: string }>()
  const inFlight = useRef(false)
  const primitiveCount = data.modeling?.objects.length ?? 0
  const assetCount = Object.keys(data.content?.instances ?? (resource?.isExplicitEmptyScene ? {} : { primary: true })).length
  const target = filename.trim().replace(/[\\/:*?"<>|]/g, '-').replace(/\.glb$/i, '')
  const scale = Math.min(1, MAX_MODEL_BOX_SIDE / Math.max(width, height))
  const outputWidth = Math.max(1, Math.floor(width * scale)), outputHeight = Math.max(1, Math.floor(height * scale))
  const inspection = preflight?.data === data ? preflight : undefined
  const report = inspection?.report
  const blocked = !!resource?.inspectGlb && (!report || report.blockers.length > 0)
  const integrated = !!scope
  useEffect(() => {
    if (!integrated) return
    let disposed = false
    void desktopRender()!.formats().then(value => { if (!disposed) setFormats(value) })
      .catch(error => { if (!disposed) setStatus(error.message) })
    return () => { disposed = true }
  }, [integrated])
  useEffect(() => {
    if (!resource?.inspectGlb || disabled) return
    try { setPreflight({ data, report: resource.inspectGlb(data, outputWidth, outputHeight, lookup) }) }
    catch (error) { setPreflight({ data, error: error instanceof Error ? error.message : String(error) }) }
  }, [resource, disabled, data, outputWidth, outputHeight, lookup])

  /** Save the checked frame, source revisions and material mapping as plain JSON. */
  const saveReport = () => {
    if (report) downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), `${target || 'Scene'}-glb-material-report.json`)
  }

  /** Freeze the active viewport pose and prompt for a local file through the desktop download path. */
  const save = async () => {
    if (!resource?.exportGlb || !target || disabled || blocked || inFlight.current) return
    inFlight.current = true; setBusy(true); setStatus('')
    const outputFormat = !scope || format === 'glb' ? 'glb' : 'model-file'
    const measured = editorAnalytics.beginOutput(outputFormat, '3d_export')
    try {
      const bytes = await resource.exportGlb(data, outputWidth, outputHeight, lookup)
      if (scope && format !== 'glb') {
        const output = await desktopRender()!.exportScene(...scope, bytes, format, target)
        if (output) {
          measured('completed')
          setStatus([`Saved ${output.name}.`, ...output.warnings].join(' '))
        } else measured('cancelled')
      } else {
        downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'model/gltf-binary' }), `${target}.glb`)
        measured('completed', { format: 'glb', stage: 'download' })
        setStatus('GLB ready to save.')
      }
    } catch (error) {
      measured('failed')
      setStatus(error instanceof Error ? error.message : String(error))
    }
    finally { inFlight.current = false; setBusy(false) }
  }
  return <section aria-label="3D export" className={styles.panel}>
    <header className={styles.header}>
      <h2>{name}</h2>
    </header>
      <div className={styles.scroll}>
        <section className={styles.group} aria-label="3D file settings">
          <h3 className={styles.groupTitle}>3D file</h3>
          <div className={styles.fields}>
            <label className={styles.field}>File name<input value={filename} maxLength={160} disabled={busy}
              onChange={event => setFilename(event.target.value)} /></label>
            {scope && <label className={styles.field}>3D file format
              <select value={format} onChange={event => setFormat(event.target.value)} disabled={busy}>
                {formats.map(value => <option key={value} value={value}>{value === 'chorono-zip' ? 'Chorono scene ZIP' : value.toUpperCase()}</option>)}
              </select>
            </label>}
            <dl className={styles.facts}>
              <dt>Pose</dt><dd>Current frame</dd>
              <dt>Primitives</dt><dd>{primitiveCount}</dd><dt>Model instances</dt><dd>{assetCount}</dd>
            </dl>
          </div>
        </section>
        <ModelGlbReport report={report} error={inspection?.error} onSave={saveReport}
          waiting={!resource ? 'Waiting for the model source.' : !resource.inspectGlb ? 'The active model backend does not provide a material report.' : 'Checking visible materials…'} />
      </div>
      <div className={styles.footer}>
        {status && <p role="status" className={styles.hint}>{status}</p>}
        <button type="button" className={styles.primary} onClick={() => void save()} disabled={disabled || busy || blocked || !resource?.exportGlb || !target}>
          {busy ? 'Preparing…' : format === 'glb' ? 'Export GLB' : 'Export 3D file…'}</button>
      </div>
  </section>
}

/** Keep the existing scene-file action accessible from File without putting
 * model conversion controls in the rendered-output workspace. */
export function ModelSceneExportDialog({ onClose, ...scene }: Parameters<typeof ModelExportWorkspace>[0] & { onClose(): void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => { dialog.current?.showModal() }, [])
  return <dialog ref={dialog} role="dialog" aria-label="Export 3D file" onClose={onClose} className={styles.sceneExportDialog}>
    <ModelExportWorkspace {...scene} />
    <button type="button" className={styles.button} onClick={() => dialog.current?.close()}>Close</button>
  </dialog>
}
