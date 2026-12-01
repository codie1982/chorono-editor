import { useEffect,useRef } from 'react'
import { ImageDocumentRenderer,type LayeredImageDocument,type ImageEdit } from '@/lib/asset/imageDocument'
import styles from './imageEditor.module.css'
/** Small native thumbnail borrows decoded sources; compositor/budgets are the
 * same as main paint/export. Only nearby frames mount thumbnails. */
function Thumbnail({document,frame,images}:{document:LayeredImageDocument;frame:string;images:ReadonlyMap<string,CanvasImageSource>}){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const canvas=ref.current!,c=canvas.getContext('2d')!,controller=new AbortController()
    const scale=Math.min(64/document.width,48/document.height)
    c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,64,48);c.setTransform(scale,0,0,scale,0,0)
    void new ImageDocumentRenderer().renderAsync(c,document,frame,images,undefined,controller.signal)
      .catch(()=>{/* Source decode and admission diagnostics belong to the active frame. */})
    return ()=>controller.abort()
  },[document,frame,images])
  return <canvas ref={ref} width={64} height={48} aria-hidden="true"/>
}
/** Fixed-canvas cel order; frame registration and source history remain stable
 * when selecting/playing. Duplicate creates independently editable recipe IDs. */
export function ImageFrames({document,frame,onFrame,images,disabled,run}:{document:LayeredImageDocument;frame:string;onFrame:(id:string)=>void;images:ReadonlyMap<string,CanvasImageSource>;disabled:boolean;run:(edit:ImageEdit)=>void}){
  const at=document.frames.indexOf(frame)
  return <div className={styles.frames} aria-label="Sprite frames">
    {document.frames.map((id,i)=><button key={id} aria-label={`Frame ${i+1}`} aria-pressed={frame===id} disabled={disabled} onClick={()=>onFrame(id)}>
      {Math.abs(i-at)<=2&&<Thumbnail document={document} frame={id} images={images}/>}<span>{i+1}</span>
    </button>)}
    <button disabled={disabled} onClick={()=>run({kind:'addFrame'})}>+ Blank</button>
    <button disabled={disabled} onClick={()=>run({kind:'addFrame',from:frame})}>Duplicate frame</button>
    <button disabled={disabled||document.frames.length===1} onClick={()=>run({kind:'removeFrame',id:frame})}>Delete frame</button>
    <button aria-label="Move frame earlier" disabled={disabled||at===0} onClick={()=>run({kind:'moveFrame',id:frame,direction:-1})}>Earlier</button>
    <button aria-label="Move frame later" disabled={disabled||at===document.frames.length-1} onClick={()=>run({kind:'moveFrame',id:frame,direction:1})}>Later</button>
  </div>
}
