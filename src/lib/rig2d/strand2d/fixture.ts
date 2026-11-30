import { emptyScene,newRectLayer } from '../../defaults'
import { makePivotCommand } from '../commands'
import { makeStrandCommand } from './commands'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import type { ChronoScene } from '../../types'
/** Four sibling controls: three bones and terminal tip; root follows an
 * independent head pivot. Ordinary Skin tools can bind a drawn mesh to them. */
export function strandFixture():ChronoScene{
  const part=(id:string,x:number,y:number)=>{const l=newRectLayer();return {...l,id,name:id,size:{width:6,height:30},transform:{...l.transform,x,y,anchorX:0,anchorY:0}}}
  let scene:ChronoScene={...emptyScene(),layers:[part('head',180,40),part('hairRoot',180,40),part('hairMid',180,70),part('hairEnd',180,100),{...part('hairTip',180,130),type:'group'}]}
  for(const [node,driver] of [['hairRoot','head'],['hairMid','hairRoot'],['hairEnd','hairMid'],['hairTip','hairEnd']])scene=makePivotCommand(scene,node,{kind:'link',driverId:driver}).execute(scene)
  return makeStrandCommand(scene,'hairRoot',{kind:'bind',nodes:['hairRoot','hairMid','hairEnd','hairTip']},evaluateSceneFrame(scene,0).overrides).execute(scene)
}
