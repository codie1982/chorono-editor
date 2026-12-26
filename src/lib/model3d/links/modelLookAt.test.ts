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
import { applyModelLookAt, checkLookAtHierarchy } from './applyModelLookAt'
import { modelSelectionKey } from '../inspection/modelSelection'
import { lookAtWeightPath, readLookAtWeight, writeLookAtWeight } from './lookAtWeight'
import { pointInFrame } from './pointFrame'
import { linkModelLookAt, setPointSpace, unlinkModelLookAt, LOOK_AT_AXES } from './modelLookAt'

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

describe('Look At controls', () => {
  it.each([0, .5, 1])('blends a quarter turn at weight %s and locks roll to world up', weight => {
    const node = new Group()
    node.rotation.y = -Math.PI / 2
    const linked = linkModelLookAt(pair(), [left], target, '+Z', { up: '+Y', weight })
    applyModelLookAt(linked, () => node)
    const expected = Math.PI / 2 * (weight - 1)
    expect(direction(node).x).toBeCloseTo(Math.sin(expected), 10)
    expect(direction(node).z).toBeCloseTo(Math.cos(expected), 10)
    node.rotation.set(0, 0, .7)
    applyModelLookAt(linked, () => node)
    expect(node.rotation.z).toBeCloseTo(.7 * (1 - weight), 10)
  })

  it('bounds signed yaw and pitch, handles the up pole and preserves the base at capture', () => {
    const node = new Group()
    const linked = linkModelLookAt(pair(), [left], target, '+Z', { limits: { yaw: 30, pitch: 20 }, up: '+Y' })
    for (const x of [-4, 0, 4]) {
      node.rotation.set(0,0,0)
      const frame = updateSceneObject(linked, helper.id, o => ({ ...o, position:{x,y:5,z:0} }))
      applyModelLookAt(frame, () => node)
      const ray = direction(node)
      expect(Math.atan2(ray.x,ray.z)).toBeCloseTo(Math.sign(x)*Math.PI/6, 9)
      expect(Math.asin(ray.y)).toBeCloseTo(Math.PI/9, 9)
    }
    node.rotation.set(-.14,.5,.2)
    const base = node.quaternion.clone()
    const capture = { sources:new Set([modelSelectionKey(left)]), offsets:new Map() }
    applyModelLookAt(linked, () => node, capture)
    expect(node.quaternion.equals(base)).toBe(true)
    const offset = capture.offsets.get(modelSelectionKey(left))
    expect(offset.kind).toBe('quaternion')
    const corrected = linkModelLookAt(pair(),[left],target,'+Z',{offset,up:'+Y'})
    applyModelLookAt(corrected, () => node)
    expect(Math.abs(node.quaternion.dot(base))).toBeCloseTo(1,10)
    applyModelLookAt(updateSceneObject(corrected, helper.id, o => ({ ...o, position:{x:3,y:0,z:0} })), () => node)
    expect(node.quaternion.angleTo(base)).toBeCloseTo(Math.PI/2,8)
  })

  it.each(LOOK_AT_AXES)('keeps the signed %s up vector aligned after diagonal clamping', up => {
    const node = new Group()
    const frame = updateSceneObject(pair(), helper.id, o => ({ ...o, position: { x: 4, y: 3, z: 1 } }))
    applyModelLookAt(linkModelLookAt(frame, [left], target, '+Z', { up, limits: { yaw: 7, pitch: 8 } }), () => node)
    const heading = direction(node)
    const actual = direction(node, new Vector3(0, 1, 0))
    const axis = new Vector3().setComponent('XYZ'.indexOf(up[1]), up[0] === '-' ? -1 : 1)
    const expected = axis.addScaledVector(heading, -axis.dot(heading)).normalize()
    expect(Math.atan2(heading.x, heading.z) * 180 / Math.PI).toBeCloseTo(7, 8)
    expect(Math.asin(heading.y) * 180 / Math.PI).toBeCloseTo(8, 8)
    expect(actual.distanceTo(expected)).toBeLessThan(1e-9)
  })

  it.each([.5, 1])('preserves the intentional roll after clipping at weight %s', weight => {
    const node = new Group()
    const frame = updateSceneObject(pair(), helper.id, o => ({ ...o, position: { x: 4, y: 3, z: 1 } }))
    const offset = { kind: 'quaternion' as const, x: 0, y: 0, z: Math.sin(.2), w: Math.cos(.2) }
    const sample = (limited: boolean) => {
      node.quaternion.identity()
      const settings = { up: '+Y' as const, weight, offset, limits: limited ? { yaw: 7, pitch: 8 } : undefined }
      applyModelLookAt(linkModelLookAt(frame, [left], target, '+Z', settings), () => node)
      const f = direction(node)
      const u = direction(node, new Vector3(0, 1, 0))
      const right = new Vector3(f.z, 0, -f.x).normalize()
      return Math.atan2(-u.dot(right), u.dot(f.cross(right)))
    }
    const roll = sample(false)
    if (weight === 1) expect(roll).toBeCloseTo(.4, 10)
    expect(sample(true)).toBeCloseTo(roll, 10)
  })

  it('keeps a local Point in the evaluated parent frame and rejects feedback', () => {
    const parent = new Group(), eye = new Group()
    parent.position.set(1,0,0)
    parent.scale.set(2,1,3)
    parent.rotation.y = Math.PI/2
    const attached = setPointSpace(pair(),helper.id,{x:0,y:0,z:1},right)
    const linked = linkModelLookAt(attached,[left],target,'+Z')
    const resolve = (ref: typeof left) => ref.nodeId === left.nodeId ? eye : parent
    const guide = applyModelLookAt(linked, resolve)[0]
    expect(guide.position.x).toBeCloseTo(4)
    expect(direction(eye).x).toBeCloseTo(1)
    const matrix = parent.matrixWorld.toArray()
    expect(pointInFrame(guide.position,matrix,true).z).toBeCloseTo(1)
    expect(pointInFrame({x:1,y:0,z:0},matrix,true,true).z).toBeCloseTo(1/3)
    expect(linked.sceneObjects!.objects[0].position.z).toBe(1)
    expect(() => setPointSpace(linked,helper.id,helper.position,left)).toThrow(/cycle/)
    eye.add(parent)
    expect(() => applyModelLookAt(linked, resolve)).toThrow(/descendant/)
  })

  it('accepts a read-only sparse bone only when the revision and decoded hierarchy agree', () => {
    const bone = {instanceId:'primary',nodeId:'n2'}
    const data = setPointSpace(pair(),helper.id,helper.position,bone)
    expect(data.content!.instances.primary.nodes).not.toHaveProperty('n2')
    expect(() => checkLookAtHierarchy(data, () => inventory)).toThrow(/missing/)
    const node = {id:'n2',name:'Head',kind:'Bone',materialIds:[],parentId:null,visible:true,
      position:{x:0,y:0,z:0},rotation:{x:0,y:0,z:0},scale:{x:1,y:1,z:1}}
    expect(() => checkLookAtHierarchy(data, () => ({...inventory,nodes:[node]}))).not.toThrow()
    expect(() => setPointSpace(data,helper.id,helper.position,{...bone,revision:'f'.repeat(64)})).toThrow(/parent/)
    const scene = modelBoxScene(0)
    scene.layers[0].model3d = data
    expect(parseSceneJson(JSON.stringify(scene),true).layers[0].model3d?.sceneObjects).toEqual(data.sceneObjects)
    const detached = setPointSpace(data,helper.id,helper.position)
    expect(detached.sceneObjects!.objects[0]).not.toHaveProperty('parent')
  })

  it('addresses weight by source across retargeting, saved clips, Wires and source reordering', () => {
    const layer = newModelLayer('model','mesh')
    const path = lookAtWeightPath(left), other = lookAtWeightPath(right)
    const linked = linkModelLookAt(pair(),[left,right],target,'+Z')
    layer.model3d = linked
    expect(readLookAtWeight(layer,path)).toBe(1)
    expect(readLookAtWeight(writeLookAtWeight(layer,path,.6),path)).toBe(.6)
    const reordered = linkModelLookAt(linked,[left],target,'+X')
    const wired = withModelWire(reordered,{id:'follow',source:path,target:other,multiplier:2,offset:0,enabled:true})
    layer.model3d = { ...wired, animation:{version:2, activeClipId:'blend',clips:[{id:'blend',name:'Weight',durationMs:1000,
      autoplay:false,loop:false,tracks:[{target:'layers.content.'+path,keyframes:[0,1].map(i=>({
        id:'key'+i,timeMs:1000*i,value:i,easing:{type:'linear' as const}
      }))}]}]} }
    validateModel(layer.model3d)
    expect(() => unlinkModelLookAt(layer.model3d!,left)).toThrow(/Weight keys/)
    const scene = { ...emptyScene(),layers:[layer] }
    for (const t of [250,750,0,1000]) {
      const frame = prepareRenderFrame(scene,t).scene.layers[0]
      expect(readLookAtWeight(frame,path)).toBeCloseTo(t/1000)
      expect(readLookAtWeight(frame,other)).toBeCloseTo(Math.min(1,t/500))
    }
    expect(() => linkModelLookAt(pair(),[left],target,'+X',{weight:-1})).toThrow(/weight/)
    expect(() => linkModelLookAt(pair(),[left],target,'+X',{limits:{yaw:0,pitch:91}})).toThrow(/limits/)
  })
})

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
    expect(() => setPointSpace(wired,helper.id,helper.position,right)).toThrow(/keys and Wires/)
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
