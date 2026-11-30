/** Detach a serializable named source and assign the prepared copy identity.
 * Shared by 2D layers and native 3D objects. JSON semantics intentionally match
 * legacy Copy (undefined fields are omitted); callers validate plain finite
 * source data and own ID reservation, naming limits and reference remapping.
 * No renderer resources, IDs or command history are allocated here. */
export function cloneNamedRecord<T extends { id: string; name: string }>(source: T, id: string, name = `${source.name} Copy`): T {
  const copy: T = JSON.parse(JSON.stringify(source))
  copy.id = id; copy.name = name
  return copy
}
