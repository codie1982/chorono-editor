import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import { describeGameParameterIssues } from '../parameters/authoring'
import type { GameParameterSchema } from '../parameters/types'
import type { GameSetupFlowLink } from '../parameters/setupFlow'
import { gameWorldBoxSize } from '../gameBox2D'
import { describeLevelIssues, gameEntitySubtree, gameWorldMatrices, resolveGameWorldEntity, resolveLevelEntities } from '../project'
import { prepareGameLevel } from '../runtime/prepareLevel'
import type { GameAssemblyV1, GameProjectSourceV1, Level, SceneEntity } from '../types'
import { assertGameProject, GAME_LEVEL_ENTITY_LIMIT, isGameSourceId } from '../validation'
import { reconcileAssemblyMembers, reserveAssemblyIds } from './assemblyMembers'
import { planGameAssembly } from './planGameAssembly'

/** Reserve authored IDs while allocating a candidate hierarchy. */
function levelIds(level: Level): string[] {
  return level.entities.flatMap(entity => [entity.id, ...entity.components.map(component => component.id)])
}

/** Inspect admission through the existing planar Play geometry boundary.
 * Pre-existing unrelated level issues remain repairable by ordinary commands. */
function levelGeometryIssue(source: GameProjectSourceV1, level: Level): string | undefined {
  try { prepareGameLevel(resolveLevelEntities(source, level)) }
  catch (error) { return (error as Error).message }
}

/** Verify changed subtrees and reject new runtime issues on their whole level. */
function validateAssemblyLevel(source: GameProjectSourceV1, candidate: GameProjectSourceV1, before: Level, after: Level,
  roots: readonly string[], compositionIds?: ReadonlySet<string>): void {
  const definitions = new Map(candidate.definitions.map(item => [item.id, item]))
  const worlds = gameWorldMatrices(after)
  for (const entity of gameEntitySubtree(after, roots)) {
    const actor = resolveGameWorldEntity(entity, worlds.get(entity.id)!, definitions.get(entity.definitionId ?? ''))
    for (const component of actor.components) {
      if (component.type === 'boxCollider2d' || component.type === 'trigger2d') gameWorldBoxSize(component, actor)
    }
  }
  const oldIssues = new Set(describeLevelIssues(source, before, compositionIds))
  const issue = describeLevelIssues(candidate, after, compositionIds).find(message => !oldIssues.has(message))
  if (issue) throw new Error(`${after.name}: ${issue}`)
  const physics = levelGeometryIssue(candidate, after)
  if (physics && physics !== levelGeometryIssue(source, before)) throw new Error(`${after.name}: ${physics}`)
}

/** Reject silently losing references when a source member disappears. Members
 * that are only reparented retain their IDs, so their targets stay valid. */
function assertRemovableMembers(source: GameProjectSourceV1, level: Level, removed: ReadonlySet<string>, retained: ReadonlySet<string>): void {
  if (!removed.size) return
  const attachment = level.entities.find(entity => entity.parentId && removed.has(entity.parentId)
    && !removed.has(entity.id) && !retained.has(entity.id))
  if (attachment) throw new Error(`${level.name}: move ${attachment.name} before removing its assembly parent.`)
  const exit = level.exits.find(item => removed.has(item.entityId))
  if (exit) throw new Error(`${level.name}: remove or reassign exit ${exit.id} before removing its assembly member.`)
  const variant = level.variants?.find(item => item.patches.some(patch => removed.has(patch.entityId)))
  if (variant) throw new Error(`${level.name}: remove or reassign the assembly target in variant ${variant.name}.`)
  const binding = level.behaviors?.find(item => removed.has(item.entityId) || (item.switchId && removed.has(item.switchId)))
  const graphs = new Set(level.behaviors?.map(item => item.graphId))
  const graph = source.behaviorGraphs?.find(item => graphs.has(item.id) && item.nodes.some(node =>
    node.type === 'branchSwitch' && !!node.switchId && removed.has(node.switchId)))
  if (binding || graph) throw new Error(`${level.name}: remove or reassign the behavior reference before removing its assembly member.`)
}

/** Apply one Assembly revision to its source and every placed instance. Stored
 * child IDs and local differences survive. A failed or stale candidate never
 * replaces the source snapshot, and a no-op does not use the ID allocator. */
export function applyGameAssembly(source: GameProjectSourceV1, definitionId: string, expectedRevision: number,
  assembly: GameAssemblyV1, nextId: () => string, compositionIds?: ReadonlySet<string>,
  parameters?: GameParameterSchema): GameProjectSourceV1 {
  return validateGameAssemblyChanges(source,
    stageGameAssembly(source, definitionId, expectedRevision, assembly, nextId, compositionIds, parameters), compositionIds)
}

/** Reconcile one definition in an unpublished transaction. A shared flow
 * update stages all dependent definitions before validating the joint result. */
