/** Reserve the next unused identifier in an operation-local set. The caller
 * supplies the scope and namespace and retains this set across occurrences.
 * Reserve before building payloads and reuse the result through Undo/Redo. */
export function reserveCloneId(reserved: Set<string>, create: () => string): string {
  let id = create()
  while (reserved.has(id)) id = create()
  reserved.add(id)
  return id
}
