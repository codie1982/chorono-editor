/** IDs are stable path-independent identifiers. Imported names are display data. */
export const isGameSourceId = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)

/** Admit nonempty, single-line Game source names within the serialized limit. */
export const isGameSourceName = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= 120 && !/[\u0000-\u001f\u007f]/.test(value)

/** Reject missing, duplicated and unbounded record identities at the data boundary. */
export function assertUniqueGameSourceRecords<T extends { id: string }>(list: readonly T[], limit: number, label: string): void {
  if (!Array.isArray(list) || list.length > limit) throw new Error(`Invalid ${label} list.`)
  const ids = new Set<string>()
  for (const item of list) {
    if (!item || !isGameSourceId(item.id) || ids.has(item.id)) throw new Error(`Invalid or duplicate ${label} identity.`)
    ids.add(item.id)
  }
}
