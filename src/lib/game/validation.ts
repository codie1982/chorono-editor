import { measureJson } from '../format/json'
import type { GameComponent, GameProjectSourceV1, GameTransform2D } from './types'
import { isGameComponentFieldOverride, isGameVariantPatch } from './presentation/variantFields'
import { assertGameSettings } from './setup/gameSettings'
import { assertGameLibraryFolders } from './libraryFolders'
import { GAME_COMPONENT_FIELDS, GAME_COMPONENT_FIELD_IDS, GAME_TRANSFORM_FIELDS, GAME_TRANSFORM_FIELD_IDS,
  gameComponentFieldValue, isGameComponentFieldValue } from './componentRegistry'

export const GAME_SOURCE_BYTES = 4 * 1024 ** 2

/** IDs are stable path-independent identifiers. Imported names are display data. */
const id = (value: unknown): boolean => typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
const name = (value: unknown): boolean => typeof value === 'string' && value.trim().length > 0 && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value)
const finite = (value: unknown, limit = 1e6): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit
const size = (value: unknown): boolean => finite(value, 32768) && value >= 1

/** Reject missing, duplicated and unbounded record identities at the data boundary. */
function unique<T extends { id: string }>(list: readonly T[], limit: number, label: string): void {
  if (!Array.isArray(list) || list.length > limit) throw new Error(`Invalid ${label} list.`)
  const ids = new Set<string>()
  for (const item of list) {
    if (!item || !id(item.id) || ids.has(item.id)) throw new Error(`Invalid or duplicate ${label} identity.`)
    ids.add(item.id)
  }
}

/** Validate the known component shapes. Unknown extension records are kept intact. */
function assertComponents(components: readonly GameComponent[]): void {
  unique(components, 64, 'Game component')
  const types = new Set<string>()
  for (const component of components) {
    const type = component.type === 'unknown' ? component.typeId : component.type
    if (!id(type) || types.has(type)) throw new Error(`Invalid or duplicate Game component role ${type}.`)
    types.add(type)
    if (GAME_COMPONENT_FIELD_IDS.some(field => GAME_COMPONENT_FIELDS[field].role === component.type
      && !isGameComponentFieldValue(field, gameComponentFieldValue(component, field)))) {
      throw new Error(`Invalid ${component.type} component ${component.id}.`)
    }
  }
}

/** Transform bounds are in design units, clockwise degrees, and nonzero unitless scales. */
function validTransform(value: GameTransform2D): boolean {
  return !!value && GAME_TRANSFORM_FIELD_IDS.every(key => {
    const field = GAME_TRANSFORM_FIELDS[key]
    const number = value[key]
    return Number.isFinite(number) && number >= field.min && number <= field.max
      && (!('minMagnitude' in field) || Math.abs(number) >= field.minMagnitude)
  })
}

/** Validate a locally authored parent forest before committing or loading it. */
function assertParentForest(records: readonly { id: string; parentId?: string }[]): void {
  const parents = new Map(records.map(record => [record.id, record.parentId]))
  for (const record of records) {
    let parent = record.parentId, depth = 0
    while (parent !== undefined) {
      if (!id(parent) || !parents.has(parent) || parent === record.id || ++depth > 64) throw new Error(`Invalid parent chain for ${record.id}.`)
      parent = parents.get(parent)
    }
  }
}

/** Validate editable Game source without discarding extensions or broken links.
 * Play validates dependencies separately so a project with broken links can reopen. */
