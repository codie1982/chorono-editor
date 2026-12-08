import { Matrix2D } from '../geometry/Matrix2D'
import type { ChronoScene } from '../types'
import { compileGameBehaviors } from './behavior/compiler'
import { GAME_COMPONENT_FIELDS, gameComponentSetIssue, isGameComponentType } from './componentRegistry'
import { describeLevelEmitterIssues } from './particles/gameParticleEmitter'
import { describeGameCameraFollowIssue } from './render/gameCamera2DSource'
import { describeLevelLayerVisualIssues } from './gameLayerSource'
import { resolveGameSetupMember, resolveGameSetupPose } from './parameters/construction'
import type { GameParameter } from './parameters/types'
import { gameParameterResolver } from './parameters/resolve'
import { gameLinkedSetupSchema } from './parameters/setupFlow'
import type { EntityDefinition, GameComponent, GameProjectSourceV1, GameTransform2D, Level, SceneEntity } from './types'

/** Blank authoring source, before the first level and its game entry point exist. */
export function createEmptyGameProject(): GameProjectSourceV1 {
  return { version: 1, games: [], levels: [], definitions: [] }
}

/** Compose a 2D local pose using the editor's canonical translate/rotate/scale convention. */
export function gameTransformMatrix(transform: GameTransform2D): Matrix2D {
  return Matrix2D.translation(transform.x, transform.y).rotate(transform.rotation).scale(transform.scaleX, transform.scaleY)
}

/** Identify placed assembly roots and members from their stable scene links.
 * An unadorned assembly node can be picked in Scene without becoming artwork. */
export function gameAssemblyActorIds(entities: readonly SceneEntity[]): ReadonlySet<string> {
  const ids = new Set<string>()
  for (const entity of entities) if (entity.assemblyMember) {
    ids.add(entity.id)
    ids.add(entity.assemblyMember.rootId)
  }
  return ids
}

/** Select authored roots and their attachment subtrees once in source order.
 * The iterative closure deduplicates overlaps and tolerates cycles while
 * displaying diagnostics. A single ID keeps the existing Actor-copy path. */
export function gameEntitySubtree(level: Level, roots: string | readonly string[]): readonly SceneEntity[] {
  const byParent = new Map<string, SceneEntity[]>()
  for (const entity of level.entities) {
    if (!entity.parentId) continue
    const children = byParent.get(entity.parentId) ?? []
    children.push(entity)
    byParent.set(entity.parentId, children)
  }
  const pending = typeof roots === 'string' ? [roots] : [...roots], collected = new Set<string>()
  while (pending.length) {
    const id = pending.pop()!
    if (collected.has(id)) continue
    collected.add(id)
    for (const child of byParent.get(id) ?? []) pending.push(child.id)
  }
  return level.entities.filter(entity => collected.has(entity.id))
}

/** Resolve a level's local poses into world matrices, in design units. The
 * returned map owns its matrices and rejects cycles, singular and missing parents. */
export function gameWorldMatrices(level: Pick<Level, 'entities'>): ReadonlyMap<string, Matrix2D> {
  const entities = new Map(level.entities.map(entity => [entity.id, entity]))
  const resolved = new Map<string, Matrix2D>()
  const active = new Set<string>()
  const visit = (id: string, depth: number): Matrix2D => {
    const cached = resolved.get(id)
    if (cached) return cached
    const entity = entities.get(id)
    if (!entity || active.has(id) || depth > 64) throw new Error(`Invalid parent chain for ${id}.`)
    active.add(id)
    const local = gameTransformMatrix(entity.transform)
    const world = entity.parentId ? visit(entity.parentId, depth + 1).multiply(local) : local
    if (!world.toArray().every(Number.isFinite) || Math.abs(world.determinant()) < 1e-9) {
      throw new Error(`Invalid world transform for ${entity.name}.`)
    }
    active.delete(id)
    resolved.set(id, world)
    return world
  }
  for (const id of Array.from(entities.keys())) visit(id, 0)
  return resolved
}

