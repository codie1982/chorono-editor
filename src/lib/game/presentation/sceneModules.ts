import { resolveLevelEntities } from '../project'
import type { EntityDefinition, GameProjectSourceV1, Level, SceneEntity } from '../types'
import type { GameSceneModule } from './types'

/** Borrow a level by its persistent identity. */
function requireLevel(source: GameProjectSourceV1, id: string): Level {
  const level = source.levels.find(item => item.id === id)
  if (!level) throw new Error('The level is missing.')
  return level
}

/** Save one root and its descendants as a reusable visual module. Preserve the
 * member hierarchy and local transforms with root translation relative to the
 * new placement. Existing pure shared visual definitions continue to be reused.
 * Gameplay components, behaviors and outgoing links are rejected before save. */
export function saveGameSceneModule(source: GameProjectSourceV1, levelId: string, rootId: string,
  createId: () => string = () => crypto.randomUUID()): GameProjectSourceV1 {
  const level = requireLevel(source, levelId)
  const root = level.entities.find(entity => entity.id === rootId)
  if (!root || root.parentId) throw new Error('Select a root object to save a scene module.')

  const children = new Map<string, SceneEntity[]>()
  for (const entity of level.entities) if (entity.parentId) {
    const siblings = children.get(entity.parentId)
    if (siblings) siblings.push(entity)
    else children.set(entity.parentId, [entity])
  }
  const members = [root]
  for (let i = 0; i < members.length; i++) {
    if (members.length > 128) throw new Error('A scene module supports up to 128 objects.')
    members.push(...(children.get(members[i].id) ?? []))
  }
  const memberIds = new Set(members.map(entity => entity.id))
  if (level.behaviors?.some(binding => memberIds.has(binding.entityId)) || level.exits.some(exit => memberIds.has(exit.entityId))) {
    throw new Error('A visual scene module cannot include Game behaviors or exits.')
  }
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition]))
  const resolved = new Map(resolveLevelEntities(source, level).entities.map(entity => [entity.id, entity]))
  const additions: EntityDefinition[] = []
  const templates: GameSceneModule['members'] = members.map(entity => {
    const effective = resolved.get(entity.id)!
    if (entity.definitionId && !definitions.has(entity.definitionId)) throw new Error(`Missing definition for ${entity.name}.`)
    if (entity.assemblyMember || entity.definitionId && definitions.get(entity.definitionId)?.assembly?.members.length) {
      throw new Error(`${entity.name} belongs to an Object Workshop assembly. Place its Object Definition from Content Library.`)
    }
    if (effective.components.some(component => component.type !== 'visual2d')) {
      throw new Error(`Scene module member ${entity.name} must contain only 2D visuals.`)
    }
    let definitionId = entity.definitionId
    if (entity.components.length || entity.componentFieldOverrides?.length) {
      definitionId = createId()
      additions.push({ id: definitionId, name: entity.name, revision: 1,
        components: effective.components.map(component => ({ ...component, id: createId() })) })
    }
    return { id: entity.id, name: entity.name, parentId: entity.parentId, definitionId,
      transform: entity === root ? { ...entity.transform, x: 0, y: 0 } : entity.transform }
  })
  if (!templates.some(template => !!template.definitionId)) throw new Error('Add a 2D visual to the module first.')
  const module: GameSceneModule = { id: createId(), name: root.name, version: 1, members: templates }
  return { ...source, definitions: [...source.definitions, ...additions], sceneModules: [...(source.sceneModules ?? []), module] }
}

/** Add a linked copy as ordinary level instances. Parent links are remapped
 * within this one placement and each instance keeps its authored identity
 * through save and reopen. Source definitions remain shared. Missing or
 * incompatible dependencies fail before the editor receives a new snapshot. */
export function placeGameSceneModule(source: GameProjectSourceV1, levelId: string, moduleId: string,
  point: Readonly<{ x: number; y: number }>, compositions: ReadonlySet<string>,
  createId: () => string = () => crypto.randomUUID()): GameProjectSourceV1 {
  const level = requireLevel(source, levelId)
  const module = source.sceneModules?.find(item => item.id === moduleId)
  if (!module) throw new Error('The scene module is missing.')
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition]))
  for (const member of module.members) if (member.definitionId) {
    const definition = definitions.get(member.definitionId)
    if (!definition) throw new Error(`Missing module definition for ${member.name}.`)
    if (definition.assembly?.members.length) throw new Error(`Module member ${member.name} requires a flat visual definition.`)
    for (const component of definition.components) {
      if (component.type !== 'visual2d') throw new Error(`Unsupported module component on ${member.name}.`)
      if (!compositions.has(component.compositionId)) throw new Error(`Missing module composition for ${member.name}.`)
    }
  }
  const ids = new Map(module.members.map(member => [member.id, createId()]))
  const entities = module.members.map(member => ({
    ...member, id: ids.get(member.id)!, parentId: member.parentId ? ids.get(member.parentId) : undefined,
    transform: member.parentId ? member.transform : { ...member.transform, x: point.x, y: point.y }, components: [],
  }))
  const next = { ...level, entities: [...level.entities, ...entities] }
  return { ...source, levels: source.levels.map(item => item === level ? next : item) }
}
