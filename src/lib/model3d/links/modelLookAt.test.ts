import { Bone, BoxGeometry, Group, Mesh, MeshStandardMaterial, Vector3, type Object3D } from 'three'
import { describe, expect, it } from 'vitest'
import '../../registry/bootstrap'
import { emptyScene } from '../../defaults'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { modelBoxScene } from '../__tests__/modelBoxScene'
import { withModelWire, modelWireChannels } from '../wiring/modelWireSource'
import { addPrimitive, updatePrimitive } from '../modeling/poly/primitiveSource'
import { copyModelObjects } from '../modeling/object-tools/copyModelObjects'
import { ModelComposition } from '../render/ModelComposition'
import { balancedPbrLighting } from '../renderSettings/modelRenderSettings'
import { prepareModelSource } from '../resources/modelInventory'
import { assertModelWebPlaybackExport } from '../source/modelCapabilities'
import { addSceneObject, updateSceneObject } from '../source/modelSceneObjects'
import { modelDefaults, newModelLayer, validateModel } from '../source/modelDefaults'
import { removeModelSceneObjects } from '../source/modelSceneDeletion'
import { applyModelLookAt } from './applyModelLookAt'
import { linkModelLookAt, unlinkModelLookAt, LOOK_AT_AXES } from './modelLookAt'

const left = { instanceId: '@primitive', nodeId: 'left' }
const right = { ...left, nodeId: 'right' }
const target = { instanceId: '@scene', nodeId: 'focus' }
const helper = { id: 'focus', name: 'Point', kind: 'point' as const, position: { x: 0, y: 0, z: 3 } }
const inventory = { revision: 'a'.repeat(64), nodes: [], clips: [], textures: [], textureColorSpaces: [], materials: {} }

/** Independent signed-axis check uses two transformed points, without a quaternion decomposition. */
function direction(node: Object3D, local = new Vector3(0, 0, 1)) {
  return node.localToWorld(local).sub(node.getWorldPosition(new Vector3())).normalize()
}

/** Two editable sources and a single non-rendered world point. */
function pair() {
  const first = addPrimitive(modelDefaults('mesh'), inventory, 'box', 'left')
  return addSceneObject(addPrimitive(first, inventory, 'box', 'right'), helper)
}

