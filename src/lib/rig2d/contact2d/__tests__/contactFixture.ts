import { emptyScene,newRectLayer } from '../../../defaults'
import type { ChronoScene } from '../../../types'
import { makePivotCommand } from '../../commands'

/** Ordinary existing IK chain, free pelvis driver and separate animated support. */
export function contactFixture():ChronoScene{
  const part=(id:string,x:number,y:number)=>{const l=newRectLayer();return {...l,id,name:id,transform:{...l.transform,x,y,anchorX:0,anchorY:0}}}
  let scene:ChronoScene={...emptyScene(),layers:[part('hip',80,50),part('upper',80,50),part('lower',80,100),part('foot',100,150),{...part('floor',0,150),contactSurface2d:{version:1,kind:'segment',a:{x:0,y:0},b:{x:240,y:0}}}]}
  scene=makePivotCommand(scene,'upper',{kind:'link',driverId:'hip'}).execute(scene)
  scene=makePivotCommand(scene,'lower',{kind:'link',driverId:'upper'}).execute(scene)
  return makePivotCommand(scene,'upper',{kind:'ik',lowerId:'lower',targetId:'foot'}).execute(scene)
}
