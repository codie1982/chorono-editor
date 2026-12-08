import type { GameAnimationBinding, GameComponent, GameComponentField, GameComponentFieldOverride, GameLight2D, GameShape2D, GameShape2DKind,
  GameTransform2D, SceneEntity } from './types'
import { GAME_SIDE_SCROLLER_MAX_RATE, GAME_SIDE_SCROLLER_MAX_WINDOW_TICKS, GAME_SIDE_SCROLLER_PLAYER_DEFAULTS } from './physics2d'

export type GameComponentType = Exclude<GameComponent['type'], 'unknown'>
type NumericComponent = Exclude<GameComponentType, 'visual2d' | 'animationController2d' | 'ikController2d'>

/** Shared naming for the shape catalogue and field controls. */
export const GAME_SHAPE_2D_KIND_LABELS = {
  rectangle: 'Rectangle', ellipse: 'Ellipse', polygon: 'Polygon', line: 'Line',
} satisfies Record<GameShape2DKind, string>

const SHAPE_SIZE = {
  rectangle: { width: 96, height: 64 },
  ellipse: { width: 80, height: 56 },
  polygon: { width: 64, height: 128 / Math.sqrt(3) },
  line: { width: 128, height: 6 },
} satisfies Record<GameShape2DKind, Pick<GameShape2D, 'width' | 'height'>>

const SHAPE_COLOR = '#5d9bea'

/** Defaults shared by Scene creation, component addition and field resets. */
export const GAME_LIGHT_2D_DEFAULTS: GameLight2D = Object.freeze({ radius: 120, intensity: 0.8, color: '#ffc678' })

interface NumericField {
  kind: 'number'
  role: NumericComponent
  property: 'width' | 'height' | 'priority' | 'speed' | 'jumpSpeed' | 'coyoteTicks' | 'jumpBufferTicks' | 'radius' | 'intensity'
  label: string
  unit: 'design units' | 'design units/s' | 'ticks' | ''
  min: number
  max: number
  step: number
  defaultValue: number
  optional?: true
  integer?: true
}

type FieldMetadata = NumericField
  | { kind: 'composition'; role: 'visual2d'; property: 'compositionId'; label: string }
  | { kind: 'animationReference'; role: 'animationController2d'; property: keyof GameAnimationBinding; label: string }
  | { kind: 'shapeKind'; role: 'shape2d'; property: 'kind'; label: string }
  | { kind: 'color'; role: 'shape2d' | 'light2d'; property: 'color'; label: string; defaultValue: string }

/** Registered field properties shared by the source validator, Inspector,
 * authored defaults and planar variants. Keys are stable serialization IDs. */
