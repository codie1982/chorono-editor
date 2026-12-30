import { beforeAll, describe, expect, it } from 'vitest'
import { actionRegistry } from '../../ai/ActionRegistry'
import { emptyScene } from '../../defaults'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { withModelContent } from '../../model3d/content/modelContent'
import { objectMeshSnapshot } from '../../model3d/modeling/poly/editableMesh'
import { modelDefaults } from '../../model3d/source/modelDefaults'
import type { ChronoScene } from '../../types'
import { bootstrapMCPActions } from '../actions'
import { getCapabilities, validateToolCall } from '../catalog'

beforeAll(() => bootstrapMCPActions())

const projectId = 'projectModel'
const x = 'model3d.modeling.objectsById.Cube.position.x'
const y = 'model3d.modeling.objectsById.Cube.position.y'

function fixture(): ChronoScene {
  return { ...emptyScene(), assets: [{ id: 'asset', type: 'model3d', name: 'Empty', url: 'data:model/gltf+json;base64,e30=' }],
    projectModelScenes: [{ id: projectId, name: 'Model Workspace', model3d: withModelContent(modelDefaults('asset'), {
      revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [],
    }) }] }
}

function command(scene: ChronoScene, tool: string, args: Record<string, unknown>) {
  return actionRegistry.get(tool)!.toCommand!(args, scene)!
}
function edit(scene: ChronoScene, tool: string, fields: object) {
  return command(scene, tool, { ownerId: projectId, edit: fields }).execute(scene)
}
function inspect(scene: ChronoScene, tool: string, args: object = {}) {
  return JSON.parse(actionRegistry.get(tool)!.read!({ ownerId: projectId, ...args }, scene))
}
function addCube(scene: ChronoScene) {
  return edit(scene, 'edit_model3d_object', { operation: 'add_primitive', kind: 'box', objectId: 'Cube' })
}

