'use client'

import { useEffect, useRef, useState } from 'react'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelResourceLookup } from '@/lib/model3d/inspection/types'
import { downloadBlob } from '@/lib/export/raster/RasterExportEngine'
import { MAX_MODEL_BOX_SIDE } from '@/lib/model3d/source/modelDefaults'
import type { ModelGlbReport as GlbReport } from '@/lib/model3d/render/modelGlbReport'
import { ModelGlbReport } from './ModelGlbReport'
import styles from './ModelTaskWorkspace.module.css'

/** Export a GLB snapshot through the same prepared geometry adapter used by
 * render. The caller retains scene assets. Busy clicks cannot create duplicates. */
export function ModelExportWorkspace({ data, resource, lookup, name, width, height, disabled }: {
  data: Model3DData; resource?: Model3DResource; lookup: ModelResourceLookup; name: string; width: number; height: number; disabled?: boolean
}) {
  const [filename, setFilename] = useState(name.replace(/[\\/:*?"<>|]/g, '-') || 'Scene')
  const [status, setStatus] = useState(''), [busy, setBusy] = useState(false)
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
    try {
      const bytes = await resource.exportGlb(data, outputWidth, outputHeight, lookup)
      downloadBlob(new Blob([new Uint8Array(bytes)], { type: 'model/gltf-binary' }), `${target}.glb`)
      setStatus('GLB ready to save.')
    } catch (error) { setStatus(error instanceof Error ? error.message : String(error)) }
    finally { inFlight.current = false; setBusy(false) }
  }
  return <section aria-label="3D export" className={`${styles.panel} ${styles.exportPanel}`}>
    <header className={styles.panelHeader}><h2>{name}</h2><p>3D asset delivery</p></header>
    <div className={styles.exportInfo}>
    <div className={styles.section}><h3>Scope</h3><dl className={styles.facts}>
      <dt>Source</dt><dd>Active 3D scene</dd><dt>Primitives</dt><dd>{primitiveCount}</dd><dt>Model instances</dt><dd>{assetCount}</dd>
    </dl></div>
    <div className={styles.section}><h3>Profile</h3><dl className={styles.facts}><dt>Format</dt><dd>GLB</dd>
      <dt>Pose</dt><dd>Current frame</dd></dl></div>
    <div className={styles.section}><h3>Preflight</h3><p className={styles.muted}>
      {resource?.exportGlb ? 'Exports the visible scene, compatible material data and the output camera. Animation clips require a separate profile.' : 'Waiting for the model source.'}
    </p></div>
    <ModelGlbReport report={report} error={inspection?.error} onSave={saveReport}
      waiting={!resource ? 'Waiting for the model source.' : !resource.inspectGlb ? 'The active model backend does not provide a material report.' : 'Checking visible materials…'} />
    </div>
    <div className={styles.exportActions}>
      <label className={styles.field}>File name<input value={filename} maxLength={160} onChange={event => setFilename(event.target.value)} /></label>
      <button type="button" className={styles.primary} onClick={() => void save()} disabled={disabled || busy || blocked || !resource?.exportGlb || !target}>{busy ? 'Preparing GLB…' : 'Export GLB'}</button>
      {status && <p role="status">{status}</p>}
    </div>
  </section>
}
