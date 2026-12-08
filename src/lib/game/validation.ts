import { measureJson } from '../format/json'
import { assertGameParameterInputs, assertGameParameterSchema } from './parameters/validation'
import { assertGameSetupBindings } from './parameters/construction'
import { assertGameSetupFlowIdentity, assertGameSetupFlowLink, expandGameSetupFlow, gameManualAssembly,
  gameLinkedSetupSchema } from './parameters/setupFlow'
import { canonicalJson } from '@/lib/hash/CanonicalRecordHash'
import { isGameLevelProfile } from './levelProfile'
import { assertGameSideScrollerPhysics } from './physics2d'
import type { EntityDefinition, GameAssemblyV1, GameCamera2DFollow, GameComponent, GameManipulationPivot2D, GameProjectSourceV1, GameTransform2D, Level, SceneEntity } from './types'
import { GAME_PREFAB_MEMBER_LIMIT, type GamePrefab, type GamePrefabOwnedId } from './prefab/types'
import { assertGameTileAtlases, assertGameTileMap } from './tilemap/validation'
import { isGameComponentFieldOverride, isGameVariantPatch } from './presentation/variantFields'
import { assertGameEntryFlow } from './setup/gameEntryFlow'
import { assertGameSettings } from './setup/gameSettings'
import { assertGameLibraryFolders } from './libraryFolders'
import { GAME_CAMERA2D_MAX_BOUNDS_SIZE, GAME_CAMERA2D_MAX_DEAD_ZONE, GAME_CAMERA2D_MAX_HEIGHT, GAME_CAMERA2D_MAX_SMOOTHING_SECONDS,
  GAME_CAMERA2D_MIN_BOUNDS_SIZE, GAME_CAMERA2D_MIN_HEIGHT, GAME_CAMERA2D_POSITION_LIMIT } from './render/gameCamera2D'
import { GAME_COMPONENT_FIELDS, GAME_COMPONENT_FIELD_IDS, GAME_TRANSFORM_FIELDS, GAME_TRANSFORM_FIELD_IDS,
  gameComponentFieldValue, isGameComponentFieldValue } from './componentRegistry'
import { assertUniqueGameSourceRecords as unique, isGameSourceId as id, isGameSourceName as name } from './sourceValidation'
import { assertGameUiScreens } from './ui-screen/validation'
import { isGameSpriteSource } from './sprite/gameSpriteSource'
import { isGameModelLink } from './model/gameModelLink'
import { isGameIKBinding, isGameIKBindingList } from './ik/types'

export { isGameSourceId } from './sourceValidation'

export const GAME_SOURCE_BYTES = 4 * 1024 ** 2
export const GAME_SOURCE_NODE_LIMIT = 200000
export const GAME_LEVEL_ENTITY_LIMIT = 4096
export const GAME_ASSEMBLY_MEMBER_LIMIT = 128

const finite = (value: unknown, limit = 1e6): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= limit
const size = (value: unknown): boolean => finite(value, 32768) && value >= 1

/** Validate the known component shapes. Unknown extension records are kept intact. */
function assertComponents(components: readonly GameComponent[]): void {
  unique(components, 64, 'Game component')
  const types = new Set<string>()
  for (const component of components) {
    const type = component.type === 'unknown' ? component.typeId : component.type
    if (!id(type) || types.has(type)) throw new Error(`Invalid or duplicate Game component role ${type}.`)
    types.add(type)
    if (component.type === 'ikController2d' && (
      component.binding !== undefined && (component.bindings !== undefined || !isGameIKBinding(component.binding))
      || component.bindings !== undefined && !isGameIKBindingList(component.bindings)
    )) {
      throw new Error(`Invalid IK Controller binding at ${component.id}.`)
    }
    if (GAME_COMPONENT_FIELD_IDS.some(field => GAME_COMPONENT_FIELDS[field].role === component.type
      && !isGameComponentFieldValue(field, gameComponentFieldValue(component, field)))) {
      throw new Error(`Invalid ${component.type} component ${component.id}.`)
    }
    if (component.type === 'visual2d' && component.emitterLayerId !== undefined && !id(component.emitterLayerId)) {
      throw new Error(`Invalid emitter layer identity at ${component.id}.emitterLayerId.`)
    }
    if (component.type === 'visual2d' && component.sourceLayerId !== undefined
      && (!id(component.sourceLayerId) || component.emitterLayerId !== undefined)) {
      throw new Error(`Invalid source layer identity at ${component.id}.sourceLayerId.`)
    }
    if (component.type === 'visual2d' && component.sprite !== undefined && (!isGameSpriteSource(component.sprite)
      || component.sourceLayerId !== undefined || component.emitterLayerId !== undefined)) {
      throw new Error(`Invalid linked sprite at ${component.id}.sprite.`)
    }
    if (component.type === 'visual2d' && component.model !== undefined && (!isGameModelLink(component.model)
      || component.sprite !== undefined || component.sourceLayerId !== undefined || component.emitterLayerId !== undefined)) {
      throw new Error(`Invalid linked model at ${component.id}.model.`)
    }
  }
}