/** Convert an affine pose only if lossless in the first TRS profile. The linear
 * 1e-8 relative tolerance is independent of translation so distant objects
 * cannot mask shear. Rotation is clockwise in degrees, scale is unitless.
 * Pick the equivalent negative-X decomposition when requested to preserve the
 * sign of an existing scale or express an authored reflection along X. */
export function gamePoseFromMatrix(world: Matrix2D, actorName: string, negativeScaleX = false): GameTransform2D {
  const value = world.decompose()
  if (negativeScaleX) {
    value.rotation += value.rotation > 0 ? -180 : 180
    value.scaleX = -value.scaleX
    value.scaleY = -value.scaleY
  }
  const rebuilt = gameTransformMatrix(value).toArray()
  if (world.toArray().slice(0, 4).some((number, i) => Math.abs(number - rebuilt[i]) > 1e-8 * Math.max(1, Math.abs(number)))) {
    throw new Error(`World pose for ${actorName} requires shear.`)
  }
  return value
}

/** Merge component defaults and local overrides by role, keeping opaque types separate. */
function componentKey(component: GameComponent): string {
  return component.type === 'unknown' ? `extension:${component.typeId}` : component.type
}

/** Resolve registered and opaque components without evaluating transforms.
 * Sparse differences apply to shared defaults. Full local records win. */
export function resolveGameComponents(entity: SceneEntity, definition?: EntityDefinition): readonly GameComponent[] {
  const components = new Map<string, GameComponent>()
  for (const component of definition?.components ?? []) components.set(componentKey(component), component)
  for (const patch of entity.componentFieldOverrides ?? []) {
    const { role, property } = GAME_COMPONENT_FIELDS[patch.field]
    const shared = components.get(role)
    if (shared) components.set(role, { ...shared, [property]: patch.value })
  }
  for (const component of entity.components) components.set(componentKey(component), component)
  return Array.from(components.values())
}

/** Build a detached Actor from an evaluated world matrix and its shared
 * definition. Reject a world pose that needs shear. */
export function resolveGameWorldEntity(entity: SceneEntity, world: Matrix2D, definition?: EntityDefinition): SceneEntity {
  return { ...entity, transform: gamePoseFromMatrix(world, entity.name), components: resolveGameComponents(entity, definition) }
}

/** Return a detached world-space level for preview or Play. Field differences
 * extend shared defaults, then full local components take precedence. Source
 * records stay immutable. An unrepresentable hierarchy fails before Play. */
export function resolveLevelEntities(source: GameProjectSourceV1, level: Level): Level {
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition]))
  const entities = new Map(level.entities.map(entity => [entity.id, entity]))
  const parameters = gameParameterResolver(level, source.definitions, resolveGameComponents)
  const linkedSchemas = new Map(source.definitions.flatMap(definition => {
    const link = definition.setupFlow
    const flow = link && source.setupFlows?.find(item => item.id === link.flowId)
    return flow && link ? [[definition.id, gameLinkedSetupSchema(flow, link, definition.parameters)] as const] : []
  }))
  const planned = level.entities.map(entity => {
    const definition = entity.definitionId ? definitions.get(entity.definitionId) : undefined
    const components = resolveGameComponents(entity, definition)
    const result = { ...entity, components }
    const link = entity.assemblyMember
    const root = link && entities.get(link.rootId)
    const assembly = root && definitions.get(root.definitionId ?? '')
    const member = assembly && assembly.assembly?.members.find(item => item.id === link?.memberId)
    if (!root || !member || !assembly) return result
    const schemas = [assembly.parameters, linkedSchemas.get(assembly.id)].filter(item => item?.setup?.length)
    if (!schemas.length) return result
    const read = (field: GameParameter) => {
      const value = parameters.read(root, field)
      if ('issue' in value) throw new Error(`${root.name} · ${field.name}: ${value.issue}`)
      return value.value
    }
    return schemas.reduce((current, schema) => ({
      ...current,
      components: resolveGameSetupMember(member, current.components, schema!, read),
      transform: resolveGameSetupPose(member, current.transform, schema!, read),
    }), result)
  })
  const matrices = gameWorldMatrices({ entities: planned })
  return { ...level, entities: planned.map(entity => ({ ...entity, transform: gamePoseFromMatrix(matrices.get(entity.id)!, entity.name) })) }
}