describe('3D project MCP authoring', () => {
  it('validates the Look At schema, reads links, moves a shared point and removes a rotation driver', async () => {
    const source = { instanceId: '@primitive', nodeId: 'Cube' }, target = { instanceId:'@scene', nodeId:'focus' }
    const point = { operation:'add_point', id:'focus', name:'Focus', position:{x:0,y:1,z:3} }
    const settings = { weight:.4, up:'+Y', limits:{yaw:32,pitch:18}, offset:{kind:'quaternion',x:0,y:0,z:0,w:1} }
    const aim = { operation:'look_at', sources:[source], target, axis:'+Z', settings }
    const move = { operation:'move_point', id:'focus', position:{x:1,y:2,z:4} }
    const remove = { operation:'unlink_look_at', source }
    const validate = (edit: object) => validateToolCall('edit_model3d_wire', {ownerId:projectId,edit}, {withinBatch:true})
    for (const action of [point,aim,move,remove]) await validate(action)
    await expect(validate({...aim,axis:'x'})).rejects.toThrow()
    await expect(validate({...aim,settings:{weight:1.1}})).rejects.toThrow()
    await expect(validate({...aim,settings:{limits:{yaw:20,pitch:91}}})).rejects.toThrow()
    const added = edit(addCube(fixture()), 'edit_model3d_wire', point)
    const attach = { operation:'point_space', id:'focus', position:point.position, parent:source }
    await validate(attach)
    const bound = edit(added,'edit_model3d_wire',attach)
    expect(inspect(bound,'get_model3d_wires')).toMatchObject({points:[{parent:source}]})
    expect(() => edit(bound,'edit_model3d_wire',aim)).toThrow(/cycle|itself/)
    const linked = edit(added,'edit_model3d_wire',aim)
    const moved = edit(linked,'edit_model3d_wire',move)
    expect(inspect(moved,'get_model3d_wires')).toMatchObject({lookAt:[{source,target,axis:'+Z',...settings}],points:[{position:move.position}]})
    expect(edit(moved,'edit_model3d_wire',remove).projectModelScenes![0].model3d.lookAt).toBeUndefined()
  })

  it('publishes exact advertised tools and closes remote writes with the normal source-read contract', async () => {
    const capabilities = await getCapabilities('standard', { summary: true })
    expect(capabilities).toMatchObject({ model3dAuthoring: { sceneCreation: 'create_model3d_scene',
      animation: ['get_model3d_animation', 'edit_model3d_animation'] } })
    const args = { ownerId: projectId, edit: { operation: 'create_clip', clipId: 'walk' } }
    await expect(validateToolCall('edit_model3d_animation', args)).rejects.toThrow()
    await expect(validateToolCall('edit_model3d_animation', { ...args, expectedRevision: 0, readToken: 'a'.repeat(64) })).resolves.toBeDefined()
    await expect(validateToolCall('edit_model3d_animation', { ...args, edit: { ...args.edit, unsupported: true } }, { withinBatch: true })).rejects.toThrow()
    await expect(getCapabilities('standard', { toolName: 'get_model3d_native_rig' })).resolves.toMatchObject({ advertised: true, tool: { annotations: { readOnlyHint: true } } })
  })

  it('uses one project owner for mesh pages, native modifier commands, Undo and portable reopen', () => {
    const scene = addCube(fixture())
    const cut = edit(scene, 'edit_model3d_object', { operation: 'set_segments', objectId: 'Cube', axis: 'x', count: 2 })
    const mesh = inspect(cut, 'get_model3d_mesh', { objectId: 'Cube', offset: 2, limit: 2 })
    expect(mesh).toMatchObject({ count: 10, offset: 2 })
    expect(mesh.items).toHaveLength(2)
    const editable = edit(cut, 'edit_model3d_object', { operation: 'convert_mesh', objectId: 'Cube', fingerprint: mesh.fingerprint })
    const modifier = command(editable, 'edit_model3d_modifier_stack', {
      layerId: projectId, objectId: 'Cube', edit: { kind: 'add', type: 'xform', id: 'move' },
    })
    const modified = modifier.execute(editable)
    expect(modified.layers).toBe(scene.layers)
    expect(modified.timelines).toBe(scene.timelines)
    expect(modifier.undo(modified)).toEqual(editable)
    expect(() => modifier.execute(modified)).toThrow(/changed/)
    const copy = command(modified, 'duplicate_model3d_objects', {
      layerId: projectId, objectIds: ['Cube'], offset: { x: 2, y: 0, z: 0 },
    }).execute(modified)
    const model = parseSceneJson(JSON.stringify(copy), true).projectModelScenes![0].model3d
    expect(model.modeling!.objects[1].position.x).toBe(2)
    expect(objectMeshSnapshot(model.modeling!.objects[0]).faces).toHaveLength(10)
  })

  it('keys native objects and cameras, samples local milliseconds, and applies exact retiming and curve generation', () => {
    const scene = edit(addCube(fixture()), 'edit_model3d_object', { operation: 'add_camera', objectId: 'Camera', name: 'Camera' })
    const base = edit(scene, 'edit_model3d_animation', { operation: 'create_clip', clipId: 'walk', durationMs: 1000 })
    const animation = (source: ChronoScene, input: object) => edit(source, 'edit_model3d_animation', { clipId: 'walk', ...input })
    const keyed = animation(base, { operation: 'upsert_keys', property: x, keys: [{ timeMs: 0, value: 0 }, { timeMs: 1000, value: 2 }] })
    const cameraX = 'model3d.sceneObjects.objectsById.Camera.position.x'
    const camera = animation(keyed, { operation: 'upsert_keys', property: cameraX, keys: [{ timeMs: 0, value: 2 }, { timeMs: 1000, value: 4 }] })
    const preview = inspect(camera, 'get_model3d_animation', { clipId: 'walk', timeMs: 500 })
    expect(preview.values).toMatchObject({ [x]: 1, [cameraX]: 3 })
    const track = preview.clip.tracks[0], key = track.keyframes[1]
    const moved = animation(camera, { operation: 'edit_keys', edit: { operation: 'move',
      keys: [{ target: track.target, keyId: key.id, fromMs: 1000, timeMs: 800 }] } })
    expect(inspect(moved, 'get_model3d_animation', { timeMs: 400 }).values[x]).toBe(1)
    const generated = animation(moved, { operation: 'generate_curve_keys', property: x, shape: 'sine',
      startMs: 0, endMs: 800, fps: 10, amplitude: 2, frequency: 1, phaseDegrees: 0, seed: 0, replaceInterior: false })
    const reopened = parseSceneJson(JSON.stringify(generated), true)
    const authored = inspect(reopened, 'get_model3d_animation', { clipId: 'walk', timeMs: 200 })
    expect(authored.values[x]).toBeCloseTo(.5 + 2 * Math.sin(.4 * Math.PI), 10)
    expect(authored.clip.tracks[0].keyframes.at(-1).id).toBe(key.id)
    expect(reopened.timelines).toEqual(scene.timelines)
    expect(() => animation(camera, { operation: 'upsert_keys', property: y, keys: [{ timeMs: 1001, value: 2 }] })).toThrow()
  })

  it('uses the native rig chain and weight ownership, and rejects a Wire writing onto an authored clip', () => {
    const scene = addCube(fixture())
    const rig = edit(scene, 'edit_model3d_native_rig', { operation: 'draw_bones', rigId: 'rig', points: [
      { x: 0, y: -.5, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: .5, z: 0 },
    ] })
    const linked = edit(rig, 'edit_model3d_native_rig', { operation: 'bind_skin', rigId: 'rig', objectId: 'Cube', weights: 'bone', boneId: 'bone_1' })
    const read = inspect(linked, 'get_model3d_native_rig', { objectId: 'Cube' })
    expect(read.skeletons).toEqual([])
    expect(read.bones.map((bone: { id: string }) => bone.id)).toEqual(['bone_1', 'bone_2'])
    const group={operation:'set_weights',objectId:'Cube',boneId:'bone_2',weight:.25,vertexIds:read.vertices.map((v:{id:string})=>v.id)}
    const painted=edit(linked,'edit_model3d_native_rig',group)
    const bent=inspect(painted,'get_model3d_native_rig',{objectId:'Cube',testBend:{boneId:'bone_2',axis:'x',angle:45}})
    expect(bent.vertices.some((v:any)=>v.rest.z!==v.bent.z)).toBe(true)
    for(const v of bent.vertices)expect(v.weights.map((w:any)=>w.weight)).toEqual([.25,.75])
    expect(()=>edit(linked,'edit_model3d_native_rig',{...group,vertexIds:[...group.vertexIds,'bad']})).toThrow()
    expect(()=>edit(linked,'edit_model3d_native_rig',{...group,lockedBoneIds:['bad']})).toThrow()
    expect(inspect(linked,'get_model3d_native_rig',{objectId:'Cube'})).toEqual(read)
    const weighted = edit(linked, 'edit_model3d_native_rig', { operation: 'set_weight', objectId: 'Cube', vertexId: read.vertices[0].id, boneId: 'bone_2', weight: .25 })
    expect(inspect(weighted, 'get_model3d_native_rig', { objectId: 'Cube' }).vertices[0].weights)
      .toEqual([{ boneId: 'bone_2', weight: .25 }, { boneId: 'bone_1', weight: .75 }])
    const wire = { id: 'wire', source: x, target: y, enabled: true, multiplier: 2, offset: 0 }
    const wired = edit(weighted, 'edit_model3d_wire', { operation: 'upsert', connection: wire })
    const clip = edit(wired, 'edit_model3d_animation', { operation: 'create_clip', clipId: 'walk' })
    expect(() => edit(clip, 'edit_model3d_animation', { operation: 'upsert_keys', clipId: 'walk', property: y,
      keys: [{ timeMs: 0, value: 1 }] })).toThrow(/channel/i)
    expect(inspect(clip, 'get_model3d_wires').connections).toEqual([wire])
  })
})