/** Validate the stored follow fields with repairable source paths. Target
 * resolution and level-relative custom-zone admission belong to Play. */
function assertCamera2DFollow(follow: GameCamera2DFollow, levelId: string): void {
  const invalid = (field: string) => new Error(`Invalid Camera2D follow in level ${levelId} at camera2d.follow${field}.`)
  if (!follow || typeof follow !== 'object' || Array.isArray(follow)) throw invalid('')
  if (!id(follow.targetId)) throw invalid('.targetId')
  const deadZone = follow.deadZone
  if (!deadZone || !finite(deadZone.x, GAME_CAMERA2D_MAX_DEAD_ZONE) || deadZone.x < 0
    || !finite(deadZone.y, GAME_CAMERA2D_MAX_DEAD_ZONE) || deadZone.y < 0) throw invalid('.deadZone')
  if (!finite(follow.smoothingSeconds, GAME_CAMERA2D_MAX_SMOOTHING_SECONDS) || follow.smoothingSeconds < 0) {
    throw invalid('.smoothingSeconds')
  }
  const bounds = follow.bounds
  if (!bounds || (bounds.kind !== 'custom' && bounds.kind !== 'level' && bounds.kind !== 'unbounded')) throw invalid('.bounds')
  if (bounds.kind === 'custom' && (!finite(bounds.x, GAME_CAMERA2D_POSITION_LIMIT) || !finite(bounds.y, GAME_CAMERA2D_POSITION_LIMIT)
    || !finite(bounds.width, GAME_CAMERA2D_MAX_BOUNDS_SIZE) || bounds.width < GAME_CAMERA2D_MIN_BOUNDS_SIZE
    || !finite(bounds.height, GAME_CAMERA2D_MAX_BOUNDS_SIZE) || bounds.height < GAME_CAMERA2D_MIN_BOUNDS_SIZE)) throw invalid('.bounds')
}

/** Admit poses in design units, clockwise degrees, and nonzero unitless scales. */
export function isGameTransform2D(value: GameTransform2D): boolean {
  return !!value && GAME_TRANSFORM_FIELD_IDS.every(key => {
    const field = GAME_TRANSFORM_FIELDS[key]
    const number = value[key]
    return Number.isFinite(number) && number >= field.min && number <= field.max
      && (!('minMagnitude' in field) || Math.abs(number) >= field.minMagnitude)
  })
}

