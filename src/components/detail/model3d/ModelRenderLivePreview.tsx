'use client'

import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelResourceLookup } from '@/lib/model3d/inspection/types'
import { activeSceneCamera } from '@/lib/model3d/source/modelSceneObjects'
import { defaultModelRealtimeStatus } from '@/lib/model3d/renderSettings/modelRenderSettings'
import styles from './ModelRenderWorkspace.module.css'

const defaultStatus = () => defaultModelRealtimeStatus
const noSubscription = () => () => {}

/** Draw the current playhead from the authored output camera. The preview uses
 * the shared live renderer without inspection tools, gizmos or grid overlays. */
export function ModelRenderLivePreview({ data, resource, lookup, width, height }: {
  data: Model3DData; resource?: Model3DResource; lookup: ModelResourceLookup; width: number; height: number
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  const camera = activeSceneCamera(data)
  const cameraId = camera?.id
  const scale = Math.min(1, 1280 / Math.max(width, height))
  const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale))
  const engine = useSyncExternalStore(resource?.subscribeRealtime ?? noSubscription,
    resource?.realtimeStatus ?? defaultStatus, defaultStatus)
  useEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context || !resource || !cameraId) return
    context.clearRect(0, 0, w, h)
    try {
      resource.draw(context, { ...data, boxView: { kind: 'scene-camera', cameraId } }, w, h, lookup, undefined, true)
      setError('')
    } catch (failure) { setError((failure as Error).message) }
  }, [resource, data, lookup, cameraId, w, h, engine])

  return <section aria-label="Live camera preview" className={styles.preview}>
    <div className={styles.stage}>
      {camera && resource ? <canvas ref={canvas} width={w} height={h} aria-label={`Live preview from ${camera.name}`}
        style={{ width: `min(100cqw, ${100 * width / height}cqh)`, height: 'auto' }} />
        : <p className={styles.muted}>{camera ? 'Preparing 3D scene…' : 'Choose an output camera in Render settings.'}</p>}
    </div>
    {camera && <div className={styles.previewBar}>
      <span>{camera.name}</span><span className={styles.muted}>{width} × {height}</span>
      {error && <p role="alert" className={styles.warning}>{error}</p>}
    </div>}
  </section>
}
