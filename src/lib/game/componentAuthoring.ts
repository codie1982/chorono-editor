import {
  GAME_COMPONENT_FIELDS, GAME_COMPONENT_FIELD_IDS, addGameComponents, gameComponentFieldValue, gameComponentSetIssue,
  isGameComponentFieldValue, isGameComponentType, makeGameComponentFieldOverride,
  replaceGameComponentField, resetGameComponentField, setGameComponentField, type GameComponentType,
} from './componentRegistry'
import { placeGameAssembly } from './assembly'
import { resolveGameComponents } from './project'
import type { EntityDefinition, GameAnimationBinding, GameComponent, GameComponentField, GameComponentFieldOverride, GameProjectSourceV1, Level, SceneEntity } from './types'

export type GameComponentEdit =
  | { kind: 'add'; role: GameComponentType; compositionId?: string; nextId: () => string }
  | { kind: 'remove'; role: GameComponentType }
  | { kind: 'field'; patch: GameComponentFieldOverride }
  | { kind: 'animationBinding'; binding: GameAnimationBinding }
  | { kind: 'reset'; field: GameComponentField }

/** The source revision displayed when a definition edit was prepared. */
export type GameDefinitionTarget = { id: string; revision: number }

type ComponentAvailabilityEdit = { kind: 'add'; role: GameComponentType; compositionId?: string }
  | Extract<GameComponentEdit, { kind: 'remove' }>
type ComponentTarget = { definition: GameDefinitionTarget } | { levelId: string; entityId: string }

/** Prepare one immutable edit in instance or definition scope. Check affected
 * bindings before returning it to the project command for a single publication.
 * Existing incompatible source can reopen and be repaired one edit at a time. */
export function editGameComponents(source: GameProjectSourceV1, levelId: string, entityId: string, edit: GameComponentEdit,
  definitionTarget?: GameDefinitionTarget): GameProjectSourceV1 {
  const { level, entity, definition } = getGameInstance(source, levelId, entityId)
  if (definitionTarget) {
    if (definition?.id !== definitionTarget.id) {
      throw new Error('The object definition changed. Reopen its current values.')
    }
    return editGameDefinitionComponents(source, definitionTarget, edit)
  }
  return replaceGameInstance(source, level, entity, editInstanceComponent(entity, definition, edit))
}

/** Attach or update the Game Controller references with one scene command.
 * An existing visual supplies the composition. Editing an inherited Controller
 * keeps its component identity and writes only changed instance fields. */
export function setGameActorAnimationBinding(source: GameProjectSourceV1, levelId: string, entityId: string,
  binding: GameAnimationBinding, nextId: () => string): GameProjectSourceV1 {
  const { entity, definition } = getGameInstance(source, levelId, entityId)
  const components = resolveGameComponents(entity, definition)
  if (!components.some(component => component.type === 'visual2d')) throw new Error('Link a 2D visual before choosing its Animation Controller.')
  const edits: GameComponentEdit[] = []
  if (!components.some(component => component.type === 'animationController2d')) {
    edits.push({ kind: 'add', role: 'animationController2d', nextId })
  }
  edits.push({ kind: 'animationBinding', binding })
  return editGameComponentBatch(source, { levelId, entityId }, edits)
}

/** Expand the binding into its registered values within the same command. */
function gameAnimationBindingPatches(binding: GameAnimationBinding): readonly GameComponentFieldOverride[] {
  return [
    { field: 'animationController2d.stateMachineId', value: binding.stateMachineId },
    { field: 'animationController2d.speedParameterId', value: binding.speedParameterId },
    { field: 'animationController2d.groundedParameterId', value: binding.groundedParameterId ?? '' },
  ]
}

