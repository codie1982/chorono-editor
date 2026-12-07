'use client'

import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { ImageEditorWorkspace, type ImageTextureBinding } from '@/components/imageEditor/ImageEditorWorkspace'
import type { ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { panCamera, zoomCamera } from '@/lib/model3d/inspection/cameraNavigation'
import type { ModelViewCamera } from '@/lib/model3d/inspection/types'
import type { ModelUvScreenFace } from '@/lib/model3d/inspection/modelUvLayout'
import { orbitCamera } from '@/lib/model3d/source/cameraGesture'
import { ModelUvViewportOverlay, type ModelUvViewportSelection } from '../uv/ModelUvViewportOverlay'
import styles from './ModelTextureDocumentEditor.module.css'

interface CompositeFrame {
  canvas: HTMLCanvasElement
  revision: number
}

/** View-only adapter for one captured model context. A composite is borrowed
 * synchronously from the image editor and may change at the next revision. */
export interface LinkedTexturePreview {
  label: string
  details: string
  camera: ModelViewCamera
  selection?: { value: ModelUvViewportSelection; project(width: number, height: number, camera: ModelViewCamera): readonly ModelUvScreenFace[] }
  draw(context: CanvasRenderingContext2D, width: number, height: number, camera: ModelViewCamera, frame?: CompositeFrame): void
}

interface ModelLinkedTextureEditorProps {
  initial: ImageDocumentSnapshot
  binding: ImageTextureBinding
  preview: LinkedTexturePreview
  onClose(): void
}

/** Present model-bound images through the common paint/composite workspace.
 * The original document binding owns validation, source adoption and Undo. */
export function ModelLinkedTextureEditor({ initial, binding, preview, onClose }: ModelLinkedTextureEditorProps) {
  const [frame, setFrame] = useState<CompositeFrame>()
  const [camera, setCamera] = useState(preview.camera)
  const onComposite = useCallback((canvas: HTMLCanvasElement) => {
    setFrame(previous => ({ canvas, revision: (previous?.revision ?? 0) + 1 }))
  }, [])
  return <ImageEditorWorkspace initial={initial} onClose={onClose} boundWorkspace binding={{
    ...binding, onComposite, preview: <LinkedTexturePreviewCanvas preview={preview} frame={frame} camera={camera} setCamera={setCamera} />,
  }} />
}

/** Own the presentation canvas. Camera state and composited pixels travel with
 * the draft while the panel body is remounted in a different document. */
function LinkedTexturePreviewCanvas({ preview, frame, camera, setCamera }: {
  preview: LinkedTexturePreview; frame?: CompositeFrame; camera: ModelViewCamera
  setCamera: Dispatch<SetStateAction<ModelViewCamera>>
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const pointer = useRef<{ id: number; x: number; y: number; camera: ModelViewCamera; pan: boolean }>()
  const [size, setSize] = useState({ width: 1, height: 1 })
  const [error, setError] = useState<string>()
  const [faces, setFaces] = useState<readonly ModelUvScreenFace[]>([])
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
    context.clearRect(0, 0, size.width, size.height)
    try {
      preview.draw(context, size.width, size.height, camera, frame)
      setFaces(preview.selection?.project(size.width, size.height, camera) ?? [])
      setError(undefined)
    } catch (failure) {
      setFaces([])
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [preview, camera, frame, size])
  return <section className={styles.preview} aria-label="Live model preview">
    <div className={styles.header}>
      <span title={preview.details}><small>{preview.details}</small></span>
      <button type="button" onClick={() => setCamera(preview.camera)}>Reset view</button>
    </div>
    <div className={styles.previewSurface}><canvas ref={canvas} className={styles.canvas} width={size.width} height={size.height} aria-label={preview.label}
      onPointerDown={event => {
        if (event.button !== 0 && event.button !== 1) return
        event.preventDefault()
        pointer.current = { id: event.pointerId, x: event.clientX, y: event.clientY, camera, pan: event.button === 1 || event.shiftKey }
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerMove={event => {
        const active = pointer.current
        if (active?.id !== event.pointerId) return
        const dx = event.clientX - active.x, dy = event.clientY - active.y
        setCamera(active.pan ? panCamera(active.camera, dx, dy, size.height) : orbitCamera(active.camera, dx, dy))
      }}
      onLostPointerCapture={() => { pointer.current = undefined }}
      onWheel={event => setCamera(current => zoomCamera(current, Math.exp(-event.deltaY * .001)))} />
      {preview.selection && <ModelUvViewportOverlay selection={preview.selection.value} faces={faces} width={size.width} height={size.height} />}
    </div>
    {error && <p className={styles.error} role="alert">{error}</p>}
  </section>
}