it('keeps IDs through rename and Undo, and mirrors independently in a standalone scene',async()=>{
  const source=addCube(fixture())
  const object=(scene:ChronoScene, fields:object)=>edit(scene,'edit_model3d_object',fields)
  const rename={operation:'rename',kind:'primitive',objectId:'Cube',name:'Ada'}
  const named=object(source,rename)
  expect(named.projectModelScenes![0].model3d.modeling!.objects[0]).toMatchObject({id:'Cube',name:'Ada'})
  const mirror={operation:'mirror',objectIds:['Cube'],space:'world',axes:['x'],origin:{x:1,y:0,z:0}}
  const remove={operation:'remove',kind:'primitive',objectId:'Cube'}
  for (const action of [rename,mirror,remove]) await validateToolCall('edit_model3d_object',{ownerId:projectId,edit:action},{withinBatch:true})
  const mirrored=object(named,mirror)
  const copy=mirrored.projectModelScenes![0].model3d.modeling!.objects[1]
  expect(copy.position.x).toBeCloseTo(2)
  expect(copy.referenceOf).toBeUndefined()
  const deletion=command(mirrored,'edit_model3d_object',{ownerId:projectId,edit:remove})
  const next=deletion.execute(mirrored)
  expect(parseSceneJson(JSON.stringify(next),true).projectModelScenes![0].model3d.modeling!.objects.map(o=>o.id)).toEqual([copy.id])
  expect(deletion.undo(next)).toEqual(mirrored)
  expect(()=>deletion.execute(named)).toThrow(/changed/)
  const frozen=structuredClone(source)
  frozen.projectModelScenes![0].model3d.modeling!.objects[0].frozen=true
  for (const action of [rename,mirror,remove]) expect(()=>object(frozen,action)).toThrow(/frozen/)
  const clip=edit(source,'edit_model3d_animation',{operation:'create_clip',clipId:'walk',durationMs:1000})
  const keyed=edit(clip,'edit_model3d_animation',{clipId:'walk',operation:'upsert_keys',property:x,keys:[{timeMs:0,value:1}]})
  expect(()=>object(keyed,remove)).toThrow(/clip/)
})

