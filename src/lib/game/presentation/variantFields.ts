import type { GameComponent, SceneEntity } from '../types'
import { GAME_COMPONENT_FIELDS, GAME_COMPONENT_FIELD_IDS, gameComponentFieldValue, isGameComponentFieldValue } from '../componentRegistry'
import type { GameComponentFieldOverride, GameVariantField, GameVariantPatch } from './types'

export { GAME_COMPONENT_FIELDS as GAME_VARIANT_FIELDS }
export { resetGameComponentField, setGameComponentField } from '../componentRegistry'

/** Accept only field names and values supported by the component registry. */
export function isGameComponentFieldOverride(input: unknown): input is GameComponentFieldOverride {
  const patch = input as GameComponentFieldOverride
  return !!patch && typeof patch.field === 'string' && Object.prototype.hasOwnProperty.call(GAME_COMPONENT_FIELDS, patch.field)
    && isGameComponentFieldValue(patch.field, patch.value)
}

/** Check the shape of a patch; Apply resolves its stable level entity ID. */
export function isGameVariantPatch(input: unknown): input is GameVariantPatch {
  const patch = input as GameVariantPatch
  return isGameComponentFieldOverride(patch) && GAME_COMPONENT_FIELDS[patch.field].role !== 'animationController2d'
    && typeof patch.entityId === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(patch.entityId)
}

/** List fields with existing component owners on a resolved entity. */
export function gameVariantFieldsFor(entity?: SceneEntity): GameVariantField[] {
  return GAME_COMPONENT_FIELD_IDS.filter(field => {
    const { role } = GAME_COMPONENT_FIELDS[field]
    return role !== 'animationController2d' && entity?.components.some(component => component.type === role)
  })
}

/** Look up a value through the same component contract used by Apply. */
export function gameVariantValue(component: GameComponent, field: GameVariantField): string | number | undefined {
  const value = gameComponentFieldValue(component, field)
  if (typeof value === 'string' || typeof value === 'number') return value
}
