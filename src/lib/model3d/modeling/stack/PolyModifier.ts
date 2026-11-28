import { Modifier } from '../../../modifiers/Modifier'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import type { PolyStackContext, PolyStage } from './polyStackSource'

/** Shared 3D stage attribute boundary. UV/material edits belong to an enabled
 * stage output, so appending modifiers preserves them without baking the base.
 * Runtime instances privately own settings through the general Modifier base.
 * Disabled stages pass input identity and mask through, including overrides. */
export abstract class PolyModifier extends Modifier<PolyStage, PolyStackContext> {
  execute(input: PolyStage, context: PolyStackContext): PolyStage {
    return this.applyOutputAttributes(super.execute(input, context), context)
  }

  /** Apply authored stage UV/slots at their own topology. Render refinement
   * can call this at its viewport prefix before propagating descendants. */
  protected applyOutputAttributes(result: PolyStage, context: PolyStackContext): PolyStage {
    const attributes = context.outputs?.[this.id]
    if (!this.enabled || !attributes) return result
    if (attributes.uv !== undefined) assertPrimitiveUvSource(attributes.uv, result.mesh)
    const slots = attributes.faceSlots
    if (slots !== undefined && (!slots || typeof slots !== 'object' || Array.isArray(slots) || Object.entries(slots).some(([face, slot]) =>
      !result.mesh.faces.some(value => value.id === face) || typeof slot !== 'string' || !context.materialSlots?.[slot]))) throw new Error('Invalid modifier face material override.')
    return { ...result, ...(attributes.uv !== undefined && { uv: attributes.uv }), ...(slots !== undefined && { faceSlots: slots }) }
  }
}
