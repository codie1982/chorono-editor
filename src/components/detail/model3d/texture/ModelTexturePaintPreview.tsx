'use client'

import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import type { MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import type { ModelTextureSet } from '@/lib/model3d/texture/modelTextureSets'
import { MAX_TEXTURE_STROKE_POINTS, type TextureBrush, type ImageTextureStroke, type TextureStrokePoint } from '@/lib/model3d/texture/textureLayerSource'
import { textureLayerWorker } from '@/lib/model3d/texture/TextureLayerWorkerClient'
import styles from '../ModelTaskWorkspace.module.css'
import { modelTexturePressure } from './modelTexturePointer'
import type { UvPoint } from '@/lib/model3d/uv/modelUvChannels'

type PaintOwner = {
  readonly id: string
  /** Source snapshot identity. A replacement cancels an in-flight gesture. */
  readonly basis: object
  readonly brush: TextureBrush
  commit(stroke: ImageTextureStroke): void
  report(message: string): void
}

/** Keep image sampling and pointer capture at the platform boundary. The
 * raster worker only receives a detached pixel copy and immutable source.
 * The preview owns the canvas and each gesture, but borrows the linked image. */
export function ModelTexturePaintPreview({ set, port, tile, resolution, linked, paint }: {
  set: ModelTextureSet
  port: MaterialTexturePortId
  tile: number
  resolution: UvPoint
  linked?: { name?: string; image?: HTMLImageElement }
  paint?: PaintOwner
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const gesture = useRef<PointerGestureSession>()
  const [trace, setTrace] = useState<readonly TextureStrokePoint[]>([])
  const [status, setStatus] = useState('Compositing texture…')
  const [error, setError] = useState(false)
  const [sourceWidth, sourceHeight] = resolution
  const scale = Math.min(1, 512 / Math.max(sourceWidth, sourceHeight))
  const width = Math.max(1, Math.round(sourceWidth * scale)), height = Math.max(1, Math.round(sourceHeight * scale))
  const layers = set.layers
  const image = linked?.image, linkName = linked?.name
  const label = MODEL_TEXTURE_INPUTS.find(([id]) => id === port)![1]

  useEffect(() => {
    const surface = canvas.current
    if (!surface) return
    const context = surface.getContext('2d')
    if (!context) { setError(true); setStatus('Texture preview canvas is unavailable.'); return }
    if (linkName && !image?.naturalWidth) {
      context.clearRect(0, 0, width, height)
      setError(false); setStatus('Loading Texture Set source…')
      return
    }
    const job = new AbortController()
    setStatus('Compositing texture…'); setError(false)
    void (async () => {
      try {
        const source = image?.naturalWidth ? readTexturePixels(image, width, height) : undefined
        const result = await textureLayerWorker.execute({ port, width, height, tile, source, layers: layers ?? [] }, job.signal)
        if (!job.signal.aborted) { context.putImageData(new ImageData(result, width, height), 0, 0); setStatus('') }
      } catch (failure) {
        if (!job.signal.aborted) { setError(true); setStatus(failure instanceof Error ? failure.message : String(failure)) }
      }
    })()
    return () => job.abort()
  }, [layers, port, tile, width, height, image, linkName])

  useLayoutEffect(() => {
    setTrace([])
    return () => { gesture.current?.dispose(); gesture.current = undefined }
  }, [paint?.id, paint?.basis, width, height])

  /** Borrow one primary pointer until release or cancellation. A stroke
   * snapshots settings and resolution and commits one private draft edit. */
  const start = (event: PointerEvent<HTMLCanvasElement>) => {
    if (!paint || event.button !== 0 || !event.isPrimary) return
    event.preventDefault()
    gesture.current?.dispose()
    const canvas = event.currentTarget, rect = canvas.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const points: TextureStrokePoint[] = []
    const append = (sample: PointerGestureSample, release = false) => {
      const previous = points.at(-1)
      const u = clampUnit((sample.clientX - rect.left) / rect.width)
      const v = clampUnit(1 - (sample.clientY - rect.top) / rect.height)
      const pressure = modelTexturePressure(sample, previous?.[2], release)
      if (previous && previous[0] === u && previous[1] === v && previous[2] === pressure) return
      if (points.length === MAX_TEXTURE_STROKE_POINTS)
        throw new Error('Texture stroke has too many samples. Use a shorter stroke.')
      points.push([u, v, pressure])
      setTrace(points.slice())
    }
    const clear = () => { gesture.current = undefined; setTrace([]) }
    append(event)
    gesture.current = new PointerGestureSession({
      eventTarget: window,
      move: append,
      up: sample => { append(sample, true); clear(); paint.commit({ ...paint.brush, resolution, ...(tile === 1001 ? {} : { tile }), points }) },
      cancel: clear,
      error: failure => paint.report(failure instanceof Error ? failure.message : String(failure)),
    }, { currentTarget: canvas, pointerId: event.pointerId, pointerType: event.pointerType, button: event.button })
  }

  // During a gesture the line marks the footprint; only the worker evaluates
  // real flow, erasing and channel blending on the committed stroke.
  const path = trace.map(([u, v]) => `${u * sourceWidth},${(1 - v) * sourceHeight}`)
  const brushColor = paint?.brush.operation === 'erase' ? '#bdd3e9' : typeof paint?.brush.value === 'string'
    ? paint.brush.value : '#bdd3e9'
  return <section aria-label="Texture preview" className={styles.preview}>
    <div className={styles.previewBar}><strong>{label}</strong><span className={styles.muted}>Texture Set layers</span></div>
    <div className={styles.previewStage} aria-busy={!error && !!status}>
      <div className={styles.textureSurface} style={{ width: `min(100cqw, calc(100cqh * ${width / height}), 480px)`, aspectRatio: `${width} / ${height}` }}>
        <canvas ref={canvas} width={width} height={height} role="img" aria-label="Layered texture preview"
          className={paint ? styles.texturePaintEnabled : undefined} onPointerDown={start} />
        {path.length > 0 && paint && <svg viewBox={`0 0 ${sourceWidth} ${sourceHeight}`} preserveAspectRatio="none" aria-hidden="true">
          <polyline points={path.length === 1 ? `${path[0]} ${path[0]}` : path.join(' ')} stroke={brushColor}
            strokeWidth={paint.brush.diameter} fill="none" strokeLinecap="round" strokeLinejoin="round" opacity=".55" />
        </svg>}
        {error && <p className={styles.texturePreviewError} role="alert">{status}</p>}
      </div>
    </div>
    <div className={styles.previewFooter} role="status">{status || `${sourceWidth} × ${sourceHeight} px · Tile ${tile}`}</div>
  </section>
}

/** Normalize a client coordinate or a pen reading to the drawable tile. */
function clampUnit(value: number): number {
  return Math.max(0, Math.min(1, value))
}

/** Copy a borrowed decoded image into one caller-owned preview-sized buffer. */
function readTexturePixels(image: HTMLImageElement, width: number, height: number): Uint8ClampedArray {
  const surface = document.createElement('canvas')
  surface.width = width; surface.height = height
  const context = surface.getContext('2d')!
  context.drawImage(image, 0, 0, width, height)
  return context.getImageData(0, 0, width, height).data
}
