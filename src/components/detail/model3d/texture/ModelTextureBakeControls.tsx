'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ModelBakeSourceChoice } from '@/lib/model3d/inspection/modelBakeSources'
import type { ModelResourceLookup, ModelUvFaceTarget } from '@/lib/model3d/inspection/types'
import { textureBakePreviewWorker } from '@/lib/model3d/texture/bake/TextureBakePreviewWorker'
import { MAX_BAKE_DISTANCE, MAX_BAKE_PREVIEW_SIDE, type TextureBakeMeshes, type TextureBakePreview } from '@/lib/model3d/texture/bake/textureBakeSource'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'
import { ModelNumber } from '../ModelNumber'
import styles from '../ModelTaskWorkspace.module.css'

export interface ModelBakePreviewView {
  readonly basis: object
  readonly lookup: ModelResourceLookup
  readonly scope: string
  readonly tile: number
  readonly width: number
  readonly height: number
  readonly sourceName: string
  readonly result: TextureBakePreview
}

/** View-local cage preparation and diagnostic display. Snapshots are taken on
 * Preview, not while editing numbers. The worker is cancelled when inputs
 * change or the inspector closes. Stale results cannot replace the current job. */
export function ModelTextureBakeControls({ sources, basis, lookup, scope, tile, resolution, disabled, capture, onPreview }: {
  sources: readonly ModelBakeSourceChoice[]
  basis: object
  lookup: ModelResourceLookup
  scope: string
  tile: number
  resolution: UvPoint
  disabled: boolean
  capture(source: ModelUvFaceTarget): TextureBakeMeshes
  onPreview(value?: ModelBakePreviewView): void
}) {
  const [chosen, setChosen] = useState('')
  const [outward, setOutward] = useState(.1)
  const [inward, setInward] = useState(.1)
  const source = sources.find(item => item.id === chosen)
  const [resX, resY] = resolution
  const fit = Math.min(1, MAX_BAKE_PREVIEW_SIDE / Math.max(resX, resY))
  const width = Math.max(1, Math.round(resX * fit)), height = Math.max(1, Math.round(resY * fit))
  const input = useMemo(() => ({ basis, lookup, tile, width, height, outward, inward, sourceId: source?.id, disabled }),
    [basis, lookup, tile, width, height, outward, inward, source?.id, disabled])
  const latest = useRef(input)
  latest.current = input
  const current = useRef<AbortController | undefined>(undefined)
  const [state, setState] = useState<{ input: typeof input; busy?: boolean; ready?: boolean; message?: string }>()
  const data = state?.input === input ? state : undefined
  useEffect(() => () => {
    current.current?.abort()
    current.current = undefined
  }, [input])

  /** Admit only the current owner and its detached result after solving. */
  async function preview() {
    if (!source || disabled || outward + inward <= 0) return
    current.current?.abort()
    const job = new AbortController()
    current.current = job
    onPreview()
    setState({ input, busy: true })
    try {
      const meshes = capture(source.mesh)
      const result = await textureBakePreviewWorker.execute({ ...meshes, tile, width, height, outward, inward }, job.signal)
      if (current.current === job && latest.current === input) {
        setState({ input, ready: true })
        onPreview({ basis, lookup, scope, tile, width, height, sourceName: source.label, result })
      }
    } catch (error) {
      if (!job.signal.aborted && current.current === job && latest.current === input)
        setState({ input, message: error instanceof Error ? error.message : String(error) })
    } finally {
      if (current.current === job) current.current = undefined
    }
  }

  return <details className={styles.section} aria-label="Texture Bake">
    <summary>Texture Bake</summary>
    <label className={styles.field}>Bake source mesh
      <select value={source?.id ?? ''} onChange={event => { onPreview(); setChosen(event.target.value) }} disabled={disabled}>
        <option value="">Choose high mesh</option>
        {sources.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
      </select>
    </label>
    <ModelNumber label="Cage outward distance" value={outward} min={0} max={MAX_BAKE_DISTANCE} step={.01}
      disabled={disabled} onChange={value => { onPreview(); setOutward(value) }} />
    <ModelNumber label="Cage inward distance" value={inward} min={0} max={MAX_BAKE_DISTANCE} step={.01}
      disabled={disabled} onChange={value => { onPreview(); setInward(value) }} />
    <div className={styles.uvActions}>
      <button type="button" className={styles.listButton} disabled={disabled || !source || outward + inward <= 0 || data?.busy}
        onClick={preview}>Preview bake cage</button>
      {data?.busy && <button type="button" className={styles.listButton} onClick={() => {
        current.current?.abort()
        current.current = undefined
        setState({ input, message: 'Bake preview cancelled.' })
      }}>Cancel bake preview</button>}
    </div>
    {data?.busy && <p role="status">Tracing cage rays…</p>}
    {data?.ready && <p role="status">Diagnostics ready in Texture Preview.</p>}
    {data?.message && <p role="status">{data.message}</p>}
    {!sources.length && <p className={styles.muted}>Add a separate high mesh to the scene.</p>}
  </details>
}


/** Draw the current cage's diagnostic bytes alongside the model. */
export function ModelTextureBakePreview({ view, onClose }: { view: ModelBakePreviewView; onClose(): void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { result, width, height, tile } = view
  useEffect(() => {
    canvas.current?.getContext('2d')?.putImageData(new ImageData(result.pixels, width, height), 0, 0)
  }, [result, width, height])
  return <section aria-label="Texture bake preview" className={styles.preview}>
    <div className={styles.previewBar}>
      <strong>Bake cage diagnostics · {view.sourceName}</strong>
      <button type="button" className={styles.listButton} onClick={onClose}>Return to texture</button>
    </div>
    <div className={styles.previewStage}>
      <canvas ref={canvas} width={width} height={height} role="img" aria-label="Bake cage diagnostics" />
    </div>
    <div className={styles.previewFooter}>
      <ul aria-label="Bake diagnostic counts" role="status" className={styles.list}>
        <li>Hit {result.counts.hit}</li><li>Miss {result.counts.miss}</li>
        <li>Multiple surfaces {result.counts.multiple}</li><li>Overlapping UV {result.counts.uvOverlap}</li>
        <li>Degenerate UV faces {result.degenerateFaces}</li>
      </ul>
      <span>Tile {tile} · {width} × {height} px</span>
    </div>
  </section>
}
