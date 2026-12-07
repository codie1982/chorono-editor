import { applyPhysicsWorldEdit, type PhysicsWorldEdit } from '@/lib/physics/worldAuthoring'
import type { ChronoScene } from '@/lib/types'
import type { EditorCommand } from '../commands-keyframe'

const labels: Record<PhysicsWorldEdit['kind'], string> = {
  create: 'Create Physics Scene', add: 'Add Physics Body', update: 'Update Physics Body', remove: 'Remove Physics Body',
  helper: 'Set Physics Helper Membership', settings: 'Update Physics Scene Settings',
}

/** Creates one reversible membership/material edit against the latest scene.
 * Undo restores the previous envelope, including its absence and legacy bakes.
 * Rigid World definitions never modify an artwork layer or Timeline.
 */
export function makeEditPhysicsWorldCmd(edit: PhysicsWorldEdit): EditorCommand {
  let before: Pick<ChronoScene, 'physics'> | undefined
  return {
    label: labels[edit.kind],
    execute(scene) {
      const world = applyPhysicsWorldEdit(scene, edit)
      before = Object.hasOwn(scene, 'physics') ? { physics: scene.physics } : {}
      return { ...scene, physics: { schemaVersion: 1, rigidBakes: [], ...scene.physics, world } }
    },
    undo(scene) {
      if (!before) return scene
      const restored = { ...scene, ...before }
      if (!Object.hasOwn(before, 'physics')) delete restored.physics
      return restored
    },
  }
}