/** Stage one change against the effective defaults and the instance's local data. */
function editInstanceComponent(entity: SceneEntity, definition: EntityDefinition | undefined, edit: GameComponentEdit): SceneEntity {
  const effective = resolveGameComponents(entity, definition)
  if (edit.kind === 'animationBinding') {
    const active = effective.find(component => component.type === 'animationController2d')
    const inherited = entity.components.some(component => component.type === 'animationController2d') ? undefined
      : definition?.components.find(component => component.type === 'animationController2d')
    return gameAnimationBindingPatches(edit.binding).reduce((owner, patch) => {
      assertEditableField(effective, patch)
      if (active && gameComponentFieldValue(active, patch.field) === patch.value) return owner
      if (inherited && gameComponentFieldValue(inherited, patch.field) === patch.value) return resetGameComponentField(owner, patch.field)
      return setGameComponentField(owner, patch)
    }, entity)
  }
  if (edit.kind === 'field') {
    assertEditableField(effective, edit.patch)
    return setGameComponentField(entity, edit.patch)
  }
  if (edit.kind === 'reset') {
    const role = GAME_COMPONENT_FIELDS[edit.field].role
    const local = entity.components.find(component => component.type === role)
    const shared = definition?.components.some(component => component.type === role)
    return local && shared
      ? sparseGameComponentOverride(entity, local, edit.field)
      : resetGameComponentField(entity, edit.field)
  }
  return { ...entity, components: editOwnedComponents(entity.components, effective, edit) }
}

/** Edit a reusable definition directly, even before it has an instance.
 * Publication requires its current revision and validates all linked levels. */
export function editGameDefinitionComponents(source: GameProjectSourceV1, target: GameDefinitionTarget,
  edit: GameComponentEdit): GameProjectSourceV1 {
  return editGameComponentBatch(source, { definition: target }, [edit])
}

/** Stage an ordered set of component edits for one owner. Role integrity is
 * checked on publication, and any changed definition advances one revision. */
export function editGameComponentBatch(source: GameProjectSourceV1, target: ComponentTarget,
  edits: readonly GameComponentEdit[]): GameProjectSourceV1 {
  if (!edits.length) return source
  if ('definition' in target) {
    const definition = requireGameDefinition(source.definitions.find(item => item.id === target.definition.id), target.definition)
    const components = edits.reduce((owned, edit) => editOwnedComponents(owned, owned, edit), definition.components)
    return replaceGameDefinitionComponents(source, definition, components)
  }
  const { level, entity, definition } = getGameInstance(source, target.levelId, target.entityId)
  const next = edits.reduce((owner, edit) => editInstanceComponent(owner, definition, edit), entity)
  return replaceGameInstance(source, level, entity, next)
}

/** Rename the same definition ID. The command bumps the revision only when
 * the normalized display name changes. Placements continue to use the ID. */
export function renameGameObjectDefinition(source: GameProjectSourceV1, target: GameDefinitionTarget, name: string): GameProjectSourceV1 {
  const definition = requireGameDefinition(source.definitions.find(item => item.id === target.id), target)
  const trimmed = name.trim()
  if (!trimmed || trimmed.length > 120 || /[\u0000-\u001f\u007f]/.test(trimmed)) {
    throw new Error('Enter a definition name between 1 and 120 characters.')
  }
  if (trimmed === definition.name) return source
  const next = { ...definition, name: trimmed, revision: nextDefinitionRevision(definition) }
  return { ...source, definitions: source.definitions.map(item => item === definition ? next : item) }
}

/** Preflight the same immutable command used to edit the target. Candidate
 * identities are deterministic and temporary. A visual with no composition
 * selected yet is checked for role compatibility before the picker opens. */
export function gameComponentEditIssue(source: GameProjectSourceV1, target: ComponentTarget, edit: ComponentAvailabilityEdit): string | undefined {
  try {
    const definitionTarget = 'definition' in target ? target.definition : undefined
    const instance = 'entityId' in target ? getGameInstance(source, target.levelId, target.entityId) : undefined
    const availableComponents = definitionTarget
      ? requireGameDefinition(source.definitions.find(item => item.id === definitionTarget.id), definitionTarget).components
      : instance ? resolveGameComponents(instance.entity, instance.definition) : []
    const ids = new Set(availableComponents.map(component => component.id))
    let ordinal = 0
    const nextId = () => {
      let candidate = `preview-${ordinal++}`
      while (ids.has(candidate)) candidate = `preview-${ordinal++}`
      return candidate
    }
    const candidate: GameComponentEdit = edit.kind === 'add'
      ? { ...edit, nextId, compositionId: edit.compositionId ?? 'preview-composition' }
      : edit
    if ('definition' in target) editGameDefinitionComponents(source, target.definition, candidate)
    else editGameComponents(source, target.levelId, target.entityId, candidate)
  } catch (error) {
    return error instanceof Error ? error.message : String(error)
  }
}

