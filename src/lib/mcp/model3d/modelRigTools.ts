import { extra } from '../tools/extraTool'

export const INSPECT_MODEL_IK = 'inspect_model3d_ik'
export const INSPECT_MODEL_FACE = 'inspect_model3d_face'
export const SET_MODEL_IK = 'set_model3d_ik'

const owner = {
  ownerId: { type: 'string', minLength: 1, maxLength: 256, description: 'Model layer id from get_scene.scene.layers or project 3D scene id from get_scene.scene.projectModelScenes.' },
  instanceId: { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_]{0,79}$', description: 'Exact model content instance id. Use primary for a single imported model.' },
}
const coordinate = { type: 'number', minimum: -10, maximum: 10 }
const offset = { type: 'object', additionalProperties: false, required: ['x', 'y', 'z'],
  properties: { x: coordinate, y: coordinate, z: coordinate } }

const face = extra(INSPECT_MODEL_FACE,
  'Read imported facial targets, binding diagnostics, sampled role values and active writers. This does not bind or edit a face. Use nextOffset with the same assetRevision to continue the inventory.',
  {
    ...owner,
    timeMs: { type: 'number', minimum: 0, maximum: 3_600_000, default: 0,
      description: 'Scene time in milliseconds. A source layer starts at its own startMs. Defaults to zero.' },
    offset: { type: 'integer', minimum: 0, maximum: 3_600_000, default: 0,
      description: 'Zero-based inventory row offset from nextOffset. Omit on the first page.' },
    limit: { type: 'integer', minimum: 1, maximum: 100, default: 40,
      description: 'Maximum rows across nodes, morphs and primitives. Roles are independent of pagination.' },
    assetRevision: { type: 'string', pattern: '^[a-f0-9]{64}$',
      description: 'SHA-256 of the decoded model. Required for offsets above zero. A different revision rejects the read.' },
  }, ['ownerId', 'instanceId'], true)
face.inputSchema.allOf = [{
  if: { required: ['offset'], properties: { offset: { minimum: 1 } } },
  then: { required: ['assetRevision'] },
}]

export const MODEL_RIG_TOOLS = [
  face,
  extra(INSPECT_MODEL_IK, 'Read eligible imported IK chains, saved IK and the authored poseDriver record (or null). Source fields are returned without sampling a frame. Teach a driver with edit_model3d_character or in IK / Rig → Pose / Face. Choose an eligible tip by id and copy assetRevision before editing IK.', owner,
    ['ownerId', 'instanceId'], true),
  extra(SET_MODEL_IK, 'Replace or remove the saved two-bone IK on one imported instance. Use inspect_model3d_ik for its exact asset revision and eligible tip IDs, then fetch get_scene for write authority. This is a static control edit with one Undo.', {
    ...owner,
    assetRevision: { type: 'string', pattern: '^[a-f0-9]{64}$', description: 'SHA-256 revision from inspect_model3d_ik. Refuses a different asset revision.' },
    ik: { description: 'Complete replacement settings. Pass null to remove the saved control.', anyOf: [
      { type: 'null' },
      { type: 'object', additionalProperties: false, required: ['tipId', 'targetOffset', 'poleOffset', 'influence'], properties: {
        contacts:{type:'array',maxItems:128,description:'Sorted half-open foot intervals in content ms. Empty clears contact mode.',items:{
          type:'object',additionalProperties:false,required:['id','mode','startMs','endMs','releaseMs','weight','sole','anchor'],properties:{
            id:{type:'string',maxLength:128,minLength:1,description:'Stable cue ID.'},mode:{enum:['free','plant','slide'],description:'FK, fixed anchor or linear sliding.'},
            startMs:{type:'number',minimum:0,description:'First active local millisecond.'},endMs:{type:'number',minimum:0,description:'Exclusive local end.'},
            engageMs:{type:'number',minimum:0,description:'Fade from FK at planting, ms. Both fades must fit the contact.'},
            releaseMs:{type:'number',minimum:0,description:'Tail fade to FK, milliseconds.'},weight:{type:'number',minimum:0,maximum:1,description:'Multiplier for IK influence.'},
            preserveOrientation:{type:'boolean',description:'Preserve the incoming FK foot orientation in world space as IK moves the ankle. Defaults to false.'},
            sole:{type:'number',minimum:0,maximum:10,description:'Sole height along target Y in metres.'},
            propId:{type:'string',description:'Optional native platform ID, omit for ground.'},
            anchor:{...offset,description:'Ground or platform-local XYZ in metres.'},destination:{...offset,description:'Required end point for sliding.'}
          }}},
        tipId: { type: 'string', pattern: '^n[0-9]+$', description: 'Eligible imported tip node id.' },
        targetOffset: { ...offset, description: 'Offset from the sampled FK tip in normalized instance XYZ units.' },
        poleOffset: { ...offset, description: 'Offset from the chain root in normalized instance XYZ units.' },
        influence: { type: 'number', minimum: 0, maximum: 1, description: 'Blend from FK at 0 to IK at 1.' },
      } },
    ] },
  }, ['ownerId', 'instanceId', 'assetRevision', 'ik']),
]
