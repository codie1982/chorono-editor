import { validUvPacking, type UvPackingSource } from './pack/uvPackingSource'
import { MAX_UV_COORDINATE } from './uvTiles'
import { validModelUvTextures, type ModelUvTextureLink } from './uvTextureAssets'

export { MAX_UV_COORDINATE } from './uvTiles'
export type UvPoint = readonly [u: number, v: number]
export type UvWinding = 1 | -1
export type UvWindingPatch = Readonly<Record<string, UvWinding | null>>

/** A corner-owned target in UV units. Omitting weight makes it exact. */
export interface UvPin { readonly uv: UvPoint; readonly weight?: number }

export const MODEL_UV_ATTRIBUTES = ['uv', 'uv1', 'uv2', 'uv3'] as const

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
  pins?: Readonly<Record<string, UvPin>>
  /** Expected winding on authored faces. Absent faces retain the legacy
   * winding inferred from their chart. Stable face IDs survive UV cuts. */
  winding?: Readonly<Record<string, UvWinding>>
  packing?: UvPackingSource
  /** Ordered project images shown on this channel’s UV tiles. */
  textures?: readonly ModelUvTextureLink[]
}

export type ModelUvEdit =
  | { kind: 'duplicate'; channelId: string; id: string }
  | { kind: 'rename'; channelId: string; name: string }
  | { kind: 'reorder'; channelId: string; offset: -1 | 1 }
  | { kind: 'point'; channelId: string; pointId: string; uv: UvPoint }
  | { kind: 'pins'; channelId: string; values: Readonly<Record<string, UvPin | null>> }
  | { kind: 'packing'; channelId: string; value: UvPackingSource }
  | { kind: 'textures'; channelId: string; value: readonly ModelUvTextureLink[] }

/** Validate the fields shared by native and imported channel records. */
export function validUvChannelHeader(channel: ModelUvChannel, ids: ReadonlySet<string>, sets: ReadonlySet<number>): boolean {
  return !!channel && typeof channel.id === 'string' && /^uv_[a-zA-Z0-9_]{1,60}$/.test(channel.id) && !ids.has(channel.id)
    && typeof channel.name === 'string' && !!channel.name.trim() && channel.name.length <= 60
    && Number.isInteger(channel.set) && !!MODEL_UV_ATTRIBUTES[channel.set] && !sets.has(channel.set)
    && validUvEdges(channel.seams) && validUvEdges(channel.cuts) && validUvPins(channel.pins) && validUvWinding(channel.winding) && validUvPacking(channel.packing)
    && validModelUvTextures(channel.textures) && !!channel.points && typeof channel.points === 'object' && !Array.isArray(channel.points)
}

/** Check the portable shape ahead of revision-specific face ownership. */
function validUvWinding(winding: ModelUvChannel['winding']): boolean {
  return winding === undefined || !!winding && typeof winding === 'object' && !Array.isArray(winding)
    && Object.keys(winding).length <= 8192 && Object.entries(winding)
      .every(([face, sign]) => /^f(?:0|[1-9]\d{0,5})$/.test(face) && (sign === 1 || sign === -1))
}

/** Atomically apply known face winding with coordinates. Null entries clear
 * an expectation when a projection creates a fresh mapping for that face. */
export function patchUvWinding<T extends ModelUvChannel>(channel: T, patch?: UvWindingPatch): T {
  if (!patch || !Object.keys(patch).length) return channel
  const winding = { ...channel.winding }
  for (const [id, sign] of Object.entries(patch)) {
    if (sign === null) delete winding[id]
    else winding[id] = sign
  }
  return { ...channel, winding: Object.keys(winding).length ? winding : undefined }
}

/** Validate optional portable edge metadata before decoding the geometry. */
function validUvEdges(edges: readonly string[] | undefined): boolean {
  return edges === undefined || Array.isArray(edges) && edges.length <= 24576 && new Set(edges).size === edges.length
    && edges.every(id => typeof id === 'string' && /^v(?:0|[1-9]\d{0,5})_v(?:0|[1-9]\d{0,5})$/.test(id))
}

export type UvEdgeEdit = 'mark' | 'clear' | 'cut'

/** Edit seam intent or mark an applied cut without overwriting either of the
 * other command states. Explicit cut corner handles are written separately. */
export function patchUvEdges<T extends ModelUvChannel>(channel: T, operation: UvEdgeEdit | 'close', edges: readonly string[]): T {
  if (operation === 'close') {
    const closed = new Set(edges)
    if (!closed.size) return channel
    const seams = channel.seams?.filter(id => !closed.has(id))
    const cuts = channel.cuts?.filter(id => !closed.has(id))
    return { ...channel, seams, cuts }
  }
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

/** Check a hard target or a positive, bounded soft constraint. */
export function validUvPin(pin: unknown): pin is UvPin {
  if (!pin || typeof pin !== 'object' || Array.isArray(pin)) return false
  const { uv, weight } = pin as UvPin
  return validUvPoint(uv) && (weight === undefined || Number.isFinite(weight) && weight >= .0001 && weight <= 10000)
}

/** Validate portable corner IDs before validating ownership on the mesh. */
function validUvPins(pins: ModelUvChannel['pins']): boolean {
  return pins === undefined || !!pins && typeof pins === 'object' && !Array.isArray(pins)
    && Object.keys(pins).length <= 24576
    && Object.entries(pins).every(([id, pin]) => /^[ch](?:0|[1-9]\d{0,5})$/.test(id) && validUvPin(pin))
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
    case 'pins': {
      const pins = { ...channel.pins }
      for (const [id, pin] of Object.entries(edit.values)) {
        if (!/^[ch](?:0|[1-9]\d{0,5})$/.test(id) || pin !== null && !validUvPin(pin)) throw new Error('Invalid UV pin.')
        if (pin) pins[id] = pin
        else delete pins[id]
      }
      channels[index] = { ...channel, pins }
      break
    }
    case 'point':
      if (!ownsPoint(channel, edit.pointId)) throw new Error('The UV point no longer exists.')
      channels[index] = { ...channel, points: { ...channel.points, [edit.pointId]: [...edit.uv] } }
      break
    case 'textures':
      if (!validModelUvTextures(edit.value)) throw new Error('Invalid UV texture links.')
      channels[index] = { ...channel, textures: edit.value.length ? edit.value : undefined }
      break
    case 'packing':
      if (!validUvPacking(edit.value)) throw new Error('Invalid UV pack metadata.')
      channels[index] = { ...channel, packing: edit.value }
      break
  }
  return { channels, selected }
}
