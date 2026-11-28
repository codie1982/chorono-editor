import { hashCanonicalRecords } from '../../../hash/CanonicalRecordHash'

/** Allocate canonical numeric IDs from a versioned algorithm, stage, domain,
 * scope and semantic source roles. Sorted roles make collision probing
 * independent of storage order. Reserved IDs are never reused. The lower 500k
 * slots leave space for sequential Extrude IDs. Continuous coordinates are not
 * keys; discrete topology/probe changes may require downstream rebind. Pure. */
export function generatedPolyIds(algorithm: string, stageId: string, prefix: string, roles: readonly string[], reserved: readonly string[], scope = ''): ReadonlyMap<string, string> {
  const used = new Set(reserved), result = new Map<string, string>(), slots = 500_000
  for (const role of Array.from(new Set(roles)).sort()) {
    let value = parseInt(hashCanonicalRecords(algorithm, [stageId, prefix, scope, role]).slice(0, 8), 16) % slots
    let attempts = 0
    while (used.has(`${prefix}${value}`)) {
      if (++attempts >= slots) throw new Error('Generated mesh logical ID budget exceeded.')
      value = (value + 1) % slots
    }
    const id = `${prefix}${value}`
    used.add(id); result.set(role, id)
  }
  return result
}
