import { canonicalJson } from '../../hash/CanonicalRecordHash'
import { reconcileMemberComponents, reconcileMemberPose } from '../assembly/assemblyMembers'
import type { GameBehaviorGraph } from '../behavior/types'
import type { Level, SceneEntity } from '../types'
import type { GamePrefabRecords } from './prefabSnapshot'

/** Compare persisted records independently of object property order. */
export function samePrefabValue(a: unknown, b: unknown): boolean {
  return a === b || (a !== undefined && b !== undefined && canonicalJson(a) === canonicalJson(b))
}

/** A top-level field follows the new source until the placement edits it. */
function mergeFields<T extends object>(local: T, before: T, after: T): T {
  const next = { ...after }
  for (const key of Array.from(new Set([...Object.keys(before), ...Object.keys(local)] as (keyof T)[]))) {
    if (samePrefabValue(before[key], local[key])) continue
    if (Object.hasOwn(local, key)) next[key] = local[key]
    else delete next[key]
  }
  return next
}

/** Match sparse overrides by their authored property or parameter ID. Local
 * additions and removals survive independent source changes in the same list. */
function mergeOverrides<T>(local: readonly T[] | undefined, before: readonly T[] | undefined,
  after: readonly T[] | undefined, key: (item: T) => string): readonly T[] | undefined {
  if (!local && !before && !after) return undefined
  const current = new Map(local?.map(item => [key(item), item]))
  const previous = new Map(before?.map(item => [key(item), item]))
  const next = new Map(after?.map(item => [key(item), item]))
  for (const id of Array.from(new Set([...Array.from(current.keys()), ...Array.from(previous.keys())]))) {
    if (samePrefabValue(current.get(id), previous.get(id))) continue
    const localValue = current.get(id)
    if (localValue === undefined) next.delete(id)
    else next.set(id, localValue)
  }
  return next.size ? Array.from(next.values()) : undefined
}

/** Give new component roles unique instance IDs. For existing roles the
 * Assembly owner already implements a field-level three-way merge. */
function mergeActor(current: SceneEntity | undefined, before: SceneEntity | undefined, after: SceneEntity,
  nextId: () => string): SceneEntity | undefined {
  if (!before) return { ...after, components: after.components.map(component => ({ ...component, id: nextId() })) }
  if (!current) return undefined
  return {
    ...mergeFields(current, before, after), prefabMember: after.prefabMember,
    transform: reconcileMemberPose(current.transform, before.transform, after.transform),
    components: reconcileMemberComponents(current.components, before.components, after.components, nextId),
    componentFieldOverrides: mergeOverrides(current.componentFieldOverrides, before.componentFieldOverrides,
      after.componentFieldOverrides, item => item.field),
    parameterInputs: mergeOverrides(current.parameterInputs, before.parameterInputs, after.parameterInputs, item => item.id),
  }
}

/** Match ordinary Level records by identity through a placement refresh. A
 * locally deleted record stays absent. Removing a locally edited record must
 * be explicit to protect the difference from being discarded. */
function reconcileRecords<T extends object>(local: readonly T[], before: readonly T[], after: readonly T[],
  key: (record: T) => string, description: string,
  merge: (current: T | undefined, old: T | undefined, next: T) => T | undefined = (current, old, next) =>
    current && old ? mergeFields(current, old, next) : !old ? next : undefined,
  comparable: (record: T) => unknown = record => record): T[] {
  const previous = new Map(before.map(item => [key(item), item]))
  const next = new Map(after.map(item => [key(item), item]))
  const current = new Map(local.map(item => [key(item), item]))
  const out: T[] = []
  for (const item of local) {
    const id = key(item), old = previous.get(id), replacement = next.get(id)
    if (replacement) {
      const merged = merge(item, old, replacement)
      if (merged) out.push(merged)
    } else if (!old) out.push(item)
    else if (!samePrefabValue(comparable(item), comparable(old))) {
      throw new Error(`Prefab update would remove local changes to ${description} ${id}.`)
    }
  }
  for (const item of after) if (!current.has(key(item))) {
    const merged = merge(undefined, previous.get(key(item)), item)
    if (merged) out.push(merged)
  }
  return out
}

/** Prefab ownership and allocated component IDs are metadata, not local edits. */
function comparableActor(actor: SceneEntity): unknown {
  const { prefabMember: _link, ...fields } = actor
  return { ...fields, components: actor.components.map(({ id: _id, ...component }) => component) }
}

/** Apply the next source to the linked records while retaining overrides.
 * Other placements and non-Prefab objects retain their authored identities. */
export function reconcileGamePrefabPlacement(level: Level, graphs: readonly GameBehaviorGraph[], before: GamePrefabRecords,
  after: GamePrefabRecords, nextId: () => string): { level: Level; graphs: readonly GameBehaviorGraph[] } {
  const entities = reconcileRecords(level.entities, before.entities, after.entities, item => item.id, 'Actor',
    (current, old, next) => mergeActor(current, old, next, nextId), comparableActor)
  const exits = reconcileRecords(level.exits, before.exits, after.exits, item => item.id, 'exit')
  const behaviors = reconcileRecords(level.behaviors ?? [], before.behaviors, after.behaviors, item => item.entityId, 'behavior')
  const oldGraphs = new Map(before.graphs.map(graph => [graph.id, graph]))
  const nextGraphs = new Map(after.graphs.map(graph => [graph.id, graph]))
  // Generated graph records are editable assets. Preserve a separately edited
  // graph and leave detached graph assets available in Content Library.
  const mergedGraphs = graphs.map(graph => {
    const next = nextGraphs.get(graph.id)
    if (!next) return graph
    nextGraphs.delete(graph.id)
    return samePrefabValue(graph, oldGraphs.get(graph.id)) ? next : graph
  })
  return { level: { ...level, entities, exits, ...(level.behaviors || behaviors.length ? { behaviors } : {}) },
    graphs: [...mergedGraphs, ...Array.from(nextGraphs.values())] }
}
