import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import { GAME_TRANSFORM_FIELD_IDS } from '../componentRegistry'
import type { GameAssemblyHinge, GameAssemblyMember, GameComponent, GameTransform2D, SceneEntity } from '../types'
import { isGameSourceId } from '../validation'

/** Allocate source IDs in deterministic caller order and reserve each one. */
export function reserveAssemblyIds(nextId: () => string, existing: Iterable<string>): () => string {
  const occupied = new Set(existing)
  return () => {
    const id = nextId()
    if (!isGameSourceId(id) || occupied.has(id)) throw new Error('Assembly Actor and component identities must be valid and unique.')
    occupied.add(id)
    return id
  }
}

/** Compare portable field values independently of JSON property order. */
function sameValue(left: unknown, right: unknown): boolean {
  return left === right || (left !== undefined && right !== undefined && canonicalJson(left) === canonicalJson(right))
}

/** Retain the role's instance ID when its authored source fields change. */
function componentRole(component: GameComponent): string {
  return component.type === 'unknown' ? `extension:${component.typeId}` : component.type
}

/** Copy source fields unless the existing concrete component differs from the
 * previous plan. Preserve local extensions and a component's allocated ID. */
function reconcileComponent(current: GameComponent, previous: GameComponent, next: GameComponent): GameComponent {
  const result = { ...next, id: current.id }
  const before = Object.getOwnPropertyDescriptors(previous)
  const local = Object.getOwnPropertyDescriptors(current)
  for (const field of Array.from(new Set([...Object.keys(before), ...Object.keys(local)]))) {
    if (field === 'id' || field === 'type' || sameValue(before[field]?.value, local[field]?.value)) continue
    if (local[field]) Object.defineProperty(result, field, local[field])
    else Reflect.deleteProperty(result, field)
  }
  return sameValue(result, current) ? current : result
}

/** Merge by role. An instance can suppress a source role, add its own role or
 * retain local differences in a role the assembly stops supplying. */
export function reconcileMemberComponents(current: readonly GameComponent[], previous: readonly GameComponent[],
  next: readonly GameComponent[], nextId: () => string): readonly GameComponent[] {
  const existing = new Map(current.map(component => [componentRole(component), component]))
  const oldSource = new Map(previous.map(component => [componentRole(component), component]))
  const roles = new Set(next.map(componentRole))
  const components: GameComponent[] = []
  for (const source of next) {
    const role = componentRole(source)
    const prior = oldSource.get(role), local = existing.get(role)
    if (local) components.push(prior ? reconcileComponent(local, prior, source) : local)
    else if (!prior) components.push({ ...source, id: nextId() })
  }
  for (const component of current) {
    const role = componentRole(component), prior = oldSource.get(role)
    if (!roles.has(role) && (!prior || !sameValue({ ...prior, id: component.id }, component))) components.push(component)
  }
  return components.length === current.length && components.every((component, index) => component === current[index]) ? current : components
}

/** Keep individually changed parent-local transform fields in their own scope. */
export function reconcileMemberPose(current: GameTransform2D, previous: GameTransform2D, next: GameTransform2D): GameTransform2D {
  const result = { ...next }
  for (const field of GAME_TRANSFORM_FIELD_IDS) if (current[field] !== previous[field]) result[field] = current[field]
  return result
}

/** Materialize one complete plan with the root's existing Actor identity. An
 * unchanged member keeps its Actor ID, local differences and referenced IDs.
 * Parent links are always remapped to the current assembly instance. */
export function reconcileAssemblyMembers(root: SceneEntity, members: readonly GameAssemblyMember[], hinge: GameAssemblyHinge | undefined,
  nextId: () => string, previous?: {
    readonly members: readonly GameAssemblyMember[]
    readonly hinge?: GameAssemblyHinge
    readonly actors: readonly SceneEntity[]
  }): readonly SceneEntity[] {
  const actors = new Map(previous?.actors.map(actor => [actor.assemblyMember!.memberId, actor]))
  const previousMembers = new Map(previous?.members.map(member => [member.id, member]))
  const ids = new Map(members.map(member => [member.id, actors.get(member.id)?.id ?? nextId()]))
  return members.map(member => {
    const current = actors.get(member.id)
    const old = previousMembers.get(member.id)
    const derivedPivot = hinge?.memberId === member.id ? hinge.pivot : undefined
    const oldPivot = previous?.hinge?.memberId === member.id ? previous.hinge.pivot : undefined
    const pivot = current && !sameValue(current.manipulationPivot2d, oldPivot) ? current.manipulationPivot2d : derivedPivot
    const next: SceneEntity = {
      ...current,
      id: ids.get(member.id)!,
      name: current && old && current.name !== old.name ? current.name : member.name,
      parentId: member.parentId ? ids.get(member.parentId) : root.id,
      transform: current && old ? reconcileMemberPose(current.transform, old.transform, member.transform) : member.transform,
      components: current && old ? reconcileMemberComponents(current.components, old.components, member.components, nextId)
        : member.components.map(component => ({ ...component, id: nextId() })),
      assemblyMember: { rootId: root.id, memberId: member.id },
      manipulationPivot2d: pivot,
    }
    return current && sameValue(next, current) ? current : next
  })
}