/** Promote one confirmed instance field to its shared source. Require the
 * displayed definition revision and current override value. The actor resumes
 * inheritance for this field and sibling overrides remain independent. */
export function applyGameComponentFieldToSource(source: GameProjectSourceV1, levelId: string, entityId: string,
  target: GameDefinitionTarget, patch: GameComponentFieldOverride): GameProjectSourceV1 {
  const { level, entity, definition } = getGameInstance(source, levelId, entityId)
  const shared = requireGameDefinition(definition, target)
  assertEditableField(shared.components, patch)
  const role = GAME_COMPONENT_FIELDS[patch.field].role
  const local = entity.components.find(component => component.type === role)
  const override = local ? gameComponentFieldValue(local, patch.field)
    : entity.componentFieldOverrides?.find(item => item.field === patch.field)?.value
  if (override !== patch.value) throw new Error('The instance field override changed. Reopen its current value.')
  const components = editOwnedComponents(shared.components, shared.components, { kind: 'field', patch })
  const next = local ? sparseGameComponentOverride(entity, local, patch.field) : resetGameComponentField(entity, patch.field)
  const updated = replaceGameDefinitionComponents(source, shared, components)
  return replaceGameInstance(updated, level, entity, next)
}

/** Detach the current definition while keeping effective component values.
 * Local records keep their IDs. Each inherited component receives a new ID.
 * The actor, its position, and every incoming reference to it stay valid. */
export function unpackGameObjectDefinition(source: GameProjectSourceV1, levelId: string, entityId: string,
  target: GameDefinitionTarget, nextId: () => string): GameProjectSourceV1 {
  const { level, entity, definition } = getGameInstance(source, levelId, entityId)
  if (entity.assemblyMember) throw new Error('Unpack the assembly from its root.')
  const shared = requireGameDefinition(definition, target)
  if (shared.setupFlow || shared.parameters?.fields.length) {
    throw new Error('Remove the Setup Flow link and shared parameter schema before unpacking this Actor.')
  }
  const effective = resolveGameComponents(entity, shared)
  const effectiveRoles = new Set(effective.map(component => component.type))
  if (entity.componentFieldOverrides?.some(patch => !effectiveRoles.has(GAME_COMPONENT_FIELDS[patch.field].role))) {
    throw new Error('Resolve missing component field overrides before unpacking this object.')
  }
  const owned = new Set(entity.components)
  const ids = new Set([...entity.components, ...shared.components].map(component => component.id))
  const components = effective.map(component => owned.has(component) ? component : copyComponentToScope(component, ids, nextId))
  const detached = replaceGameInstance(source, level, entity,
    { ...entity, definitionId: undefined, componentFieldOverrides: undefined, components })
  if (!shared.assembly) return detached
  return { ...detached, levels: detached.levels.map(item => item.id === levelId ? {
    ...item, entities: item.entities.map(member => member.assemblyMember?.rootId === entityId
      ? { ...member, assemblyMember: undefined } : member),
  } : item) }
}

/** Promote an independent actor's components to a new reusable definition
 * and link it in the same command. For a missing legacy definition, remove
 * hidden sparse differences on the transferred roles so the resolved actor
 * maintains its original appearance. Unresolved fields on other roles stay
 * available for repair. Opaque components keep their authored payload. */
export function createGameDefinitionFromObject(source: GameProjectSourceV1, levelId: string, entityId: string,
  definitionId: string, nextId: () => string): GameProjectSourceV1 {
  const { level, entity, definition } = getGameInstance(source, levelId, entityId)
  if (entity.assemblyMember) throw new Error('An assembly member already belongs to its Object Workshop source.')
  if (definition) throw new Error('The scene object now uses a definition. Open its source to edit it.')
  if (source.definitions.some(item => item.id === definitionId)
    || source.levels.some(item => item.entities.some(candidate => candidate.definitionId === definitionId))
    || source.sceneModules?.some(item => item.members.some(candidate => candidate.definitionId === definitionId))
    || source.prefabs?.some(item => item.members.some(candidate => candidate.definitionId === definitionId))) {
    throw new Error('Definition identities must be unique.')
  }
  const ids = new Set(entity.components.map(component => component.id))
  const components = entity.components.map(component => copyComponentToScope(component, ids, nextId))
  const shared = { id: definitionId, name: entity.name, revision: 1, components }
  const roles = new Set(componentRoles(components))
  const overrides = entity.componentFieldOverrides?.filter(patch => !roles.has(GAME_COMPONENT_FIELDS[patch.field].role))
  const next = { ...entity, definitionId, components: [], componentFieldOverrides: overrides?.length ? overrides : undefined }
  return replaceGameInstance({ ...source, definitions: [...source.definitions, shared] }, level, entity, next)
}