/** Construct an updated entity preserving world placement. Missing/cyclic
 * parents, singular transforms and shear fail before the editor commits. */
export function reparentGameEntity(level: Level, entityId: string, parentId?: string): Level {
  const entity = level.entities.find(candidate => candidate.id === entityId)
  if (!entity || entity.parentId === parentId) return level
  if (entity.assemblyMember) throw new Error('Change assembly member parents in Object Workshop.')
  const matrices = gameWorldMatrices(level)
  const parent = parentId ? matrices.get(parentId) : Matrix2D.identity()
  if (!parent) throw new Error('The new parent is missing.')
  const transform = gamePoseFromMatrix(parent.invert().multiply(matrices.get(entityId)!), entity.name)
  const updated = { ...level, entities: level.entities.map(candidate => candidate === entity ? { ...candidate, parentId, transform } : candidate) }
  gameWorldMatrices(updated)
  return updated
}

/** Report source-addressable missing or unsupported references before Play.
 * Supplying 2D sources also validates explicit emitter links and their
 * composition capability. Broken references remain editable and savable. */
export function describeLevelIssues(source: GameProjectSourceV1, level: Level, compositionIds?: ReadonlySet<string>,
  compositionSources?: ReadonlyMap<string, ChronoScene>): string[] {
  const issues: string[] = []
  const ids = new Set(level.entities.map(entity => entity.id))
  for (const exit of level.exits) {
    const target = source.levels.find(candidate => candidate.id === exit.levelId)
    if (!ids.has(exit.entityId)) issues.push(`Exit ${exit.id}: missing source entity.`)
    if (!target?.spawns.some(spawn => spawn.id === exit.spawnId)) issues.push(`Exit ${exit.id}: missing destination spawn.`)
  }
  for (const entity of level.entities) {
    if (entity.definitionId && !source.definitions.some(definition => definition.id === entity.definitionId)) issues.push(`${entity.name}: missing definition.`)
  }
  try {
    const resolved = resolveLevelEntities(source, level)
    const cameraIssue = describeGameCameraFollowIssue(resolved)
    if (cameraIssue) issues.push(cameraIssue)
    if (compositionSources) issues.push(...describeLevelEmitterIssues(resolved, compositionSources))
    if (compositionSources) issues.push(...describeLevelLayerVisualIssues(resolved, compositionSources))
    if (resolved.behaviors?.length) compileGameBehaviors(resolved, { bindings: resolved.behaviors, graphs: source.behaviorGraphs ?? [] })
    for (const entity of resolved.entities) {
      const issue = gameComponentSetIssue(entity.components.map(component => component.type).filter(isGameComponentType))
      if (issue) issues.push(`${entity.name}: ${issue}`)
      for (const patch of entity.componentFieldOverrides ?? []) {
        if (!entity.components.some(component => component.type === GAME_COMPONENT_FIELDS[patch.field].role)) {
          issues.push(`${entity.name}: missing component for field override ${patch.field}.`)
        }
      }
      for (const component of entity.components) {
        if (component.type === 'visual2d' && ((!component.emitterLayerId && !component.sourceLayerId) || !compositionSources)
          && compositionIds && !compositionIds.has(component.compositionId)) issues.push(component.sprite
          ? `${entity.name}: missing sprite texture ${component.sprite.assetId}.`
          : component.model ? `${entity.name}: linked 3D model ${component.model.sceneId}${component.model.part ? '/' + component.model.part.id : ''} is unavailable.`
            : `${entity.name}: missing 2D composition.`)
        if (!isGameComponentType(component.type)) issues.push(`${entity.name}: unsupported component ${component.type === 'unknown' ? component.typeId : component.type}.`)
      }
    }
  } catch (error) { issues.push((error as Error).message) }
  return issues
}
