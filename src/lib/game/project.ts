import { Matrix2D } from '../geometry/Matrix2D'
import { compileGameBehaviors } from './behavior/compiler'
import { GAME_COMPONENT_FIELDS, gameComponentSetIssue, isGameComponentType } from './componentRegistry'
import type { EntityDefinition, GameComponent, GameProjectSourceV1, GameTransform2D, Level, SceneEntity } from './types'

/** Blank authoring source, before the first level and its game entry point exist. */
export function createEmptyGameProject(): GameProjectSourceV1 {
  return { version: 1, games: [], levels: [], definitions: [] }
}

/** Compose a 2D local pose using the editor's canonical translate/rotate/scale convention. */
function matrix(transform: GameTransform2D): Matrix2D {
  return Matrix2D.translation(transform.x, transform.y).rotate(transform.rotation).scale(transform.scaleX, transform.scaleY)
}

/** Resolve ancestors before children and reject cycles and singular or missing parents. */
function worldMatrices(level: Level): Map<string, Matrix2D> {
  const entities = new Map(level.entities.map(entity => [entity.id, entity]))
  const resolved = new Map<string, Matrix2D>()
  const active = new Set<string>()
  const visit = (id: string, depth: number): Matrix2D => {
    const cached = resolved.get(id)
    if (cached) return cached
    const entity = entities.get(id)
    if (!entity || active.has(id) || depth > 64) throw new Error(`Invalid parent chain for ${id}.`)
    active.add(id)
    const local = matrix(entity.transform)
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
 * cannot mask shear. Rotation is clockwise in degrees, scale is unitless. */
function pose(world: Matrix2D, entity: SceneEntity): GameTransform2D {
  const value = world.decompose()
  const rebuilt = matrix(value).toArray()
  if (world.toArray().slice(0, 4).some((number, i) => Math.abs(number - rebuilt[i]) > 1e-8 * Math.max(1, Math.abs(number)))) {
    throw new Error(`World pose for ${entity.name} requires shear.`)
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

/** Return a detached world-space level for preview or Play. Field differences
 * extend shared defaults, then full local components take precedence. Source
 * records stay immutable. An unrepresentable hierarchy fails before Play. */
export function resolveLevelEntities(source: GameProjectSourceV1, level: Level): Level {
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition]))
  const matrices = worldMatrices(level)
  return { ...level, entities: level.entities.map(entity => {
    const definition = entity.definitionId ? definitions.get(entity.definitionId) : undefined
    return { ...entity, transform: pose(matrices.get(entity.id)!, entity), components: resolveGameComponents(entity, definition) }
  }) }
}

/** Construct an updated entity preserving world placement. Missing/cyclic
 * parents, singular transforms and shear fail before the editor commits. */
export function reparentGameEntity(level: Level, entityId: string, parentId?: string): Level {
  const entity = level.entities.find(candidate => candidate.id === entityId)
  if (!entity || entity.parentId === parentId) return level
  const matrices = worldMatrices(level)
  const parent = parentId ? matrices.get(parentId) : Matrix2D.identity()
  if (!parent) throw new Error('The new parent is missing.')
  const transform = pose(parent.invert().multiply(matrices.get(entityId)!), entity)
  const updated = { ...level, entities: level.entities.map(candidate => candidate === entity ? { ...candidate, parentId, transform } : candidate) }
  worldMatrices(updated)
  return updated
}

/** Report source-addressable missing or unsupported references before Play.
 * Editing and saving a broken reference is allowed so it remains repairable. */
export function describeLevelIssues(source: GameProjectSourceV1, level: Level, compositionIds?: ReadonlySet<string>): string[] {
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
        if (component.type === 'visual2d' && compositionIds && !compositionIds.has(component.compositionId)) issues.push(`${entity.name}: missing 2D composition.`)
        if (!isGameComponentType(component.type)) issues.push(`${entity.name}: unsupported component ${component.type === 'unknown' ? component.typeId : component.type}.`)
      }
    }
  } catch (error) { issues.push((error as Error).message) }
  return issues
}
