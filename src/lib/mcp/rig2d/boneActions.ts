import type { ActionRegistry } from '../../ai/ActionRegistry'
import { makeCreateRigBoneCommand, makeCreateRigIKTargetCommand } from '../../rig2d/boneAuthoring'

const id = (description: string) => ({ type: 'string', minLength: 1, description })
const point = (description: string) => ({ type: 'object', additionalProperties: false, required: ['x', 'y'], description,
  properties: { x: { type: 'number', description: 'Composition x in pixels.' }, y: { type: 'number', description: 'Composition y in pixels.' } } })
const timeMs = { type: 'number', minimum: 0, description: 'Authored composition sample in milliseconds. Defaults to 0.' }

/** Expose the native authored-frame commands directly and inside batch_actions.
 * The command owns new IDs and validation. The editor returns created layer IDs
 * via its existing addedLayerIds result and groups a batch into one Undo. */
export function registerRigBoneActions(registry: ActionRegistry): void {
  registry.register<Parameters<typeof makeCreateRigBoneCommand>[1]>({
    id: 'rig2d.addBone', toolName: 'add_rig_bone_2d',
    description: 'Draw an editable 2D bone between two composition points. To extend a chain, provide driverId and the new endpoint. The start snaps to the evaluated driver tip.',
    parameters: { type: 'object', required: ['start', 'end'], properties: {
      start: point('Start joint in composition pixels. When driverId is present, its evaluated tip determines the start.'),
      end: point('End joint in composition pixels.'),
      parentId: id('Optional existing group to hold the bone. An extension uses its driver’s group.'),
      driverId: id('Optional existing bone to extend from its tip.'),
      name: id('Optional display name for the new bone.'), timeMs,
    } },
    toCommand: (options, scene) => makeCreateRigBoneCommand(scene, options).command,
  })
  registry.register<Parameters<typeof makeCreateRigIKTargetCommand>[1]>({
    id: 'rig2d.addTarget', toolName: 'add_rig_ik_target_2d',
    description: 'Create the goal at the lower endpoint of two consecutive bones and bind two-bone IK in one operation. Either selection order is accepted. The target layer is returned in addedLayerIds.',
    parameters: { type: 'object', required: ['boneIds'], properties: {
      boneIds: { type: 'array', minItems: 2, maxItems: 2, uniqueItems: true, items: id('An existing bone layer ID.'), description: 'The two consecutive bone layer IDs.' },
      timeMs,
    } },
    toCommand: (options, scene) => makeCreateRigIKTargetCommand(scene, options).command,
  })
}
