import { GameBehaviorCompileError } from './compiler'
import { gameBehaviorReachableInstructions, type GameBehaviorInstruction, type GameBehaviorProgram } from './program'

export interface GameBehaviorReloadActor {
  readonly entityId: string
  readonly compositionId?: string | null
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
  const oldEvents = before.animationEvents ?? []
  const newEvents = candidate.animationEvents ?? []
  if (oldEvents.length !== newEvents.length || oldEvents.some((route, index) => route.compositionId !== newEvents[index].compositionId
    || route.timelineId !== newEvents[index].timelineId || route.eventId !== newEvents[index].eventId)) {
    throw new GameBehaviorCompileError(candidate.id, 'Restart Play to change the set of pinned Timeline Events.')
  }
  const active = new Set<number>()
  for (const actor of actors) {
    const addresses = candidate.version === 2 || candidate.animationEvents?.length
      ? gameBehaviorReachableInstructions(candidate, actor.compositionId) : candidate.nodeIds.map((_, pc) => pc)
    for (const pc of addresses) {
      active.add(pc)
      const instruction = candidate.instructions[pc]
      if (instruction.type === 'playSound' && !audioAssetIds.has(instruction.assetId)) {
        throw new GameBehaviorCompileError(candidate.id, `Audio asset ${instruction.assetId} is not pinned in the running world.`,
          candidate.nodeIds[pc], 'assetId')
      }
      if (instruction.type === 'setCollider' && !supportsSolid(actor.entityId)) {
        throw new GameBehaviorCompileError(candidate.id, `Actor ${actor.entityId} has no supported solid collider.`,
          candidate.nodeIds[pc], 'enabled')
      }
    }
  }

  const retained = new Map(Array.from(active, pc => [candidate.nodeIds[pc], candidate.instructions[pc]] as const))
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
