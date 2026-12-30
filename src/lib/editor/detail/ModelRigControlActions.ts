import { linkModelLookAt, LOOK_AT_AXES, unlinkModelLookAt, setPointSpace, type LookAtSettings, type LookAtAxis, type LookAtRef } from '../../model3d/links/modelLookAt'
import { addSceneObject, updateSceneObject } from '../../model3d/source/modelSceneObjects'
import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { AIToolProperty } from '../../ai/types'
import { previewNativeSkinTestPose, type NativeSkinTestPose } from '../../model3d/modeling/organic/nativeSkinTestPose'
import { evaluatePolyObject } from '../../model3d/modeling/poly/evaluatePolyObject'
import { nativeSkinInputMesh, withNativeSkin } from '../../model3d/modeling/organic/nativeSkinCommands'
import { nativeSkinRecord } from '../../model3d/modeling/organic/nativeRigState'
import { setNativeInfluence } from '../../model3d/modeling/organic/nativeSkinBinding'
import type { BoneTransform } from '../../model3d/modeling/organic/nativeSkinSource'
import { removeNativeSkinBoneBranch } from '../../model3d/modeling/organic/removeNativeSkinBoneBranch'
import type { ModelVector } from '../../model3d/content/types'
import { bindModelRigSkeleton, removeModelRigSkeleton, withModelRigSkeleton, type ModelRigBindWeights } from '../../model3d/rig/modelRigSkeletons'
import { extendNativeSkeleton, moveNativeSkeletonJoint, nativeBoneBranch } from '../../model3d/rig/nativeSkeletonAuthoring'
import type { Model3DData } from '../../model3d/types'
import { withModelWire, withoutModelWire, modelWireChannels, type ModelWireConnection } from '../../model3d/wiring/modelWireSource'
import { makeModel3DContentCommand, resolveModelOwner } from '../geometryAuthoring/Model3DContentCommand'

type SkinEdit =
  | { operation: 'draw_bones'; rigId: string; name?: string; points: ModelVector[]; parentBoneId?: string }
  | { operation: 'move_joint'; rigId: string; boneId: string; part: 'head' | 'tail'; position: ModelVector; moveBranch?: boolean }
  | { operation: 'delete_unbound_branch'; rigId: string; boneId: string }
  | { operation: 'bind_skin'; rigId: string; objectId: string; weights: ModelRigBindWeights; boneId?: string }
  | { operation:'set_weights'; objectId:string; boneId:string; vertexIds:string[]; weight:number; lockedBoneIds?:string[] }
  | { operation: 'set_weight'; objectId: string; vertexId: string; boneId: string; weight: number; lockedBoneIds?: string[] }
  | { operation: 'set_pose'; objectId: string; boneId: string; poseDelta: BoneTransform }
  | { operation: 'delete_bound_branch'; objectId: string; boneId: string }

type WireEdit =
  | { operation: 'add_point'; id: string; name: string; position: ModelVector }
  | { operation: 'move_point'; id: string; position: ModelVector }
  | { operation: 'point_space'; id: string; position: ModelVector; parent?: LookAtRef }
  | { operation: 'look_at'; sources: LookAtRef[]; target: LookAtRef; axis: LookAtAxis; settings?: LookAtSettings }
  | { operation: 'unlink_look_at'; source: LookAtRef }
  | { operation: 'upsert'; connection: ModelWireConnection } | { operation: 'remove'; id: string }
const id = { type: 'string', minLength: 1, maxLength: 128, description: 'Stable source ID.' }
const name = { type: 'string', minLength: 1, maxLength: 80 }
const ownerId = { ...id, description: 'Source Model3D layer ID or standalone project 3D scene ID.' }
const coordinate = { type: 'number', minimum: -1e5, maximum: 1e5, description: 'One Cartesian XYZ component in the command’s documented units.' }
const vector = { type: 'object', required: ['x', 'y', 'z'], additionalProperties: false,
  properties: { x: coordinate, y: coordinate, z: coordinate } }

/** Keep individual source operations explicitly typed at the client boundary. */
function operation(name: SkinEdit['operation'] | WireEdit['operation'], properties: Record<string, AIToolProperty>, required: string[]): AIToolProperty {
  return { type: 'object', additionalProperties: false, properties: { operation: { enum: [name] }, ...properties },
    required: ['operation', ...required] }
}

