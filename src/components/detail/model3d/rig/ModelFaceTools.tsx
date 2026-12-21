'use client'

import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { RegionSnapshot } from '@/lib/model3d/face/regions/preview'
import type { ModelNodeInfo } from '@/lib/model3d/content/types'
import type { ModelFaceSettings } from '@/lib/model3d/face/modelFaceSource'
import { FACE_LABELS } from '@/lib/model3d/animation/modelTrackPresentation'
import { faceTests, faceTestPose, matchFaceTargets } from '@/lib/model3d/face/faceRigTools'
import { ADA_FACE_BASE, faceGeometryDefaults } from '@/lib/model3d/face/geometry/faceCalibration'
import { downloadBlob } from '@/lib/export/raster/RasterExportEngine'
import { ModelNumber } from '../ModelNumber'
import { detailButton } from '../../DetailWorkspaceShell'
import styles from '../ModelTaskWorkspace.module.css'
import rig from './ModelRigTools.module.css'

/** Operate on the current preview only. The host owns binding validation,
 * Save, Cancel and Undo. Keep unmatched assignments explicitly manual. */
export function ModelFaceTools({ nodes,face,edit }: {
  nodes: readonly ModelNodeInfo[]; face: ModelFaceSettings; edit(value:ModelFaceSettings):void
}) {
  const match = matchFaceTargets(nodes,face)
  return <section aria-label="Face region tests" className={rig.tools}>
    {!!match.matched.length && <button type="button" className={detailButton}
      onClick={() => edit(match.settings)}>Match named targets ({match.matched.length})</button>}
    {!!match.ambiguous.length && <p className={styles.muted}>Choose ambiguous targets in Face bindings
      {' · '}{match.ambiguous.map(k => FACE_LABELS[k]).join(', ')}</p>}
    {(['eyes','mouth','brows','cheeks'] as const).map(group => {
      const tests = faceTests.filter(test => test.group === group)
      const title = {eyes:'Eyes', mouth:'Mouth', brows:'Brows', cheeks:'Cheeks'}[group]
      return <div key={group} role="group" aria-label={title} className={rig.vectors}>
        <h4>{title}</h4>
        <div className={rig.testButtons}>{tests.map(test => {
          const next = faceTestPose(face,test)
          return <button key={test.label} type="button" className={detailButton} disabled={!next}
            title={next ? 'Preview '+test.label : 'Bind '+Object.keys(test.values).map(k => FACE_LABELS[k as keyof typeof FACE_LABELS]).join(' and ')}
            onClick={() => next && edit(next)}>{test.label}</button>
        })}</div>
      </div>
    })}
  </section>
}

const FaceRegions = lazy(()=>import('./FaceRegions'))

/** The same picker works on static, rigged and evaluated native surfaces.
 * Capture only on demand, then hold one immutable draft identity per dialog. */
export function ModelFaceGeometry({readSource,disabled,native=false}:{
  readSource?():RegionSnapshot; disabled:boolean; native?:boolean
}) {
  const [snapshot,setSnapshot] = useState<RegionSnapshot>()
  const [error,setError] = useState('')
  const open = ()=>{
    try {setError('');setSnapshot(readSource?.())}
    catch (reason) {setError(reason instanceof Error ? reason.message : String(reason))}
  }
  return <section className={styles.section} aria-label="Face geometry">
    <h3>Face geometry</h3>
    <p className={styles.muted}>Place eyes, mouth, brows and cheeks on the model.
      {native && ' The copy uses the evaluated surface without the modifier stack.'}</p>
    <button className={detailButton} type="button" disabled={disabled || !readSource} onClick={open}>Select face regions</button>
    {error && <p role="alert" className={rig.faceError}>{error}</p>}
    {snapshot && <Suspense fallback={<p role="status">Opening surface…</p>}>
      <FaceRegions snapshot={snapshot} close={()=>setSnapshot(undefined)}/>
    </Suspense>}
  </section>
}

interface FaceCopySource {
  revision?: string
  readSource?(): {source:ChronoScene; current():boolean}
  disabled: boolean
}

/** The geometry recipe is revision-specific. Export a separate editable
 * character, never overwrite borrowed assets or a changing draft. */
export function CalibratedFacePreset({revision,readSource,disabled}: FaceCopySource) {
  const [irisPercent,setIris] = useState<number>(faceGeometryDefaults.irisPercent)
  const [lipPercent,setLips] = useState<number>(faceGeometryDefaults.lipPercent)
  const job = useRef<AbortController>()
  const [busy,setBusy] = useState(false), [notice,setNotice] = useState(''), [error,setError] = useState('')
  useEffect(() => () => { job.current?.abort(); job.current = undefined },[])
  if (revision !== ADA_FACE_BASE) return null
  /** Check the draft identity again after decoding and before file delivery. */
  const create = async () => {
    if (job.current || disabled || !readSource) return
    const controller = new AbortController()
    job.current = controller
    setBusy(true); setNotice(''); setError('')
    try {
      const snapshot = readSource()
      const { acquireFaceGeometryDownload } = await import('@/lib/model3d/face/geometry/faceGeometryDownload')
      const result = await acquireFaceGeometryDownload(snapshot.source,{irisPercent,lipPercent},controller.signal)
      try {
        if (controller.signal.aborted) return
        if (!snapshot.current()) throw Error('The draft changed. Create a new copy from the current character.')
        downloadBlob(result.value.blob,result.value.filename)
        setNotice('Open the saved 3D project to test the new targets.')
      } finally { result.release() }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (job.current === controller) { job.current = undefined; setBusy(false) }
    }
  }
  return <details className={rig.bindings}>
    <summary>64-02 calibrated preset</summary>
    <p className={styles.muted}>Ada 64-02 · Build eyes, lids, lips, teeth and tongue in a separate character project.</p>
    <fieldset className={rig.tools} disabled={disabled || busy || !readSource}>
      <ModelNumber label="Iris size" unit="%" min={85} max={105} step={1} value={irisPercent} resetValue={100} onChange={setIris}/>
      <ModelNumber label="Lip width" unit="%" min={90} max={105} step={1} value={lipPercent} resetValue={100} onChange={setLips}/>
      <button type="button" className={detailButton} onClick={create}>Create editable face copy</button>
    </fieldset>
    {busy && <button type="button" className={detailButton} onClick={() => job.current?.abort()}>Cancel copy</button>}
    {notice && <p role="status">{notice}</p>}
    {error && <p role="alert" className={rig.faceError}>{error}</p>}
  </details>
}
