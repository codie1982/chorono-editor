import {
  GAME_COMPONENT_FIELDS, addGameComponents, gameComponentSetIssue, isGameComponentFieldValue, isGameComponentType,
  replaceGameComponentField, resetGameComponentField, setGameComponentField, type GameComponentType,
} from './componentRegistry'
import { resolveGameComponents } from './project'
import type { EntityDefinition, GameComponent, GameComponentField, GameComponentFieldOverride, GameProjectSourceV1, Level, SceneEntity } from './types'

export type GameComponentEdit =
  | { kind: 'add'; role: GameComponentType; compositionId?: string; nextId: () => string }
  | { kind: 'remove'; role: GameComponentType }
  | { kind: 'field'; patch: GameComponentFieldOverride }
  | { kind: 'reset'; field: GameComponentField }

type DefinitionTarget = { id: string; revision: number }

/** Prepare one immutable edit in instance or definition scope. Check affected
 * bindings before returning it to the project command for a single publication.
 * Existing incompatible source can reopen and be repaired one edit at a time. */
export function editGameComponents(source: GameProjectSourceV1, levelId: string, entityId: string, edit: GameComponentEdit,
  definitionTarget?: DefinitionTarget): GameProjectSourceV1 {
  const level = source.levels.find(item => item.id === levelId)
  const entity = level?.entities.find(item => item.id === entityId)
  if (!level || !entity) throw new Error('The scene object is missing.')
  const definition = source.definitions.find(item => item.id === entity.definitionId)
  if (definitionTarget) {
    if (!definition || definition.id !== definitionTarget.id || definition.revision !== definitionTarget.revision) {
      throw new Error('The object definition changed. Reopen its current values.')
    }
    const components = editOwnedComponents(definition.components, definition.components, edit)
    const next = { ...definition, components, revision: definition.revision + 1 }
    const oldDefinitions = new Map(source.definitions.map(item => [item.id, item]))
    const nextDefinitions = new Map(oldDefinitions).set(definition.id, next)
    for (const authored of source.levels) {
      if (!authored.entities.some(candidate => candidate.definitionId === definition.id)) continue
      validateInstanceChanges(authored.entities, authored.entities, oldDefinitions, nextDefinitions,
        candidate => candidate.definitionId === definition.id, authored.name)
    }
    return { ...source, definitions: source.definitions.map(item => item === definition ? next : item) }
  }

  const effective = resolveGameComponents(entity, definition)
  let next: SceneEntity
  if (edit.kind === 'field') {
    assertEditableField(effective, edit.patch)
    next = setGameComponentField(entity, edit.patch)
  } else if (edit.kind === 'reset') {
    next = resetGameComponentField(entity, edit.field)
  } else {
    const components = editOwnedComponents(entity.components, effective, edit)
    next = { ...entity, components }
  }
  return replaceGameInstance(source, level, entity, next)
}

/** Change the shared definition link through the same effective component
 * checks as adding or removing a local component. Authored differences stay
 * with the instance and a rejected link leaves the prior link intact. */
export function assignGameObjectDefinition(source: GameProjectSourceV1, levelId: string, entityId: string,
  definitionId?: string): GameProjectSourceV1 {
  const level = source.levels.find(item => item.id === levelId)
  const entity = level?.entities.find(item => item.id === entityId)
  if (!level || !entity) throw new Error('The scene object is missing.')
  if (entity.definitionId === definitionId) return source
  if (definitionId && !source.definitions.some(item => item.id === definitionId)) throw new Error('The object definition is missing.')
  return replaceGameInstance(source, level, entity, { ...entity, definitionId })
}

/** Validate and publish one candidate scene instance in its existing level. */
function replaceGameInstance(source: GameProjectSourceV1, level: Level, entity: SceneEntity, next: SceneEntity): GameProjectSourceV1 {
  if (next === entity) return source
  const definitions = new Map(source.definitions.map(item => [item.id, item]))
  const entities = level.entities.map(item => item === entity ? next : item)
  validateInstanceChanges(level.entities, entities, definitions, definitions, item => item.id === entity.id, level.name)
  return { ...source, levels: source.levels.map(item => item === level ? { ...item, entities } : item) }
}

/** Edit the owning array, using the effective array to satisfy inherited providers. */
function editOwnedComponents(owned: readonly GameComponent[], effective: readonly GameComponent[], edit: GameComponentEdit) {
  switch (edit.kind) {
    case 'add': {
      const next = addGameComponents(effective, edit.role, edit.nextId, edit.compositionId)
      return [...owned, ...next.slice(effective.length)]
    }
    case 'remove':
      if (!owned.some(component => component.type === edit.role)) throw new Error('Edit the object definition to remove this shared component.')
      return owned.filter(component => component.type !== edit.role)
    case 'field':
      assertEditableField(owned, edit.patch)
      return replaceGameComponentField(owned, edit.patch)
    case 'reset': throw new Error('A definition has no scene instance overrides.')
  }
}

/** Reject writes to missing roles and out-of-schema inputs before history changes. */
function assertEditableField(components: readonly GameComponent[], patch: GameComponentFieldOverride): void {
  const field = GAME_COMPONENT_FIELDS[patch.field]
  if (!components.some(component => component.type === field.role) || !isGameComponentFieldValue(patch.field, patch.value)) {
    throw new Error(`Invalid or missing ${field.label}.`)
  }
}

/** Check changed role sets and the single-player Level profile after candidate
 * resolution. Existing errors on unrelated objects remain independently repairable. */
function validateInstanceChanges(oldEntities: readonly SceneEntity[], newEntities: readonly SceneEntity[],
  oldDefinitions: ReadonlyMap<string, EntityDefinition>, newDefinitions: ReadonlyMap<string, EntityDefinition>,
  affected: (entity: SceneEntity) => boolean, level: string): void {
  let oldPlayers = 0, newPlayers = 0
  newEntities.forEach((entity, index) => {
    const before = oldEntities[index]
    const oldRoles = resolveGameComponents(before, before.definitionId ? oldDefinitions.get(before.definitionId) : undefined)
      .map(component => component.type).filter(isGameComponentType)
    const newRoles = affected(entity) ? resolveGameComponents(entity, entity.definitionId ? newDefinitions.get(entity.definitionId) : undefined)
      .map(component => component.type).filter(isGameComponentType) : oldRoles
    if (oldRoles.includes('player2d')) oldPlayers += 1
    if (newRoles.includes('player2d')) newPlayers += 1
    const issue = gameComponentSetIssue(newRoles)
    if (issue && issue !== gameComponentSetIssue(oldRoles)) throw new Error(`${level} / ${entity.name}: ${issue}`)
  })
  if (newPlayers > 1 && newPlayers > oldPlayers) throw new Error(`${level} already has a player.`)
}