const rigId = { ...id, description: 'Stable unbound skeleton ID.' }
const objectId = { ...id, description: 'Native mesh object ID in this model.' }
const boneId = { ...id, description: 'Stable bone ID in this skeleton or Skin.' }
const skinEdit = { description: 'One explicit native skeleton or Skin operation.', anyOf: [
  operation('draw_bones', { rigId, name, points: { type: 'array', minItems: 1, maxItems: 33, items: vector, description: 'Ordered chain endpoints in scene-placement metres.' },
    parentBoneId: { ...boneId, description: 'Optional branch parent. Its existing tail is the first endpoint.' } }, ['rigId', 'points']),
  operation('move_joint', { rigId, boneId, part: { enum: ['head', 'tail'], description: 'Endpoint to move on the selected bone.' },
    position: { ...vector, description: 'New endpoint in scene-placement metres.' },
    moveBranch: { type: 'boolean', description: 'Translate connected descendants with the selected joint.' } }, ['rigId', 'boneId', 'part', 'position']),
  operation('delete_unbound_branch', { rigId, boneId }, ['rigId', 'boneId']),
  operation('bind_skin', { rigId, objectId, weights: { enum: ['distance', 'bone', 'empty'], description: 'Initialize by distance, full weight to one bone, or leave vertices unweighted.' }, boneId }, ['rigId', 'objectId', 'weights']),
  operation('set_weights',{objectId,boneId,vertexIds:{type:'array',minItems:1,maxItems:4096,uniqueItems:true,items:id,description:'Stable vertex IDs from the current Skin input.'},
    weight:{type:'number',minimum:0,maximum:1,description:'One normalized weight per selected vertex.'},
    lockedBoneIds:{type:'array',maxItems:32,uniqueItems:true,items:id,description:'Preserve these deform influences.'}},['objectId','boneId','vertexIds','weight']),
  operation('set_weight', { objectId, vertexId: { ...id, description: 'Vertex ID from the active Skin input mesh.' }, boneId,
    weight: { type: 'number', minimum: 0, maximum: 1, description: 'Normalized influence for the selected deform bone.' },
    lockedBoneIds: { type: 'array', maxItems: 32, uniqueItems: true, items: id, description: 'Influences to leave unchanged during normalization.' } }, ['objectId', 'vertexId', 'boneId', 'weight']),
  operation('set_pose', { objectId, boneId, poseDelta: { type: 'object', additionalProperties: false, description: 'Static bone-local offset from rest.',
    properties: { position: { ...vector, description: 'Local position in metres.' }, rotation: { ...vector, description: 'Local XYZ rotation in degrees.' } },
    required: ['position', 'rotation'] } }, ['objectId', 'boneId', 'poseDelta']),
  operation('delete_bound_branch', { objectId, boneId }, ['objectId', 'boneId']),
] }
const path = { type: 'string', minLength: 1, maxLength: 500 }
const pointPosition = { ...vector, description: 'All coordinates in the active Point frame. New Points use world metres.' }
const endpoint = { type: 'object', required: ['instanceId', 'nodeId'], additionalProperties: false,
  description: 'Use @primitive, @shape, @scene (target only) or imported instance ID with node ID or @instance.',
  properties: { instanceId: id, nodeId: id, revision: { type: 'string', pattern: '^[a-f0-9]{64}$', description: 'Optional exact asset revision for an imported instance or node.' } } }
const rotationSettings = { type: 'object', additionalProperties: false,
  description: 'Static Look At options and fallback weight. Omitted options use free roll, no limits or correction and full weight.',
  properties: {
    weight: { type: 'number', minimum: 0, maximum: 1, description: 'Influence from sampled pose (0) to constrained rotation (1).' },
    up: { type: 'string', enum: [...LOOK_AT_AXES], description: 'Signed world up vector. Omit for the shortest arc.' },
    limits: { type: 'object', additionalProperties: false, required: ['yaw','pitch'], description: 'Symmetric limits in the sampled local pose.',
      properties: { yaw: { type: 'number', minimum: 0, maximum: 180, description: 'Maximum horizontal angle in degrees.' },
        pitch: { type: 'number', minimum: 0, maximum: 90, description: 'Maximum vertical angle in degrees.' } } },
    offset: { type: 'object', additionalProperties: false, required: ['kind','x','y','z','w'],
      description: 'Explicit normalized local correction after aiming. Supply separate requests for different offsets.',
      properties: { kind: { type: 'string', enum: ['quaternion'], description: 'Unit rotation discriminator.' },
        ...Object.fromEntries(['x','y','z','w'].map(k => [k, { type: 'number', minimum: -1, maximum: 1,
          description: 'Unit quaternion ' + k + ' component.' }])) } },
  } }
