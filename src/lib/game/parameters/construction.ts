import { addGameComponents, GAME_COMPONENT_FIELDS, GAME_TRANSFORM_FIELDS, gameComponentFieldValue, isGameComponentFieldValue,
  replaceGameComponentField } from '../componentRegistry'
import { assertUniqueGameSourceRecords } from '../sourceValidation'
import type { GameAssemblyMember, GameComponent, GameTransform2D } from '../types'
import type { GameParameter, GameParameterSchema, GameParameterValue, GameSetupField } from './types'

export const GAME_SETUP_FIELDS = {
  'shape2d.width': 'Shape width', 'shape2d.height': 'Shape height', 'boxCollider2d.width': 'Collider width',
  'boxCollider2d.height': 'Collider height', 'trigger2d.width': 'Trigger width', 'trigger2d.height': 'Trigger height',
  'transform.x': 'Local X', 'transform.y': 'Local Y',
} as const satisfies Record<GameSetupField, string>

/** Validate the version-one Construction recipe against its owning definition.
 * Each stable member/field has at most one producer. Defaults must be executable. */
export function assertGameSetupBindings(schema: GameParameterSchema, members: readonly GameAssemblyMember[], hingedMemberId?: string): void {
  if (schema.setup === undefined) return
  assertUniqueGameSourceRecords(schema.setup, 128, 'Setup Flow binding')
  const targets = new Set<string>()
  for (const binding of schema.setup) {
    const field = schema.fields.find(item => item.id === binding.parameterId)
    const target = `${binding.memberId}/${binding.field}`
    if (!field || field.type !== 'number' || field.unit !== 'design units' || !Object.hasOwn(GAME_SETUP_FIELDS, binding.field)
      || !members.some(member => member.id === binding.memberId) || targets.has(target)) {
      throw new Error('Setup Flow needs one design-unit parameter per valid member field.')
    }
    if (binding.memberId === hingedMemberId && (binding.field === 'transform.x' || binding.field === 'transform.y')) {
      throw new Error('The hinge owns its member position. Bind a different member in Setup Flow.')
    }
    targets.add(target)
  }
  for (const member of members) {
    resolveGameSetupMember(member, member.components, schema, field => field.defaultValue)
    resolveGameSetupPose(member, member.transform, schema, field => field.defaultValue)
  }
}

/** Resolve an already placed member in the detached world. A recipe can
 * generate a role from its registered defaults. Local field overrides and
 * explicit removal of a materialized role survive evaluation and reapply. */
export function resolveGameSetupMember(member: GameAssemblyMember, input: readonly GameComponent[], schema: GameParameterSchema,
  read: (field: GameParameter) => GameParameterValue): readonly GameComponent[] {
  let components = input
  for (const binding of schema.setup ?? []) {
    if (binding.memberId !== member.id || binding.field === 'transform.x' || binding.field === 'transform.y') continue
    const field = schema.fields.find(item => item.id === binding.parameterId)!
    const value = read(field)
    if (typeof value !== 'number' || !isGameComponentFieldValue(binding.field, value)) {
      throw new Error(`${member.name} · ${field.name}: value is outside the Setup Flow target range.`)
    }
    const role = GAME_COMPONENT_FIELDS[binding.field].role
    const prior = input.find(item => item.type === role)
    const source = member.components.find(item => item.type === role)
    if (source && !prior) continue
    if (prior && (!source || gameComponentFieldValue(prior, binding.field) !== gameComponentFieldValue(source, binding.field))) continue
    if (!components.some(item => item.type === role)) {
      // Each output role has a deterministic ID across parameter and recipe edits.
      components = addGameComponents(components, role, () => `setup-${role}`)
    }
    components = replaceGameComponentField(components, { field: binding.field, value })
  }
  return components
}

/** Apply position outputs before the world matrices are evaluated. Component
 * and transform overrides compare against the authored local template. */
export function resolveGameSetupPose(member: GameAssemblyMember, input: GameTransform2D, schema: GameParameterSchema,
  read: (field: GameParameter) => GameParameterValue): GameTransform2D {
  let transform = input
  for (const binding of schema.setup ?? []) {
    if (binding.memberId !== member.id || (binding.field !== 'transform.x' && binding.field !== 'transform.y')) continue
    const axis = binding.field === 'transform.x' ? 'x' : 'y'
    const field = schema.fields.find(item => item.id === binding.parameterId)!
    const value = read(field)
    const { min, max } = GAME_TRANSFORM_FIELDS[axis]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new Error(`${member.name} · ${field.name}: value is outside the Setup Flow position range.`)
    }
    if (input[axis] === member.transform[axis]) transform = { ...transform, [axis]: value }
  }
  return transform
}
