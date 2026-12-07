'use client'

import { useEffect, useRef, useState } from 'react'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelResourceLookup } from '@/lib/model3d/inspection/types'
import { activeSceneCamera, updateSceneObject, type ModelSceneCamera } from '@/lib/model3d/source/modelSceneObjects'

interface CameraPreviewProps {
  camera: ModelSceneCamera
  data: Model3DData
  resource?: Model3DResource
  lookup: ModelResourceLookup
  aspect: number
  compact?: boolean
}

/** Render visible preview cards from the source camera and sampled pose.
 * The linked renderer owns its GPU resources. Stop queued drawing on
 * unmount or changed scene and release the canvas backing store with the card. */
function CameraPreview({ camera, data, resource, lookup, aspect, compact }: CameraPreviewProps) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [visible, setVisible] = useState(false)
  const [failed, setFailed] = useState(false)
  const width = Math.max(1, Math.round(144 * Math.min(1, aspect)))
  const height = Math.max(1, Math.round(144 * Math.min(1, 1 / aspect)))
  useEffect(() => {
    if (!canvas.current) return
    const Observer = canvas.current.ownerDocument.defaultView?.IntersectionObserver
    if (!Observer) { setVisible(true); return }
    const observer = new Observer(([entry]) => setVisible(entry.isIntersecting))
    observer.observe(canvas.current)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    const owner = canvas.current?.ownerDocument.defaultView
    const context = canvas.current?.getContext('2d')
    if (!owner || !context || !resource || !visible) return
    const frame = owner.requestAnimationFrame(() => {
      context.clearRect(0, 0, width, height)
      try {
        const previewData = camera.renderable === false ? updateSceneObject(data, camera.id, object => ({ ...object, renderable: true })) : data
        resource.draw(context, { ...previewData, boxView: { kind: 'scene-camera', cameraId: camera.id } }, width, height, lookup, undefined, !compact)
        setFailed(false)
      } catch { setFailed(true) }
    })
    return () => owner.cancelAnimationFrame(frame)
  }, [resource, data, lookup, visible, camera.id, camera.renderable, width, height, compact])
  return <span className="relative grid aspect-video w-full place-items-center overflow-hidden rounded bg-slate-950">
    <canvas ref={canvas} width={width} height={height} className="absolute inset-0 h-full w-full object-contain" aria-hidden="true" />
    {failed && <span className="absolute inset-0 grid place-items-center bg-slate-950 text-slate-400">Preview unavailable</span>}
  </span>
}

/** Select the inspection pane's source camera. Render camera is a distinct
 * authored property and is displayed as status here. */
export function ModelCameraStrip({ cameras, data, resource, lookup, active, aspect, onCamera, onAdd, description, compact }: Omit<CameraPreviewProps, 'camera'> & {
  cameras: readonly ModelSceneCamera[]; active?: string; onCamera(id: string): void; onAdd(): void; description?: string
}) {
  const renderCameraId = activeSceneCamera(data)?.id
  return <aside aria-label="Scene camera previews" className="flex w-[clamp(86px,25%,128px)] shrink-0 flex-col gap-2 overflow-y-auto border-l border-slate-700 bg-[#101b2d] p-2 text-[11px] text-slate-100">
    <h3 className="font-medium">Cameras</h3>
    {cameras.map(camera => <button key={camera.id} type="button" aria-label={`View from ${camera.name}`} title={camera.name}
      aria-pressed={active === camera.id} onClick={() => onCamera(camera.id)}
      className="grid min-w-0 gap-0.5 rounded border border-slate-600 p-1 text-left hover:bg-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-300 aria-pressed:border-sky-300 aria-pressed:bg-sky-950">
      <CameraPreview camera={camera} data={data} resource={resource} lookup={lookup} aspect={aspect} compact={compact} />
      <span className="truncate">{camera.name}</span>
      {renderCameraId === camera.id && <span className="text-slate-300">Render camera</span>}
    </button>)}
    {!cameras.length && <button type="button" disabled={!!description} title={description}
      className="rounded border border-slate-600 px-1 py-2 hover:bg-slate-700 disabled:opacity-50" onClick={onAdd}>Create Camera from View</button>}
  </aside>
}
