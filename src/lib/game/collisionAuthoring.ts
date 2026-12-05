import { editGameComponentBatch, gameComponentEditIssue, type GameComponentEdit } from './componentAuthoring'
import {
  GAME_COMPONENT_FIELDS, GAME_TRANSFORM_FIELD_IDS, addGameComponents, gameComponentFieldValue, makeGameComponentFieldOverride,
} from './componentRegistry'
import { assertGameAttachedBoxMotion, gameWorldBoxSize } from './gameBox2D'
import { gameEntitySubtree, gameWorldMatrices, resolveGameComponents, resolveGameWorldEntity, resolveLevelEntities } from './project'
import { prepareGameLevel, type GameStartupIssue } from './runtime/prepareLevel'
import type { EntityDefinition, GameComponent, GameComponentField, GameProjectSourceV1, Level, SceneEntity } from './types'

export type GameCollisionRole = 'boxCollider2d' | 'trigger2d'
export type GameCollisionShape = Extract<GameComponent, { type: GameCollisionRole }>

export interface GameCollisionTargetRequest {
  readonly scope: 'instance' | 'definition'
  readonly levelId: string
  readonly entityId: string
}

export interface GameCollisionRow {
  readonly shape: GameCollisionShape
  /** A shared component can have sparse field overrides on this instance. */
  readonly inherited: boolean
  readonly overridden: boolean
  readonly removeIssue?: string
}

/** The source identities and world pose displayed when a collision draft began. */
export interface GameCollisionTarget {
  readonly request: GameCollisionTargetRequest
  readonly actor: SceneEntity
  readonly definition?: EntityDefinition
  readonly worldActor?: SceneEntity
  readonly rows: readonly GameCollisionRow[]
  readonly geometryIssue?: string
}

const COLLISION_FIELDS = {
  boxCollider2d: ['boxCollider2d.width', 'boxCollider2d.height'],
  trigger2d: ['trigger2d.width', 'trigger2d.height', 'trigger2d.priority'],
} as const satisfies Record<GameCollisionRole, readonly GameComponentField[]>

/** Identify the collision shapes implemented by the planar solver. */
function isCollisionShape(component: GameComponent): component is GameCollisionShape {
  return component.type === 'boxCollider2d' || component.type === 'trigger2d'
}

/** Compare an omitted draft priority as the registered default of zero. */
function collisionFieldValue(shape: GameComponent, field: GameComponentField): unknown {
  const value = gameComponentFieldValue(shape, field)
  return field === 'trigger2d.priority' && value === undefined ? GAME_COMPONENT_FIELDS[field].defaultValue : value
}

/** Stage a new shape with an identity allocated once by the authoring action. */
export function createGameCollisionShape(role: GameCollisionRole, id: string): GameCollisionShape {
  const [shape] = addGameComponents([], role, () => id)
  if (!isCollisionShape(shape)) throw new Error('Choose a supported collision shape.')
  return shape
}

/** Read the current source owner without materializing any inherited fields. */
function getCollisionOwner(source: GameProjectSourceV1, request: GameCollisionTargetRequest) {
  const level = source.levels.find(item => item.id === request.levelId)
  const actor = level?.entities.find(item => item.id === request.entityId)
  if (!level || !actor) throw new Error('The collision Actor is missing.')
  const definition = source.definitions.find(item => item.id === actor.definitionId)
  if (request.scope === 'definition' && !definition) throw new Error('The Actor has no available object definition.')
  return { level, actor, definition }
}

/** Explain role dependencies or shared fields that removal would invalidate. */
function collisionRemovalIssue(source: GameProjectSourceV1, request: GameCollisionTargetRequest,
  definition: EntityDefinition | undefined, role: GameCollisionRole): string | undefined {
  if (request.scope === 'definition' && definition) {
    for (const level of source.levels) for (const actor of level.entities) {
      if (actor.definitionId !== definition.id || actor.components.some(component => component.type === role)) continue
      if (actor.componentFieldOverrides?.some(patch => GAME_COMPONENT_FIELDS[patch.field].role === role)) {
        return `${level.name} / ${actor.name} has local collision differences. Revert them before removing this shared shape.`
      }
    }
    return gameComponentEditIssue(source, { definition }, { kind: 'remove', role })
  }
  if (definition?.components.some(shape => shape.type === role)) {
    return 'Remove this shared shape in Definition scope. Component View can reset its local fields.'
  }
  return gameComponentEditIssue(source, request, { kind: 'remove', role })
}

