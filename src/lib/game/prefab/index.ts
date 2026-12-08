import { reserveAssemblyIds } from '../assembly/assemblyMembers'
import { isGameBehaviorIKRead } from '../behavior/types'
import { resolveGameIKTargetActor } from '../ik/ikTargets'
import { gameIKBindings, type GameIKTarget } from '../ik/types'
import { describeGameParameterIssues } from '../parameters/authoring'
import { describeLevelIssues, resolveLevelEntities } from '../project'
import { prepareGameLevel } from '../runtime/prepareLevel'
import type { GameProjectSourceV1, Level, SceneEntity } from '../types'
import { assertGameProject, GAME_LEVEL_ENTITY_LIMIT } from '../validation'
import { captureGamePrefab, gamePrefabIdMap, materializeGamePrefab } from './prefabSnapshot'
import { reconcileGamePrefabPlacement, samePrefabValue } from './reconcilePrefab'
import type { GamePrefab } from './types'

export type { GamePrefab, GamePrefabMemberLink } from './types'

const newId = () => crypto.randomUUID()

/** Reserve all identities already published by Prefab or ordinary Game source. */
function prefabAllocator(source: GameProjectSourceV1, createId: () => string): () => string {
  const templates = source.prefabs?.flatMap(prefab => [prefab.id, ...prefab.members.map(item => item.id),
    ...prefab.exits.map(exit => exit.id), ...prefab.graphs.map(graph => graph.id)]) ?? []
  const actors = source.levels.flatMap(level => [...level.entities.flatMap(actor => [actor.id, ...actor.components.map(item => item.id)]),
    ...level.exits.map(exit => exit.id)])
  return reserveAssemblyIds(createId, [...templates, ...actors, ...(source.behaviorGraphs?.map(graph => graph.id) ?? [])])
}

/** Borrow a complete current editor Level and optionally its selected Actor. */
function requireLevel(source: GameProjectSourceV1, levelId: string): Level {
  const level = source.levels.find(item => item.id === levelId)
  if (!level) throw new Error('The Prefab Level is missing.')
  return level
}

function requireActor(level: Level, actorId: string): SceneEntity {
  const actor = level.entities.find(item => item.id === actorId)
  if (!actor) throw new Error('The Prefab source Actor is missing.')
  return actor
}

function requirePrefab(source: GameProjectSourceV1, prefabId: string): GamePrefab {
  const prefab = source.prefabs?.find(item => item.id === prefabId)
  if (!prefab) throw new Error('The Prefab definition is missing.')
  return prefab
}

/** Publish only the requested Level's detached candidate. */
function replaceLevel(source: GameProjectSourceV1, next: Level): GameProjectSourceV1 {
  return { ...source, levels: source.levels.map(level => level.id === next.id ? next : level) }
}

/** Attach canonical member links to the publishing source. An Actor moved out
 * of that source tree stays in the Level as an independent Actor. */
function linkSource(level: Level, prefab: GamePrefab, members: readonly SceneEntity[]): Level {
  const links = new Map(members.map(actor => [actor.id, actor.prefabMember]))
  return { ...level, entities: level.entities.map(actor => {
    if (links.has(actor.id)) return { ...actor, prefabMember: links.get(actor.id) }
    if (actor.prefabMember?.rootId === prefab.sourceRootId) return { ...actor, prefabMember: undefined }
    return actor
  }) }
}

/** Create a reusable Prefab and link the authored tree in one source command.
 * The existing root, world pose, Level ownership and external links survive. */
export function createGamePrefab(source: GameProjectSourceV1, levelId: string, rootId: string, name: string, createId = newId): {
  source: GameProjectSourceV1; prefabId: string
} {
  const level = requireLevel(source, levelId), root = requireActor(level, rootId)
  if (root.assemblyMember || root.prefabMember) throw new Error('Select an independent Actor or its Assembly root to create a Prefab.')
  const allocate = prefabAllocator(source, createId), prefabId = allocate()
  const { prefab, entities } = captureGamePrefab(source, level, root, prefabId, name.trim(), allocate)
  const candidate = replaceLevel({ ...source, prefabs: [...(source.prefabs ?? []), prefab] }, linkSource(level, prefab, entities))
  assertGameProject(candidate)
  return { source: candidate, prefabId }
}

/** Instantiate a template at Level-local design units with independent Actor,
 * component, graph and exit identities. All links are published together. */
export function placeGamePrefab(source: GameProjectSourceV1, levelId: string, prefabId: string,
  placement: Readonly<{ x: number; y: number }>, createId = newId): { source: GameProjectSourceV1; entityId: string } {
  const level = requireLevel(source, levelId), prefab = requirePrefab(source, prefabId)
  if (level.entities.length + prefab.members.length > GAME_LEVEL_ENTITY_LIMIT) throw new Error(`${level.name}: Prefab exceeds the Actor limit.`)
  const allocate = prefabAllocator(source, createId)
  const ids = new Map(prefab.members.map(member => [member.id, allocate()]))
  const entityId = ids.get(prefab.rootId)!
  const records = materializeGamePrefab(source, prefab, ids, new Map(), new Map(), allocate, true)
  const entities = records.entities.map(actor => actor.id === entityId ? { ...actor, transform: { ...actor.transform, ...placement } } : actor)
  const nextLevel = { ...level, entities: [...level.entities, ...entities], exits: [...level.exits, ...records.exits],
    ...(records.behaviors.length && { behaviors: [...(level.behaviors ?? []), ...records.behaviors] }) }
  const candidate = replaceLevel(records.graphs.length ? { ...source, behaviorGraphs: [...(source.behaviorGraphs ?? []), ...records.graphs] }
    : source, nextLevel)
  assertGameProject(candidate)
  validateLevelPublication(source, candidate, level, nextLevel)
  return { source: candidate, entityId }
}

