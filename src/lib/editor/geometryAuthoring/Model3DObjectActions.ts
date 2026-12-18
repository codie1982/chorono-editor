import { hashCanonicalRecords } from '../../hash/CanonicalRecordHash'
import { measureMesh, type MeasurementRequest } from '../../model3d/measurement/meshMeasurement'
import type { ActionRegistry } from '../../ai/ActionRegistry'
import type { AIToolProperty } from '../../ai/types'
import { assertModelChannelValue, modelChannels, writeModelChannelValue } from '../../model3d/animation/modelChannels'
import { modelOwnedChannels } from '../../model3d/animation/modelClipOwnership'
import { cameraFromView, addSceneObject, withSceneLightType, MODEL_LIGHT_TYPES, type ModelLightType } from '../../model3d/source/modelSceneObjects'
import { addPrimitive, type PrimitiveKind } from '../../model3d/modeling/poly/primitiveSource'
import { changePrimitiveSegments } from '../../model3d/modeling/poly/primitiveSegmentActions'
import type { PrimitiveSegmentAxis } from '../../model3d/modeling/poly/primitiveSegments'
import { objectMeshSnapshot } from '../../model3d/modeling/poly/editableMesh'
import { convertPrimitiveToEditable } from '../../model3d/modeling/poly/convertEditableMesh'
import { polyModifierRecords } from '../../model3d/modeling/stack/polyStackSource'
import { evaluatePolyObject } from '../../model3d/modeling/poly/evaluatePolyObject'
import { topologyFingerprint } from '../../model3d/modeling/stack/contracts'
import type { ChronoScene } from '../../types'
import { assertModelSourceDrivers } from '../detail/ModelSourceDrivers'
import { editableModelOwner, makeModel3DContentCommand, resolveModelOwner } from './Model3DContentCommand'

import { hierarchyCommand, type HierarchyEdit } from './Model3DHierarchy'
import { makeModelObjectMirrorCommand } from './Model3DObjectMirrorCommand'
import type { ModelObjectMirrorSettings } from '../../model3d/modeling/object-tools/modelObjectMirror'

type Edit =
  | HierarchyEdit
  | ({ operation:'mirror'; objectIds:string[] } & ModelObjectMirrorSettings)
  | { operation: 'add_primitive'; objectId: string; kind: PrimitiveKind }
  | { operation: 'add_camera'; objectId: string; name: string }
  | { operation: 'add_light'; objectId: string; name: string; lightType: ModelLightType }
  | { operation: 'set_render_camera'; objectId: string }
  | { operation: 'set_segments'; objectId: string; axis: PrimitiveSegmentAxis; count: number }
  | { operation: 'convert_mesh'; objectId: string; fingerprint: string }
  | { operation: 'set_channel'; property: string; value: number | boolean | string }

const ownerId = { type: 'string', minLength: 1, maxLength: 128, description: 'Source Model3D layer ID or project 3D scene ID.' }
const objectId = { type: 'string', minLength: 1, maxLength: 80, description: 'Stable native object ID within the scene.' }
const name = { type: 'string', minLength: 1, maxLength: 80 }

/** One closed operation with explicit object identity and validated fields. */
function operation(name: Edit['operation'], properties: Record<string, AIToolProperty>, required: string[]): AIToolProperty {
  return { type: 'object', additionalProperties: false, properties: { operation: { enum: [name] }, ...properties },
    required: ['operation', ...required] }
}

