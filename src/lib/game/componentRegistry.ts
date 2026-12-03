import type { GameComponent, GameComponentField, GameComponentFieldOverride, GameTransform2D, SceneEntity } from './types'

export type GameComponentType = Exclude<GameComponent['type'], 'unknown'>
type NumericComponent = Exclude<GameComponentType, 'visual2d'>

interface NumericField {
  kind: 'number'
  role: NumericComponent
  property: 'width' | 'height' | 'priority' | 'speed'
  label: string
  unit: 'design units' | 'design units/s' | ''
  min: number
  max: number
  step: number
  defaultValue: number
}

/** Registered field properties shared by the source validator, Inspector,
 * authored defaults and planar variants. Keys are stable serialization IDs. */
export const GAME_COMPONENT_FIELDS = {
  'visual2d.compositionId': { kind: 'composition', role: 'visual2d', property: 'compositionId', label: 'Visual composition' },
  'boxCollider2d.width': { kind: 'number', role: 'boxCollider2d', property: 'width', label: 'Collider width', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: 160 },
  'boxCollider2d.height': { kind: 'number', role: 'boxCollider2d', property: 'height', label: 'Collider height', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: 24 },
  'trigger2d.width': { kind: 'number', role: 'trigger2d', property: 'width', label: 'Trigger width', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: 88 },
  'trigger2d.height': { kind: 'number', role: 'trigger2d', property: 'height', label: 'Trigger height', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: 64 },
  'trigger2d.priority': { kind: 'number', role: 'trigger2d', property: 'priority', label: 'Target priority', unit: '', min: -10000, max: 10000, step: 1, defaultValue: 0 },
  'player2d.speed': { kind: 'number', role: 'player2d', property: 'speed', label: 'Player speed', unit: 'design units/s', min: 1, max: 32768, step: 1, defaultValue: 210 },
} satisfies Record<GameComponentField, NumericField | { kind: 'composition'; role: 'visual2d'; property: 'compositionId'; label: string }>

/** The intrinsic Transform2D uses the entity's one authored local pose.
 * Rotation is clockwise and mirrored scales are valid outside the zero band. */
export const GAME_TRANSFORM_FIELDS = {
  x: { label: 'X', unit: 'design units', min: -1e6, max: 1e6, step: 1, defaultValue: 0 },
  y: { label: 'Y', unit: 'design units', min: -1e6, max: 1e6, step: 1, defaultValue: 0 },
  rotation: { label: 'Rotation', unit: '°', min: -1e6, max: 1e6, step: 1, defaultValue: 0 },
  scaleX: { label: 'Scale X', unit: '', min: -1000, max: 1000, step: 0.01, defaultValue: 1, minMagnitude: 0.01 },
  scaleY: { label: 'Scale Y', unit: '', min: -1000, max: 1000, step: 0.01, defaultValue: 1, minMagnitude: 0.01 },
} satisfies Record<keyof GameTransform2D, { label: string; unit: string; min: number; max: number; step: number; defaultValue: number; minMagnitude?: number }>

/** These four singleton roles all use the intrinsic Transform2D. Moving
 * triggers are unsupported in the first planar physics profile. Static gates
 * can use a solid collider and a trigger together. */
export const GAME_COMPONENT_TYPES: Readonly<Record<GameComponentType, {
  label: string
  category: 'Visual' | 'Physics' | 'Input'
  requires: readonly GameComponentType[]
  conflicts: readonly GameComponentType[]
}>> = {
  visual2d: { label: '2D visual', category: 'Visual', requires: [], conflicts: [] },
  boxCollider2d: { label: 'Box collider', category: 'Physics', requires: [], conflicts: [] },
  trigger2d: { label: 'Trigger', category: 'Physics', requires: [], conflicts: ['player2d'] },
  player2d: { label: 'Player motion', category: 'Input', requires: ['boxCollider2d'], conflicts: ['trigger2d'] },
}

export const GAME_COMPONENT_FIELD_IDS = Object.keys(GAME_COMPONENT_FIELDS) as GameComponentField[]
export const GAME_TRANSFORM_FIELD_IDS = Object.keys(GAME_TRANSFORM_FIELDS) as (keyof GameTransform2D)[]
export const GAME_COMPONENT_TYPE_IDS = Object.keys(GAME_COMPONENT_TYPES) as GameComponentType[]
export const GAME_PLAYER_BOX_SIZE = 32

/** Identify an implemented component role. Opaque extensions keep their source payload. */
export function isGameComponentType(value: unknown): value is GameComponentType {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(GAME_COMPONENT_TYPES, value)
}

