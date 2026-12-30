import { BufferGeometry, Float32BufferAttribute, Matrix4, Mesh } from 'three'
import { expect, it } from 'vitest'
import '../../../registry/bootstrap'
import { emptyScene, newTimeline } from '../../../defaults'
import { parseSceneJson } from '../../../format/scene/SceneJsonConverter'
import { prepareRenderFrame } from '../../../render/prepareRenderFrame'
import { ModelClipDraft } from '../../../editor/detail/ModelClipDraft'
import { evaluateModelDetailFrame } from '../../animation/evaluateModelDetailFrame'
import { modelFaceValuePath } from '../../animation/modelCharacterPath'
import { newModelLayer, validateModel } from '../../source/modelDefaults'
import { withModelContent } from '../../content/modelContent'
import type { ModelInventory } from '../../content/types'
import { modelWireChannels, withModelWire, withoutModelWire } from '../../wiring/modelWireSource'
import { neutralFaceValues, withModelFace } from '../modelFaceSource'
import { FaceHelperDeformer } from './FaceHelperDeformer'
import { helperInfluence } from './influence'
import { bindHelper, type FaceHelper } from './source'

const id = 'helper_11111111111111111111111111111111'
const slider = 'input_22222222222222222222222222222222'
const button = 'input_33333333333333333333333333333333'
const h:FaceHelper = {name:'Upper and lower',nodeId:'n0',meshId:'g0',vertexCount:6,triangle:0,
  frame:new Matrix4().toArray(),strength:100,falloff:100,close:100,x:0,y:0,z:0}
const face = bindHelper({morphs:{},inputs:{[slider]:{name:'Close',kind:'slider'},[button]:{name:'Switch',kind:'button'}},
  values:{...neutralFaceValues(),[slider]:.25,[button]:1}},id,h)
const inventory:ModelInventory = { revision:'0'.repeat(64),nodes:[],clips:[],materials:{},textures:[],textureColorSpaces:[],
  uvMeshes:{n0:[{id:'g0',vertexCount:6,triangleCount:2,uvSets:[]}]}}
const path = (key:typeof id|typeof slider|typeof button)=>modelFaceValuePath('primary',key)
const wire = {id:'bind',source:path(slider),target:path(id),multiplier:1,offset:0,enabled:true}

it('gates a sparse 2 mm local field by jaw angle without accumulating or editing the base',()=>{
  const base = new BufferGeometry()
  base.setAttribute('position',new Float32BufferAttribute([0,0,0, .5,0,0, 0,.5,0],3))
  base.computeVertexNormals()
  const mesh = new Mesh(base)
  mesh.userData.choronoMaterialSlots = {ownerId:'n0',meshId:'g0'}
  const deformer = new FaceHelperDeformer()
  const gated = bindHelper({...face,jaw:{nodeId:'n1',axis:'x',degrees:-40}},id,
    {...h,vertexCount:3,x:.2,close:0,jawRange:{start:10,end:30}})
  for (const [degrees,mm] of [[0,0],[10,0],[20,.8],[30,1.6],[40,1.6],[20,.8],[0,0]]) {
    deformer.apply(mesh,{...gated,values:{...gated.values,[id]:.8,jawOpen:degrees/40}})
    expect(mesh.geometry.attributes.position.getX(0)*1000).toBeCloseTo(mm,6)
    expect(base.attributes.position.getX(0)).toBe(0)
  }
  deformer.dispose()
  base.dispose()
})

