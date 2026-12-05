import { GAME_COMPONENT_FIELDS } from '../componentRegistry'
import { assertUniqueGameSourceRecords, isGameSourceId, isGameSourceName } from '../sourceValidation'
import type { GameParameter, GameParameterInput, GameParameterSchema, GameParameterValue } from './types'

/** Check the detached value using the consuming field's type, options and bounds. */
export function isGameParameterValue(field: GameParameter, value: unknown): value is GameParameterValue {
  switch (field.type) {
    case 'number':
      return typeof value === 'number' && Number.isFinite(value) && value >= (field.min ?? -Infinity) && value <= (field.max ?? Infinity)
    case 'boolean': return typeof value === 'boolean'
    case 'option': return field.options.some(option => option.id === value)
    case 'actor': return value === null || isGameSourceId(value)
  }
}

/** Validate schema before publish or load. Option IDs are scoped to one field. */
export function assertGameParameterSchema(schema: GameParameterSchema): void {
  if (!schema || schema.version !== 1) throw new Error('Invalid Actor parameter schema version.')
  assertUniqueGameSourceRecords(schema.fields, 64, 'Actor parameter')
  const names = new Set<string>()
  for (const field of schema.fields) {
    const label = field.name
    if (!isGameSourceName(field.name) || names.has(field.name.trim()) || typeof field.exposed !== 'boolean'
      || (field.writable !== undefined && typeof field.writable !== 'boolean')) throw new Error('Invalid or duplicate Actor parameter name.')
    names.add(field.name.trim())
    switch (field.type) {
      case 'number':
        if (typeof field.unit !== 'string' || (field.unit !== '' && !isGameSourceName(field.unit)) || field.unit.length > 24
          || (field.min !== undefined && !Number.isFinite(field.min)) || (field.max !== undefined && !Number.isFinite(field.max))) {
          throw new Error(`${field.name}: use a valid unit and finite bounds.`)
        }
        break
      case 'option':
        assertUniqueGameSourceRecords(field.options, 32, 'parameter option')
        if (!field.options.every(option => isGameSourceName(option.name))) throw new Error(`${field.name}: enter an option label.`)
        break
      case 'actor':
        if (field.defaultValue !== null) throw new Error(`${label}: an Actor selection belongs to the Level instance.`)
        break
      case 'boolean': break
      default: throw new Error('Unknown Actor parameter type.')
    }
    if (!isGameParameterValue(field, field.defaultValue)) throw new Error(`${label}: invalid default value or bounds.`)
  }
}

/** Structural check for baked instruction operands before resolving their field. */
export function isGameParameterLiteral(value: unknown): value is GameParameterValue {
  return value === null || typeof value === 'boolean' || Number.isFinite(value) || isGameSourceId(value)
}

/** Validate stored input syntax. Resolution checks Level identity and schema separately,
 * so a portable scene with a missing source can reopen for repair. */
export function assertGameParameterInputs(inputs: readonly GameParameterInput[]): void {
  assertUniqueGameSourceRecords(inputs, 64, 'Actor parameter input')
  for (const input of inputs) {
    if (input.kind === 'value') {
      const value = input.value
      if (isGameParameterLiteral(value)) continue
    }
    if (input.kind === 'source') {
      const link = input.source
      if (link && isGameSourceId(link.actorId)) {
        if (link.kind === 'parameter' && isGameSourceId(link.parameterId)) continue
        if (link.kind === 'component' && Object.hasOwn(GAME_COMPONENT_FIELDS, link.field)
          && GAME_COMPONENT_FIELDS[link.field].kind === 'number') continue
      }
    }
    throw new Error(`Invalid input for Actor parameter ${input.id}.`)
  }
}
