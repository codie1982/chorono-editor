'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ModelUvChannel } from '@/lib/model3d/uv/modelUvChannels'
import type { ReprojectPort, TextureReprojectionRequest, TextureReprojectionResult } from '@/lib/model3d/texture/reproject/textureReprojection'
import { textureReprojectionWorker } from '@/lib/model3d/texture/reproject/TextureReprojectionWorker'
import styles from '../ModelTaskWorkspace.module.css'

export interface TextureReprojectionView {
  readonly scope: string
  readonly basis: object
  readonly media: object
  readonly port: ReprojectPort
  readonly source: ModelUvChannel
  readonly target: ModelUvChannel
  readonly sourceKey: string
  readonly targetKey: string
  readonly width: number
  readonly height: number
  readonly result: TextureReprojectionResult
}

/** Prepare, cancel and publish one detached UV transfer preview. Changes to
 * the sampled model, UV choice or image snapshot obsolete the worker. */
export function ModelTextureReprojectionControls({ scope, basis, media, source, channels, port, disabled, capture, onPreview }: {
  scope: string
  basis: object
  media: object
  source: ModelUvChannel
  channels: readonly ModelUvChannel[]
  port: ReprojectPort
  disabled: boolean
  capture(channel: ModelUvChannel, mipLevel?: number): TextureReprojectionRequest
  onPreview(view?: TextureReprojectionView): void
}) {
  const [choice, setChoice] = useState('')
  const [mipLevel, setMipLevel] = useState<number>()
  const target = channels.find(channel => channel.id === choice && channel.id !== source.id)
  const input = useMemo(() => ({ scope, basis, media, port, sourceId: source.id, targetId: target?.id, mipLevel, disabled }),
    [scope, basis, media, port, source.id, target?.id, mipLevel, disabled])
  const pending = useRef<AbortController | undefined>(undefined)
  const current = useRef(input)
  current.current = input
  const [state, setState] = useState<{ input: typeof input; busy?: boolean; error?: string }>()
  const stateForInput = state?.input === input ? state : undefined
  useEffect(() => () => { pending.current?.abort(); pending.current = undefined }, [input])

  /** Only the captured live owner may present the worker's result. */
  const preview = async () => {
    if (!target || disabled || pending.current) return
    const job = new AbortController()
    pending.current = job
    setState({ input, busy: true })
    onPreview()
    try {
      const request = capture(target, mipLevel)
      const result = await textureReprojectionWorker.execute(request, job.signal)
      if (job.signal.aborted || current.current !== input) return
      const { width, height, sourceKey, targetKey } = request
      onPreview({ scope, basis, media, port, source, target, width, height, sourceKey, targetKey, result })
      setState({ input })
    } catch (failure) {
      if (!job.signal.aborted && current.current === input)
        setState({ input, error: failure instanceof Error ? failure.message : String(failure) })
    } finally {
      if (pending.current === job) pending.current = undefined
    }
  }
  return <details className={styles.section} aria-label="Texture Reprojection">
    <summary>Texture Reprojection</summary>
    <p className={styles.muted}>Source UV · {source.name}</p>
    <label className={styles.field}>Destination UV channel
      <select value={target?.id ?? ''} disabled={disabled} onChange={event => {
        pending.current?.abort()
        pending.current = undefined
        setChoice(event.target.value)
        onPreview()
      }}>
        <option value="">Choose UV channel</option>
        {channels.filter(channel => channel.id !== source.id).map(channel =>
          <option key={channel.id} value={channel.id}>{channel.name}</option>)}
      </select>
    </label>
    <label className={styles.field}>Mip padding target
      <select value={mipLevel ?? ''} disabled={disabled} onChange={event => {
        pending.current?.abort()
        pending.current = undefined
        setMipLevel(event.target.value === '' ? undefined : Number(event.target.value))
        onPreview()
      }}>
        <option value="">Linear sampling</option>
        {[0, 1, 2, 3].map(level => <option value={level} key={level}>Trilinear · mip {level}</option>)}
      </select>
    </label>
    <div className={styles.uvActions}>
      <button type="button" className={styles.listButton} disabled={!target || disabled || stateForInput?.busy}
        onClick={preview}>Preview reprojection</button>
      {stateForInput?.busy && <button type="button" className={styles.listButton} onClick={() => {
        pending.current?.abort()
        pending.current = undefined
        setState({ input })
      }}>Cancel reprojection preview</button>}
    </div>
    {stateForInput?.busy && <p role="status">Reprojecting texture…</p>}
    {stateForInput?.error && <p role="alert">{stateForInput.error}</p>}
  </details>
}

/** Present destination pixels outside history until Apply. Ambiguous
 * destination interiors require repair before publishing. */
export function ModelTextureReprojectionPreview({ view, onApply, onCancel }: {
  view: TextureReprojectionView
  onApply(): void
  onCancel(): void
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { width, height, source, target, result } = view
  useEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(result.pixels, width, height), 0, 0)
  }, [width, height, result])
  return <section aria-label="Texture reprojection preview" className={styles.preview}>
    <div className={styles.previewBar}>
      <strong>{source.name} → {target.name}</strong>
      <button type="button" className={styles.listButton} disabled={result.overlaps > 0} onClick={onApply}>Apply reprojected copy</button>
      <button type="button" className={styles.listButton} onClick={onCancel}>Cancel reprojection</button>
    </div>
    <div className={styles.previewStage}>
      <canvas ref={canvas} width={width} height={height} role="img" aria-label="Reprojected texture pixels" />
    </div>
    <div className={styles.previewFooter}>
      {result.overlaps ? <span role="alert">{result.overlaps} overlapping destination texels. Separate the UV islands before applying.</span>
        : <span>{result.covered} covered texels</span>}
      {result.mip && <span>Mip {result.mip.sampledLevel} · {result.mip.requiredBorder} px padding</span>}
      <span>{width} × {height} px</span>
    </div>
  </section>
}
