'use client'

import { useRef } from 'react'
import type { RenderDeliveryFormat } from '@/components/desktop/desktopRender'
import { deliveryKind } from '@/lib/model3d/render/deliverySource'
import { VideoFields,type useVideoFields } from '@/components/export/VideoFields'
import styles from './ModelRenderWorkspace.module.css'

/** Show only decisions relevant to the chosen delivery. A disabled RAW
 * choice documents why a stored output cannot be recovered from its PNG. */
export function DeliveryFields({format,change,raw,disabled,video}:{
  format:RenderDeliveryFormat; change(value:RenderDeliveryFormat):void; raw?:boolean; disabled?:boolean; video:ReturnType<typeof useVideoFields>
}) {
  const kind=deliveryKind(format)
  const previous=useRef<Record<string,RenderDeliveryFormat>>({still:'png',sequence:'sequence',video:'mp4'})
  /** Restore the previous choice for each output type without modifying a clip. */
  const switchKind=(next:string)=>{
    previous.current[kind]=format
    const restored=previous.current[next]
    change(restored==='raw'&&!raw?'png':restored)
  }
  return <>
    <label className={styles.field}>Output type
      <select value={kind} disabled={disabled} onChange={e=>switchKind(e.target.value)}>
        <option value="still">Current Frame</option>
        <option value="sequence">Image Sequence</option>
        <option value="video">Video</option>
      </select>
    </label>
    {kind==='video'?<VideoFields format={format} change={change} video={video} disabled={disabled} />:
    <label className={styles.field}>Delivery format
      <select disabled={disabled} value={format} onChange={e=>change(e.target.value as RenderDeliveryFormat)}>
        {kind==='still' && <>
          <option value="png">PNG</option>
          {raw!==undefined && <>
            <option value="jpeg">JPEG</option><option value="webp">WebP</option>
            <option value="raw" disabled={!raw}>RAW · RGBA32F</option>
          </>}
        </>}
        {kind==='sequence' && <><option value="sequence">PNG sequence · ZIP</option><option value="folder">PNG sequence · Folder</option></>}
      </select>
    </label>}
  </>
}
