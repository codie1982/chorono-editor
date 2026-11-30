'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import type { Asset } from '@/lib/asset/types'
import { editorResourceBudget } from '@/lib/resources/budget'
import { createMeshBakeAsset, encodedMeshBakeAsset } from '@/lib/model3d/texture/bake/createMeshBakeAsset'
import { textureBakeOutputWorker } from '@/lib/model3d/texture/bake/TextureBakeOutputWorker'
import { requireBakeOutputBytes, type TextureBakeOutputRequest } from '@/lib/model3d/texture/bake/textureBakeOutput'
import type { ModelBakeSourceChoice } from '@/lib/model3d/inspection/modelBakeSources'
import type { ModelResourceLookup, ModelUvFaceTarget } from '@/lib/model3d/inspection/types'
import { textureBakePreviewWorker } from '@/lib/model3d/texture/bake/TextureBakePreviewWorker'
import { MAX_AO_BAKE_SIDE, MAX_BAKE_DISTANCE, MAX_BAKE_NORMAL_SIDE, MAX_BAKE_PREVIEW_SIDE, MIN_AO_RADIUS, type BakeHitCounts, type MeshBakeMode, type TextureBakeMeshes, type TextureBakePreview } from '@/lib/model3d/texture/bake/textureBakeSource'
import { fitTexturePreview } from '@/lib/model3d/texture/textureStackAtlas'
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
  readonly targetKey?: string
  readonly outward: number
  readonly inward: number
  readonly aoRadius?: number
  readonly result: TextureBakePreview
  readonly output?: TextureBakeOutputRequest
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
  capture(source: ModelUvFaceTarget, mode?: MeshBakeMode): TextureBakeMeshes
  onPreview(value?: ModelBakePreviewView): void
}) {
  const [chosen, setChosen] = useState('')
  const [outward, setOutward] = useState(.1)
  const [inward, setInward] = useState(.1)
  const [aoRadius, setAoRadius] = useState(.25)
  const source = sources.find(item => item.id === chosen)
  const [resX, resY] = resolution
  const input = useMemo(() => ({ basis, lookup, tile, resX, resY, outward, inward, aoRadius, sourceId: source?.id, disabled }),
    [basis, lookup, tile, resX, resY, outward, inward, aoRadius, source?.id, disabled])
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
  async function preview(mode?: MeshBakeMode) {
    if (!source || disabled || outward + inward <= 0) return
    current.current?.abort()
    const job = new AbortController()
    current.current = job
    onPreview()
    setState({ input, busy: true })
    try {
      const cap = mode === 'normal' ? MAX_BAKE_NORMAL_SIDE : mode === 'ao' ? MAX_AO_BAKE_SIDE : MAX_BAKE_PREVIEW_SIDE
      const [width, height] = fitTexturePreview([resX, resY], cap, cap)
      const meshes = capture(source.mesh, mode)
      const radius = mode === 'ao' ? aoRadius : undefined
      const result = await textureBakePreviewWorker.execute({ ...meshes, mode, aoRadius: radius,
        tile, width, height, outward, inward }, job.signal)
      if (current.current === job && latest.current === input) {
        setState({ input, ready: true })
        onPreview({ basis, lookup, scope, tile, width, height, sourceName: source.label, targetKey: meshes.targetKey, outward, inward, aoRadius: radius, result,
          output: mode ? { ...meshes, mode, tile, width: resX, height: resY, outward, inward, aoRadius: radius } : undefined })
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
    <ModelNumber label="AO distance" value={aoRadius} min={MIN_AO_RADIUS} max={MAX_BAKE_DISTANCE} step={.01}
      disabled={disabled} onChange={value => { onPreview(); setAoRadius(value) }} />
    <div className={styles.uvActions}>
      <button type="button" className={styles.listButton} disabled={disabled || !source || outward + inward <= 0 || data?.busy}
        onClick={() => preview()}>Preview bake cage</button>
      <button type="button" className={styles.listButton} disabled={disabled || !source || outward + inward <= 0 || data?.busy}
        onClick={() => preview('normal')}>Bake normal map</button>
      <button type="button" className={styles.listButton} disabled={disabled || !source || outward + inward <= 0 || data?.busy}
        onClick={() => preview('ao')}>Bake AO map</button>
      {data?.busy && <button type="button" className={styles.listButton} onClick={() => {
        current.current?.abort()
        current.current = undefined
        setState({ input, message: 'Bake preview cancelled.' })
      }}>Cancel bake preview</button>}
    </div>
    {data?.busy && <p role="status">Tracing cage rays…</p>}
    {data?.ready && <p role="status">Bake result ready in Texture Preview.</p>}
    {data?.message && <p role="status">{data.message}</p>}
    {!sources.length && <p className={styles.muted}>Add a separate high mesh to the scene.</p>}
  </details>
}


export interface AppliedMeshBake {
  readonly asset: Asset
  readonly width: number
  readonly height: number
  readonly counts: BakeHitCounts
}

/** Draw the fast preview and publish a complete PNG only after the exact
 * output dimensions have been traced and encoded. View changes abort jobs. */
export function ModelTextureBakePreview({ view, targetName, onApply, onClose }: {
  view: ModelBakePreviewView
  targetName: string
  onApply(output: AppliedMeshBake): void
  onClose(): void
}) {
  const [diagnostics, setDiagnostics] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const { result, width, height, tile, output } = view
  const outputJob = useRef<AbortController>()
  const [progress, setProgress] = useState<number>()
  const [error, setError] = useState<string>()
  useEffect(() => () => { outputJob.current?.abort(); outputJob.current = undefined }, [view])
  const map = result.normalPixels ?? result.aoPixels
  const mapLabel = result.aoPixels ? 'AO' : 'normal'
  const showingMap = !!map && !diagnostics
  useEffect(() => {
    const pixels = showingMap && map ? map : result.pixels
    canvas.current?.getContext('2d')?.putImageData(new ImageData(pixels, width, height), 0, 0)
  }, [result, width, height, showingMap, map])
  /** Apply the already exact preview or queue an independently budgeted bake. */
  const apply = async () => {
    if (!output || !map || outputJob.current || !result.counts.hit) return
    setError(undefined)
    const name = `${targetName}-${output.mode}-${tile}`
    if (output.width === width && output.height === height) {
      try { onApply({ asset: createMeshBakeAsset(output.mode, map, width, height, name), width, height, counts: result.counts }) }
      catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
      return
    }
    const controller = new AbortController()
    outputJob.current = controller
    let storage: ReturnType<typeof editorResourceBudget.reserve> = null
    try {
      const bytes = requireBakeOutputBytes(output.width, output.height)
      // Admit the canvas, encoder and transferred PNG before starting the worker.
      storage = editorResourceBudget.reserve('scratch', bytes * 3 + 16 * 1024 ** 2)
      if (!storage) throw new Error('Full-resolution bake exceeds the available image memory budget.')
      setProgress(0)
      const baked = await textureBakeOutputWorker.execute(output, controller.signal, { onProgress: setProgress })
      if (!controller.signal.aborted && outputJob.current === controller) {
        const { width, height, mode } = output
        onApply({ asset: encodedMeshBakeAsset(mode, baked.url, width, height, name), width, height, counts: baked.counts })
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      storage?.release()
      if (outputJob.current === controller) {
        outputJob.current = undefined
        setProgress(undefined)
      }
    }
  }
  return <section aria-label="Texture bake preview" className={styles.preview}>
    <div className={styles.previewBar}>
      <strong>{showingMap ? `Baked ${mapLabel}` : 'Bake cage diagnostics'} · {view.sourceName}</strong>
      {map && <>
        <button type="button" className={styles.listButton} onClick={() => setDiagnostics(value => !value)}>
          {showingMap ? 'Show diagnostics' : `Show ${mapLabel} map`}
        </button>
        <button type="button" className={styles.listButton} disabled={!result.counts.hit || progress !== undefined} onClick={() => void apply()}>Apply baked {mapLabel}</button>
      </>}
      {progress !== undefined && <button type="button" className={styles.listButton} onClick={() => outputJob.current?.abort()}>Cancel full-resolution bake</button>}
      <button type="button" className={styles.listButton} onClick={onClose}>Return to texture</button>
    </div>
    <div className={styles.previewStage}>
      <canvas ref={canvas} width={width} height={height} role="img" aria-label={showingMap ? `Baked ${mapLabel} map` : "Bake cage diagnostics"} />
    </div>
    <div className={styles.previewFooter}>
      <ul aria-label="Bake diagnostic counts" role="status" className={styles.list}>
        <li>Hit {result.counts.hit}</li><li>Miss {result.counts.miss}</li>
        <li>Multiple surfaces {result.counts.multiple}</li><li>Overlapping UV {result.counts.uvOverlap}</li>
        <li>Degenerate UV faces {result.degenerateFaces}</li>
      </ul>
      <span>Tile {tile} · Preview {width} × {height} px{output && ` · Output ${output.width} × ${output.height} px`}</span>
      {progress !== undefined && <p role="status">{progress < 1 ? `Baking full resolution · ${Math.floor(progress * 100)}%` : 'Encoding PNG…'}</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  </section>
}
