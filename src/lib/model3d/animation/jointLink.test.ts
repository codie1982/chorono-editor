import {sampleJointFlight} from './jointFlight'
import type {JointLink} from './jointLink'
import { it, expect } from 'vitest'
import { emptyScene, newRectLayer, newTimeline } from '../../defaults'
import { newModelLayer } from '../source/modelDefaults'
import { cameraFromView } from '../source/modelSceneObjects'
import { modelBoxCamera } from '../source/modelBoxView'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { assertJointLink, projectJointLinks } from './jointLink'
import { editJoint } from './jointEditing'
import { boxShotPlan } from './boxShots'
import type { ModelResourceLookup } from '../inspection/types'
import '../../registry/bootstrap'

const revision = 'a'.repeat(64)
const box = newModelLayer('box', 'asset')
const cameraIds = ['close', 'creek', 'far']
const shots = [
  { firstFrame: 0, lastFrame: 44, cameraId: 'close' },
  { firstFrame: 44, lastFrame: 160, cameraId: 'creek' },
  { firstFrame: 160, lastFrame: 191, cameraId: 'far' },
]
const clock = { fps: 24, shots }
box.model3d!.sceneObjects = { objects: cameraIds.map((id) => cameraFromView(id, modelBoxCamera(box.model3d!), id)) }
box.model3d!.boxShots = clock
box.startMs = 10
box.transform = { ...box.transform, x: 100, y: 30, scaleX: 2, scaleY: 2, anchorX: 0, anchorY: 0 }
const parent = newRectLayer()
parent.transform = { ...parent.transform, x: 5, y: 10, scaleX: 3, scaleY: 2, anchorX: 0, anchorY: 0 }
const follower = newRectLayer()
follower.parentId = parent.id
follower.transform = { ...follower.transform, anchorX: 2, anchorY: 1 }
const scene = { ...emptyScene(), layers: [box, parent, follower], timelines: [newTimeline()] }
const lookup: ModelResourceLookup = () =>
  ({
    bytes: 0,
    inventory: { revision, nodes: [{ id: 'n7', kind: 'Bone' }] },
    inspector: {
      projectJoint: (data: any) => ({ x: data.boxView.cameraId === 'close' ? 20 : 50, y: 25, visible: true }),
    },
  }) as any
const attached = () =>
  editJoint(
    scene,
    {
      kind: 'attach',
      layerId: follower.id,
      link: {
        ownerId: 'box',
        instanceId: 'primary',
        jointId: 'n7',
        assetRevision: revision,
        socket: { x: 0, y: 0, z: 0 },
      },
    },
    lookup
  )
it('transfers finger to nose across a cut in world metres, then seeks back and bakes',()=>{
  const live:ModelResourceLookup=()=>({
    ...lookup('asset'),inventory:{revision,nodes:[{id:'n7',kind:'Bone'},{id:'n8',kind:'Bone'}]},
    inspector:{projectJoint:(data:typeof box.model3d,l:JointLink,_w:number,_h:number,_r:unknown,t:number)=>{
      const p=sampleJointFlight(l,t,j=>({position:{x:j.jointId==='n8'?30:0,y:0,z:0},visible:true}))
      return {x:(data?.boxView?.kind==='scene-camera'&&data.boxView.cameraId==='close'?20:50)+p.position.x,
        y:25-p.position.y*100,visible:p.visible}
    }}
  }) as unknown as ReturnType<ModelResourceLookup>
  const source=attached(),base=source.layers[2].modelJoint!
  const handoff={jointId:'n8',socket:base.socket,startMs:1500,endMs:2500,lift:.12}
  const edit={kind:'attach' as const,layerId:follower.id,link:{...base,handoff}}
  const linked=editJoint(source,edit,live)
  for(const [t,x,y] of [[2500,83,34],[1500,43,34],[2000,73,22],[1500,43,34]]){
    const frame=prepareRenderFrame(linked,t)
    const p=projectJointLinks(frame.scene,t,frame.overrides,live,true).scene.layers[2]
    expect(p.transform.x).toBeCloseTo(x)
    expect(p.transform.y).toBeCloseTo(y)
  }
  const baked=editJoint(linked,{kind:'bake_link',layerId:follower.id,timelineId:linked.timelines[0].id,fps:24},live)
  expect(baked.layers[2].modelJoint).toBeUndefined()
  expect(()=>editJoint(source,{...edit,link:{...base,handoff:{...handoff,jointId:'n404'}}},live)).toThrow()
  expect(()=>assertJointLink({...base,handoff:{...handoff,endMs:100}})).toThrow()
})

