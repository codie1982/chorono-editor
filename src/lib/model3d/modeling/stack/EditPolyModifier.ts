import { PolyModifier } from './PolyModifier'
import { assertEditPolySource, type EditPolySource } from '../poly/editPolySource'
import { extrudeFace } from '../poly/extrudeFace'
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
      const before = result.mesh.faces.find(face => face.id === operation.selectionIds[0])!
      const next = extrudeFace(result, operation.selectionIds[0], operation.parameters.distance, operation.id)
      if (next === result) throw new Error(`Needs Rebind: ${operation.id} is below the current geometry tolerance.`)
      let mask = result.mask
      if (mask) {
        const selected = new Set(mask), cap = next.mesh.faces.find(face => face.id === before.id)!
        before.corners.forEach((corner, index) => { if (selected.has(corner.vertexId)) selected.add(cap.corners[index].vertexId) })
        mask = Array.from(selected)
      }
      result = { ...next, mask }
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