/** Capture effective editable rows and the anchor Actor's world pose. Invalid
 * legacy geometry is reported separately so the user can still remove it. */
export function readGameCollisionTarget(source: GameProjectSourceV1, request: GameCollisionTargetRequest): GameCollisionTarget {
  const { level, actor, definition } = getCollisionOwner(source, request)
  const sharedScope = request.scope === 'definition'
  const components = sharedScope ? definition!.components : resolveGameComponents(actor, definition)
  const rows = components.filter(isCollisionShape).map(shape => {
    const shared = !sharedScope && !!definition?.components.some(item => item.type === shape.type)
    const owned = sharedScope || actor.components.some(item => item.type === shape.type)
    const hasFieldOverride = actor.componentFieldOverrides?.some(patch => GAME_COMPONENT_FIELDS[patch.field].role === shape.type)
    return { shape: { ...shape }, inherited: shared && !owned, overridden: shared && (owned || !!hasFieldOverride),
      removeIssue: collisionRemovalIssue(source, request, definition, shape.type) }
  })
  let worldActor: SceneEntity | undefined
  let geometryIssue: string | undefined
  try {
    worldActor = resolveGameWorldEntity(actor, gameWorldMatrices(level).get(actor.id)!, definition)
    for (const shape of worldActor.components.filter(isCollisionShape)) gameWorldBoxSize(shape, worldActor)
  } catch (error) { geometryIssue = (error as Error).message }
  return { request, actor, definition, worldActor, rows, geometryIssue }
}

/** Build ordered role and field edits without changing any retained identities.
 * Write only changed fields. Editing an inherited value back to the shared
 * default drops that sparse difference. */
function collisionDraftEdits(target: GameCollisionTarget, draft: readonly GameCollisionShape[]): GameComponentEdit[] {
  const edits: GameComponentEdit[] = []
  const ids = new Set<string>()
  const byRole = new Map<GameCollisionRole, GameCollisionShape>()
  for (const shape of draft) {
    if (!isCollisionShape(shape) || byRole.has(shape.type)) throw new Error('Use at most one Box and one Sensor per Actor.')
    if (typeof shape.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(shape.id) || ids.has(shape.id)) {
      throw new Error('Collision shape identities must be valid and unique.')
    }
    if (target.rows.some(row => row.shape.id === shape.id && row.shape.type !== shape.type)) {
      throw new Error('A collision shape identity cannot change roles.')
    }
    ids.add(shape.id)
    byRole.set(shape.type, shape)
  }
  for (const row of target.rows) {
    if (byRole.has(row.shape.type)) continue
    if (row.removeIssue) throw new Error(row.removeIssue)
    edits.push({ kind: 'remove', role: row.shape.type })
  }
  for (const shape of draft) {
    const existing = target.rows.find(row => row.shape.type === shape.type)
    if (existing && existing.shape.id !== shape.id) throw new Error('An existing collision shape must keep its identity.')
    if (!existing) edits.push({ kind: 'add', role: shape.type, nextId: () => shape.id })
    const before = existing?.shape ?? createGameCollisionShape(shape.type, shape.id)
    const shared = (existing?.inherited || existing?.overridden)
      && target.definition?.components.find(component => component.type === shape.type)
    for (const field of COLLISION_FIELDS[shape.type]) {
      const value = collisionFieldValue(shape, field)
      if (collisionFieldValue(before, field) === value) continue
      const patch = makeGameComponentFieldOverride(field, value)
      if (!patch) throw new Error(`Invalid ${GAME_COMPONENT_FIELDS[field].label.toLowerCase()}.`)
      edits.push(shared && collisionFieldValue(shared, field) === value ? { kind: 'reset', field } : { kind: 'field', patch })
    }
  }
  return edits
}

/** Compare only values that affect these rows, including sensor event priority. */
function sameCollisionShapes(first: readonly GameComponent[], second: readonly GameComponent[]): boolean {
  const left = first.filter(isCollisionShape)
  const right = second.filter(isCollisionShape)
  return left.length === right.length && left.every(shape => right.some(candidate => candidate.type === shape.type
    && candidate.id === shape.id && COLLISION_FIELDS[shape.type].every(field =>
      collisionFieldValue(shape, field) === collisionFieldValue(candidate, field))))
}

/** Inspect startup using Play's authored poses. Existing geometry problems on
 * other Actors can prevent this check. Changed Actors are checked separately. */