export const GAME_COMPONENT_FIELDS = {
  'visual2d.compositionId': { kind: 'composition', role: 'visual2d', property: 'compositionId', label: 'Visual composition' },
  'animationController2d.stateMachineId': { kind: 'animationReference', role: 'animationController2d', property: 'stateMachineId', label: '2D State Machine' },
  'animationController2d.speedParameterId': { kind: 'animationReference', role: 'animationController2d', property: 'speedParameterId', label: 'Speed parameter' },
  'animationController2d.groundedParameterId': { kind: 'animationReference', role: 'animationController2d', property: 'groundedParameterId', label: 'Grounded parameter' },
  'shape2d.kind': { kind: 'shapeKind', role: 'shape2d', property: 'kind', label: 'Shape' },
  'shape2d.width': { kind: 'number', role: 'shape2d', property: 'width', label: 'Shape width', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: SHAPE_SIZE.rectangle.width },
  'shape2d.height': { kind: 'number', role: 'shape2d', property: 'height', label: 'Shape height', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: SHAPE_SIZE.rectangle.height },
  'shape2d.color': { kind: 'color', role: 'shape2d', property: 'color', label: 'Shape color', defaultValue: SHAPE_COLOR },
  'light2d.radius': { kind: 'number', role: 'light2d', property: 'radius', label: 'Radius', unit: 'design units',
    min: 1, max: 32768, step: 1, defaultValue: GAME_LIGHT_2D_DEFAULTS.radius },
  'light2d.intensity': { kind: 'number', role: 'light2d', property: 'intensity', label: 'Intensity', unit: '',
    min: 0, max: 1, step: 0.01, defaultValue: GAME_LIGHT_2D_DEFAULTS.intensity },
  'light2d.color': { kind: 'color', role: 'light2d', property: 'color', label: 'Light color', defaultValue: GAME_LIGHT_2D_DEFAULTS.color },
  'boxCollider2d.width': { kind: 'number', role: 'boxCollider2d', property: 'width', label: 'Collider width', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: 160 },
  'boxCollider2d.height': { kind: 'number', role: 'boxCollider2d', property: 'height', label: 'Collider height', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: 24 },
  'trigger2d.width': { kind: 'number', role: 'trigger2d', property: 'width', label: 'Trigger width', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: 88 },
  'trigger2d.height': { kind: 'number', role: 'trigger2d', property: 'height', label: 'Trigger height', unit: 'design units', min: 1, max: 32768, step: 1, defaultValue: 64 },
  'trigger2d.priority': { kind: 'number', role: 'trigger2d', property: 'priority', label: 'Target priority', unit: '', min: -10000, max: 10000, step: 1, defaultValue: 0 },
  'player2d.speed': { kind: 'number', role: 'player2d', property: 'speed', label: 'Player speed', unit: 'design units/s', min: 1, max: 32768, step: 1, defaultValue: 210 },
  'player2d.jumpSpeed': { kind: 'number', role: 'player2d', property: 'jumpSpeed', label: 'Jump speed', unit: 'design units/s',
    min: 1, max: GAME_SIDE_SCROLLER_MAX_RATE, step: 1, defaultValue: GAME_SIDE_SCROLLER_PLAYER_DEFAULTS.jumpSpeed, optional: true },
  'player2d.coyoteTicks': { kind: 'number', role: 'player2d', property: 'coyoteTicks', label: 'Coyote time', unit: 'ticks',
    min: 0, max: GAME_SIDE_SCROLLER_MAX_WINDOW_TICKS, step: 1, defaultValue: GAME_SIDE_SCROLLER_PLAYER_DEFAULTS.coyoteTicks, optional: true, integer: true },
  'player2d.jumpBufferTicks': { kind: 'number', role: 'player2d', property: 'jumpBufferTicks', label: 'Jump buffer', unit: 'ticks',
    min: 0, max: GAME_SIDE_SCROLLER_MAX_WINDOW_TICKS, step: 1, defaultValue: GAME_SIDE_SCROLLER_PLAYER_DEFAULTS.jumpBufferTicks, optional: true, integer: true },
} satisfies Record<GameComponentField, FieldMetadata>

/** The intrinsic Transform2D uses the entity's one authored local pose.
 * Rotation is clockwise and mirrored scales are valid outside the zero band. */
export const GAME_TRANSFORM_FIELDS = {
  x: { label: 'X', unit: 'design units', min: -1e6, max: 1e6, step: 1, defaultValue: 0 },
  y: { label: 'Y', unit: 'design units', min: -1e6, max: 1e6, step: 1, defaultValue: 0 },
  rotation: { label: 'Rotation', unit: '°', min: -1e6, max: 1e6, step: 1, defaultValue: 0 },
  scaleX: { label: 'Scale X', unit: '', min: -1000, max: 1000, step: 0.01, defaultValue: 1, minMagnitude: 0.01 },
  scaleY: { label: 'Scale Y', unit: '', min: -1000, max: 1000, step: 0.01, defaultValue: 1, minMagnitude: 0.01 },
} satisfies Record<keyof GameTransform2D, { label: string; unit: string; min: number; max: number; step: number; defaultValue: number; minMagnitude?: number }>

