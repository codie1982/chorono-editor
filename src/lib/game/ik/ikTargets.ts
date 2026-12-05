import type { Level, SceneEntity } from '../types'
import type { GameIKTarget } from './types'

/** List placed connection points, retaining the legacy stable Assembly ID
 * alongside ordinary child Actors that can be used as authored sockets. */
export function gameIKTargets(level: Level) {
  const byId = new Map(level.entities.map(entity => [entity.id, entity]))
  return level.entities.flatMap(member => {
    const link = member.assemblyMember
    const rootId = link?.rootId ?? member.parentId
    const root = rootId && byId.get(rootId)
    if (!root) return []
    const offset = { x: 0, y: 0 }
    const ref: GameIKTarget = link ? { ...link, offset } : { kind: 'attachment', actorId: root.id, pointId: member.id, offset }
    return [{ member, root, ref }]
  })
}

/** Resolve a target identity inside this Level. Undefined means a world point.
 * Child targets must still belong to the authored owner. */
export function resolveGameIKTargetActor(level: Pick<Level, 'entities'>, target: GameIKTarget): SceneEntity | undefined {
  if (target.kind === 'world') return undefined
  const id = target.kind === 'actor' ? target.actorId : target.kind === 'attachment' ? target.pointId : undefined
  const entity = id ? level.entities.find(item => item.id === id) : level.entities.find(item =>
    !target.kind && item.assemblyMember?.rootId === target.rootId && item.assemblyMember.memberId === target.memberId)
  if (!entity || (target.kind === 'attachment' && entity.parentId !== target.actorId)) {
    throw new Error('The linked IK Actor or attachment point is missing from this level.')
  }
  return entity
}

/** Copy known target operands. Cloning placed Actors remaps IDs inside
 * the copied selection while retaining references to external targets. */
export function copyGameIKTarget(target: GameIKTarget, remap?: ReadonlyMap<string, string>): GameIKTarget {
  const id = (value: string) => remap?.get(value) ?? value
  switch (target.kind) {
    case 'world': return { kind: 'world', point: { x: target.point.x, y: target.point.y } }
    case 'actor': return { kind: 'actor', actorId: id(target.actorId), offset: { ...target.offset } }
    case 'attachment': return { kind: 'attachment', actorId: id(target.actorId), pointId: id(target.pointId), offset: { ...target.offset } }
    default: return { rootId: id(target.rootId), memberId: target.memberId, offset: { ...target.offset } }
  }
}

/** Preserve shared graph identity when its IK references stay external. */
export function remapGameIKOperation(node: import('../behavior/types').GameBehaviorNode,
  ids: ReadonlyMap<string, string>): import('../behavior/types').GameBehaviorNode {
  if (node.type !== 'setIKTarget' && node.type !== 'clearIKTarget') return node
  const actorId = node.actorId && (ids.get(node.actorId) ?? node.actorId)
  if (node.type === 'clearIKTarget' || !node.target) return node.actorId === actorId ? node : { ...node, actorId }
  const target = copyGameIKTarget(node.target, ids)
  return actorId === node.actorId && JSON.stringify(target) === JSON.stringify(node.target) ? node : { ...node, actorId, target }
}