it('closes the picked surface continuously, rejecting a nearby disconnected island and preserving the shared mesh',()=>{
  const base = new BufferGeometry()
  base.setAttribute('position',new Float32BufferAttribute([0,.5,0, 0,-.5,0, .5,0,0, 0,.5,.01, 0,-.5,.01, .5,0,.01],3))
  base.computeVertexNormals()
  const mesh = new Mesh(base)
  mesh.userData.choronoMaterialSlots = {ownerId:'n0',meshId:'g0'}
  const deformer = new FaceHelperDeformer()
  const sample = (v:number)=>deformer.apply(mesh,{...face,values:{...face.values,[id]:v}})
  const field = helperInfluence(base,h)
  expect(Array.from(field.indices)).toEqual([0,1,2])
  expect(field.weights[0]).toBe(.5)
  for (const v of [1,.5,.5,0,1]) {
    sample(v)
    expect(mesh.geometry.attributes.position.getY(0)).toBeCloseTo(.5-.25*v)
    expect(mesh.geometry.attributes.position.getY(1)).toBeCloseTo(-.5+.25*v)
    expect(mesh.geometry.attributes.position.getY(3)).toBe(.5)
    expect(base.attributes.position.getY(0)).toBe(.5)
    expect(mesh.children).toHaveLength(0)
    if (!v) expect(mesh.geometry).toBe(base)
  }
  deformer.dispose()
  expect(mesh.geometry).toBe(base)
  expect(()=>helperInfluence(base,{...h,vertexCount:7})).toThrow(/topology/)
  base.dispose()
})

it('evaluates only explicit connections, enforces single ownership, and round trips a keyed Wire source',()=>{
  const layer = newModelLayer('owner','asset')
  const model = withModelFace(withModelContent(layer.model3d!,inventory),'primary',inventory,face)
  expect(modelWireChannels(model).find(c=>c.path===path(id))?.label).toBe('Upper and lower')
  const sample = (data:typeof model,ms=0)=>prepareRenderFrame({...emptyScene(),layers:[{...layer,model3d:data}]},ms)
    .scene.layers[0].model3d!.content!.instances.primary.face!.values[id]
  expect(sample(model)).toBe(0)
  const wired = withModelWire(model,wire)
  expect(sample(wired)).toBe(.25)
  expect(sample(withoutModelWire(wired,'bind'))).toBe(0)
  expect(sample(withModelWire(model,{...wire,source:path(button)}))).toBe(1)
  expect(sample(withModelWire(model,{...wire,multiplier:-1,offset:1}))).toBe(.75)
  expect(()=>withModelWire(wired,{...wire,id:'dup',source:path(button)})).toThrow(/already/)
  expect(()=>withModelWire(wired,{...wire,id:'loop',source:path(id),target:path(slider)})).toThrow(/cycle/)
  const clip = {...newTimeline(),id:'blink',name:'Blink',layerIds:['content'],durationMs:1000,loop:false,tracks:[{
    target:'layers.content.'+path(slider),keyframes:[0,1].map(v=>({id:'key'+v,value:v,timeMs:1000*v,easing:{type:'linear' as const}})),
  }]}
  layer.model3d = {...wired,animation:{version:3,activeClipId:'blink',clips:[clip]}}
  validateModel(layer.model3d)
  const scene = {...emptyScene(),layers:[layer]}
  const loaded = parseSceneJson(JSON.stringify(scene),true)
  const draft = new ModelClipDraft(scene,layer)
  expect(evaluateModelDetailFrame(draft.initial,layer.id,500).layer.model3d?.content?.instances.primary.face?.values[id]).toBe(.5)
  expect(sample(loaded.layers[0].model3d!,500)).toBe(.5)
  expect(face.values[id]).toBe(0)
})

it('rejects unknown bindings, stale geometry and singular matrices before writing the model',()=>{
  const model = withModelContent(newModelLayer('owner','asset').model3d!,inventory)
  for (const patch of [{vertexCount:7},{frame:Array(16).fill(0)},{falloff:-2},{triangle:2}])
    expect(()=>withModelFace(model,'primary',inventory,bindHelper(face,id,{...h,...patch}))).toThrow(/helper/)
  expect(()=>withModelFace(model,'primary',inventory,{...face,values:{...face.values,input_bad:.1}})).toThrow(/binding/)
})
