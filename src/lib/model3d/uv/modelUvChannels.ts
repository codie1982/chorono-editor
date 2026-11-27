export type UvPoint = readonly [u: number, v: number]

export const MODEL_UV_ATTRIBUTES = ['uv', 'uv1', 'uv2', 'uv3'] as const
export const MAX_UV_COORDINATE = 4096

/** A U-right/V-up channel. The display name and list order are independent
 * of the mesh-local identity and stable render attribute. */
export interface ModelUvChannel {
  id: string
  name: string
  set: number
  points: Readonly<Record<string, UvPoint>>
  /** Seam intent and applied cuts are independent of UV coordinates. */
  seams?: readonly string[]
  cuts?: readonly string[]
}

export type ModelUvEdit =
  | { kind: 'duplicate'; channelId: string; id: string }
  | { kind: 'rename'; channelId: string; name: string }
  | { kind: 'reorder'; channelId: string; offset: -1 | 1 }
  | { kind: 'point'; channelId: string; pointId: string; uv: UvPoint }

/** Validate the fields shared by native and imported channel records. */
export function validUvChannelHeader(channel: ModelUvChannel, ids: ReadonlySet<string>, sets: ReadonlySet<number>): boolean {
  return !!channel && typeof channel.id === 'string' && /^uv_[a-zA-Z0-9_]{1,60}$/.test(channel.id) && !ids.has(channel.id)
    && typeof channel.name === 'string' && !!channel.name.trim() && channel.name.length <= 60
    && Number.isInteger(channel.set) && !!MODEL_UV_ATTRIBUTES[channel.set] && !sets.has(channel.set)
    && validUvEdges(channel.seams) && validUvEdges(channel.cuts)
    && !!channel.points && typeof channel.points === 'object' && !Array.isArray(channel.points)
}

/** Validate optional portable edge metadata before decoding the geometry. */
function validUvEdges(edges: readonly string[] | undefined): boolean {
  return edges === undefined || Array.isArray(edges) && edges.length <= 24576 && new Set(edges).size === edges.length
    && edges.every(id => typeof id === 'string' && /^v(?:0|[1-9]\d{0,5})_v(?:0|[1-9]\d{0,5})$/.test(id))
}

export type UvEdgeEdit = 'mark' | 'clear' | 'cut'

/** Edit seam intent or mark an applied cut without overwriting either of the
 * other command states. Explicit cut corner handles are written separately. */
export function patchUvEdges<T extends ModelUvChannel>(channel: T, operation: UvEdgeEdit, edges: readonly string[]): T {
  const field = operation === 'cut' ? 'cuts' : 'seams'
  const previous = channel[field] ?? []
  const next = new Set(previous)
  for (const id of edges) {
    if (operation === 'clear') next.delete(id)
    else next.add(id)
  }
  if (next.size === previous.length && previous.every(id => next.has(id))) return channel
  return { ...channel, [field]: Array.from(next).sort() }
}

/** Validate one authored UV coordinate pair in the supported UV domain. */
export function validUvPoint(point: unknown): point is UvPoint {
  return Array.isArray(point) && point.length === 2 && [point[0], point[1]].every(value =>
    typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= MAX_UV_COORDINATE)
}

/** Apply one fixed-topology channel command. Callers supply point ownership
 * and validate the new data against the mesh before publishing the draft. */
export function applyUvChannelEdit<T extends ModelUvChannel>(source: readonly T[], edit: ModelUvEdit,
  ownsPoint: (channel: T, id: string) => boolean = (channel, id) => Object.hasOwn(channel.points, id)) {
  const channels = source.slice(), index = channels.findIndex(channel => channel.id === edit.channelId)
  const channel = channels[index]
  if (!channel) throw new Error('The UV channel no longer exists.')
  let selected = channel.id
  switch (edit.kind) {
    case 'duplicate': {
      const set = MODEL_UV_ATTRIBUTES.findIndex((_, slot) => channels.every(channel => channel.set !== slot))
      if (set < 0) throw new Error('All four UV attribute slots are in use.')
      channels.push({ ...structuredClone(channel), id: edit.id, name: `UV${set}`, set })
      selected = edit.id
      break
    }
    case 'rename':
      channels[index] = { ...channel, name: edit.name.trim() }
      break
    case 'reorder': {
      const target = channels[index + edit.offset]
      if (target) {
        channels[index + edit.offset] = channel
        channels[index] = target
      }
      break
    }
    case 'point':
      if (!ownsPoint(channel, edit.pointId)) throw new Error('The UV point no longer exists.')
      channels[index] = { ...channel, points: { ...channel.points, [edit.pointId]: [...edit.uv] } }
      break
  }
  return { channels, selected }
}
