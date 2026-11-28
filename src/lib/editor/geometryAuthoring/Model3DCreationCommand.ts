import type { ChronoScene } from '../../types'
import type { ModelInventory } from '../../model3d/content/types'
import { commitCreation, type CreationDraft } from '../../model3d/modeling/creation/creationSource'
import { makeModel3DContentCommand } from './Model3DContentCommand'

/** Prepare a structural creation against committed source, preserving existing
 * private keys and authored fallback values. Sampled placement/time belongs only
 * to pointer projection and ghost rendering; it must never key sibling channels.
 * Caller reserves the draft ID once. The ordinary validated source CAS/history
 * command retains that exact ID and source for Undo/Redo; no buffers are owned. */
export function makeModel3DCreationCommand(scene: ChronoScene, layerId: string, inventory: ModelInventory, draft: CreationDraft) {
  return makeModel3DContentCommand(scene, layerId, `Create ${draft.kind}`, data => commitCreation(data, inventory, draft))!
}