const wireEdit = { description: 'One numeric connection, world or parent-local Point helper or rotation link.', anyOf: [
  operation('add_point', { id, name, position: pointPosition }, ['id', 'name', 'position']),
  operation('move_point', { id, position: pointPosition }, ['id', 'position']),
  operation('point_space', { id, parent: { ...endpoint, description: 'Object or joint parent. Omit to return to world metres.' },
    position: { ...pointPosition, description: 'Coordinates in the NEW local frame, or in world metres when removing the parent.' } }, ['id', 'position']),
  operation('look_at', { settings: rotationSettings, sources: { type: 'array', minItems: 1, maxItems: 128, uniqueItems: true, description: 'Distinct editable source pivots that rotate toward the shared target.', items: endpoint },
    target: endpoint, axis: { type: 'string', enum: [...LOOK_AT_AXES], description: 'Signed local forward axis.' } }, ['sources','target','axis']),
  operation('unlink_look_at', { source: endpoint }, ['source']),
  operation('upsert', { connection: { type: 'object', additionalProperties: false, description: 'Numeric source-to-target connection.',
    properties: { id, source: { ...path, description: 'Driver channel from get_model3d_wires.' },
      target: { ...path, description: 'Driven channel from get_model3d_wires.' },
      multiplier: { type: 'number', minimum: -1000, maximum: 1000, description: 'Factor applied to the driver value.' },
      offset: { type: 'number', minimum: -1e6, maximum: 1e6, description: 'Constant added in the target’s authored units.' },
      enabled: { type: 'boolean', description: 'Whether this connection currently owns the target.' } },
    required: ['id', 'source', 'target', 'multiplier', 'offset', 'enabled'] } }, ['connection']),
  operation('remove', { id }, ['id']),
] }

/** Keep numeric Wire, Point and rotation edits on the same validated command.
 * Point coordinates use world metres or parent-local units. Moving a helper retains its stable ID. */
function updateConnection(data: Model3DData, edit: WireEdit): Model3DData {
  switch (edit.operation) {
    case 'point_space': return setPointSpace(data, edit.id, edit.position, edit.parent)
    case 'look_at': return linkModelLookAt(data, edit.sources, edit.target, edit.axis, edit.settings)
    case 'unlink_look_at': return unlinkModelLookAt(data, edit.source)
    case 'add_point': return addSceneObject(data, { kind: 'point', id: edit.id, name: edit.name, position: { ...edit.position } })
    case 'move_point': return updateSceneObject(data, edit.id, object => {
      if (object.kind !== 'point' || object.frozen) throw Error('Choose an unlocked Point helper.')
      return { ...object, position: { ...edit.position } }
    })
    case 'upsert': return withModelWire(data, edit.connection)
    case 'remove': return withoutModelWire(data, edit.id)
  }
}

/** Apply the same bounded chain, bind and per-vertex normalization operations
 * as IK/Rig. Unbound positions use scene-placement metres; bound pose deltas
 * use bone-local metres and degrees. Whole branches are explicitly requested. */
function updateSkin(data: Model3DData, edit: SkinEdit): Model3DData {
  if (edit.operation === 'bind_skin') return bindModelRigSkeleton(data, edit.rigId, edit.objectId, edit.weights, edit.boneId)
  if ('rigId' in edit) {
    const existing = data.rigSkeletons?.skeletons.find(item => item.id === edit.rigId)
    if (edit.operation === 'draw_bones') return withModelRigSkeleton(data, {
      id: edit.rigId, name: edit.name?.trim() ?? existing?.name ?? 'Skeleton',
      bones: extendNativeSkeleton(existing?.bones ?? [], edit.points, edit.parentBoneId),
    })
    if (!existing) throw new Error('Choose an existing unbound skeleton.')
    if (edit.operation === 'move_joint') return withModelRigSkeleton(data, { ...existing,
      bones: moveNativeSkeletonJoint(existing.bones, edit.boneId, edit.part, edit.position, edit.moveBranch) })
    const branch = nativeBoneBranch(existing.bones, edit.boneId)
    const bones = existing.bones.filter(bone => !branch.has(bone.id))
    return bones.length ? withModelRigSkeleton(data, { ...existing, bones }) : removeModelRigSkeleton(data, existing.id)
  }
  const object = data.modeling?.objects.find(item => item.id === edit.objectId)
  const source = nativeSkinRecord(object)?.settings.source
  if (!object || !source || !source.bones.some(bone => bone.id === edit.boneId)) throw new Error('Choose an existing bone on an active native Skin.')
  if (edit.operation === 'delete_bound_branch') return withNativeSkin(data, edit.objectId, removeNativeSkinBoneBranch(source, edit.boneId))
  if (edit.operation === 'set_pose') return withNativeSkin(data, edit.objectId, { ...source,
    bones: source.bones.map(bone => bone.id === edit.boneId ? { ...bone, poseDelta: edit.poseDelta } : bone) })
  const vertices=new Set(nativeSkinInputMesh(object).vertices.map(v=>v.id))
  const locked=new Set(edit.lockedBoneIds)
  for(const id of Array.from(locked))if(!source.bones.some(b=>b.id===id&&b.deform))throw Error('Unknown locked bone.')
  const weights={...source.weights}
  for(const vertexId of edit.operation==='set_weights'?edit.vertexIds:[edit.vertexId]){
    if(!vertices.has(vertexId))throw Error('The Skin input vertex no longer exists.')
    weights[vertexId]=setNativeInfluence(source.weights[vertexId]??[],source.bones,edit.boneId,edit.weight,locked)
  }
  return withNativeSkin(data,edit.objectId,{...source,weights})
}