const treeKind = {description:'Hierarchy category. A node also requires its imported instance ID.',enum:['primitive','shape','camera','light','instance','node']}
const coordinate = { type:'number', minimum:-1e5, maximum:1e5 }
const editSchema = { description: 'One native 3D object edit, using local metres and degrees.', anyOf: [
  operation('rename',{objectId,name,kind:treeKind,instanceId:objectId},['kind','objectId','name']),
  operation('remove',{objectId,kind:{description:'Removable hierarchy category. Imported nodes cannot be removed individually.',enum:['primitive','shape','camera','light','instance']}},['kind','objectId']),
  operation('mirror',{objectIds:{description:'Distinct visible native mesh IDs to copy as a group.',type:'array',items:objectId,minItems:1,maxItems:15,uniqueItems:true},
    axes:{description:'Reflect across each selected coordinate plane through the origin.',type:'array',items:{enum:['x','y','z']},minItems:1,maxItems:3,uniqueItems:true},space:{description:'Use world axes or the first object’s unscaled local axes.',enum:['world','local']},
    origin:{description:'Mirror plane origin in metres.',type:'object',additionalProperties:false,properties:{x:coordinate,y:coordinate,z:coordinate},required:['x','y','z']}},
    ['objectIds','axes','origin','space']),
  operation('add_primitive', { objectId, kind: { enum: ['box', 'sphere', 'cylinder', 'cone', 'plane'], description: 'Native parametric geometry kind.' } }, ['objectId', 'kind']),
  operation('add_camera', { objectId, name }, ['objectId', 'name']),
  operation('add_light', { objectId, name, lightType: { enum: [...MODEL_LIGHT_TYPES], description: 'Scene lamp type. Area is an authored coverage guide in this profile.' } }, ['objectId', 'name', 'lightType']),
  operation('set_render_camera', { objectId }, ['objectId']),
  operation('set_segments', { objectId, axis: { enum: ['x', 'y', 'z', 'radial', 'latitude', 'height'], description: 'Segment axis admitted by this primitive kind.' },
    count: { type: 'integer', minimum: 1, maximum: 128, description: 'Integer subdivision count, bounded by the native primitive face budget.' } }, ['objectId', 'axis', 'count']),
  operation('convert_mesh', { objectId, fingerprint: { type: 'string', minLength: 1, maxLength: 128, description: 'Current input topology fingerprint from get_model3d_mesh.' } }, ['objectId', 'fingerprint']),
  operation('set_channel', { property: { type: 'string', minLength: 1, maxLength: 500, description: 'Registered stable model3d.* property path.' },
    value: { description: 'Static number, visibility or color matching the registered channel.', anyOf: [{ type: 'number' }, { type: 'string' }, { type: 'boolean' }] } }, ['property', 'value']),
] }

/** Mutate model source using the native primitive, camera and mesh commands.
 * Static channel writes preserve all authored clip and Wire ownership. */
function editObject(scene: ChronoScene, id: string, edit: Edit) {
  if (edit.operation==='mirror') return makeModelObjectMirrorCommand(scene,id,edit.objectIds,edit)
  if (edit.operation==='rename'||edit.operation==='remove') return hierarchyCommand(scene,id,edit)
  const { layer } = editableModelOwner(scene, id)
  return makeModel3DContentCommand(scene, id, 'Edit 3D object', data => {
    switch (edit.operation) {
      case 'add_primitive': return addPrimitive(data, undefined, edit.kind, edit.objectId)
      case 'add_camera': {
        const view = data.content?.view ?? { projection: 'perspective', orthoHeight: 2.8 }
        return addSceneObject(data, cameraFromView(edit.objectId, { ...view, ...data.camera }, edit.name.trim()))
      }
      case 'add_light': return addSceneObject(data, withSceneLightType({ id: edit.objectId, name: edit.name.trim(), kind: 'light',
        position: { x: 3, y: 5, z: 4 }, target: { x: 0, y: 0, z: 0 }, color: '#ffffff', intensity: 3, shadows: false }, edit.lightType))
      case 'set_render_camera': {
        const objects = data.sceneObjects
        if (!objects?.objects.some(object => object.id === edit.objectId && object.kind === 'camera' && object.renderable !== false)) {
          throw new Error('Choose an output-enabled camera in this 3D scene.')
        }
        return edit.objectId === objects.activeCameraId ? data : { ...data, sceneObjects: { ...objects, activeCameraId: edit.objectId } }
      }
      case 'set_segments': return changePrimitiveSegments(data, edit.objectId, edit.axis, edit.count)
      case 'convert_mesh': return convertPrimitiveToEditable(data, edit.objectId, edit.fingerprint)
      case 'set_channel': {
        const { property, value } = edit
        if (!modelChannels(data).includes(property) || modelOwnedChannels(layer).has(property)) throw new Error('Channel is unavailable or driven. Edit its owning 3D clip, Wire or native controller.')
        const object = /^model3d\.(modeling|sceneObjects)\.objectsById\.([^.]+)\./.exec(property)
        const collection = object?.[1] === 'modeling' ? data.modeling : data.sceneObjects
        if (object && collection?.objects.find(item => item.id === object[2])?.frozen) throw new Error('Unfreeze the 3D object before editing its channels.')
        assertModelChannelValue(property, value, data)
        const next = writeModelChannelValue(layer, property, value)
        assertModelSourceDrivers(scene, layer, next)
        return next.model3d!
      }
    }
  })
}