export function assertGameProject(input: unknown): asserts input is GameProjectSourceV1 {
  measureJson(input, { maxBytes: GAME_SOURCE_BYTES, maxChars: GAME_SOURCE_BYTES, maxNodes: 200000 })
  const source = input as GameProjectSourceV1
  if (!source || source.version !== 1) throw new Error('Unsupported Game source version.')
  unique(source.games, 32, 'game')
  unique(source.levels, 128, 'level')
  unique(source.definitions, 512, 'entity definition')
  assertGameLibraryFolders(source.libraryFolders)
  if (source.sceneModules !== undefined) {
    unique(source.sceneModules, 128, 'scene module')
    for (const module of source.sceneModules) {
      if (module.version !== 1 || !name(module.name)) throw new Error(`Invalid scene module ${module.id}.`)
      unique(module.members, 128, 'scene module member')
      if (module.members.filter(member => member.parentId === undefined).length !== 1) throw new Error(`Invalid module root in ${module.name}.`)
      assertParentForest(module.members)
      for (const member of module.members) {
        if (!name(member.name) || !validTransform(member.transform) || (member.definitionId !== undefined && !id(member.definitionId))) {
          throw new Error(`Invalid scene module member ${member.id}.`)
        }
      }
    }
  }
  if (source.behaviorGraphs !== undefined) {
    unique(source.behaviorGraphs, 256, 'Game behavior graph')
    for (const graph of source.behaviorGraphs) {
      if (graph.version !== 1 || !name(graph.name) || !graph.entries || typeof graph.entries !== 'object' || Array.isArray(graph.entries)) {
        throw new Error(`Invalid Game behavior graph ${graph.id}.`)
      }
      unique(graph.nodes, 128, 'Game behavior node')
    }
  }
  for (const game of source.games) {
    if (!name(game.name) || !Array.isArray(game.levelIds) || !game.levelIds.length || game.levelIds.length > 128 || !game.levelIds.every(id)
      || new Set(game.levelIds).size !== game.levelIds.length || !game.levelIds.includes(game.entryLevelId)) throw new Error(`Invalid game definition ${game.id}.`)
    if (game.settings !== undefined) assertGameSettings(game.settings)
  }
  for (const definition of source.definitions) {
    if (!name(definition.name) || !Number.isSafeInteger(definition.revision) || definition.revision < 1) throw new Error(`Invalid definition ${definition.id}.`)
    assertComponents(definition.components)
  }
  for (const level of source.levels) {
    if (!name(level.name) || !size(level.width) || !size(level.height)) throw new Error(`Invalid level ${level.id}.`)
    if (level.initialHealth !== undefined && (!finite(level.initialHealth, 100) || level.initialHealth < 0)) throw new Error(`Invalid health in ${level.name}.`)
    unique(level.entities, 4096, 'entity')
    unique(level.spawns, 256, 'spawn')
    unique(level.exits, 256, 'exit')
    if (level.variants !== undefined) {
      unique(level.variants, 64, 'level variant')
      for (const variant of level.variants) {
        if (!name(variant.name) || !Array.isArray(variant.patches) || variant.patches.length > 256
          || !variant.patches.every(isGameVariantPatch)
          || new Set(variant.patches.map(patch => `${patch.entityId}/${patch.field}`)).size !== variant.patches.length) {
          throw new Error(`Invalid level variant ${variant.id}.`)
        }
      }
    }
    if (level.behaviors !== undefined) {
      if (!Array.isArray(level.behaviors) || level.behaviors.length > 512) throw new Error('Invalid Game behavior bindings.')
      const owners = new Set<string>()
      for (const binding of level.behaviors) {
        if (!binding || !id(binding.entityId) || !id(binding.graphId) || owners.has(binding.entityId)
          || (binding.switchId !== undefined && !id(binding.switchId)) || (binding.exitId !== undefined && !id(binding.exitId))) {
          throw new Error('Invalid or duplicate Game behavior binding.')
        }
        owners.add(binding.entityId)
      }
    }
    assertParentForest(level.entities)
    for (const entity of level.entities) {
      if (!name(entity.name) || !validTransform(entity.transform) || (entity.definitionId !== undefined && !id(entity.definitionId))) throw new Error(`Invalid entity ${entity.id}.`)
      assertComponents(entity.components)
      const overrides = entity.componentFieldOverrides
      if (overrides !== undefined && (!Array.isArray(overrides)
        || !overrides.every(isGameComponentFieldOverride)
        || new Set(overrides.map(patch => patch.field)).size !== overrides.length)) {
        throw new Error(`Invalid component field overrides on ${entity.id}.`)
      }
    }
    for (const spawn of level.spawns) if (!name(spawn.name) || !finite(spawn.x) || !finite(spawn.y)) throw new Error(`Invalid spawn ${spawn.id}.`)
    for (const exit of level.exits) if (![exit.entityId, exit.levelId, exit.spawnId].every(id)) throw new Error(`Invalid exit ${exit.id}.`)
  }
}