/** Admit a finite Actor-local anchor using the registered positional range. */
export function isGameManipulationPivot2D(value: GameManipulationPivot2D): boolean {
  return !!value && !Array.isArray(value) && finite(value.x, GAME_TRANSFORM_FIELDS.x.max) && finite(value.y, GAME_TRANSFORM_FIELDS.y.max)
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

/** Validate Assembly member identities, local poses, components and the bound
 * hinge against the same structural source rules used for Level Actors. */
export function assertGameAssembly(assembly: GameAssemblyV1): void {
  if (!assembly || assembly.version !== 1) throw new Error('Unsupported Object Definition assembly version.')
  unique(assembly.members, GAME_ASSEMBLY_MEMBER_LIMIT, 'assembly member')
  assertParentForest(assembly.members)
  for (const member of assembly.members) {
    if (!name(member.name) || !isGameTransform2D(member.transform)) throw new Error(`Invalid assembly member ${member.id}.`)
    assertComponents(member.components)
  }
  const hinge = assembly.hinge
  if (hinge !== undefined && (!hinge || !assembly.members.some(member => member.id === hinge.memberId)
    || !isGameManipulationPivot2D(hinge.pivot) || !finite(hinge.angleDegrees, 180) || hinge.angleDegrees < 0
    || (hinge.initialPose !== 'closed' && hinge.initialPose !== 'ajar'))) {
    throw new Error('Invalid assembly hinge. Bind an existing member and set an angle from 0° through 180°.')
  }
}

/** Match each generated Actor to one member of its root's current definition.
 * Check the exact mapped topology while leaving ordinary attachments editable. */
function assertGameAssemblyInstances(level: Level, definitions: ReadonlyMap<string, EntityDefinition>): void {
  const roots = new Map(level.entities.flatMap(entity => {
    const assembly = entity.definitionId && definitions.get(entity.definitionId)?.assembly
    return assembly ? [[entity.id, assembly] as const] : []
  }))
  const members = new Map<string, Map<string, Level['entities'][number]>>()
  for (const entity of level.entities) {
    const link = entity.assemblyMember
    if (link === undefined) continue
    if (!link || !id(link.rootId) || !id(link.memberId) || entity.definitionId !== undefined || !roots.has(link.rootId)) {
      throw new Error(`Invalid assembly link on ${entity.name} (${entity.id}).`)
    }
    let children = members.get(link.rootId)
    if (!children) members.set(link.rootId, children = new Map())
    if (children.has(link.memberId)) throw new Error(`Duplicate assembly member ${link.memberId} in ${link.rootId}.`)
    children.set(link.memberId, entity)
  }
  for (const [rootId, assembly] of Array.from(roots)) {
    const children = members.get(rootId)
    if ((children?.size ?? 0) !== assembly.members.length) throw new Error(`Incomplete assembly instance ${rootId}.`)
    for (const member of assembly.members) {
      const entity = children?.get(member.id)
      const parentId = member.parentId ? children?.get(member.parentId)?.id : rootId
      if (!entity || entity.parentId !== parentId) throw new Error(`Invalid assembly parent for ${member.name} in ${rootId}.`)
    }
  }
}

/** Validate editable graph records shared by a Game and its Prefabs. */
function assertGameGraphSources(graphs: GameProjectSourceV1['behaviorGraphs']): void {
  if (graphs !== undefined) {
    unique(graphs, 256, 'Game behavior graph')
    for (const graph of graphs) {
      if ((graph.version !== 1 && graph.version !== 2) || !name(graph.name) || !graph.entries || typeof graph.entries !== 'object' || Array.isArray(graph.entries)) {
        throw new Error(`Invalid Game behavior graph ${graph.id}.`)
      }
      unique(graph.nodes, 128, 'Game behavior node')
      if (graph.version === 2) {
        unique(graph.dataNodes, 128, 'Game behavior data node')
        if (graph.dataNodes.length + graph.nodes.length > 128 || !Array.isArray(graph.dataLinks) || graph.dataLinks.length > 384
          || graph.dataLinks.some(link => !link || !id(link.from?.nodeId) || !id(link.from?.pinId) || !id(link.to?.nodeId) || !id(link.to?.pinId))) {
          throw new Error(`Invalid data link or node budget in Game behavior graph ${graph.id}.`)
        }
      }
    }
  }
}

/** Validate ownership and operands shared by Level and Prefab behavior bindings. */
function assertGameBehaviorBindings(bindings: Level['behaviors']): void {
  if (bindings !== undefined) {
    if (!Array.isArray(bindings) || bindings.length > 512) throw new Error('Invalid Game behavior bindings.')
    const owners = new Set<string>()
    for (const binding of bindings) {
      if (!binding || !id(binding.entityId) || !id(binding.graphId) || owners.has(binding.entityId)
        || (binding.switchId !== undefined && !id(binding.switchId)) || (binding.exitId !== undefined && !id(binding.exitId))) {
        throw new Error('Invalid or duplicate Game behavior binding.')
      }
      owners.add(binding.entityId)
      if (binding.parameterBindings !== undefined) {
        unique(binding.parameterBindings, 64, 'behavior parameter alias')
        if (!binding.parameterBindings.every((item: { parameterId: unknown }) => id(item.parameterId))) {
          throw new Error('Invalid behavior parameter target.')
        }
      }
      if (binding.parameterActorRemaps !== undefined) {
        unique(binding.parameterActorRemaps, 128, 'behavior Actor literal remap')
        if (!binding.parameterActorRemaps.every((item: { actorId: unknown }) => id(item.actorId))) {
          throw new Error('Invalid behavior Actor literal target.')
        }
      }
    }
  }
}

/** Validate an Actor's component and instance-field source before resolving links. */
function assertGameActorSource(entity: SceneEntity): void {
  if (!name(entity.name) || !isGameTransform2D(entity.transform) || (entity.definitionId !== undefined && !id(entity.definitionId))) throw new Error(`Invalid entity ${entity.id}.`)
  if (entity.manipulationPivot2d !== undefined && !isGameManipulationPivot2D(entity.manipulationPivot2d)) {
    throw new Error(`Invalid manipulation pivot on ${entity.name} (${entity.id}).`)
  }
  assertComponents(entity.components)
  if (entity.parameterInputs !== undefined) assertGameParameterInputs(entity.parameterInputs)
  const overrides = entity.componentFieldOverrides
  if (overrides !== undefined && (!Array.isArray(overrides)
    || !overrides.every(isGameComponentFieldOverride)
    || new Set(overrides.map(patch => patch.field)).size !== overrides.length)) {
    throw new Error(`Invalid component field overrides on ${entity.id}.`)
  }
}

/** Validate template records with the same shape as their materialized Actors. */
function assertGamePrefabs(prefabs: GameProjectSourceV1['prefabs']): void {
  if (prefabs === undefined) return
  unique(prefabs, 128, 'Prefab')
  for (const prefab of prefabs) {
    if (prefab.version !== 1 || !name(prefab.name) || !Number.isSafeInteger(prefab.revision) || prefab.revision < 1
      || !id(prefab.sourceLevelId) || !id(prefab.sourceRootId)) throw new Error(`Invalid Prefab ${prefab.id}.`)
    unique(prefab.members, GAME_PREFAB_MEMBER_LIMIT, 'Prefab member')
    assertParentForest(prefab.members)
    const roots = prefab.members.filter(member => member.parentId === undefined)
    if (roots.length !== 1 || roots[0].id !== prefab.rootId) throw new Error(`Invalid Prefab root in ${prefab.name}.`)
    const members = new Set(prefab.members.map(member => member.id))
    for (const member of prefab.members) {
      if (member.prefabMember !== undefined) throw new Error(`Nested Prefab link in ${prefab.name}.`)
      if (member.assemblyMember !== undefined && (!members.has(member.assemblyMember?.rootId) || !id(member.assemblyMember?.memberId))) {
        throw new Error(`Invalid Prefab Assembly link on ${member.name}.`)
      }
      assertGameActorSource(member)
    }
    assertGameBehaviorBindings(prefab.behaviors)
    if (!Array.isArray(prefab.behaviors) || prefab.behaviors.some(binding => !members.has(binding.entityId))) {
      throw new Error(`Invalid Prefab behavior owner in ${prefab.name}.`)
    }
    unique(prefab.exits, 256, 'Prefab exit')
    if (prefab.exits.some(exit => !members.has(exit.entityId) || !id(exit.levelId) || !id(exit.spawnId))) throw new Error(`Invalid Prefab exit in ${prefab.name}.`)
    assertGameGraphSources(prefab.graphs)
    if (!Array.isArray(prefab.graphs)) throw new Error(`Invalid Prefab graphs in ${prefab.name}.`)
  }
}

/** Check links by source and scene identities. A user can edit or remove a
 * placed member before publishing an updated hierarchy. */
function assertPrefabLinks(level: Level, prefabs: ReadonlyMap<string, GamePrefab>): void {
  const roots = new Map(level.entities.filter(actor => actor.id === actor.prefabMember?.rootId).map(actor => [actor.id, actor.prefabMember!]))
  const used = new Set<string>()
  for (const actor of level.entities) {
    if (actor.prefabMember === undefined) continue
    const link = actor.prefabMember
    const root = link && roots.get(link.rootId), prefab = link && prefabs.get(link.prefabId)
    const key = `${link?.rootId}/${link?.memberId}`
    if (!root || !prefab || root.prefabId !== link.prefabId || root.memberId !== prefab.rootId || used.has(key)
      || !prefab.members.some(member => member.id === link.memberId)) throw new Error(`Invalid Prefab link on ${actor.name}.`)
    if (link.graphIds !== undefined || link.exitIds !== undefined) {
      if (link.rootId !== actor.id) throw new Error(`Prefab ownership belongs to its root on ${actor.name}.`)
      assertPrefabOwnedIds(link.graphIds, prefab.graphs)
      assertPrefabOwnedIds(link.exitIds, prefab.exits)
    }
    used.add(key)
  }
}

/** Validate ownership correspondence without requiring the generated asset to
 * be present. The editable record can retain links awaiting repair. */
function assertPrefabOwnedIds(ids: readonly GamePrefabOwnedId[] | undefined, templates: readonly { id: string }[]): void {
  if (ids === undefined) return
  unique(ids, 256, 'Prefab-owned record')
  const sourceIds = new Set(templates.map(item => item.id))
  if (ids.some(item => !sourceIds.has(item.templateId)) || new Set(ids.map(item => item.templateId)).size !== ids.length) {
    throw new Error('Invalid Prefab ownership mapping.')
  }
}

/** Validate editable Game source without discarding extensions or broken links.
 * Play validates dependencies separately so a project with broken links can reopen. */
export function assertGameProject(input: unknown): asserts input is GameProjectSourceV1 {
  measureJson(input, { maxBytes: GAME_SOURCE_BYTES, maxChars: GAME_SOURCE_BYTES, maxNodes: GAME_SOURCE_NODE_LIMIT })
  const source = input as GameProjectSourceV1
  if (!source || source.version !== 1) throw new Error('Unsupported Game source version.')
  unique(source.games, 32, 'game')
  unique(source.levels, 128, 'level')
  unique(source.definitions, 512, 'entity definition')
  assertGameLibraryFolders(source.libraryFolders)
  const tileAtlases = assertGameTileAtlases(source.tileAtlases)
  const tileMapIds = new Set<string>()
  assertGamePrefabs(source.prefabs)
  if (source.uiScreens !== undefined) assertGameUiScreens(source.uiScreens)
  if (source.setupFlows !== undefined) {
    unique(source.setupFlows, 128, 'Setup Flow')
    for (const flow of source.setupFlows) {
      assertGameSetupFlowIdentity(flow)
      assertGameAssembly({ version: 1, members: flow.members })
      assertGameParameterSchema(flow.parameters)
      assertGameSetupBindings(flow.parameters, flow.members)
    }
  }
  if (source.sceneModules !== undefined) {
    unique(source.sceneModules, 128, 'scene module')
    for (const module of source.sceneModules) {
      if (module.version !== 1 || !name(module.name)) throw new Error(`Invalid scene module ${module.id}.`)
      unique(module.members, 128, 'scene module member')
      if (module.members.filter(member => member.parentId === undefined).length !== 1) throw new Error(`Invalid module root in ${module.name}.`)
      assertParentForest(module.members)
      for (const member of module.members) {
        if (!name(member.name) || !isGameTransform2D(member.transform) || (member.definitionId !== undefined && !id(member.definitionId))) {
          throw new Error(`Invalid scene module member ${member.id}.`)
        }
      }
    }
  }
  assertGameGraphSources(source.behaviorGraphs)
  for (const game of source.games) {
    if (!name(game.name) || !Array.isArray(game.levelIds) || !game.levelIds.length || game.levelIds.length > 128 || !game.levelIds.every(id)
      || new Set(game.levelIds).size !== game.levelIds.length || !game.levelIds.includes(game.entryLevelId)) throw new Error(`Invalid game definition ${game.id}.`)
    if (game.entryFlow !== undefined) assertGameEntryFlow(game.entryFlow, game.id)
    if (game.settings !== undefined) assertGameSettings(game.settings)
  }
  for (const definition of source.definitions) {
    if (!name(definition.name) || !Number.isSafeInteger(definition.revision) || definition.revision < 1) throw new Error(`Invalid definition ${definition.id}.`)
    assertComponents(definition.components)
    if (definition.assembly !== undefined) assertGameAssembly(definition.assembly)
    if (definition.parameters !== undefined) assertGameParameterSchema(definition.parameters)
    if (definition.setupFlow) {
      const flow = source.setupFlows?.find(item => item.id === definition.setupFlow?.flowId)
      assertGameSetupFlowLink(definition.setupFlow, flow, definition.parameters)
      const assembly = definition.assembly
      if (!assembly || !flow) throw new Error('The Setup Flow Assembly is missing.')
      const manual = gameManualAssembly(assembly, flow)
      if (canonicalJson(expandGameSetupFlow(manual, flow)) !== canonicalJson(assembly)) {
        throw new Error(`${definition.name}: generated Setup Flow members do not match the saved asset.`)
      }
      if (definition.parameters) assertGameSetupBindings(definition.parameters, manual.members, assembly.hinge?.memberId)
      assertGameSetupBindings(gameLinkedSetupSchema(flow, definition.setupFlow, definition.parameters), assembly.members)
    } else if (definition.parameters) assertGameSetupBindings(definition.parameters, definition.assembly?.members ?? [], definition.assembly?.hinge?.memberId)
  }
  const definitions = new Map(source.definitions.map(definition => [definition.id, definition]))
  const prefabs = new Map(source.prefabs?.map(prefab => [prefab.id, prefab]))
  for (const level of source.levels) {
    if (!name(level.name) || !size(level.width) || !size(level.height)) throw new Error(`Invalid level ${level.id}.`)
    if (level.profile !== undefined && !isGameLevelProfile(level.profile)) throw new Error(`Unsupported Game profile in level ${level.id} at profile.`)
    if (level.physics2d !== undefined) assertGameSideScrollerPhysics(level.physics2d)
    if (level.hudScreenId !== undefined && !id(level.hudScreenId)) throw new Error(`Invalid HUD identity in level ${level.id} at hudScreenId.`)
    const camera = level.camera2d
    if (camera !== undefined && (!camera || !id(camera.id) || !name(camera.name)
      || !finite(camera.x, GAME_CAMERA2D_POSITION_LIMIT) || !finite(camera.y, GAME_CAMERA2D_POSITION_LIMIT)
      || !finite(camera.viewHeight, GAME_CAMERA2D_MAX_HEIGHT) || camera.viewHeight < GAME_CAMERA2D_MIN_HEIGHT)) {
      throw new Error(`Invalid Camera2D in level ${level.id} at camera2d.`)
    }
    if (camera?.follow !== undefined) assertCamera2DFollow(camera.follow, level.id)
    if (level.initialHealth !== undefined && (!finite(level.initialHealth, 100) || level.initialHealth < 0)) throw new Error(`Invalid health in ${level.name}.`)
    unique(level.entities, GAME_LEVEL_ENTITY_LIMIT, 'entity')
    if (level.tileMaps !== undefined) {
      unique(level.tileMaps, 16, 'TileMap')
      for (const map of level.tileMaps) {
        if (tileMapIds.has(map.id)) throw new Error(`Duplicate TileMap identity ${map.id}.`)
        assertGameTileMap(map, tileAtlases.get(map.atlasId))
        tileMapIds.add(map.id)
      }
    }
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
    assertGameBehaviorBindings(level.behaviors)
    assertParentForest(level.entities)
    for (const entity of level.entities) {
      assertGameActorSource(entity)
    }
    assertGameAssemblyInstances(level, definitions)
    assertPrefabLinks(level, prefabs)
    for (const spawn of level.spawns) if (!name(spawn.name) || !finite(spawn.x) || !finite(spawn.y)) throw new Error(`Invalid spawn ${spawn.id}.`)
    for (const exit of level.exits) if (![exit.entityId, exit.levelId, exit.spawnId].every(id)) throw new Error(`Invalid exit ${exit.id}.`)
  }
}
