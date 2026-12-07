import { extra } from '../tools/extraTool'

export const INSPECT_MODEL_IK = 'inspect_model3d_ik'
export const SET_MODEL_IK = 'set_model3d_ik'

const owner = {
  ownerId: { type: 'string', minLength: 1, maxLength: 256, description: 'Model layer id from get_scene.scene.layers or project 3D scene id from get_scene.scene.projectModelScenes.' },
  instanceId: { type: 'string', pattern: '^[a-zA-Z][a-zA-Z0-9_]{0,79}$', description: 'Exact model content instance id. Use primary for a single imported model.' },
}
const coordinate = { type: 'number', minimum: -10, maximum: 10 }
const offset = { type: 'object', additionalProperties: false, required: ['x', 'y', 'z'],
  properties: { x: coordinate, y: coordinate, z: coordinate } }

export const MODEL_IK_TOOLS = [
  extra(INSPECT_MODEL_IK, 'Read eligible imported IK chains, saved IK and the authored poseDriver record (or null). Source fields are returned without sampling a frame. Pose Driver setup is edited in native IK / Rig → Pose / Face. Choose an eligible tip by id and copy assetRevision before editing IK.', owner,
    ['ownerId', 'instanceId'], true),
  extra(SET_MODEL_IK, 'Replace or remove the saved two-bone IK on one imported instance. Use inspect_model3d_ik for its exact asset revision and eligible tip IDs, then fetch get_scene for write authority. This is a static control edit with one Undo.', {
    ...owner,
    assetRevision: { type: 'string', pattern: '^[a-f0-9]{64}$', description: 'SHA-256 revision from inspect_model3d_ik. Refuses a different asset revision.' },
    ik: { description: 'Complete replacement settings. Pass null to remove the saved control.', anyOf: [
      { type: 'null' },
      { type: 'object', additionalProperties: false, required: ['tipId', 'targetOffset', 'poleOffset', 'influence'], properties: {
        tipId: { type: 'string', pattern: '^n[0-9]+$', description: 'Eligible imported tip node id.' },
        targetOffset: { ...offset, description: 'Offset from the sampled FK tip in normalized instance XYZ units.' },
        poleOffset: { ...offset, description: 'Offset from the chain root in normalized instance XYZ units.' },
        influence: { type: 'number', minimum: 0, maximum: 1, description: 'Blend from FK at 0 to IK at 1.' },
      } },
    ] },
  }, ['ownerId', 'instanceId', 'assetRevision', 'ik']),
]
