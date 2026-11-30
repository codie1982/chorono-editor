'use client'

import { useEffect, useRef, useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import type { ResourceLease } from '@/lib/resources/residency'
import { downloadBlob } from '@/lib/export/raster/RasterExportEngine'
import { CHARACTER_SAMPLE_RATES, type CharacterSampleRate } from '@/lib/model3d/character/bakedCharacter'
import type { CharacterPackage } from '@/lib/model3d/character/characterPackage'
import { acquireCharacterPackageDownload, acquireCharacterPackageFile, acquireEditableCharacterDownload } from '@/lib/model3d/character/characterPackageIO'
import { detailButton } from '../../DetailWorkspaceShell'
import styles from '../ModelTaskWorkspace.module.css'
import rigStyles from './ModelRigTools.module.css'

interface CharacterSnapshot { readonly source: ChronoScene; current(): boolean }
interface OpenedCharacter { readonly name: string; readonly clips: number; readonly rate: CharacterSampleRate }

/** Cancellable packaging controls for the active 3D draft. Holds at most one
 * checked package pin, releases it on close/unmount and rejects stale exports. */
export function ModelCharacterPackagePanel({ name, readSource, duplicate, disabled }: {
  name?: string; readSource?(): CharacterSnapshot; duplicate?(): void; disabled: boolean
}) {
  const chooser = useRef<HTMLInputElement>(null)
  const job = useRef<AbortController>()
  const openPin = useRef<ResourceLease<CharacterPackage>>()
  const [rate, setRate] = useState<CharacterSampleRate>(30)
  const [operation, setOperation] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number }>()
  const [status, setStatus] = useState(''), [error, setError] = useState('')
  const [opened, setOpened] = useState<OpenedCharacter>()
  useEffect(() => () => {
    job.current?.abort(); job.current = undefined
    openPin.current?.release(); openPin.current = undefined
  }, [])

  /** Serialize one UI operation. An aborted async result can never download
   * a file or replace the currently validated package. */
  const perform = async (label: string, work: (signal: AbortSignal) => Promise<void>) => {
    if (job.current || disabled) return
    const handle = new AbortController()
    job.current = handle
    setOperation(label); setStatus(''); setError(''); setProgress(undefined)
    try { await work(handle.signal) }
    catch (failure) {
      if (job.current !== handle) return
      if (handle.signal.aborted) setStatus('Character Package operation cancelled.')
      else setError(failure instanceof Error ? failure.message : String(failure))
    } finally { if (job.current === handle) { job.current = undefined; setOperation(''); setProgress(undefined) } }
  }

  /** Snapshot the committed draft before baking. Changed sources must be
   * exported again so the final file cannot silently describe an older edit. */
  const exportPackage = () => void perform('Preparing Character Package…', async signal => {
    if (!readSource) return
    const snapshot = readSource()
    const output = await acquireCharacterPackageDownload(snapshot.source, { rate, signal,
      progress: (done, total) => { if (!signal.aborted) setProgress({ done, total }) } })
    try {
      if (signal.aborted) return
      if (!snapshot.current()) throw new Error('The character changed during baking. Export again to use the current draft.')
      downloadBlob(output.value.blob, output.value.filename)
      setStatus('Character Package ready to save.')
    } finally { output.release() }
  })

  /** Verify a local file before replacing the retained package preview. */
  const openPackage = (file: File) => void perform('Checking Character Package…', async signal => {
    const pin = await acquireCharacterPackageFile(file, { signal })
    if (signal.aborted) { pin.release(); return }
    openPin.current?.release()
    openPin.current = pin
    setOpened({ name: pin.value.editable.projectModelScenes![0].name, clips: pin.value.baked.clips.length, rate: pin.value.baked.rate })
    setStatus('Character Package verified.')
  })
  const extractSource = () => void perform('Preparing editable scene…', async signal => {
    if (!openPin.current) return
    const output = await acquireEditableCharacterDownload(openPin.current, signal)
    try {
      if (signal.aborted) return
      downloadBlob(output.value.blob, output.value.filename)
      setStatus('Editable 3D scene ready to save.')
    } finally { output.release() }
  })

  return <section className={`${styles.panel} ${styles.section}`} aria-label="Character package">
    <details className={rigStyles.bindings}>
      <summary>Character Package</summary>
      <div className={rigStyles.bindingFields}>
        {name && <strong className="truncate" title={name}>{name}</strong>}
        {readSource && <label className={styles.field}>Bake sample rate
          <select disabled={disabled || !!operation} value={rate} onChange={event => {
            const next = CHARACTER_SAMPLE_RATES.find(value => value === Number(event.currentTarget.value))
            if (next) setRate(next)
          }}>{CHARACTER_SAMPLE_RATES.map(value => <option key={value} value={value}>{value} samples/s</option>)}</select>
        </label>}
        <div className="flex flex-wrap gap-2">
          <button className={detailButton} type="button" disabled={disabled || !!operation || !readSource} onClick={exportPackage}>Export Character Package</button>
          <button className={detailButton} type="button" disabled={disabled || !!operation || !duplicate} onClick={duplicate}>Duplicate character</button>
          <button className={detailButton} type="button" disabled={disabled || !!operation} onClick={() => chooser.current?.click()}>Open Character Package</button>
          <input ref={chooser} type="file" hidden accept=".json,application/json" onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) openPackage(file)
          }} />
          {operation && <button className={detailButton} type="button" onClick={() => job.current?.abort()}>Cancel package operation</button>}
        </div>
        {operation && <p role="status" className={styles.muted}>{operation}</p>}
        {progress && <progress aria-label="Character bake progress" className="w-full" value={progress.done} max={progress.total} />}
        {error && <p role="alert" className={rigStyles.faceError}>{error}</p>}
        {status && <p role="status" className={styles.muted}>{status}</p>}
        {opened && <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="min-w-0 break-words">{opened.name} · {opened.clips} {opened.clips === 1 ? 'clip' : 'clips'} · {opened.rate} samples/s</span>
          <button className={detailButton} type="button" disabled={disabled || !!operation} onClick={extractSource}>Save editable 3D scene</button>
          <button className={detailButton} type="button" disabled={!!operation} onClick={() => {
            openPin.current?.release(); openPin.current = undefined; setOpened(undefined); setStatus('')
          }}>Close package</button>
        </div>}
      </div>
    </details>
  </section>
}