describe('Link → Look At', () => {
  it('aims both eyes at a moving point through rotated, nonuniform parents while preserving local translation', () => {
    const parent = new Group(), l = new Bone(), r = new Bone()
    parent.position.set(1, 2, -1); parent.rotation.set(.1, -.3, .2); parent.scale.set(2, .7, 1.4)
    parent.add(l, r); l.position.x = -.4; r.position.x = .4
    const model = linkModelLookAt(pair(), [left, right], target, '+Z')
    for (const x of [0, 2, -1, 0]) {
      const frame = updateSceneObject(model, helper.id, o => ({ ...o, position: { ...helper.position, x } }))
      l.rotation.set(0, .4, .2); r.rotation.set(0, -.3, .1)
      applyModelLookAt(frame, ref => ref.nodeId === 'left' ? l : r)
      for (const node of [l, r]) {
        const ray = new Vector3(x, 0, 3).sub(node.getWorldPosition(new Vector3())).normalize()
        expect(direction(node).distanceTo(ray)).toBeLessThan(1e-10)
      }
      expect(direction(l).distanceTo(direction(r))).toBeGreaterThan(.1)
      expect([l.position.x,r.position.x]).toEqual([-.4,.4])
    }
    expect(model.sceneObjects!.objects[0]).toBe(helper)
  })

  it.each(LOOK_AT_AXES)('handles %s with mirrored local scale, antipodes, coincident targets and a singular parent', axis => {
    const parent = new Group(), node = new Group()
    parent.add(node); node.scale.x = -1
    const local = new Vector3()
    local[axis[1].toLowerCase() as 'x'|'y'|'z'] = axis[0] === '+' ? 1 : -1
    const expected = direction(node, local.clone()).negate()
    const model = linkModelLookAt(pair(), [left], target, axis)
    const at = (v: Vector3) => applyModelLookAt(updateSceneObject(model, helper.id,
      o => ({ ...o, position: { x: v.x, y: v.y, z: v.z } })), () => node)
    at(expected)
    expect(direction(node,local).distanceTo(expected)).toBeLessThan(1e-10)
    const q = node.quaternion.clone()
    at(new Vector3())
    parent.scale.y = 0
    at(new Vector3(2, 1, 3))
    expect(node.quaternion.equals(q)).toBe(true)
    expect(node.scale.toArray()).toEqual([-1,1,1])
  })

  it('solves target ancestors before their consumers, rejecting feedback before changing a pose', () => {
    const parent = new Group(), child = new Group(), viewer = new Group()
    parent.add(child); child.position.z = 2; viewer.position.y = 1
    const base = addPrimitive(pair(), inventory, 'box', 'arm')
    const arm = { ...left, nodeId: 'arm' }
    const nodes = new Map([['arm',parent],['left',viewer],['right',child]])
    const resolver = (ref: typeof arm) => nodes.get(ref.nodeId)
    const linked = linkModelLookAt(linkModelLookAt(base, [left], right, '+Z'), [arm], target, '+X')
    applyModelLookAt(linked, resolver)
    expect(direction(viewer).distanceTo(new Vector3(-2,-1,0).normalize())).toBeLessThan(1e-10)
    const feedback = linkModelLookAt(linked, [arm], right, '+X')
    expect(() => applyModelLookAt(feedback, resolver)).toThrow(/descendant/)
  })

  it('rejects invalid graphs and preserves shared targets on copy, retarget, delete and unlink', () => {
    const base = pair()
    const linked = linkModelLookAt(base,[left],right,'+X')
    expect(() => linkModelLookAt(linked,[right],left,'-Z')).toThrow(/cycle/)
    expect(() => linkModelLookAt(base,[left],left,'+Z')).toThrow(/itself/)
    expect(() => linkModelLookAt(base,[target],left,'+Z')).toThrow(/rotation/)
    expect(() => linkModelLookAt(base,[left],{ ...target, nodeId:'missing' },'+Z')).toThrow(/missing/)
    expect(() => linkModelLookAt(updatePrimitive(base,'left',o => ({...o,frozen:true})),[left],target,'+Z')).toThrow(/Unlock/)
    const copy = copyModelObjects(linked, [{sourceId:'left',id:'a'},{sourceId:'right',id:'b'}], {x:1,y:0,z:0})
    expect(copy.lookAt?.links[1]).toMatchObject({source:{nodeId:'a'},target:{nodeId:'b'}})
    const shared = linkModelLookAt(linked,[left,right],target,'+Z')
    expect(shared.lookAt?.links).toHaveLength(2)
    const single = unlinkModelLookAt(shared,left)
    expect(single.lookAt!.links[0].source).toEqual(right)
    expect(unlinkModelLookAt(single,right)).toEqual(base)
    const deleted = removeModelSceneObjects(shared,{primitiveIds:[],instanceIds:[],sceneObjectIds:['focus']})
    expect(deleted.lookAt).toBeUndefined()
    validateModel(deleted)
    const scene = modelBoxScene(0)
    scene.layers[0].model3d = shared
    expect(parseSceneJson(JSON.stringify(scene),true).layers[0].model3d?.lookAt).toEqual(shared.lookAt)
    expect(() => assertModelWebPlaybackExport(scene)).toThrow(/Look At/)
  })

  it('samples Point XYZ through the clip and Wire paths and recomputes rotation in reused composition frames', () => {
    const root = new Group(), mesh = new Mesh(new BoxGeometry(), new MeshStandardMaterial())
    root.add(mesh)
    const source = prepareModelSource(root, [], undefined, inventory.revision)
    const world = new ModelComposition(source, () => source)
    const path = 'model3d.sceneObjects.objectsById.focus.position.'
    const layer = newModelLayer('model', 'mesh')
    const data = updatePrimitive(pair(),'left',o => ({...o, name:'Look source', position:{x:0,y:0,z:0}}))
    const linked = linkModelLookAt(data,[left],target,'+Z')
    expect(modelWireChannels(linked).filter(c=>c.path.includes('focus')).map(c=>c.path)).toEqual(['x','y','z'].map(k=>path+k))
    const wired = withModelWire(linked,{id:'wire',source:path+'x',target:path+'y',multiplier:2,offset:0,enabled:true})
    layer.model3d = { ...wired, animation: {version:2, activeClipId:'move',clips:[{id:'move',name:'Sweep',durationMs:1000,
      autoplay:false,loop:false,tracks:[{target:'layers.content.'+path+'x',keyframes:[0,1].map(i=>({
        id:'key'+i,timeMs:1000*i,value:2*i,easing:{type:'linear' as const}
      }))}]}]} }
    const scene = { ...emptyScene(), layers:[layer] }
    try {
      validateModel(layer.model3d)
      for (const t of [500, 0, 500]) {
        const frame = prepareRenderFrame(scene,t).scene.layers[0].model3d!
        world.configure(frame,160,120)
        world.withRenderView(view => {
          const expected = new Vector3(t/500,t/250,3).normalize()
          expect(direction(view.getObjectByName('Look source')!).distanceTo(expected)).toBeLessThan(1e-8)
          expect(view.getObjectByName('Point')).toBeUndefined()
        },balancedPbrLighting)
      }
      world.configure(data,160,120)
      world.withRenderView(view => expect(direction(view.getObjectByName('Look source')!).z).toBeCloseTo(1),balancedPbrLighting)
    } finally { world.dispose(); mesh.geometry.dispose(); mesh.material.dispose() }
  })
})
