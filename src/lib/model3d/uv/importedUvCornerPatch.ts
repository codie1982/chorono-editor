import type { ImportedUvChannel } from './importedUvChannels'
import type { UvPoint } from './modelUvChannels'
import { partitionUvCorners, type UvCornerJoin, type UvCornerWriteOptions } from './uvCornerEdit'

/** Resolve the explicit point for a decoded triangle corner. Undefined means
 * the corner still borrows the source vertex's UV point. Aliases are flat. */
export function importedCornerPoint(channel: Pick<ImportedUvChannel, 'corners' | 'welds'>, id: string): string | undefined {
  return channel.welds?.[id] ?? (channel.corners?.[id] ? id : undefined)
}

/** Update an imported channel's sparse explicit coordinates and aliases.
 * A partial edit detaches the moved members from a shared point. Cut detaches
 * selected corners even when the authored coordinates stay equal. */
export function patchImportedCornerPoints(channel: ImportedUvChannel, projected: Readonly<Record<string, UvPoint>>,
  join?: UvCornerJoin, detach: NonNullable<UvCornerWriteOptions['detach']> = false): ImportedUvChannel {
  const corners = { ...channel.corners }, welds = { ...channel.welds }
  const groups = new Map<string, string[]>()
  for (const [alias, root] of Object.entries(welds)) {
    const group = groups.get(root) ?? [root]
    if (!groups.has(root)) groups.set(root, group)
    group.push(alias)
  }
  const partitioned = new Set<string>()
  groups.forEach((members, root) => {
    if (!members.some(id => Object.hasOwn(projected, id))) return
    const previous = corners[root]
    for (const id of members) {
      delete corners[id]
      delete welds[id]
      partitioned.add(id)
    }
    for (const { corners: partition, uv } of partitionUvCorners(members, previous, projected, detach)) {
      const owner = partition.includes(root) ? root : partition[0]
      corners[owner] = uv
      for (const id of partition) if (id !== owner) welds[id] = owner
    }
  })
  for (const [id, uv] of Object.entries(projected)) if (!partitioned.has(id)) corners[id] = uv
  for (const group of join?.groups ?? []) {
    const [owner, ...members] = group
    const uv = projected[owner]
    if (!uv || members.some(id => !projected[id])) throw new Error('A welded UV corner is unavailable.')
    delete welds[owner]
    corners[owner] = uv
    for (const id of members) {
      delete corners[id]
      welds[id] = owner
    }
  }
  return { ...channel, corners, welds: Object.keys(welds).length ? welds : undefined }
}