it('resolves live cameras at 44 and 160 independent of seeks and the local box start', () => {
  const plan = boxShotPlan(box.model3d!, clock)
  expect(plan.items.map((s) => s.frameCount)).toEqual([44, 116, 32])
  const source = attached()
  for (const [frame, id] of [
    [191, 'far'],
    [44, 'creek'],
    [43, 'close'],
    [160, 'far'],
    [159, 'creek'],
    [0, 'close'],
  ] as const) {
    const t = 10 + (frame * 1000) / 24,
      p = prepareRenderFrame(source, t)
    expect(p.scene.layers[0].model3d?.boxView).toMatchObject({ cameraId: id })
    const result = projectJointLinks(p.scene, t, p.overrides, lookup, true).scene.layers[2]
    expect(result.transform.x).toBeCloseTo(((id === 'close' ? 20 : 50) * 2 + 100 - 5) / 3 - 2, 8)
    expect(result.transform.y).toBeCloseTo(34, 8)
  }
  for (const firstFrame of [41, 45])
    expect(() =>
      boxShotPlan(box.model3d!, {
        ...clock,
        shots: [shots[0], { ...shots[1], firstFrame: firstFrame === 45 ? 46 : firstFrame }],
      })
    ).toThrow()
  expect(() => boxShotPlan(box.model3d!, { ...clock, shots: [{ ...shots[0], cameraId: 'bad' }] })).toThrow()
})
it('rejects stale targets, hides clipped joints, detaches at a pose or emits separate XY keys', () => {
  const source = attached()
  const layerId = follower.id
  const frame = prepareRenderFrame(source, 0)
  const invisible = (() => ({
    inspector: { projectJoint: () => ({ visible: false }) },
  })) as unknown as ModelResourceLookup
  expect(projectJointLinks(frame.scene, 0, frame.overrides, invisible, true).scene.layers[2].hidden).toBe(true)
  expect(() => projectJointLinks(frame.scene, 0, frame.overrides, () => undefined, true)).toThrow(/rebind/)
  expect(editJoint(source, { kind: 'detach', layerId, timeMs: 0 }, lookup).layers[2].transform.x).toBeCloseTo(43)
  const baked = editJoint(source, { kind: 'bake_link', layerId, timelineId: source.timelines[0].id, fps: 24 }, lookup)
  expect(baked.timelines[0].tracks.map((t) => t.keyframes.length)).toEqual([25, 25])
  expect(baked.layers[2].modelJoint).toBeUndefined()
  expect(source.layers[2].modelJoint).toBeDefined()
})

it('suspends absolute flight while pinned, restores the curves and offers additive XY explicitly', () => {
  const source = attached()
  const layerId = follower.id
  const clip = source.timelines[0]
  const track = {
    target: 'layers.' + layerId + '.transform.x',
    keyframes: [{id:'offset',timeMs:0,value:follower.transform.x+155,easing:{type:'linear' as const}}],
  }
  const keyed = {...source,timelines:[{...clip,tracks:[track]}]}
  const project = (input: typeof keyed) => {
    const frame = prepareRenderFrame(input, 0)
    return projectJointLinks(frame.scene, 0, frame.overrides, lookup, true).scene.layers[2].transform.x
  }
  expect(project(keyed)).toBeCloseTo(43)
  const linked = keyed.layers[2]
  const offset = {...keyed,layers:[box,parent,{...linked,modelJoint:{...linked.modelJoint!,xyMode:'offset' as const}}]}
  expect(project(offset)).toBeCloseTo(198)
  expect(() => editJoint(keyed,{kind:'detach',layerId,timeMs:0},lookup)).toThrow(/XY keys/)
  const restored = editJoint(keyed,{kind:'clear_link',layerId},lookup)
  expect(restored.timelines[0].tracks[0]).toBe(track)
  expect(restored.layers[2].modelJoint).toBeUndefined()
})

