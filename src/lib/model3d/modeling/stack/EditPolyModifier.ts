import { PolyModifier } from './PolyModifier'
import { assertEditPolySource, type EditPolySource } from '../poly/editPolySource'
import { applyPolyEdit } from '../poly/applyPolyEdit'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import { topologyFingerprint } from './contracts'
import type { PolyStackContext, PolyStage } from './polyStackSource'

/** Replay typed M48 commands using the same Extrude kernel as native editing.
 * Stage attributes remain corner/face owned. Generated cap vertices inherit
 * selected parent weights; retained boundary vertices keep their mask IDs.
 * Missing topology/attributes aborts execution without modifying input. */
export class EditPolyModifier extends PolyModifier {
  readonly descriptor = { type: 'editPoly', label: 'Edit Poly', category: 'Modeling', fields: [], addable: true } as const
  validate(): void {
    if (Object.keys(this.settings).some(key => key !== 'source')) throw new Error('Invalid Edit Poly settings.')
    assertEditPolySource(this.settings.source as EditPolySource, true)
  }
  protected evaluate(input: PolyStage, context: PolyStackContext): PolyStage {
    let result = input
    for (const operation of (this.settings.source as EditPolySource).operations) {
      if (topologyFingerprint(result.mesh) !== operation.inputFingerprint) throw new Error(`Needs Rebind: ${operation.id} input topology changed.`)
      const request = { kind: operation.kind, mode: operation.mode, selectionIds: operation.selectionIds, parameters: operation.parameters } as import('../poly/editPolySource').PolyEditRequest
      const next = applyPolyEdit(result, request, operation.id)
      if (next === result) throw new Error(`Needs Rebind: ${operation.id} is below the current geometry tolerance.`)
      result = next
      if (operation.uvOverride !== undefined) {
        assertPrimitiveUvSource(operation.uvOverride, result.mesh)
        result = { ...result, uv: operation.uvOverride }
      }
      if (operation.faceSlotsOverride !== undefined) {
        const slots = operation.faceSlotsOverride
        if (!slots || typeof slots !== 'object' || Array.isArray(slots) || Object.entries(slots).some(([face, slot]) =>
          !result.mesh.faces.some(value => value.id === face) || typeof slot !== 'string' || !context.materialSlots?.[slot])) throw new Error('Invalid Edit Poly face material override.')
        result = { ...result, faceSlots: slots }
      }
    }
    return result
  }
}
