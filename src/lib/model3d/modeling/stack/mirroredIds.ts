import { hashCanonicalRecords } from '../../../hash/CanonicalRecordHash'

/** Map source entities to collision-free canonical numeric IDs for one stage.
 * Hash input is stage ID, domain and source ID, never array position. Sorted
 * source IDs make bounded linear probing deterministic across storage order.
 * The lower 500k slots leave room for existing sequential Extrude allocation.
 * Discrete input topology changes can reassign collision probes and require
 * downstream rebinding; continuous position/offset changes preserve identity.
 * Existing IDs are reserved, input arrays are borrowed and never mutated. */
export function mirroredIds(stageId: string, prefix: string, ids: readonly string[], scope = ''): ReadonlyMap<string, string> {
  const used = new Set(ids), result = new Map<string, string>(), slots = 500_000
  for (const sourceId of [...ids].sort()) {
    let value = parseInt(hashCanonicalRecords('poly-mirror-ids-v1', [stageId, prefix, scope, sourceId]).slice(0, 8), 16) % slots
    let attempts = 0
    while (used.has(`${prefix}${value}`)) {
      if (++attempts >= slots) throw new Error('Mirror logical ID budget exceeded.')
      value = (value + 1) % slots
    }
    const id = `${prefix}${value}`
    used.add(id); result.set(sourceId, id)
  }
  return result
}