/** These singleton roles all use the intrinsic Transform2D. Moving
 * triggers are unsupported in the first planar physics profile. Static gates
 * can use a solid collider and a trigger together. */
export const GAME_COMPONENT_TYPES: Readonly<Record<GameComponentType, {
  label: string
  category: 'Visual' | 'Animation' | 'Physics' | 'Input'
  requires: readonly GameComponentType[]
  conflicts: readonly GameComponentType[]
}>> = {
  visual2d: { label: '2D visual', category: 'Visual', requires: [], conflicts: ['shape2d'] },
  animationController2d: { label: 'Animation Controller', category: 'Visual', requires: ['visual2d'], conflicts: [] },
  ikController2d: { label: 'IK Controller', category: 'Animation', requires: ['visual2d'], conflicts: [] },
  shape2d: { label: '2D shape', category: 'Visual', requires: [], conflicts: ['visual2d'] },
  light2d: { label: 'Point Light 2D', category: 'Visual', requires: [], conflicts: [] },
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

/** Admit only the shapes implemented by the shared planar drawing adapter. */
export function isGameShape2DKind(value: unknown): value is GameShape2DKind {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(GAME_SHAPE_2D_KIND_LABELS, value)
}

/** Validate a field's type and range using the same metadata shown in the Inspector. */
export function isGameComponentFieldValue(key: GameComponentField, value: unknown): boolean {
  const field = GAME_COMPONENT_FIELDS[key]
  switch (field.kind) {
    case 'composition': return typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
    case 'animationReference': return typeof value === 'string' && /^[A-Za-z0-9_-]{0,80}$/.test(value)
    case 'shapeKind': return isGameShape2DKind(value)
    case 'color': return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value)
    case 'number': return typeof value === 'number' && Number.isFinite(value) && value >= field.min && value <= field.max
      && (!('integer' in field) || Number.isInteger(value))
  }
}

/** Pair an input value with its exact field type for source edits and variants. */
export function makeGameComponentFieldOverride(field: GameComponentField, value: unknown): GameComponentFieldOverride | undefined {
  if (!isGameComponentFieldValue(field, value)) return undefined
  if (field === 'shape2d.kind') return isGameShape2DKind(value) ? { field, value } : undefined
  if (field === 'animationController2d.stateMachineId' || field === 'animationController2d.speedParameterId'
    || field === 'animationController2d.groundedParameterId') {
    return typeof value === 'string' ? { field, value } : undefined
  }
  if (field === 'visual2d.compositionId' || field === 'shape2d.color' || field === 'light2d.color') {
    return typeof value === 'string' ? { field, value } : undefined
  }
  return typeof value === 'number' ? { field, value } : undefined
}

/** Return the authored defaults for one primitive, with a regular hexagon for Polygon. */
export function gameShape2DDefaults(kind: GameShape2DKind): GameShape2D {
  return { kind, ...SHAPE_SIZE[kind], color: SHAPE_COLOR }
}

/** Copy the effective local geometry for rendering without sharing source records. */
export function readGameShape2D(components: readonly GameComponent[]): GameShape2D | undefined {
  const shape = components.find(component => component.type === 'shape2d')
  if (!shape) return undefined
  const { kind, width, height, color } = shape
  return { kind, width, height, color }
}

/** Copy the effective radial appearance for rendering. The Actor's separate
 * transform supplies the world center only, leaving the radius unchanged. */
export function readGameLight2D(components: readonly GameComponent[]): GameLight2D | undefined {
  const light = components.find(component => component.type === 'light2d')
  if (!light) return undefined
  const { radius, intensity, color } = light
  return { radius, intensity, color }
}

/** Read effective registered fields. Legacy optional values resolve at read
 * time, while malformed authored values still reach validation. */
