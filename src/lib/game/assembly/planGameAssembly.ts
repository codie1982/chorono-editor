import { gameComponentSetIssue, isGameComponentType } from '../componentRegistry'
import { gameWorldBoxSize } from '../gameBox2D'
import { gameTransformMatrix, gameWorldMatrices, resolveGameWorldEntity } from '../project'
import type { GameAssemblyHinge, GameAssemblyMember, GameAssemblyV1, GameTransform2D } from '../types'
import { assertGameAssembly, isGameTransform2D } from '../validation'

/** Return the angle materialized by Construction, in local clockwise degrees. */
export function gameAssemblyInitialAngle(hinge: GameAssemblyHinge): number {
  return hinge.initialPose === 'ajar' ? hinge.angleDegrees / 2 : 0
}

/** Apply the authored initial angle with a fixed parent-space hinge point.
 * Positive angles are clockwise in the planar XY design-unit convention. */
function hingePose(transform: GameTransform2D, hinge: GameAssemblyHinge): GameTransform2D {
  const angle = gameAssemblyInitialAngle(hinge)
  if (angle === 0) return transform
  const point = gameTransformMatrix(transform).applyToPoint(hinge.pivot)
  const rotation = transform.rotation + angle
  const offset = gameTransformMatrix({ ...transform, x: 0, y: 0, rotation }).applyToPoint(hinge.pivot)
  return { ...transform, rotation, x: point.x - offset.x, y: point.y - offset.y }
}

/** Validate and resolve the authored member poses for preview and publication.
 * Hinge motion changes only the selected member's local pose. Descendants
 * follow it through the existing hierarchy. IDs and input records are stable.
 * This stage rejects unsupported planar physics and does not allocate actors. */
export function planGameAssembly(assembly: GameAssemblyV1, compositionIds?: ReadonlySet<string>): readonly GameAssemblyMember[] {
  assertGameAssembly(assembly)
  const hinge = assembly.hinge
  const members = assembly.members.map(member => hinge?.memberId === member.id
    ? { ...member, transform: hingePose(member.transform, hinge) } : member)
  const world = gameWorldMatrices({ entities: members })
  for (const member of members) {
    if (!isGameTransform2D(member.transform)) throw new Error(`${member.name}: initial pose falls outside the supported transform range.`)
    const issue = gameComponentSetIssue(member.components.map(component => component.type).filter(isGameComponentType))
    if (issue) throw new Error(`${member.name}: ${issue}`)
    const actor = resolveGameWorldEntity(member, world.get(member.id)!)
    for (const component of member.components) {
      if (component.type === 'visual2d' && compositionIds && !compositionIds.has(component.compositionId)) {
        throw new Error(`${member.name}: missing 2D composition.`)
      }
      if (component.type === 'boxCollider2d' || component.type === 'trigger2d') gameWorldBoxSize(component, actor)
    }
  }
  return members
}