/** Copy one component into an independently owned record with a stable ID. */
function copyComponentToScope(component: GameComponent, occupied: Set<string>, nextId: () => string): GameComponent {
  const id = nextId()
  if (occupied.has(id)) throw new Error('Component identities must be unique.')
  occupied.add(id)
  return { ...component, id }
}

/** Link a new definition with the existing root ID and local values. Assembly
 * children publish with the link after the same placement checks as Library.
 * Unpack releases an existing assembly before assigning a new definition. */
export function assignGameObjectDefinition(source: GameProjectSourceV1, levelId: string, entityId: string,
  definitionId?: string, nextId = () => crypto.randomUUID()): GameProjectSourceV1 {
  const { level, entity, definition } = getGameInstance(source, levelId, entityId)
  if (entity.definitionId === definitionId) return source
  if (entity.assemblyMember) throw new Error('Set the member source in Object Workshop, or unpack its assembly.')
  if (definition?.parameters?.fields.length) throw new Error('The Actor currently uses a shared parameter schema. Keep its definition or remove the schema first.')
  if (definition?.assembly) throw new Error('Unpack the current assembly before assigning another definition.')
  const destination = source.definitions.find(item => item.id === definitionId)
  if (definitionId && !destination) throw new Error('The object definition is missing.')
  const root = { ...entity, definitionId }
  const linked = replaceGameInstance(source, level, entity, root)
  return destination?.assembly ? placeGameAssembly(source, levelId, root, nextId, true) : linked
}

/** Resolve the stable instance and its currently linked definition. */
function getGameInstance(source: GameProjectSourceV1, levelId: string, entityId: string) {
  const level = source.levels.find(item => item.id === levelId)
  const entity = level?.entities.find(item => item.id === entityId)
  if (!level || !entity) throw new Error('The scene object is missing.')
  const definition = source.definitions.find(item => item.id === entity.definitionId)
  return { level, entity, definition }
}

/** A definition write needs the same source identity and revision as the form. */
function requireGameDefinition(definition: EntityDefinition | undefined, target: GameDefinitionTarget): EntityDefinition {
  if (!definition || definition.id !== target.id || definition.revision !== target.revision) {
    throw new Error('The object definition changed. Reopen its current values.')
  }
  return definition
}

/** Preserve the integer revision invariant before creating a replacement. */
function nextDefinitionRevision(definition: EntityDefinition): number {
  const revision = definition.revision + 1
  if (!Number.isSafeInteger(revision)) throw new Error('The object definition revision limit was reached.')
  return revision
}

/** Check requirements in the source itself and in every affected instance.
 * A no-op retains the existing revision and history identity. */
function replaceGameDefinitionComponents(source: GameProjectSourceV1, definition: EntityDefinition,
  components: readonly GameComponent[]): GameProjectSourceV1 {
  if (components === definition.components) return source
  const issue = gameComponentSetIssue(componentRoles(components))
  if (issue && issue !== gameComponentSetIssue(componentRoles(definition.components))) throw new Error(issue)
  const next = { ...definition, components, revision: nextDefinitionRevision(definition) }
  const oldDefinitions = new Map(source.definitions.map(item => [item.id, item]))
  const nextDefinitions = new Map(oldDefinitions).set(definition.id, next)
  for (const level of source.levels) {
    if (!level.entities.some(candidate => candidate.definitionId === definition.id)) continue
    validateInstanceChanges(level.entities, level.entities, oldDefinitions, nextDefinitions,
      candidate => candidate.definitionId === definition.id, level.name)
  }
  return { ...source, definitions: source.definitions.map(item => item === definition ? next : item) }
}

/** Resume inheritance for one field of an old full override. Pin the other
 * fields, even when their values currently match the definition. */