/** Read one bounded page of evaluated, stable logical component IDs in object
 * space. References and hidden/frozen objects use the current source policy. */
function inspectMesh(scene: ChronoScene, id: string, object: string, kind: 'vertices' | 'edges' | 'faces', offset: number, limit: number, measure?: MeasurementRequest) {
  const { model } = resolveModelOwner(scene, id)
  const source = model.modeling?.objects.find(item => item.id === object)
  if (!source || source.referenceOf) throw new Error('Choose a native mesh source. For a reference, inspect its source object ID.')
  const mesh = objectMeshSnapshot(source)
  const optimizations=polyModifierRecords(source).flatMap((record,i)=>{
    if(record.type!=='optimize') return []
    const input=evaluatePolyObject(source,i),output=evaluatePolyObject(source,i+1)
    const before=input.mesh.faces.reduce((n,f)=>n+f.corners.length-2,0)
    return [{...record,report:record.enabled && input.mesh!==output.mesh ? output.optimize :
      {before,after:before,stop:!record.enabled?'disabled':output===input?'identity':'constraints or error limit',error:0}}]
  })
  const components = kind === 'faces' ? mesh.faces : kind === 'vertices' ? mesh.vertices : mesh.edges
  const fingerprint = topologyFingerprint(mesh)
  const measurementToken = hashCanonicalRecords('model-measure-v1',[id,object,fingerprint])
  const measurement = measure && measureMesh(model,source,mesh,measure.fingerprint===measurementToken ? measurementToken : fingerprint,measure)
  return { ownerId: id, objectId: object, optimizations, fingerprint, measurementToken, measurement, displayUnit:model.measurement?.unit ?? 'cm', domain: kind, count: components.length, offset,
    items: components.slice(offset, offset + limit) }
}

/** Register native 3D scene object authoring and current topology discovery. */
export function registerModel3DObjectActions(registry: ActionRegistry): void {
  registry.register<{ ownerId: string; objectId: string; domain?: 'vertices' | 'edges' | 'faces'; offset?: number; limit?: number; measure?: MeasurementRequest }>({
    id: 'model3d.inspectMesh', toolName: 'get_model3d_mesh',
    description: 'Read a page of native logical mesh vertices, edges or faces with the current topology fingerprint. Use stable IDs for Edit Poly; positions use local metres. Optional measure uses a current fingerprint, space and edgeId or vertexIds.',
    parameters: { type: 'object', properties: { ownerId, objectId,
      measure:{type:'object',additionalProperties:false,required:['fingerprint','space'],description:'Use measurementToken as fingerprint. One point, point pair or one edge. Authored pose, world includes parent placement.',
        properties:{fingerprint:{description:'Current measurementToken from the mesh page.',type:'string',minLength:1,maxLength:128},
          space:{description:'Object coordinates or world coordinates with placement applied.',enum:['object','world']},
          unit:{description:'Display unit. Pixels use the model’s pixels per inch.',enum:['m','cm','in','px']},
          edgeId:{description:'One evaluated edge ID. Omit vertexIds.',type:'string',minLength:1,maxLength:256},
          vertexIds:{description:'One vertex for a point or two for a distance. Omit edgeId.',type:'array',minItems:1,maxItems:2,items:{type:'string',minLength:1,maxLength:256}}}},
      domain: { enum: ['vertices', 'edges', 'faces'], description: 'Logical component domain, faces by default.' },
      offset: { type: 'integer', minimum: 0, description: 'Zero-based component offset.' },
      limit: { type: 'integer', minimum: 1, maximum: 250, description: 'Page size, 100 by default.' } }, required: ['ownerId', 'objectId'] },
    read: (args, scene) => JSON.stringify(inspectMesh(scene, args.ownerId, args.objectId, args.domain ?? 'faces', args.offset ?? 0, args.limit ?? 100, args.measure)),
  })
  registry.register<{ ownerId: string; edit: Edit }>({
    id: 'model3d.editObject', toolName: 'edit_model3d_object',
    description: 'Rename, remove or independently mirror objects. Add a native primitive, camera or light, select the render camera, set primitive segments, convert a native mesh, or change an unkeyed, undriven 3D channel. Uses one Undo and requires a fresh source read.',
    parameters: { type: 'object', properties: { ownerId, edit: editSchema }, required: ['ownerId', 'edit'] },
    toCommand: (args, scene) => editObject(scene, args.ownerId, args.edit),
  })
}