/** Validate a field's type and range using the same metadata shown in the Inspector. */
export function isGameComponentFieldValue(key: GameComponentField, value: unknown): boolean {
  const field = GAME_COMPONENT_FIELDS[key]
  return field.kind === 'composition'
    ? typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
    : typeof value === 'number' && Number.isFinite(value) && value >= field.min && value <= field.max
}

/** Read a property only when the component owns its registered field. */
export function gameComponentFieldValue(component: GameComponent, field: GameComponentField): unknown {
  const schema = GAME_COMPONENT_FIELDS[field]
  return component.type === schema.role ? Object.getOwnPropertyDescriptor(component, schema.property)?.value : undefined
}

/** Update only the matching role in an owned component array. Callers validate
 * the field and value before committing it to source. */
export function replaceGameComponentField(components: readonly GameComponent[], patch: GameComponentFieldOverride): readonly GameComponent[] {
  const { role, property } = GAME_COMPONENT_FIELDS[patch.field]
  return components.map(component => component.type === role ? { ...component, [property]: patch.value } : component)
}

/** Update a full local value or retain a sparse difference from shared defaults.
 * The caller supplies an existing registered effective field. */
export function setGameComponentField(entity: SceneEntity, patch: GameComponentFieldOverride): SceneEntity {
  const field = GAME_COMPONENT_FIELDS[patch.field]
  if (entity.components.some(component => component.type === field.role)) {
    return { ...entity, components: replaceGameComponentField(entity.components, patch) }
  }
  const overrides = entity.componentFieldOverrides?.filter(item => item.field !== patch.field) ?? []
  return { ...entity, componentFieldOverrides: [...overrides, patch] }
}

/** Drop one sparse difference and use the current shared default for that field. */
export function resetGameComponentField(entity: SceneEntity, field: GameComponentField): SceneEntity {
  const overrides = entity.componentFieldOverrides?.filter(item => item.field !== field)
  return overrides?.length === entity.componentFieldOverrides?.length ? entity
    : { ...entity, componentFieldOverrides: overrides?.length ? overrides : undefined }
}

/** Report the first invalid singleton, required provider or conflict in the
 * effective component set. Unknown extension support is checked at Play admission. */
export function gameComponentSetIssue(roles: readonly GameComponentType[]): string | undefined {
  const seen = new Set<GameComponentType>()
  for (const role of roles) {
    const type = GAME_COMPONENT_TYPES[role]
    if (seen.has(role)) return `${type.label} is already present.`
    seen.add(role)
    const missing = type.requires.find(required => !roles.includes(required))
    if (missing) return `${type.label} requires ${GAME_COMPONENT_TYPES[missing].label}.`
    const conflict = type.conflicts.find(other => roles.includes(other))
    if (conflict) return `${type.label} conflicts with ${GAME_COMPONENT_TYPES[conflict].label}.`
  }
}

/** Materialize the registered defaults for one role after its inputs have
 * been validated. A player-created collider starts square in design units. */
function newComponent(role: GameComponentType, id: string, requested: GameComponentType, compositionId?: string): GameComponent {
  const fields = GAME_COMPONENT_FIELDS
  switch (role) {
    case 'visual2d':
      if (!compositionId || !isGameComponentFieldValue('visual2d.compositionId', compositionId)) throw new Error('Choose a 2D composition first.')
      return { type: role, id, compositionId }
    case 'boxCollider2d':
      return { type: role, id, width: requested === 'player2d' ? GAME_PLAYER_BOX_SIZE : fields['boxCollider2d.width'].defaultValue,
        height: requested === 'player2d' ? GAME_PLAYER_BOX_SIZE : fields['boxCollider2d.height'].defaultValue }
    case 'trigger2d':
      return { type: role, id, width: fields['trigger2d.width'].defaultValue, height: fields['trigger2d.height'].defaultValue,
        priority: fields['trigger2d.priority'].defaultValue }
    case 'player2d': return { type: role, id, speed: fields['player2d.speed'].defaultValue }
  }
}

/** Build one immutable, provider-first addition. Existing roles, including
 * inherited providers, keep their stable IDs. Failure leaves the source intact. */
export function addGameComponents(components: readonly GameComponent[], role: GameComponentType, nextId: () => string,
  compositionId?: string): readonly GameComponent[] {
  const existing = components.map(component => component.type).filter(isGameComponentType)
  const additions = [...GAME_COMPONENT_TYPES[role].requires.filter(required => !existing.includes(required)), role]
  const issue = gameComponentSetIssue([...existing, ...additions])
  if (issue) throw new Error(issue)
  const ids = new Set(components.map(component => component.id))
  const created = additions.map(type => {
    const id = nextId()
    if (ids.has(id)) throw new Error('Component identities must be unique.')
    ids.add(id)
    return newComponent(type, id, role, compositionId)
  })
  return [...components, ...created]
}
