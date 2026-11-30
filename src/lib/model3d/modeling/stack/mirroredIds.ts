import { generatedPolyIds } from './generatedPolyIds'

/** Map source entities to collision-free canonical numeric IDs for one stage.
 * Hash input is stage ID, domain and source ID, never array position. Sorted
 * source IDs make bounded linear probing deterministic across storage order.
 * The lower 500k slots leave room for existing sequential Extrude allocation.
 * Discrete input topology changes can reassign collision probes and require
 * downstream rebinding; continuous position/offset changes preserve identity.
 * Existing IDs are reserved, input arrays are borrowed and never mutated. */
export function mirroredIds(stageId: string, prefix: string, ids: readonly string[], scope = ''): ReadonlyMap<string, string> {
  return generatedPolyIds('poly-mirror-ids-v1', stageId, prefix, ids, ids, scope)
}