function sparseGameComponentOverride(entity: SceneEntity, local: GameComponent, inheritedField: GameComponentField): SceneEntity {
  const fields = GAME_COMPONENT_FIELD_IDS.filter(field => GAME_COMPONENT_FIELDS[field].role === local.type)
  const keys = new Set(['id', 'type', ...fields.map(field => GAME_COMPONENT_FIELDS[field].property)])
  if (Object.keys(local).some(key => !keys.has(key))) {
    throw new Error('This local component stores additional source data. Edit the shared definition directly.')
  }
  const overrides = entity.componentFieldOverrides?.filter(patch => GAME_COMPONENT_FIELDS[patch.field].role !== local.type) ?? []
  for (const field of fields) {
    if (field === inheritedField) continue
    const patch = makeGameComponentFieldOverride(field, gameComponentFieldValue(local, field))
    if (patch) overrides.push(patch)
  }
  return { ...entity, components: entity.components.filter(component => component !== local),
    componentFieldOverrides: overrides.length ? overrides : undefined }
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
function editOwnedComponents(owned: readonly GameComponent[], effective: readonly GameComponent[], edit: GameComponentEdit): readonly GameComponent[] {
  switch (edit.kind) {
    case 'add': {
      const next = addGameComponents(effective, edit.role, edit.nextId, edit.compositionId)
      return [...owned, ...next.slice(effective.length)]
    }
    case 'remove':
      if (!owned.some(component => component.type === edit.role)) {
        throw new Error(effective.some(component => component.type === edit.role)
          ? 'Edit the object definition to remove this shared component.' : 'The component is missing.')
      }
      return owned.filter(component => component.type !== edit.role)
    case 'field': {
      assertEditableField(owned, edit.patch)
      const component = owned.find(item => item.type === GAME_COMPONENT_FIELDS[edit.patch.field].role)!
      if (gameComponentFieldValue(component, edit.patch.field) === edit.patch.value) return owned
      return replaceGameComponentField(owned, edit.patch)
    }
    case 'animationBinding': {
      const controller = owned.find(component => component.type === 'animationController2d')
      const patches = gameAnimationBindingPatches(edit.binding)
      for (const patch of patches) assertEditableField(owned, patch)
      return patches.reduce((components, patch) => controller && gameComponentFieldValue(controller, patch.field) === patch.value
        ? components : replaceGameComponentField(components, patch), owned)
    }
    case 'reset': throw new Error('A definition has no scene instance overrides.')
  }
}

/** Reject writes to missing roles and out-of-schema inputs before history changes. */
function assertEditableField(components: readonly GameComponent[], patch: GameComponentFieldOverride): void {
  const field = GAME_COMPONENT_FIELDS[patch.field]
  if (!field || !components.some(component => component.type === field.role) || !isGameComponentFieldValue(patch.field, patch.value)) {
    throw new Error(`Invalid or missing ${field?.label ?? 'component field'}.`)
  }
}

/** List the implemented roles used by the planar authoring validator. */
function componentRoles(components: readonly GameComponent[]): GameComponentType[] {
  return components.map(component => component.type).filter(isGameComponentType)
}

/** Check changed role sets and the single-player Level profile after candidate
 * resolution. Existing errors on unrelated objects remain independently repairable. */
function validateInstanceChanges(oldEntities: readonly SceneEntity[], newEntities: readonly SceneEntity[],
  oldDefinitions: ReadonlyMap<string, EntityDefinition>, newDefinitions: ReadonlyMap<string, EntityDefinition>,
  affected: (entity: SceneEntity) => boolean, level: string): void {
  let oldPlayers = 0, newPlayers = 0
  newEntities.forEach((entity, index) => {
    const before = oldEntities[index]
    const oldRoles = componentRoles(resolveGameComponents(before, before.definitionId ? oldDefinitions.get(before.definitionId) : undefined))
    const newRoles = affected(entity) ? componentRoles(resolveGameComponents(entity, entity.definitionId ? newDefinitions.get(entity.definitionId) : undefined))
      : oldRoles
    if (oldRoles.includes('player2d')) oldPlayers += 1
    if (newRoles.includes('player2d')) newPlayers += 1
    const issue = gameComponentSetIssue(newRoles)
    if (issue && issue !== gameComponentSetIssue(oldRoles)) throw new Error(`${level} / ${entity.name}: ${issue}`)
  })
  if (newPlayers > 1 && newPlayers > oldPlayers) throw new Error(`${level} already has a player.`)
}