export function gameComponentFieldValue(component: GameComponent, field: GameComponentField): unknown {
  const schema = GAME_COMPONENT_FIELDS[field]
  if (component.type !== schema.role) return undefined
  const value = Object.getOwnPropertyDescriptor(component, schema.property)?.value
  if (value === undefined && schema.kind === 'number' && 'optional' in schema) return schema.defaultValue
  return field === 'animationController2d.groundedParameterId' && value === undefined ? '' : value
}

/** Update only the matching role in an owned component array. Callers validate
 * the field and value before committing it to source. */
export function replaceGameComponentField(components: readonly GameComponent[], patch: GameComponentFieldOverride): readonly GameComponent[] {
  const { role, property } = GAME_COMPONENT_FIELDS[patch.field]
  if (patch.field === 'animationController2d.groundedParameterId' && patch.value === '') {
    return components.map(component => {
      if (component.type !== 'animationController2d') return component
      const { groundedParameterId: _grounded, ...withoutGrounded } = component
      return withoutGrounded
    })
  }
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
    case 'animationController2d':
      return { type: role, id, stateMachineId: '', speedParameterId: '' }
    case 'ikController2d': return { type: role, id }
    case 'shape2d': return { type: role, id, ...gameShape2DDefaults('rectangle') }
    case 'light2d': return { type: role, id, ...GAME_LIGHT_2D_DEFAULTS }
    case 'boxCollider2d':
      return { type: role, id, width: requested === 'player2d' ? GAME_PLAYER_BOX_SIZE : fields['boxCollider2d.width'].defaultValue,
        height: requested === 'player2d' ? GAME_PLAYER_BOX_SIZE : fields['boxCollider2d.height'].defaultValue }
    case 'trigger2d':
      return { type: role, id, width: fields['trigger2d.width'].defaultValue, height: fields['trigger2d.height'].defaultValue,
        priority: fields['trigger2d.priority'].defaultValue }
    case 'player2d': return { type: role, id, speed: fields['player2d.speed'].defaultValue }
  }
}

/** Resolve provider-first roles before allocating component identities. Both
 * the catalogue and the authoring command use the same compatibility check. */
export function planGameComponentAddition(components: readonly GameComponent[], role: GameComponentType): readonly GameComponentType[] {
  const existing = components.map(component => component.type).filter(isGameComponentType)
  const additions = [...GAME_COMPONENT_TYPES[role].requires.filter(required => !existing.includes(required)), role]
  const issue = gameComponentSetIssue([...existing, ...additions])
  if (issue) throw new Error(issue)
  return additions
}

/** Build one immutable, provider-first addition. Existing roles, including
 * inherited providers, keep their stable IDs. Failure leaves the source intact. */
export function addGameComponents(components: readonly GameComponent[], role: GameComponentType, nextId: () => string,
  compositionId?: string): readonly GameComponent[] {
  const additions = planGameComponentAddition(components, role)
  const ids = new Set(components.map(component => component.id))
  const created = additions.map(type => {
    const id = nextId()
    if (ids.has(id)) throw new Error('Component identities must be unique.')
    ids.add(id)
    return newComponent(type, id, role, compositionId)
  })
  return [...components, ...created]
}

/** Create an Actor's local visual plus an independently editable static box.
 * The initial Box dimensions match the full visual bounds in design units. */
export function createGameShapeComponents(kind: GameShape2DKind,
  nextId: (type: 'shape2d' | 'boxCollider2d') => string): readonly GameComponent[] {
  if (!isGameShape2DKind(kind)) throw new Error('Choose a supported 2D shape.')
  const shape = gameShape2DDefaults(kind)
  const id = nextId('shape2d')
  const colliderId = nextId('boxCollider2d')
  if (id === colliderId) throw new Error('Component identities must be unique.')
  return [
    { id, type: 'shape2d', ...shape },
    { id: colliderId, type: 'boxCollider2d', width: shape.width, height: shape.height },
  ]
}
