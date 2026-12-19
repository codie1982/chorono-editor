import { expect, it } from 'vitest'
import { planeQuadric, quadricCost, referenceOptimum } from './quadrics'
import { primitiveMeshSnapshot, meshBorderEdges } from '../poly/meshSnapshot'
import { topologyFingerprint } from '../stack/contracts'
import { meshUvSource } from '../../uv/meshUvSource'
import { optimizeNative } from './native'
import { editPolyModifierStack as edit } from '../stack/polyStackActions'
import { evaluatePolyObject } from '../poly/evaluatePolyObject'
import { addPrimitive } from '../poly/primitiveSource'
import { newModelLayer } from '../../source/modelDefaults'
import { defaultOptimize } from './target'
import '../../../registry/bootstrap'

const geometry={kind:'plane',width:2,depth:2,segments:{x:8,z:8}} as const
const mesh=primitiveMeshSnapshot(geometry),uv=meshUvSource(mesh)
const input={mesh,uv,faceSlots:{},mask:null}
const settings={...defaultOptimize,faceIds:[],inputFingerprint:''}
it('computes plane error in square metres and resolves singular and full-rank minima',()=>{
  const zero={x:0,y:0,z:0},x={...zero,x:1},y={...zero,y:1},z={...zero,z:1}
  const q=planeQuadric([zero,x,y])
  expect(quadricCost(q,{x:1,y:2,z:0})).toBe(0)
  expect(quadricCost(q,{x:1,y:2,z:.1})).toBeCloseTo(.01,12)
  expect(referenceOptimum(q,z,{...z,z:-1})).toEqual(zero)
  const r=planeQuadric([zero,x,z]),s=planeQuadric([zero,y,z])
  expect(quadricCost(q,referenceOptimum(q.map((v,i)=>v+r[i]+s[i]),x,y))).toBe(0)
})
it('preserves open borders and deterministic ties with the identity bypass',()=>{
  const original=JSON.stringify(input)
  expect(optimizeNative(input,{...settings,target:100},'a')).toBe(input)
  const output=optimizeNative(input,settings,'a')
  expect(output.mesh.vertices.length).toBeLessThan(mesh.vertices.length)
  expect(meshBorderEdges(output.mesh).map(e=>e.id).sort()).toEqual(meshBorderEdges(mesh).map(e=>e.id).sort())
  expect(optimizeNative(input,settings,'a')).toEqual(output)
  expect(JSON.stringify(input)).toEqual(original)
})
it('locks selection, UV splits, slot boundary and pinned faces, refusing obsolete IDs',()=>{
  const faceIds=mesh.faces.slice(0,48).map(f=>f.id), pin=mesh.faces[9].corners[0]
  const value={...input,uv:{...uv,channels:[{...uv.channels[0],pins:{[pin.halfEdgeId]:{uv:pin.uv}}}]},
    faceSlots:Object.fromEntries(mesh.faces.slice(0,24).map(f=>[f.id,'hair']))}
  expect(()=>optimizeNative(value,{...settings,faceIds},'a')).toThrow(/Rebind/)
  const out=optimizeNative(value,{...settings,faceIds,inputFingerprint:topologyFingerprint(mesh)},'a')
  expect(out.mesh.faces).toContain(mesh.faces[9])
  for(const face of mesh.faces.slice(48)) expect(out.mesh.faces).toContain(face)
  expect(out.uv.channels[0].pins).toEqual(value.uv.channels[0].pins)
  expect(Object.values(out.faceSlots)).toContain('hair')
})
it('applies once, bypasses and rejects after Skin without changing the retained base',()=>{
  const model=addPrimitive(newModelLayer('layer','asset').model3d!,{revision:'0'.repeat(64),nodes:[],clips:[],materials:{},textures:[],textureColorSpaces:[]},'plane','p')
  const base={...model,modeling:{...model.modeling!,objects:[{...model.modeling!.objects[0],geometry}]}}
  const next=edit(base,'p',{kind:'add',type:'optimize',id:'m'})
  const result=evaluatePolyObject(next.modeling!.objects[0])
  expect(result.optimize?.after).toBeLessThan(128)
  const applied=edit(next,'p',{kind:'applyThrough',id:'m'})
  expect(evaluatePolyObject(applied.modeling!.objects[0]).mesh.faces).toEqual(result.mesh.faces)
  expect(evaluatePolyObject(edit(next,'p',{kind:'toggle',id:'m',enabled:false}).modeling!.objects[0]).mesh.faces).toHaveLength(64)
  const rig=edit(next,'p',{kind:'add',type:'skin',id:'s'})
  expect(()=>edit(rig,'p',{kind:'move',id:'m',direction:1})).toThrow(/before Skin/)
  expect(()=>edit(next,'p',{kind:'update',id:'m',settings:{target:101}})).toThrow()
  expect(base.modeling.objects[0].modifierStack).toBeUndefined()
})
