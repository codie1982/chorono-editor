import { extra } from '../tools/extraTool'
import { FACE_CHANNELS, FACE_MORPH_CHANNELS } from '../../model3d/face/modelFaceSource'
import { CHARACTER_SAMPLE_RATES } from '../../model3d/character/bakedCharacter'
import type { JsonObject } from '../protocol'

const id = { type: 'string', minLength: 1, maxLength: 128, description: 'Stable ID from the current document.' }
const node = { ...id, pattern: '^n[0-9]+$', description: 'Revision-bound imported node ID.' }
const vertex={type:'integer',minimum:0,description:'Zero-based source vertex, inclusive.'}
const weightRange={nodeId:node,meshId:{...id,pattern:'^g[0-9]+$',description:'Primitive from weightedMeshes.'},first:vertex,last:vertex}
const number = { type: 'number', description: 'Finite scalar.' }
const unit = { ...number, minimum: 0, maximum: 1, description: 'Normalized weight in [0,1].' }
const ms = { ...number, minimum: 0, maximum: 86400000, description: 'Time in milliseconds.' }
const fps = { ...number, minimum: 1, maximum: 120, description: 'Samples per second.' }
const xyz = {
  type: 'object',
  additionalProperties: false,
  description: 'XYZ vector.',
  properties: { x: number, y: number, z: number },
  required: ['x', 'y', 'z'],
}
const revision = { type: 'string', pattern: '^[0-9a-f]{64}$', description: 'SHA-256 from get_model3d_character.' }
const address = {
  ownerId: { ...id, description: 'Model source layer or project scene ID.' },
  instanceId: { ...id, description: 'Imported instance ID, usually primary.' },
}
const required = ['ownerId', 'instanceId']
const rotation = {
  axis: { enum: ['x', 'y', 'z'], description: 'Local rotation axis.' },
  degrees: { ...number, description: 'Signed angle in degrees.' },
}
const axis = {
  type: 'object',
  additionalProperties: false,
  properties: rotation,
  required: ['axis', 'degrees'],
  description: 'Local eye rotation.',
}
const target = {
  type: 'object',
  description: 'Mesh-local morph index.',
  additionalProperties: false,
  required: ['nodeId', 'index'],
  properties: {
    nodeId: node,
    index: { type: 'integer', minimum: 0, maximum: 4095, description: 'Zero-based target index.' },
  },
}
const faceMask = {
  type: 'array', minItems: 1, maxItems: 128, uniqueItems: true,
  items: { anyOf: [{enum:[...FACE_CHANNELS]}, {type:'string',pattern:'^(input|helper)_[a-f0-9]{32}$'}],
    description:'Bound face role or stable user input/helper ID.' },
  description: 'Face-only selection. Choose the source of a Wire connection.',
}
const values = {
  type: 'object',
  description: 'Bound normalized roles only. Omitted controls remain unchanged.',
  additionalProperties: false,
  properties: Object.fromEntries(
    FACE_CHANNELS.map((role) => [
      role,
      { ...unit, minimum: role.startsWith('eyeLook') ? -1 : 0, description: role + ' control.' },
    ])
  ),
}
const joints = {
  type: 'object',
  description: 'Map from bone ID to unit quaternion offset.',
  maxProperties: 64,
  additionalProperties: {
    ...xyz,
    description: 'Normalized XYZW quaternion.',
    properties: {
      ...xyz.properties,
      kind: { const: 'quaternion', description: 'Tagged unit quaternion.' },
      w: number,
    },
    required: ['kind', 'x', 'y', 'z', 'w'],
  },
}
const measurement = {
  type: 'object',
  description: 'Solved segment and reference direction.',
  additionalProperties: false,
  properties: {
    rootId: node,
    middleId: node,
    referenceId: node,
    referenceDirection: xyz,
    startDegrees: number,
    endDegrees: number,
  },
  required: ['rootId', 'middleId', 'referenceId', 'referenceDirection', 'startDegrees', 'endDegrees'],
}
const sample = {
  type: 'object',
  description: 'Taught pose at normalized driver position.',
  additionalProperties: false,
  properties: { position: unit, joints },
  required: ['position', 'joints'],
}
/** Closed operation records. Domain validators enforce decoded identities and ownership. */
function op(kind: string, fields: JsonObject = {}, needed = Object.keys(fields)) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['kind', ...needed],
    properties: { kind: { enum: [kind], description: 'Character operation.' }, ...fields },
  }
}
const shot = {
  type: 'object',
  description: 'Source frames, inclusive unless a cut is shared.',
  additionalProperties: false,
  required: ['cameraId', 'firstFrame', 'lastFrame'],
  properties: { cameraId: id, firstFrame: { ...number, type: 'integer' }, lastFrame: { ...number, type: 'integer' } },
}
export const characterTools = [
  extra(
    'get_model3d_character',
    'Inspect revision-bound bones, facial targets, poses, camera cuts and contact cues. Supply timeMs to include follower positions in parent pixels without seeking.',
    {
      ...address,
      timeMs: ms,
      driverAngle: { ...number, minimum: 0, maximum: 180, description: 'Optional pose driver sample in degrees.' },
    },
    required,
    true
  ),
  extra(
    'edit_model3d_character',
    'Bind facial targets, teach a pose driver, capture or apply a pose, attach a 2D layer to a joint or set live camera cuts. One Undo.',
    {
      ...address,
      assetRevision: revision,
      edit: {
        description: 'One revision-checked operation.',
        anyOf: [
          op(
            'bind_face',
            {
              jaw: { ...axis, properties: { ...rotation, nodeId: node }, required: ['nodeId', 'axis', 'degrees'] },
              eyes: {
                type: 'object',
                description: 'One or two eye bones.',
                additionalProperties: false,
                required: ['horizontal', 'vertical'],
                properties: { leftId: node, rightId: node, horizontal: axis, vertical: axis,
                  focus: { type:'object', additionalProperties:false, description:'Optional shared near target. Key eyeFocus for convergence.',
                    properties:{nodeId:node,offset:{...xyz,description:'Anchor-local offset in asset units.'},
                      forward:{enum:[1,-1],description:'Sign of horizontal axis crossed with vertical axis.'}},
                    required:['nodeId','offset','forward'] } },
              },
              morphs: {
                type: 'object',
                additionalProperties: false,
                description: 'One distinct target per role.',
                properties: Object.fromEntries(FACE_MORPH_CHANNELS.map((k) => [k, target])),
              },
            },
            []
          ),
          op('set_weights',{...weightRange,boneId:node,weight:unit,lockedBoneIds:{type:'array',items:node,uniqueItems:true,description:'Preserve these influences exactly.'}},
            [...Object.keys(weightRange),'boneId','weight']),
          op('reset_weights',weightRange),
          op('face_board', {
            rows: { type:'array', maxItems:64, description:'Display order. Pair two distinct sliders for XY. Unlisted inputs follow.',
              items:{ type:'object', additionalProperties:false, required:['input'], properties:{
                input:{...id,pattern:'^input_[a-f0-9]{32}$',description:'Existing button, slider or horizontal slider ID.'},
                y:{...id,pattern:'^input_[a-f0-9]{32}$',description:'Existing vertical slider ID.'},
                half:{type:'boolean',description:'Request half width for a single control.'},
              }} },
          }),
          op('face_input', {
            id: { ...id, pattern: '^input_[a-f0-9]{32}$', description: 'Stable face input ID. Reuse it to update an existing control.' },
            control: { enum: ['slider','button'], description: 'Independent Wire Parameters input.' },
            name: { ...id, maxLength:60, description:'Control label.' }, value:unit
          }),
          op('face_helper', {
            id: { ...id, pattern: '^helper_[a-f0-9]{32}$', description:'Existing helper picked on the surface in Face Rig.' },
            jawRange: { description:'Gate this helper by absolute local jaw angle, or clear with null.', anyOf:[
              {type:'null'}, {type:'object',additionalProperties:false,required:['start','end'],
                properties:{start:{...number,minimum:0,maximum:90,description:'Zero contribution in degrees.'},
                  end:{...number,minimum:0,maximum:90,description:'Full contribution in degrees, above start.'}}}]},
            strength: { ...number, minimum:1,maximum:100,description:'Peak weight in percent.' },
            falloff: { ...number, minimum:1,maximum:100,description:'Soft edge in percent.' },
            close: { ...number, minimum:-100,maximum:100,description:'Signed closure in percent.' },
            x: number, y: number, z: number,
          },['id']),
          op('remove_face_endpoint',{id:{...id,pattern:'^(input|helper)_[a-f0-9]{32}$'}}),
          op('clear_face'),
          op('pose', { values, joints }, []),
          op('neutral'),
          op(
            'save_pose',
            {
              name: { ...id, maxLength: 60, description: 'New named pose.' },
              mask: faceMask,
            },
            ['name']
          ),
          op('apply_pose', { poseId: id, mask: faceMask, weight: { ...unit, description:'Blend with the current values of the selected mask.' } }, ['poseId']),
          op('driver', {
            measurement,
            hold: unit,
            holdPosition: unit,
            samples: {
              type: 'array',
              maxItems: 32,
              items: sample,
              description: 'Strictly increasing response points.',
            },
          }),
          op('clear_driver'),
          op('attach', {
            layerId: id,
            jointId: node,
            keepTimeMs: { ...ms, description:'Preserve the displayed position at this composition time. Omit xyMode and keepMotion.' },
            keepMotion: { type:'boolean', description:'Preserve XY motion at composition frames. Omit xyMode and keepTimeMs.' },
            xyMode: { enum: ['pin', 'offset'], description: 'Pin suspends prior XY animation (default). Offset adds the change from the original XY.' },
            socket: { ...xyz, description: 'Offset in glTF bone-local coordinates.' },
            handoff:{type:'object',additionalProperties:false,description:'Transfer in composition time to another joint on the same model.',
              properties:{jointId:node,socket:xyz,startMs:ms,endMs:ms,lift:{...number,minimum:-100,maximum:100,description:'Height in world metres along +Y.'}},
              required:['jointId','socket','startMs','endMs','lift']},
          }, ['layerId', 'jointId', 'socket']),
          op('detach', { layerId: id, timeMs: ms }),
          op('clear_link', { layerId: id }),
          op('bake_link', { layerId: id, timelineId: id, fps }),
          op('camera_cuts', {
            fps,
            shots: {
              type: 'array',
              minItems: 1,
              maxItems: 64,
              items: shot,
              description: 'Continuous shots from frame 0.',
            },
          }),
          op('clear_cuts'),
        ],
      },
    },
    [...required, 'assetRevision', 'edit']
  ),
  extra(
    'export_model3d_character',
    'Check dependencies, bake and verify a portable Character Package. Only write:true creates a new file in exports. External scene placement is excluded.',
    {
      ...address,
      assetRevision: revision,
      rate: { enum: [...CHARACTER_SAMPLE_RATES], description: 'Bake rate in fps.' },
      write: { type: 'boolean', description: 'Write verified bytes to a new file.' },
      name: { ...id, pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$', description: 'Optional new file stem.' },
    },
    [...required, 'assetRevision', 'rate']
  ),
]
