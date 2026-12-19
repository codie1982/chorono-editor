import { expect,it } from 'vitest'
import { fakeEditor } from './support/fakeEditor'
import { modelBoxScene } from '../../model3d/__tests__/modelBoxScene'
import { withModelContent } from '../../model3d/content/modelContent'
import { addPrimitive } from '../../model3d/modeling/poly/primitiveSource'
import { cartoonFilm,shaderReport,newToonRegion } from '../../model3d/material/toonSurface'
import { defaultModelRenderSettings } from '../../model3d/renderSettings/modelRenderSettings'
import { materialOperation } from '../model3d/materialAuthoring'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import type { ModelInventory } from '../../model3d/content/types'

const surface = {color:'#ff0000',roughness:.4,metalness:0,opacity:1,map:0,normalMap:-1,roughnessMap:-1,metalnessMap:-1}
const inventory: ModelInventory = {
  revision:'a'.repeat(64),nodes:[{id:'n0',name:'Door',parentId:null,kind:'Mesh',materialIds:['m0','m1'],
    position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1},visible:true}],clips:[],
  materials:{m0:surface,m1:{...surface,color:'#00ffaa'}},materialNames:{m0:'Paint',m1:'Paint'},
  textures:['Paint'],textureColorSpaces:['srgb'],
  materialSlots:{n0:[{id:'p0',materialId:'m0'},{id:'p1',materialId:'m1'}]},
}

it('separates two identically named materials in two instances, undoing the unique slot in one step',()=>{
  const scene = modelBoxScene(0)
  const model = withModelContent(scene.layers[0].model3d!,inventory)
  const instances = model.content!.instances
  instances.second = structuredClone(instances.primary)
  scene.layers[0].model3d = model
  const args = {ownerId:scene.layers[0].id,instanceId:'second',nodeId:'n0',slotId:'p1',materialId:'m1',
    assetRevision:inventory.revision,edit:{kind:'unique' as const,name:'Paint'}}
  const cmd = materialOperation(scene,args,true,inventory).command!
  const next = cmd.execute(scene)
  const result = next.layers[0].model3d!.content!.instances
  expect(result.primary).toEqual(instances.primary)
  expect(result.second.materialBindings?.n0.p0).toBeUndefined()
  const id = result.second.materialBindings!.n0.p1
  expect(result.second.materials[id]).toEqual(inventory.materials.m1)
  expect(()=>materialOperation(next,args,true,inventory)).toThrow(/Stale/)
  const painted = materialOperation(next,{...args,materialId:id,edit:{kind:'cartoonFilm'}},true,inventory).command!.execute(next)
  expect(painted.layers[0].model3d!.content!.instances.second.materials[id]).toMatchObject({map:0,toon:cartoonFilm})
  expect(cmd.undo(next)).toEqual(scene)
})

it('keeps material graphs and values across Toon and PBR, rejects cycles and wrong ports, and supports QuickJS',async()=>{
  const app = fakeEditor()
  try {
    const scene = modelBoxScene(0)
    scene.layers[0].model3d = addPrimitive(scene.layers[0].model3d!,inventory,'box','Cube')
    app.replaceDocument(scene)
    const target = {ownerId:scene.layers[0].id,instanceId:'@primitive',nodeId:'Cube',slotId:'base'}
    const read = ()=>app.call('get_model3d_material',target)
    const {assetRevision,materialId} = await read()
    const input = {...target,assetRevision,materialId}
    const edit = (edit:object)=>app.call('edit_model3d_material',{...input,edit})
    await app.call('run_script',{code:'scene.material.edit('+JSON.stringify({...input,edit:{kind:'cartoonFilm'}})+')'})
    expect((await read()).surface.toon).toEqual(cartoonFilm)
    for (const id of ['x','y']) await edit({kind:'addNode',node:{id,kind:'mix',factor:.5}})
    const connect = (a:string,b:string,port='color1')=>edit({kind:'connect',from:{node:a,port:'color'},to:{node:b,port}})
    await connect('x','y')
    await expect(connect('y','x')).rejects.toThrow(/graph/)
    await expect(connect('y','output','metalness')).rejects.toThrow(/graph/)
    await connect('y','output','color')
    const before = await read()
    await edit({kind:'surface',toon:{family:'pbr'}})
    expect((await read()).surface).toMatchObject({...before.surface,toon:{...cartoonFilm,family:'pbr'}})
    expect(parseSceneJson(JSON.stringify(app.host.editor.getScene()))).toBeDefined()
    await edit({kind:'removeNode',id:'y'})
    expect((await read()).graph.links).toHaveLength(0)
    await app.call('undo')
    expect((await read()).graph.links).toHaveLength(2)
  } finally { await app.close() }
})

