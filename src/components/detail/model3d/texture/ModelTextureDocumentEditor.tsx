'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ImageEditorWorkspace, type ImageTextureBinding } from '@/components/imageEditor/ImageEditorWorkspace'
import { editImageDocument, imageId, newImageDocument, type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { imageDocumentFromAsset } from '@/lib/asset/imageDocument/sceneAdapter'
import type { Asset } from '@/lib/asset/types'
import type { ModelResourceLookup, ModelViewCamera } from '@/lib/model3d/inspection/types'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import { orbitCamera } from '@/lib/model3d/source/cameraGesture'
import { zoomCamera } from '@/lib/model3d/inspection/cameraNavigation'
import { writeModelTextureSet, type ModelTextureSet } from '@/lib/model3d/texture/modelTextureSets'
import type { TextureFaceIdDomain } from '@/lib/model3d/texture/textureFaceIds'
import styles from './ModelTextureDocumentEditor.module.css'

const previewAssetId = '__draft_base_color__'

interface TextureDocumentEditorOptions {
  name: string
  set: ModelTextureSet
  data: Model3DData
  resource: Model3DResource
  lookup: ModelResourceLookup
  camera: ModelViewCamera
  seed?: Asset
  assets: Asset[]
  uvGuide: string
  partialGuide?: boolean
  assertCurrent?: () => void
  onApply: ImageTextureBinding['onApply']
}

interface CompositeFrame {
  canvas: HTMLCanvasElement
  revision: number
}

/** Project exact slot triangles in U-right and image Y-down coordinates. The
 * overlay clips at tile 1001 and is separate from exported paint pixels. */
export function textureDocumentUvGuide(domain?: TextureFaceIdDomain): string {
  return domain?.triangles.map(({ uv }) => (
    `${uv.map(([u, v], index) => `${index ? 'L' : 'M'}${u.toFixed(6)},${(1 - v).toFixed(6)}`).join('')}Z`
  )).join('') ?? ''
}

/** Start from the bound document, a project bitmap, or a neutral opaque image
 * that preserves the material color tint. Image Mode limits each axis to 2048. */
function openTextureDocument(name: string, resolution: readonly [number, number], seed: Asset | undefined, assets: Asset[]): ImageDocumentSnapshot {
  if (seed) return imageDocumentFromAsset(seed, assets)
  const scale = Math.min(1, 2048 / Math.max(...resolution))
  const [width, height] = resolution.map(value => Math.max(1, Math.round(value * scale)))
  const document = newImageDocument(width, height, `${name} · Base Color`.slice(0, 200))
  return {
    document: editImageDocument(document, { kind: 'operation', id: document.layers[0].id, frame: document.frames[0], mask: false,
      operation: { kind: 'fill', id: imageId(), mode: 'paint', color: '#ffffff', opacity: 1 } }),
    assets: [],
  }
}

/** Host the common image editor. Its composite stays view-local and replaces
 * only the captured slot in a detached model. Apply delegates one source CAS
 * to the owning model draft while the workspace still holds all image leases. */
export function ModelTextureDocumentEditor({ options, onClose }: { options: TextureDocumentEditorOptions; onClose(): void }) {
  const [initial] = useState(() => openTextureDocument(options.name, options.set.resolution, options.seed, options.assets))
  const [frame, setFrame] = useState<CompositeFrame>()
  const onComposite = useCallback((canvas: HTMLCanvasElement) => {
    setFrame(previous => ({ canvas, revision: (previous?.revision ?? 0) + 1 }))
  }, [])
  return <ImageEditorWorkspace initial={initial} onClose={onClose} binding={{
    name: `${options.name} · Base Color`, uvGuide: options.uvGuide, partialGuide: options.partialGuide,
    assertCurrent: options.assertCurrent, onApply: options.onApply, onComposite,
    preview: <TextureDocumentPreview options={options} frame={frame} />,
  }} />
}

/** Synchronously draw the normal model backend into an owned presentation
 * canvas. Each revision invalidates a borrowed live sampler between strokes.
 * Camera gestures affect this preview only. */
function TextureDocumentPreview({ options, frame }: { options: TextureDocumentEditorOptions; frame?: CompositeFrame }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pointer = useRef<{ id: number; x: number; y: number; camera: ModelViewCamera } | undefined>(undefined)
  const [camera, setCamera] = useState(options.camera)
  const [size, setSize] = useState({ width: 1, height: 1 })
  const { data, set, lookup, resource } = options
  const draft = useMemo(() => writeModelTextureSet(data, set.assignment, { ...set, baseColorDocument: previewAssetId, reprojections: set.reprojections?.filter(record => record.port !== 'map') }), [data, set])
  useEffect(() => {
    const target = canvas.current
    if (!target) return
    const observer = new ResizeObserver(([entry]) => setSize({
      width: Math.max(1, Math.round(entry.contentRect.width)), height: Math.max(1, Math.round(entry.contentRect.height)),
    }))
    observer.observe(target)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    const imageForAsset = Object.assign(
      (id: string) => id === previewAssetId ? frame?.canvas : lookup.imageForAsset?.(id),
      { revision: (id: string) => id === previewAssetId ? frame?.revision : lookup.imageForAsset?.revision?.(id) },
    )
    const resources = Object.assign((id: string) => lookup(id), { imageForAsset })
    context.clearRect(0, 0, size.width, size.height)
    resource.draw(context, frame ? draft : data, size.width, size.height, resources, { camera, showGrid: false })
  }, [camera, data, draft, frame, lookup, resource, size])
  return <section className={styles.preview} aria-label="Live model preview">
    <div className={styles.header}><span>3D Preview</span>
      <button type="button" onClick={() => setCamera(options.camera)}>Reset view</button>
    </div>
    <canvas ref={canvas} className={styles.canvas} width={size.width} height={size.height} aria-label="Live Base Color model"
      onPointerDown={event => {
        if (event.button !== 0) return
        pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, camera }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={event => {
        const active = pointer.current
        if (active?.id === event.pointerId) setCamera(orbitCamera(active.camera, event.clientX - active.x, event.clientY - active.y))
      }}
      onLostPointerCapture={() => { pointer.current = undefined }}
      onWheel={event => setCamera(current => zoomCamera(current, Math.exp(-event.deltaY * .001)))} />
  </section>
}