it('measures the evaluated mesh in its own frame or through both transforms and rejects stale components',async()=>{
  const scene=addCube(fixture())
  const model=scene.projectModelScenes![0].model3d
  model.scale=3
  const cube=model.modeling!.objects[0]
  cube.scale=2
  cube.rotation.z=90
  cube.position.x=10
  const args={objectId:'Cube',domain:'edges',limit:1}
  const {fingerprint,items:[edge]}=inspect(scene,'get_model3d_mesh',args)
  const measure={space:'world',unit:'cm',edgeId:edge.id,fingerprint}
  await validateToolCall('get_model3d_mesh',{ownerId:projectId,...args,measure})
  const read=(query:object)=>inspect(scene,'get_model3d_mesh',{...args,measure:query}).measurement
  expect(read(measure).length).toBeCloseTo(600)
  expect(read({...measure,space:'object',unit:'m'}).length).toBeCloseTo(1)
  expect(read({space:'world',unit:'m',vertexIds:edge.vertices,fingerprint}).length).toBeCloseTo(6)
  const point=read({space:'world',unit:'m',vertexIds:[edge.vertices[0]],fingerprint})
  expect(point.points[0].xyz[0]).toBeGreaterThan(26)
  expect(point.length).toBeUndefined()
  expect(()=>read({...measure,vertexIds:edge.vertices})).toThrow(/Choose/)
  expect(()=>read({...measure,edgeId:'gone'})).toThrow(/selection/)
  const cut=edit(scene,'edit_model3d_object',{operation:'set_segments',objectId:'Cube',axis:'x',count:2})
  expect(()=>inspect(cut,'get_model3d_mesh',{...args,measure})).toThrow(/Topology/)
})

