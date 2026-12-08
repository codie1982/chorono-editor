import { resolveLevelEntities } from '../project'
import type { GameProjectSourceV1, SceneEntity } from '../types'
import { GAME_VARIANT_FIELDS, gameVariantValue, isGameVariantPatch, setGameComponentField } from './variantFields'

/** Evaluate every required target against the current level and its inherited
 * component values. Publish one new project snapshot only after all fields and
 * composition references are valid. Applying the same values is a no-op. */
export function applyGameVariant(source: GameProjectSourceV1, levelId: string, variantId: string,
  availableCompositions: ReadonlySet<string>): GameProjectSourceV1 {
  const level = source.levels.find(item => item.id === levelId)
  const variant = level?.variants?.find(item => item.id === variantId)
  if (!level || !variant) throw new Error('The selected level variant is missing.')
  const resolved = new Map(resolveLevelEntities(source, level).entities.map(entity => [entity.id, entity]))
  const authored = new Map(level.entities.map(entity => [entity.id, entity]))
  const staged = new Map<string, SceneEntity>()
  const touched = new Set<string>()
  for (const patch of variant.patches) {
    if (!isGameVariantPatch(patch)) throw new Error('The variant contains an invalid property value.')
    const target = `${patch.entityId}/${patch.field}`
    if (touched.has(target)) throw new Error(`Duplicate variant target ${target}.`)
    touched.add(target)
    const entity = staged.get(patch.entityId) ?? authored.get(patch.entityId)
    const field = GAME_VARIANT_FIELDS[patch.field]
    const component = resolved.get(patch.entityId)?.components.find(item => item.type === field.role)
    if (!entity || !component) throw new Error(`Missing variant target ${target}.`)
    if (patch.field === 'visual2d.compositionId' && !availableCompositions.has(patch.value)) {
      throw new Error(`Missing variant composition ${patch.value} for ${entity.name}.`)
    }
    if (gameVariantValue(component, patch.field) === patch.value) continue
    const { entityId, ...override } = patch
    staged.set(entityId, setGameComponentField(entity, override))
  }
  if (!staged.size) return source
  const next = { ...level, entities: level.entities.map(entity => staged.get(entity.id) ?? entity) }
  return { ...source, levels: source.levels.map(item => item === level ? next : item) }
}