/** Apply changes from the selected source root to all linked placements as one
 * transaction. Previous template values distinguish local edits from defaults.
 * Failed validation leaves the caller's project and Undo history untouched. */
export function updateGamePrefab(source: GameProjectSourceV1, prefabId: string, levelId: string, rootId: string,
  createId = newId): GameProjectSourceV1 {
  const previous = requirePrefab(source, prefabId), level = requireLevel(source, levelId), root = requireActor(level, rootId)
  if (root.prefabMember?.prefabId !== prefabId || root.prefabMember.rootId !== root.id) throw new Error('Select the linked Prefab root to update its definition.')
  const allocate = prefabAllocator(source, createId)
  const captured = captureGamePrefab(source, level, root, prefabId, previous.name, allocate, previous)
  if (samePrefabValue(previous, captured.prefab)) return source
  const updated = { ...captured.prefab, revision: previous.revision + 1 }
  let candidate = replaceLevel({ ...source, prefabs: source.prefabs!.map(prefab => prefab === previous ? updated : prefab) },
    linkSource(level, updated, captured.entities))
  for (const original of source.levels) {
    const roots = original.entities.filter(actor => actor.prefabMember?.prefabId === prefabId && actor.prefabMember.rootId === actor.id
      && !(original.id === levelId && actor.id === rootId))
    if (!roots.length) continue
    let nextLevel = requireLevel(candidate, original.id)
    let graphs = candidate.behaviorGraphs ?? []
    for (const placement of roots) {
      const active = nextLevel.entities.filter(actor => actor.prefabMember?.rootId === placement.id)
      const ids = new Map(active.map(actor => [actor.prefabMember!.memberId, actor.id]))
      for (const member of [...previous.members, ...updated.members]) if (!ids.has(member.id)) ids.set(member.id, allocate())
      const graphIds = gamePrefabIdMap(placement.prefabMember!.graphIds), exitIds = gamePrefabIdMap(placement.prefabMember!.exitIds)
      const before = materializeGamePrefab(source, previous, ids, graphIds, exitIds, allocate, false)
      const after = materializeGamePrefab(candidate, updated, ids, graphIds, exitIds, allocate, false)
      const merged = reconcileGamePrefabPlacement(nextLevel, graphs, before, after, allocate)
      nextLevel = merged.level
      graphs = merged.graphs
    }
    candidate = replaceLevel({ ...candidate, ...(graphs.length || candidate.behaviorGraphs ? { behaviorGraphs: graphs } : {}) }, nextLevel)
  }
  assertGameProject(candidate)
  for (const next of candidate.levels) {
    const original = requireLevel(source, next.id)
    if (next !== original) validateLevelPublication(source, candidate, original, next)
  }
  return candidate
}

/** Reject new playability problems and lost required references in an affected
 * Level without requiring unrelated pre-existing drafts to be repaired first. */
function validateLevelPublication(source: GameProjectSourceV1, candidate: GameProjectSourceV1, before: Level, after: Level): void {
  const issues = (project: GameProjectSourceV1, level: Level): string[] => {
    const list = [...describeLevelIssues(project, level), ...describeGameParameterIssues(project, level)]
    try {
      const resolved = resolveLevelEntities(project, level)
      list.push(...missingIKReferences(project, resolved))
      prepareGameLevel(resolved)
    }
    catch (cause) { list.push((cause as Error).message) }
    return list
  }
  const old = new Set(issues(source, before))
  const next = issues(candidate, after).find(issue => !old.has(issue))
  if (next) throw new Error(`${after.name}: ${next}`)
  const ids = new Set(after.entities.map(actor => actor.id))
  const removed = new Set(before.entities.filter(actor => !ids.has(actor.id)).map(actor => actor.id))
  const variant = after.variants?.find(variant => variant.patches.some(patch => removed.has(patch.entityId)))
  if (variant) throw new Error(`${after.name}: reassign the Prefab Actor reference in ${variant.name} before updating.`)
}

/** Validate typed IK references during authoring without acquiring an Animator
 * or requiring the 2D asset to be loaded. Include the owning source position. */
function missingIKReferences(source: GameProjectSourceV1, level: Level): string[] {
  const issues: string[] = []
  const actors = new Set(level.entities.map(actor => actor.id))
  const check = (owner: string, target: GameIKTarget) => {
    try { resolveGameIKTargetActor(level, target) }
    catch (cause) { issues.push(`${owner}: ${(cause as Error).message}`) }
  }
  for (const actor of level.entities) {
    const rig = actor.components.find(component => component.type === 'ikController2d')
    for (const binding of gameIKBindings(rig)) check(`${actor.name} (${actor.id}) · IK ${binding.chain.upperId}`, binding.target)
  }
  const ids = new Set(level.behaviors?.map(binding => binding.graphId))
  for (const graph of source.behaviorGraphs ?? []) {
    if (!ids.has(graph.id)) continue
    for (const node of [...graph.nodes, ...(graph.dataNodes ?? [])]) {
      if (node.type !== 'setIKTarget' && node.type !== 'clearIKTarget' && !isGameBehaviorIKRead(node)) continue
      const owner = `${graph.name} · ${node.id}`
      if (node.actorId && !actors.has(node.actorId)) issues.push(`${owner}: missing IK Actor ${node.actorId}.`)
      if (node.type === 'setIKTarget' && node.target) check(owner, node.target)
    }
  }
  return issues
}
