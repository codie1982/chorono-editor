import type { ChronoScene } from '../../types'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { LayerIndex } from '../../scene/LayerIndex'
import { assertSceneSurfaceInk,surfaceInkStamps,newSurfaceInk2D } from './source'
import type { SurfaceInk2D } from './types'
export type SurfaceInkEdit = {kind:'configure';patch:Partial<Omit<SurfaceInk2D,'version'|'resetTimesMs'|'erasures'>>}|{kind:'reset';timeMs:number}|{kind:'removeReset';timeMs:number}|{kind:'erase';timeMs:number;footId:string;stepId:string}|{kind:'clear'}
/** One source/Undo edit; stamps remain derived from stable contact markers.
 * Reset/erase are timed records and do not retroactively erase earlier frames.
 * Publication guards the captured layer array; unsupported surfaces fail first. */
export function makeSurfaceInkCommand(scene:ChronoScene,id:string,edit:SurfaceInkEdit):EditorCommand{
  const index=new LayerIndex(scene.layers),layer=index.get(id);if(!layer)throw new Error('Select a trace receiver.')
  if(Array.from(index.ancestorIds([id])).some(key=>index.get(key)?.locked||index.get(key)?.frozen))throw new Error('Unlock the receiver and its groups first.')
  let source=layer.surfaceInk2d??newSurfaceInk2D()
  switch(edit.kind){
    case 'configure':source={...source,...edit.patch};break
    case 'reset':source={...source,resetTimesMs:Array.from(new Set([...source.resetTimesMs,edit.timeMs])).sort((a,b)=>a-b)};break
    case 'removeReset':source={...source,resetTimesMs:source.resetTimesMs.filter(t=>t!==edit.timeMs)};break
    case 'erase':{
      const exists=surfaceInkStamps(scene,layer,edit.timeMs).some(s=>s.footId===edit.footId&&s.stepId===edit.stepId)
      if(!exists)throw new Error('Choose a visible footprint at this time.')
      source={...source,erasures:[...source.erasures,{timeMs:edit.timeMs,footId:edit.footId,stepId:edit.stepId}]};break
    }
  }
  const layers=scene.layers.map(l=>l.id===id?{...l,surfaceInk2d:edit.kind==='clear'?undefined:source}:l),next={...scene,layers};assertSceneSurfaceInk(next)
  return {label:'Edit dynamic surface coverage',execute:current=>{if(current.layers!==scene.layers)throw new Error('Receiver changed. Retry the trace edit.');return {...current,layers}},undo:current=>({...current,layers:scene.layers})}
}