it('preserves the current pose or a moving path across camera cuts without rewriting XY keys',()=>{
  const {ownerId,instanceId,assetRevision,jointId,socket}=attached().layers[2].modelJoint!
  const edit={kind:'attach' as const,layerId:follower.id,link:{ownerId,instanceId,assetRevision,jointId,socket}}
  const clip=scene.timelines[0]
  const source={...scene,composition:{...scene.composition,durationMs:2505,frameRate:24},
    timelines:[{...clip,durationMs:2505,loop:false,tracks:[{target:'layers.'+follower.id+'.transform.x',
      keyframes:[0,2505].map(timeMs=>({id:'xy'+timeMs,timeMs,value:50+timeMs/100,easing:{type:'linear' as const}}))}]}]}
  const current=editJoint(source,{...edit,keepTimeMs:500},lookup)
  const linked=editJoint(source,{...edit,keepMotion:true},lookup)
  const project=(result:typeof scene,t:number)=>{
    const frame=prepareRenderFrame(result,t)
    return projectJointLinks(frame.scene,t,frame.overrides,lookup,true).scene.layers[2].transform.x
  }
  expect(project(current,500)).toBeCloseTo(55)
  expect(project(current,2000)).toBeCloseTo(90)
  expect(linked.timelines).toBe(source.timelines)
  for(const t of [2505,2000,0,500,1500,2503,2000])
    expect(project(linked,t)).toBeCloseTo(50+t/100)
  expect(()=>editJoint(source,{...edit,keepMotion:true,keepTimeMs:0},lookup)).toThrow(/one joint/)
  expect(()=>editJoint(source,{...edit,keepTimeMs:3000},lookup)).toThrow(/composition/)
  const stored=linked.layers[2].modelJoint!
  expect(()=>assertJointLink({...stored,reference:{...stored.reference!,points:[]}})).toThrow(/motion/)
  const restored=editJoint(linked,{kind:'clear_link',layerId:follower.id},lookup)
  expect(restored.timelines).toBe(source.timelines)
})

it('checks real perspective depth and clipping in the render composition', async () => {
  const { Group, Bone, Mesh, BoxGeometry, MeshBasicMaterial } = await import('three')
  const { prepareModelSource } = await import('../resources/modelInventory')
  const { ModelComposition } = await import('../render/ModelComposition')
  const { modelDefaults } = await import('../source/modelDefaults')
  const root = new Group(),
    bone = new Bone(),
    cube = new Mesh(new BoxGeometry(), new MeshBasicMaterial())
  root.add(bone, cube)
  const parser = {
    associations: new Map([[bone, { nodes: 0 }]]),
    json: { nodes: [{}] },
  } as unknown as import('three/addons/loaders/GLTFLoader.js').GLTFParser
  const source = prepareModelSource(root, [], parser, revision)
  const world = new ModelComposition(source, () => source)
  const model = modelDefaults('box')
  model.camera = { ...model.camera, yaw: 0, pitch: 0, distance: 4, fov: 60 }
  const link = attached().layers[2].modelJoint!
  const jointId = source.inventory.nodes.find((n) => n.kind === 'Bone')!.id
  try {
    world.configure(model, 800, 400)
    const sample = (x: number, z: number) =>
      world.projectJoint({ ...link, jointId, socket: { x, y: 0, z } }, 800, 400)
    const center = sample(0, 0)
    expect(center.visible).toBe(true)
    expect(center.x).toBeCloseTo(400, 8)
    expect(center.y).toBeCloseTo(200, 8)
    // A unit cube has bounding radius √3/2. Framing maps that to one unit.
    const framedX = 2 / Math.sqrt(3)
    expect(sample(1, 0).x).toBeCloseTo(400 + (framedX * 200) / 4 / Math.tan(Math.PI / 6), 6)
    expect(sample(20, 0).visible).toBe(false)
    expect(sample(0, 6).visible).toBe(false)
    expect(() => world.projectJoint({ ...link, jointId, assetRevision: 'b'.repeat(64) }, 800, 400)).toThrow(/Rebind/)
  } finally {
    world.dispose()
    cube.geometry.dispose()
    cube.material.dispose()
  }
})
