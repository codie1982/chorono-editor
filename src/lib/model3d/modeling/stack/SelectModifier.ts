import { PolyModifier } from './PolyModifier'
import { topologyFingerprint } from './contracts'
import type { PolyStage } from './polyStackSource'

/** M47's first profile replaces the incoming mask with explicit vertex IDs.
 * Weights are exactly 0/1 in object-local topology; no geometry is changed.
 * The input fingerprint prevents reordering onto a different topology. */
export class SelectModifier extends PolyModifier {
  readonly descriptor = { type: 'select', label: 'Select', category: 'Selection', fields: [], addable: true } as const
  validate(): void {
    const { vertexIds, inputFingerprint } = this.settings
    if (Object.keys(this.settings).some(key => !['vertexIds', 'inputFingerprint'].includes(key)) || !Array.isArray(vertexIds)
      || vertexIds.length > 8192 || vertexIds.some(id => typeof id !== 'string') || new Set(vertexIds).size !== vertexIds.length
      || typeof inputFingerprint !== 'string' || inputFingerprint.length > 2_000_000) throw new Error('Invalid Select settings.')
  }
  protected evaluate(input: PolyStage): PolyStage {
    const ids = this.settings.vertexIds as readonly string[], vertices = new Set(input.mesh.vertices.map(vertex => vertex.id))
    if (topologyFingerprint(input.mesh) !== this.settings.inputFingerprint || ids.some(id => !vertices.has(id))) throw new Error('Needs Rebind: Select input topology changed.')
    return { ...input, mask: ids }
  }
}