it('reports the CPU material integrator separately from the requested GPU profile',()=>{
  const report = shaderReport({...defaultModelRenderSettings(),device:'cpu',shader:'toon',toonProfile:'legacy'},cartoonFilm)
  expect(report.effective).toMatchObject({profile:'toon-direct-v1.2',family:'celToon'})
  expect(report.unsupported[0]).toMatch(/GPU-only/)
})

it('round trips M14 and MAT63 through native read, QuickJS and Undo',async()=>{
  const app=fakeEditor()
  try {
    const scene=modelBoxScene(0)
    const layerId=scene.layers[0].id,objectId='Cube'
    scene.layers[0].model3d=addPrimitive(scene.layers[0].model3d!,inventory,'box',objectId)
    app.replaceDocument(scene)
    const input={layerId,objectId,edit:{kind:'add',type:'optimize',id:'m14'}}
    await app.call('run_script',{code:'scene.model.stack('+JSON.stringify(input)+')'})
    const mesh=async()=>JSON.parse((await app.call('get_model3d_mesh',{ownerId:layerId,objectId})).content)
    expect((await mesh()).optimizations[0]).toMatchObject({id:'m14',version:1,report:{before:12,after:12}})
    await app.call('undo')
    expect((await mesh()).optimizations).toEqual([])
    const target={ownerId:layerId,instanceId:'@primitive',nodeId:objectId,slotId:'base'}
    const read=()=>app.call('get_model3d_material',target)
    const {assetRevision,materialId}=await read()
    const region={source:'paint',marks:[{u:.3,v:.45,radius:.1,value:.5}],palette:['#fadaba'],amount:.4,ink:.15,
      threshold:.37,shadow:'#778899',light:'#ffffff'}
    const edges={version:1,silhouette:true,depth:false,normal:true,depthPercent:1.2,normalDegrees:47}
    const {newToonFace}=await import('../../model3d/material/toonFace')
    const toon={edges,face:newToonFace(4),family:'celToon',bands:4,stops:[.58,.75],keyGain:1.3,fillGain:.7,receiveShadow:true,castShadow:false,view:'mask',region}
    const edit={...target,assetRevision,materialId,edit:{kind:'surface',toon}}
    await app.call('run_script',{code:'scene.material.edit('+JSON.stringify(edit)+')'})
    expect((await read()).surface.toon).toMatchObject(toon)
    expect(JSON.stringify(parseSceneJson(JSON.stringify(app.host.editor.getScene())))).toContain('"normalDegrees":47')
    await expect(app.call('edit_model3d_material',{...edit,edit:{kind:'surface',toon:{edges:{...edges,normalDegrees:200}}}})).rejects.toThrow()
    await expect(app.call('edit_model3d_material',{...edit,edit:{kind:'surface',toon:{stops:[.8,.6]}}})).rejects.toThrow()
    expect((await read()).surface.toon).toMatchObject(toon)
    await app.call('undo')
    expect((await read()).surface.toon).toBeUndefined()
  } finally {await app.close()}
})

it('reports Desktop Linear composite slots without enabling them in earlier GPU profiles',async()=>{
  const {newToonFace}=await import('../../model3d/material/toonFace')
  const settings={...defaultModelRenderSettings(),device:'gpu',shader:'toon',toonProfile:'linear'} as const
  const surface={...cartoonFilm,face:newToonFace(4),region:newToonRegion()}
  const local=shaderReport(settings,surface)
  expect(local.effective.face?.size).toBe(4)
  expect(local.effective.family).toBe('celToon')
  expect(local.unsupported).toEqual([])
  expect(local.effective.edges).toBeNull()
  const ink=shaderReport(settings,{...surface,region:{...surface.region,ink:.2}})
  expect(ink.effective.edges?.depth).toBe(true)
  expect(shaderReport(settings,{...cartoonFilm,family:'pbr'}).effective.family).toBe('from GLB')
  const diagnostic=shaderReport(settings,{...surface,view:'mask'})
  expect(diagnostic.effective.face).toBeNull()
  expect(diagnostic.unsupported.join(' ')).toContain('Diagnostic views')
  const older=shaderReport({...settings,toonProfile:'ramp'},surface)
  expect(older.effective.face).toBeNull()
  expect(older.unsupported.join(' ')).toContain('GPU GLB import')
})