it('exposes the same mesh, object and converter preflight through isolated scripts',async()=>{
  const {fakeEditor}=await import('./support/fakeEditor')
  const app=fakeEditor('Model E3')
  try {
    app.replaceDocument(addCube(fixture()))
    const script=(method:string,input:object)=>app.call('run_script',{code:'scene.model.'+method+'('+JSON.stringify({ownerId:projectId,...input})+')'})
    await script('object',{edit:{operation:'rename',kind:'primitive',objectId:'Cube',name:'Measured'}})
    const read=await script('mesh',{objectId:'Cube',domain:'edges'})
    const {measurementToken,items}=JSON.parse(read.content)
    const result=await script('mesh',{objectId:'Cube',measure:{fingerprint:measurementToken,space:'world',edgeId:items[0].id,unit:'cm'}})
    expect(JSON.parse(result.content).measurement.length).toBeCloseTo(100)
    await expect(script('exchange',{format:'unavailable'})).rejects.toThrow(/converter/)
    expect(app.historyLength()).toBe(1)
  } finally {await app.close()}
})

it('samples transitions and bakes a masked three-strip mix into a separate owner clip',async()=>{
  const api='edit_model3d_animation',read='get_model3d_animation'
  let scene=addCube(fixture())
  for(const [i,clipId] of Array.from(['a','b','palm'].entries())){
    scene=edit(scene,api,{operation:'create_clip',clipId,durationMs:1000})
    for(const property of [x,y])scene=edit(scene,api,{operation:'upsert_keys',property,clipId,keys:[{timeMs:0,value:10*i},{timeMs:1000,value:10*i}]})
  }
  const crossfade={toId:'b',overlapMs:500}
  for(const [timeMs,value] of [[500,0],[750,5],[1000,10]])expect(inspect(scene,read,{clipId:'a',timeMs,crossfade}).values[x]).toBe(value)
  const strips=['a','b','palm'].map((clipId,i)=>({clipId,inMs:0,outMs:1000,speed:1,startMs:i===1?500:0,
    curve:'smooth',fadeMs:i===1?500:0,repeats:i===1?1:2,...(i===2&&{mask:[y]})}))
  const mix={strips,root:'clip'}
  expect(inspect(scene,read,{mix,timeMs:750}).values).toMatchObject({[x]:5,[y]:20})
  const positioned=edit(scene,api,{operation:'upsert_keys',clipId:'a',property:'model3d.position.x',
    keys:[{timeMs:0,value:0},{timeMs:1000,value:10}]})
  const trimmed={...strips[0],inMs:100,outMs:900,speed:2,repeats:2}
  for(const [timeMs,value] of [[0,1],[200,5],[400,1],[800,9]]){
    const query={mix:{strips:[trimmed],root:'clip'},timeMs}
    expect(inspect(positioned,read,query).values['model3d.position.x']).toBeCloseTo(value)
    expect(inspect(positioned,read,{...query,mix:{...query.mix,root:'scene'}}).values['model3d.position.x']).toBeUndefined()
  }
  const args={operation:'mixdown',clipId:'result',name:'Result',fps:24,mix}
  await validateToolCall(api,{ownerId:projectId,edit:args},{withinBatch:true})
  const baked=edit(scene,api,args)
  expect(inspect(baked,read,{clipId:'result',timeMs:750}).values).toMatchObject({[x]:5,[y]:20})
  expect(inspect(scene,read).clips).toHaveLength(3)
  expect(()=>edit(scene,api,{...args,mix:{...mix,strips:[{...strips[0],mask:['bad']}]}})).toThrow(/mask/)
  const note=edit(baked,api,{operation:'note',clipId:'a',id:'step',label:'Step',timeMs:100})
  expect(inspect(note,read,{clipId:'a'}).clip.markers[0].label).toBe('Step')
  const changed=edit(note,api,{operation:'remove_note',clipId:'a',id:'step'})
  const rev=edit(changed,api,{operation:'dope_time',kind:'reverse-time',startMs:0,endMs:1000,properties:[x],clipId:'a'})
  expect(inspect(rev,read,{clipId:'a'}).clip.tracks[0].keyframes[0].id).toEqual(inspect(scene,read,{clipId:'a'}).clip.tracks[0].keyframes[1].id)
  const ripple=edit(rev,api,{operation:'dope_time',kind:'delete-time',startMs:250,endMs:500,properties:[x],clipId:'a'})
  expect(inspect(ripple,read,{clipId:'a'}).clip.tracks.map((t:any)=>t.keyframes.at(-1).timeMs)).toEqual([750,1000])
})