/** Register source-only native rig and numeric 3D Wire workflows. Temporary
 * viewport gestures and test poses remain editor-session state. */
export function registerModelRigControlActions(registry: ActionRegistry): void {
  registry.register<{ ownerId: string; objectId?: string; vertexOffset?: number; testBend?:NativeSkinTestPose }>({
    id: 'model3d.inspectNativeRig', toolName: 'get_model3d_native_rig',
    description: 'Read unbound skeletons and skinned object IDs. With objectId, also read its active native Skin and a page of input vertex IDs with weights.',
    parameters: { type: 'object', properties: { ownerId, objectId: { ...objectId, description: 'Optional native skinned mesh ID.' },
      testBend:{type:'object',description:'Return evaluated vertex positions for a temporary local bend in degrees.',required:['boneId','axis','angle'],additionalProperties:false,
        properties:{boneId,axis:{enum:['x','y','z'],description:'Local axis.'},angle:{type:'number',minimum:-180,maximum:180,description:'Additive bend degrees.'}}},
      vertexOffset: { type: 'integer', minimum: 0, description: 'Zero-based offset into the Skin input vertices.' } }, required: ['ownerId'] },
    read: (args, scene) => {
      const { model } = resolveModelOwner(scene, args.ownerId)
      const objects = model.modeling?.objects ?? []
      const object = objects.find(item => item.id === args.objectId), skin = nativeSkinRecord(object)?.settings.source
      if (args.objectId && (!object || !skin)) throw new Error('Choose an existing object with an active native Skin.')
      const vertices = object && skin ? nativeSkinInputMesh(object).vertices : []
      const test=args.testBend
      if(test && (!object||!skin?.bones.some(b=>b.id===test.boneId)))throw Error('Choose an existing bone for the bend.')
      const bent=test && object?previewNativeSkinTestPose(model,object.id,test).modeling!.objects.find(o=>o.id===object.id):undefined
      const evaluated=bent?new Map(evaluatePolyObject(bent).mesh.vertices.map(v=>[v.id,v.position])):undefined
      const offset = args.vertexOffset ?? 0
      return JSON.stringify({ skeletons: model.rigSkeletons?.skeletons ?? [], objectIds: objects.filter(item => nativeSkinRecord(item)).map(item => item.id),
        ...(skin && { bones: skin.bones, bind: skin.bind.inputFingerprint, vertexCount: vertices.length, offset,
          vertices: vertices.slice(offset, offset + 100).map(vertex => ({ id: vertex.id, ...(test && {rest:vertex.position,bent:evaluated?.get(vertex.id)}), weights: skin.weights[vertex.id] ?? [] })) }) })
    },
  })
  registry.register<{ ownerId: string; edit: SkinEdit }>({
    id: 'model3d.editNativeRig', toolName: 'edit_model3d_native_rig',
    description: 'Draw unbound bone chains, move joints, explicitly delete a bone branch, bind a native mesh, or edit its Skin weights and static local pose. Uses existing topology checks and one Undo.',
    parameters: { type: 'object', properties: { ownerId, edit: skinEdit }, required: ['ownerId', 'edit'] },
    toCommand: (args, scene) => makeModel3DContentCommand(scene, args.ownerId, 'Edit native 3D rig', data => updateSkin(data, args.edit)),
  })
  registry.register<{ ownerId: string }>({
    id: 'model3d.inspectWires', toolName: 'get_model3d_wires',
    description: 'Read numeric 3D Wire channels, current connections, Look At links and world or parent-local Point helpers.',
    parameters: { type: 'object', properties: { ownerId }, required: ['ownerId'] },
    read: (args, scene) => {
      const { model } = resolveModelOwner(scene, args.ownerId)
      return JSON.stringify({ channels: modelWireChannels(model), connections: model.wires?.connections ?? [],
        lookAt: model.lookAt?.links ?? [], points: model.sceneObjects?.objects.filter(o => o.kind === 'point') ?? [] })
    },
  })
  registry.register<{ ownerId: string; edit: WireEdit }>({
    id: 'model3d.editWires', toolName: 'edit_model3d_wire',
    description: 'Edit a numeric Wire, create, parent or move a Point, or add, retarget or unlink rotation-only Look At constraints in one Undo.',
    parameters: { type: 'object', properties: { ownerId, edit: wireEdit }, required: ['ownerId', 'edit'] },
    toCommand: ({ ownerId: owner, edit }, scene) => makeModel3DContentCommand(scene, owner, 'Edit 3D connection', data => updateConnection(data, edit)),
  })
}
