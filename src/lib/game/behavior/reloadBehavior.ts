import { GameBehaviorCompileError } from './compiler'
import { gameBehaviorReachableInstructions, type GameBehaviorInstruction, type GameBehaviorProgram } from './program'

export interface GameBehaviorReloadActor {
  readonly entityId: string
  readonly switchOn: boolean
  readonly colliderDisabled: boolean
  readonly consumed: boolean
  readonly doorNodeId?: string
}

/** Check a compiled candidate against already admitted world capabilities and
 * live state shared by its bound Actors. Keep the reachable operation and
 * its motion operands when it owns a door or hinge's live progress. */
export function assertBehaviorReloadCompatible(before: GameBehaviorProgram, candidate: GameBehaviorProgram,
  actors: readonly GameBehaviorReloadActor[], audioAssetIds: ReadonlySet<string>, supportsSolid: (entityId: string) => boolean): void {
  const enabledSolidMissing = actors.find(({ entityId }) => !supportsSolid(entityId))
  const addresses = candidate.version === 2 ? gameBehaviorReachableInstructions(candidate) : candidate.nodeIds.map((_, pc) => pc)
  for (const pc of addresses) {
    const instruction = candidate.instructions[pc]
    if (instruction.type === 'playSound' && !audioAssetIds.has(instruction.assetId)) {
      throw new GameBehaviorCompileError(candidate.id, `Audio asset ${instruction.assetId} is not pinned in the running world.`,
        candidate.nodeIds[pc], 'assetId')
    }
    if (instruction.type === 'setCollider' && enabledSolidMissing) {
      throw new GameBehaviorCompileError(candidate.id, `Actor ${enabledSolidMissing.entityId} has no supported solid collider.`,
        candidate.nodeIds[pc], 'enabled')
    }
  }

  const retained = new Map(addresses.map(pc => [candidate.nodeIds[pc], candidate.instructions[pc]] as const))
  const liveOwners = new Set<GameBehaviorInstruction['type']>()
  if (actors.some(actor => actor.switchOn)) liveOwners.add('toggleSwitch')
  if (actors.some(actor => actor.colliderDisabled)) liveOwners.add('setCollider')
  if (actors.some(actor => actor.consumed)) liveOwners.add('heal')
  const doorIds = new Set(actors.flatMap(actor => actor.doorNodeId ? [actor.doorNodeId] : []))
  before.instructions.forEach((instruction, pc) => {
    const id = before.nodeIds[pc]
    const replacement = retained.get(id)
    if (liveOwners.has(instruction.type) && replacement?.type !== instruction.type) {
      throw new GameBehaviorCompileError(candidate.id, 'Reload would remove or change the owner of live Actor state.', id)
    }
    if (instruction.type === 'moveDoor' && doorIds.has(id) && (replacement?.type !== 'moveDoor'
      || replacement.durationTicks !== instruction.durationTicks || replacement.openAngleDegrees !== instruction.openAngleDegrees
      || replacement.mode !== instruction.mode)) {
      throw new GameBehaviorCompileError(candidate.id, 'Reload would change the motion settings of a door with live progress.', id)
    }
    if (instruction.type === 'moveHinge' && doorIds.has(id) && (replacement?.type !== 'moveHinge'
      || replacement.durationTicks !== instruction.durationTicks || replacement.mode !== instruction.mode)) {
      throw new GameBehaviorCompileError(candidate.id, 'Reload would change the motion settings of a hinge with live progress.', id)
    }
  })
}
