import { useEffect, useRef, useState } from 'react'
import { ImageDocumentRenderer, type LayeredImageDocument } from '@/lib/asset/imageDocument'
import styles from './imageEditor.module.css'

/** Paint a small, viewport-admitted layer or mask thumbnail on the real
 * evaluator. Detached rows abort queued or in-flight work. The owning button
 * supplies the accessible name for this decorative canvas. */
export function ImageLayerThumbnail({document,frame,images,layerId,mask=false}:{
  document:LayeredImageDocument
  frame:string
  images:ReadonlyMap<string,CanvasImageSource>
  layerId:string
  mask?:boolean
}){
  const ref=useRef<HTMLCanvasElement>(null)
  const [visible,setVisible]=useState(false)
  useEffect(()=>{
    if(typeof IntersectionObserver==='undefined'){setVisible(true);return}
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting))
    observer.observe(ref.current!)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    if(!visible)return
    const ctx=ref.current!.getContext('2d')
    if(!ctx)return
    const abort=new AbortController()
    const scale=Math.min(24/document.width,24/document.height)
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,24,24)
    ctx.setTransform(scale,0,0,scale,(24-document.width*scale)/2,(24-document.height*scale)/2)
    void new ImageDocumentRenderer().renderLayerThumbnail(ctx,document,frame,images,layerId,mask,abort.signal)
      .catch(()=>{/* The active canvas owns source and budget diagnostics. */})
    return ()=>abort.abort()
  },[document,frame,images,layerId,mask,visible])
  return <canvas ref={ref} width={24} height={24} className={styles.layerThumbnail} aria-hidden="true"/>
}