export function stageGameAssembly(source: GameProjectSourceV1, definitionId: string, expectedRevision: number,
  assembly: GameAssemblyV1, nextId: () => string, compositionIds?: ReadonlySet<string>,
  parameters?: GameParameterSchema, setupFlow?: GameSetupFlowLink | null): GameProjectSourceV1 {
  const definition = source.definitions.find(item => item.id === definitionId)
  if (!definition || definition.revision !== expectedRevision) throw new Error('The object definition changed. Reopen its current revision.')
  const members = planGameAssembly(assembly, compositionIds)
  const nextParameters = parameters ?? definition.parameters
  const nextFlow = setupFlow === undefined ? definition.setupFlow : setupFlow ?? undefined
  if (definition.assembly && canonicalJson(definition.assembly) === canonicalJson(assembly)
    && canonicalJson(nextParameters ?? null) === canonicalJson(definition.parameters ?? null)
    && canonicalJson(nextFlow ?? null) === canonicalJson(definition.setupFlow ?? null)) return source
  if (!Number.isSafeInteger(definition.revision + 1)) throw new Error('The object definition revision limit was reached.')
  const module = assembly.members.length && source.sceneModules?.find(item => item.members.some(member => member.definitionId === definitionId))
  if (module) throw new Error(`Scene Module ${module.name} requires a flat visual definition.`)
  const prior = definition.assembly && planGameAssembly(definition.assembly)
  const allocate = reserveAssemblyIds(nextId, source.levels.flatMap(levelIds))
  const levels = source.levels.map(before => {
    const roots = before.entities.filter(entity => entity.definitionId === definitionId)
    if (!roots.length) return before
    const rootIds = new Set(roots.map(root => root.id))
    const oldChildren = before.entities.filter(entity => entity.assemblyMember && rootIds.has(entity.assemblyMember.rootId))
    if (before.entities.length - oldChildren.length + roots.length * members.length > GAME_LEVEL_ENTITY_LIMIT) {
      throw new Error(`${before.name}: the assembly exceeds the Level Actor budget.`)
    }
    const children = roots.flatMap(root => reconcileAssemblyMembers(root, members, assembly.hinge, allocate,
      prior && { members: prior, hinge: definition.assembly?.hinge,
        actors: oldChildren.filter(entity => entity.assemblyMember?.rootId === root.id) }))
    const childMap = new Map(children.map(child => [child.id, child]))
    const previousIds = new Set(oldChildren.map(child => child.id))
    const removed = new Set(oldChildren.filter(child => !childMap.has(child.id)).map(child => child.id))
    assertRemovableMembers(source, before, removed, new Set(childMap.keys()))
    const entities = before.entities.filter(entity => !removed.has(entity.id)).map(entity => childMap.get(entity.id) ?? entity)
    entities.push(...children.filter(child => !previousIds.has(child.id)))
    return { ...before, entities }
  })
  return { ...source, definitions: source.definitions.map(item => item === definition
    ? { ...definition, assembly, parameters: nextParameters, ...(nextFlow ? { setupFlow: nextFlow }
      : definition.setupFlow ? { setupFlow: undefined } : {}), revision: definition.revision + 1 } : item), levels }
}

/** Publish only a fully consistent batch. Validate resolved geometry even
 * when a recipe changed without modifying its materialized member records. */
export function validateGameAssemblyChanges(source: GameProjectSourceV1, candidate: GameProjectSourceV1,
  compositionIds?: ReadonlySet<string>): GameProjectSourceV1 {
  if (source === candidate) return source
  assertGameProject(candidate)
  const changed = new Set(candidate.definitions.filter(item => !source.definitions.includes(item)).map(item => item.id))
  for (const after of candidate.levels) {
    const before = source.levels.find(item => item.id === after.id)
    const roots = after.entities.filter(actor => changed.has(actor.definitionId ?? '')).map(actor => actor.id)
    if (!before || !roots.length) continue
    const priorIssues = new Set(describeGameParameterIssues(source, before))
    const issue = describeGameParameterIssues(candidate, after).find(item => !priorIssues.has(item))
    if (issue) throw new Error(`${after.name}: ${issue}`)
    validateAssemblyLevel(source, candidate, before, after, roots, compositionIds)
  }
  return candidate
}

/** Append a root and its fresh members, or expand an existing plain Actor's
 * definition binding. An existing root keeps its row, ID and outside links. */
export function placeGameAssembly(source: GameProjectSourceV1, levelId: string, root: SceneEntity,
  nextId: () => string, replaceExistingRoot = false): GameProjectSourceV1 {
  const definition = source.definitions.find(item => item.id === root.definitionId)
  const level = source.levels.find(item => item.id === levelId)
  if (!level || !definition?.assembly) throw new Error('The Level or assembled Object Definition is missing.')
  if (!isGameSourceId(root.id) || root.assemblyMember) throw new Error('An assembly root must own an independent Actor identity.')
  const existing = level.entities.some(entity => entity.id === root.id)
  if (existing !== replaceExistingRoot || level.entities.some(entity => entity.assemblyMember?.rootId === root.id)) {
    throw new Error('The assembly root already owns a placement or its Actor identity is unavailable.')
  }
  const members = planGameAssembly(definition.assembly)
  if (level.entities.length + (replaceExistingRoot ? 0 : 1) + members.length > GAME_LEVEL_ENTITY_LIMIT) {
    throw new Error(`${level.name}: the assembly exceeds the Level Actor budget.`)
  }
  const occupied = [...levelIds(level), root.id, ...root.components.map(component => component.id)]
  const children = reconcileAssemblyMembers(root, members, definition.assembly.hinge, reserveAssemblyIds(nextId, occupied))
  const roots = replaceExistingRoot ? level.entities.map(entity => entity.id === root.id ? root : entity) : [...level.entities, root]
  const placed = { ...level, entities: [...roots, ...children] }
  const candidate = { ...source, levels: source.levels.map(item => item === level ? placed : item) }
  assertGameProject(candidate)
  validateAssemblyLevel(source, candidate, level, placed, [root.id])
  return candidate
}
