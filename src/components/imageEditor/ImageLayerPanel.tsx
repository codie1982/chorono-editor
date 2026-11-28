import { useEffect,useState } from 'react'
import { ImageDocumentStore,type ImageDocumentLayer,type ImageEdit } from '@/lib/asset/imageDocument'
import styles from './imageEditor.module.css'
/** Commit numeric property drafts on blur/Enter, retaining one source Undo.
 * Invalid drafts remain local and never publish NaN into document source. */
function NumberField({label,value,onCommit,min=-1000000,max=1000000,step=1}:{label:string;value:number;onCommit:(value:number)=>void;min?:number;max?:number;step?:number}){
  const [draft,setDraft]=useState(String(value));useEffect(()=>setDraft(String(value)),[value])
  return <label>{label}<input aria-label={label} type="number" min={min} max={max} step={step} value={draft} onChange={e=>setDraft(e.target.value)}
    onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={()=>{const n=Number(draft);if(draft.trim()&&Number.isFinite(n)&&n>=min&&n<=max){if(n!==value)onCommit(n)}else setDraft(String(value))}} /></label>
}
/** Image-only source controls, independent of the scene Inspector. Layer order
 * is back-to-front in source and reversed here; masks expose Hide/Reveal ink.
 * All source edits go through the same pure native image command owner. */
export function ImageLayerPanel({store,selected,onSelect,target,onTarget,disabled,run}:{store:ImageDocumentStore;selected:string;onSelect:(id:string)=>void;target:'paint'|'mask';onTarget:(value:'paint'|'mask')=>void;disabled:boolean;run:(edit:ImageEdit)=>void}){
  const doc=store.getSnapshot().document,layer=doc.layers.find(l=>l.id===selected)
  const patch=(value:Partial<ImageDocumentLayer>)=>run({kind:'patchLayer',id:selected,patch:value})
  return <aside className={styles.side} aria-label="Image layers and properties"><fieldset disabled={disabled}>
    <h2>Layers</h2><div className={styles.row}>
      <button onClick={()=>{run({kind:'addLayer',name:'Paint layer'});onSelect(store.getSnapshot().document.layers.at(-1)!.id)}}>+ Layer</button>
      <button onClick={()=>{run({kind:'addLayer',name:'Group',group:true});onSelect(store.getSnapshot().document.layers.at(-1)!.id)}}>+ Group</button>
    </div>
    {[...doc.layers].reverse().map(l=><div key={l.id} className={styles.layer} style={{paddingLeft:l.parentId?12:0}}>
      <input type="checkbox" aria-label={`Show ${l.name}`} checked={l.visible} onChange={e=>run({kind:'patchLayer',id:l.id,patch:{visible:e.target.checked}})} />
      <button aria-pressed={selected===l.id} onClick={()=>{onSelect(l.id);onTarget('paint')}}>{l.kind==='group'?'▸ ':''}{l.name}{l.mask?' · mask':''}</button>
      <input type="checkbox" aria-label={`Lock ${l.name}`} checked={l.locked} onChange={e=>run({kind:'patchLayer',id:l.id,patch:{locked:e.target.checked}})} />
    </div>)}
    {layer&&<><div className={styles.row}>
      <button aria-label="Move layer up" onClick={()=>run({kind:'moveLayer',id:selected,direction:1})}>Up</button>
      <button aria-label="Move layer down" onClick={()=>run({kind:'moveLayer',id:selected,direction:-1})}>Down</button>
      <button onClick={()=>{run({kind:'removeLayer',id:selected});onSelect(store.getSnapshot().document.layers.at(-1)?.id??'')}}>Delete layer</button>
    </div><div className={styles.separator}/><h2>Selected layer</h2>
      <label>Name<input aria-label="Layer name" type="text" key={layer.id+layer.name} defaultValue={layer.name} maxLength={200} onBlur={e=>{if(e.target.value!==layer.name)patch({name:e.target.value})}} /></label>
      <label>Parent<select aria-label="Layer parent" value={layer.parentId??''} onChange={e=>patch({parentId:e.target.value||undefined})}><option value="">Canvas</option>{doc.layers.filter(l=>l.kind==='group'&&l.id!==selected).map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
      <NumberField label="Layer opacity" value={layer.opacity} min={0} max={1} step={.05} onCommit={opacity=>patch({opacity})}/>
      <label>Blend<select aria-label="Layer blend" value={layer.blend} onChange={e=>patch({blend:e.target.value as ImageDocumentLayer['blend']})}><option value="source-over">Normal</option><option value="multiply">Multiply</option><option value="screen">Screen</option></select></label>
      {(['x','y','rotationDeg','scaleX','scaleY'] as const).map(key=><NumberField key={key} label={{x:'Layer X',y:'Layer Y',rotationDeg:'Rotation',scaleX:'Scale X',scaleY:'Scale Y'}[key]} value={layer.transform[key]} step={key.startsWith('scale')?.1:1}
        onCommit={value=>patch({transform:{...layer.transform,[key]:value}})}/>)}
      <div className={styles.separator}/><h2>Layer mask</h2>
      <div className={styles.row}><button aria-pressed={target==='paint'} onClick={()=>onTarget('paint')}>Paint image</button>
        <button aria-pressed={target==='mask'} onClick={()=>{if(!layer.mask)run({kind:'mask',id:selected,action:'add'});onTarget('mask')}}>{layer.mask?'Paint mask':'Add mask'}</button></div>
      {layer.mask&&<>
        <label><input type="checkbox" aria-label="Enable layer mask" checked={layer.mask.enabled} onChange={()=>run({kind:'mask',id:selected,action:'toggle'})}/>Enabled</label>
        <label><input type="checkbox" aria-label="Invert layer mask" checked={layer.mask.inverted} onChange={()=>run({kind:'mask',id:selected,action:'invert'})}/>Invert</label>
        <label><input type="checkbox" aria-label="Link layer mask" checked={layer.mask.linked} onChange={()=>run({kind:'mask',id:selected,action:'link'})}/>Linked to layer</label>
        <NumberField label="Mask feather" value={layer.mask.feather} min={0} max={100} onCommit={feather=>patch({mask:{...layer.mask!,feather}})}/>
        <button onClick={()=>{run({kind:'mask',id:selected,action:'remove'});onTarget('paint')}}>Remove mask</button>
      </>}
    </>}
  </fieldset></aside>
}
