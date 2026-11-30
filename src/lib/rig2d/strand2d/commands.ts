import type { ChronoScene } from '../../types'
import type { OverrideMap } from '../../evaluator'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { LayerIndex } from '../../scene/LayerIndex'
import { readJoint,rotate,subtract } from '../pose'
import { assertSceneStrands } from './validation'
import type { Strand2D } from './types'
export type StrandEdit={kind:'bind';nodes:readonly string[]}|{kind:'configure';patch:Partial<Omit<Strand2D,'version'|'nodes'|'rest'|'tipArtOffsetDeg'>>}|{kind:'remove'}
/** Bind from the exact displayed sibling pose, preserving all source TRS/links.
 * Configuration/removal is one atomic Undo; no dense samples or runtime state
 * enter source. A terminal locator is required to measure the last bone. */
export function makeStrandCommand(scene:ChronoScene,id:string,edit:StrandEdit,frame:OverrideMap):EditorCommand{
  const index=new LayerIndex(scene.layers),owner=index.get(id);if(!owner)throw new Error('Select a strand root bone.')
  if(Array.from(index.ancestorIds([id,...(edit.kind==='bind'?edit.nodes:owner.strand2d?.nodes??[])])).some(key=>index.get(key)?.locked||index.get(key)?.frozen))throw new Error('Unlock the strand bones and groups first.')
  let source=owner.strand2d
  if(edit.kind==='bind'){
    if(owner.strand2d?.enabled)throw new Error('Disable automatic motion before rebinding its source bone pose.')
    const nodes=edit.nodes.map(key=>index.get(key));if(nodes.some(n=>!n))throw new Error('Choose existing bones in root-to-tip order.')
    const root=readJoint(owner,frame)
    source={version:1,enabled:true,nodes:edit.nodes,rest:nodes.slice(0,-1).map((node,i)=>({vector:rotate(subtract(readJoint(nodes[i+1]!,frame).pivot,readJoint(node!,frame).pivot),-root.angle),artOffsetDeg:readJoint(node!,frame).angle-root.angle})),tipArtOffsetDeg:readJoint(nodes.at(-1)!,frame).angle-root.angle,frequencyHz:3,dampingRatio:.65,tipFlexibility:.5,maxAngleDeg:80,inertia:1,radiusPx:1,wind:{x:1200,y:0,gust:.4,frequencyHz:1,seed:1,startMs:0,endMs:scene.composition.durationMs},colliders:[]}
  }else if(edit.kind==='configure'){if(!source)throw new Error('Bind the strand first.');source={...source,...edit.patch}}
  const layers=scene.layers.map(l=>l.id===id?{...l,strand2d:edit.kind==='remove'?undefined:source}:l);assertSceneStrands({...scene,layers})
  return {label:'Edit automatic bone strand',execute:current=>{if(current.layers!==scene.layers)throw new Error('Bones changed. Bind the strand again.');return {...current,layers}},undo:current=>({...current,layers:scene.layers})}
}