function collisionStartupIssues(source: GameProjectSourceV1, level: Level): readonly GameStartupIssue[] {
  const issues: GameStartupIssue[] = []
  try { prepareGameLevel(resolveLevelEntities(source, level), [], issue => issues.push(issue)) }
  catch { return issues }
  return issues
}

/** Admit every effective changed collision shape using its actual linked world
 * pose. Unchanged instances with pre-existing diagnostics remain repairable. */
function validateCollisionWorlds(source: GameProjectSourceV1, candidate: GameProjectSourceV1, target: GameCollisionTarget): void {
  const sharedScope = target.request.scope === 'definition'
  const definitions = new Map(candidate.definitions.map(definition => [definition.id, definition]))
  const updatedDefinition = target.definition && definitions.get(target.definition.id)
  for (const level of candidate.levels) {
    const affected = sharedScope ? level.entities.filter(actor => actor.definitionId === updatedDefinition?.id)
      : level.id === target.request.levelId ? level.entities.filter(actor => actor.id === target.request.entityId) : []
    if (!affected.length) continue
    const before = source.levels.find(item => item.id === level.id)!
    let matrices: ReturnType<typeof gameWorldMatrices> | undefined
    let moving: Set<string> | undefined
    for (const actor of affected) {
      const next = resolveGameComponents(actor, updatedDefinition)
      const old = resolveGameComponents(before.entities.find(item => item.id === actor.id)!, target.definition)
      if (sameCollisionShapes(old, next) || !next.some(isCollisionShape)) continue
      try {
        matrices ??= gameWorldMatrices(level)
        const world = resolveGameWorldEntity(actor, matrices.get(actor.id)!, updatedDefinition)
        const box = next.find(component => component.type === 'boxCollider2d')
        const sensor = next.find(component => component.type === 'trigger2d')
        const collider = box && gameWorldBoxSize(box, world)
        const trigger = sensor && gameWorldBoxSize(sensor, world)
        if (!moving) {
          const players = level.entities.filter(item => resolveGameComponents(item, definitions.get(item.definitionId ?? ''))
            .some(component => component.type === 'player2d'))
          moving = new Set(gameEntitySubtree(level, players.map(player => player.id)).map(item => item.id))
        }
        if (moving.has(actor.id)) assertGameAttachedBoxMotion({ name: actor.name, collider, trigger,
          isPlayer: next.some(component => component.type === 'player2d') })
      } catch (error) { throw new Error(`${level.name} / ${actor.name}: ${(error as Error).message}`) }
    }
    if (moving?.size) {
      const previous = new Set(collisionStartupIssues(source, before).map(issue => issue.key))
      const regression = collisionStartupIssues(candidate, level).find(issue => !previous.has(issue.key))
      if (regression) throw new Error(`${level.name}: ${regression.message}`)
    }
  }
}

/** Stage the entire collision draft against the latest source. Reject stale
 * owner records or a changed anchor pose. The returned source publishes in
 * one EditorCommand, with at most one shared definition revision increment. */
export function applyGameCollisionDraft(source: GameProjectSourceV1, baseline: GameCollisionTarget,
  draft: readonly GameCollisionShape[]): GameProjectSourceV1 {
  const current = readGameCollisionTarget(source, baseline.request)
  const previousPose = baseline.worldActor?.transform
  const pose = current.worldActor?.transform
  if (current.actor !== baseline.actor || current.definition !== baseline.definition
    || (!!previousPose !== !!pose) || (previousPose && pose && GAME_TRANSFORM_FIELD_IDS.some(key => previousPose[key] !== pose[key]))) {
    throw new Error('The collision source or world pose changed. Reopen its current values.')
  }
  const edits = collisionDraftEdits(current, draft)
  if (!edits.length) return source
  if (current.request.scope === 'definition' && edits.some(edit => edit.kind === 'add')) {
    const module = source.sceneModules?.find(item => item.members.some(member => member.definitionId === current.definition?.id))
    if (module) throw new Error(`Scene Module ${module.name} requires a visual-only definition. Edit collision in Scene instance scope.`)
  }
  const candidate = editGameComponentBatch(source,
    current.request.scope === 'definition' ? { definition: current.definition! } : current.request, edits)
  validateCollisionWorlds(source, candidate, current)
  return candidate
}

/** Return the same admission error as Apply for inline draft diagnostics. */
export function gameCollisionDraftIssue(source: GameProjectSourceV1, baseline: GameCollisionTarget,
  draft: readonly GameCollisionShape[]): string | undefined {
  try { applyGameCollisionDraft(source, baseline, draft) }
  catch (error) { return (error as Error).message }
}
