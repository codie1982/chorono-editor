import type { ModelVector } from '../../content/types'
import { nativeRestUvw } from '../../uv/nativeRestUvw'
import { validUvPoint } from '../../uv/modelUvChannels'
import { patchPrimitiveUvSource, primitiveUvProjectionFaces } from '../../uv/primitiveUvProjection'
import { assertPrimitiveUvSource } from '../../uv/primitiveUvValidation'
import type { UvProjectionOptions } from '../../uv/uvProjection'
import { defaultUvProjectionFrame, fitUvProjectionFrame, projectUvInFrame, type UvProjectionFrame } from '../../uv/uvProjectionFrame'
import { topologyFingerprint } from './contracts'
import { PolyModifier } from './PolyModifier'
import type { PolyStage } from './polyStackSource'

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
export type UvMapMapping = UvProjectionOptions | { readonly kind: 'xyz'; readonly cells?: number }

export interface UvMapSettings {
  readonly channelId: string
  readonly mapping: UvMapMapping
  /** Object-local gizmo: metres, XYZ Euler degrees and full extents. */
  readonly frame: UvProjectionFrame
  /** Omitted maps all faces; captured selections guard topology by signature. */
  readonly scope?: { readonly faceIds: readonly string[]; readonly fingerprint: string }
}

/** Estimate the initial cage once, in the native mesh's local rest space. */
export function defaultUvMapSettings(input: Pick<PolyStage, 'mesh' | 'uv'>): UvMapSettings {
  return { channelId: input.uv.channels[0].id, mapping: { kind: 'box' },
    frame: fitUvProjectionFrame(primitiveUvProjectionFaces(input.mesh), defaultUvProjectionFrame) }
}

type PlainRecord = Readonly<Record<string, unknown>>

/** Read only finite native transform components and reject unknown keys. */
function validVector(value: unknown, minimum: number, maximum: number): value is ModelVector {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== 3) return false
  const vector = value as PlainRecord
  return ['x', 'y', 'z'].every(axis => typeof vector[axis] === 'number' && vector[axis] >= minimum && vector[axis] <= maximum)
}

/** Validate the persisted object-local frame. Omitted fields keep the earlier
 * projection semantics; each enabled row is validated before it reaches UVs. */
export function readUvMapSettings(value: PlainRecord): UvMapSettings {
  const { channelId, mapping, frame, scope } = value as unknown as UvMapSettings
  if (Object.keys(value).some(key => !['channelId', 'mapping', 'frame', 'scope'].includes(key))
    || typeof channelId !== 'string' || !/^uv_\w{1,124}$/.test(channelId)
    || !mapping || !['planar', 'box', 'cylinder', 'sphere', 'shrinkWrap', 'face', 'xyz'].includes(mapping.kind))
    throw new Error('Invalid UVW Map settings.')
  if (mapping.kind === 'xyz') {
    if (Object.keys(mapping).some(key => !['kind', 'cells'].includes(key))
      || mapping.cells !== undefined && (!Number.isInteger(mapping.cells) || mapping.cells < 1 || mapping.cells > 128))
      throw new Error('XYZ to UVW expects 1–128 checker cells per axis.')
  } else if (!('axis' in mapping)) {
    if (!['box', 'face'].includes(mapping.kind) || Object.keys(mapping).length !== 1) throw new Error('Invalid UVW Map projection.')
  } else if (Object.keys(mapping).some(key => !['kind', 'axis', 'caps'].includes(key))
    || !['x', 'y', 'z', ...(mapping.kind === 'planar' ? ['auto'] : [])].includes(mapping.axis)
    || ('caps' in mapping && (mapping.kind !== 'cylinder' || typeof mapping.caps !== 'boolean'))) {
    throw new Error('Invalid UVW Map projection.')
  }
  if (!frame || Object.keys(frame).some(key => !['space', 'origin', 'rotation', 'size', 'dimensions', 'physicalSize', 'tile', 'offset', 'aspect'].includes(key))
    || frame.space !== 'gizmo' || !validVector(frame.origin, -1e6, 1e6) || !validVector(frame.rotation, -360, 360)
    || !Number.isFinite(frame.size) || frame.size < .001 || frame.size > 1e6
    || frame.dimensions !== undefined && !validVector(frame.dimensions, .001, 1e6)
    || frame.tile !== undefined && (!validUvPoint(frame.tile) || frame.tile.some(factor => Math.abs(factor) < .0001))
    || frame.offset !== undefined && !validUvPoint(frame.offset)
    || frame.physicalSize !== undefined && (!['box', 'planar', 'cylinder'].includes(mapping.kind)
      || !validUvPoint(frame.physicalSize) || frame.physicalSize.some(size => size < .0001))
    || frame.aspect !== undefined && (!Array.isArray(frame.aspect) || frame.aspect.length !== 2 || frame.aspect.some(d => !Number.isInteger(d) || d < 1 || d > 32768)))
    throw new Error('Invalid UVW Map gizmo.')
  if (scope !== undefined && (!scope || Object.keys(scope).some(key => !['fingerprint', 'faceIds'].includes(key))
    || typeof scope.fingerprint !== 'string' || scope.fingerprint.length > 1024 * 1024
    || !Array.isArray(scope.faceIds) || !scope.faceIds.length || scope.faceIds.length > 8192
    || scope.faceIds.some(id => typeof id !== 'string' || !id || id.length > 256) || new Set(scope.faceIds).size !== scope.faceIds.length))
    throw new Error('Invalid UVW Map face selection.')
  return { channelId, mapping, frame, scope }
}

/** Evaluate the authored projection against the captured preceding stage.
 * The starting UV may include deliberate downstream channel edits; only
 * mapped corners are replaced and other channels retain their identity. */
export function evaluateUvMap(input: PolyStage, { channelId, frame, scope, mapping }: UvMapSettings): PolyStage {
  if (scope && topologyFingerprint(input.mesh) !== scope.fingerprint)
    throw new Error('Needs Rebind: capture the UVW Map face selection against its input topology.')
  const faces = primitiveUvProjectionFaces(input.mesh)
  const selected = new Set(scope?.faceIds ?? faces.map(face => face.id))
  if (scope && faces.filter(face => selected.has(face.id)).length !== selected.size)
    throw new Error('A selected UVW Map face no longer exists.')
  if (mapping.kind === 'xyz') {
    if (input.restUvw) throw new Error('Use one enabled XYZ to UVW modifier per object.')
    const channel = input.uv.channels.find(channel => channel.id === channelId)
    if (!channel) throw new Error('Select an existing UV channel for XYZ to UVW bake.')
    return { ...input, restUvw: nativeRestUvw(input.mesh, selected, frame, mapping.cells ?? 8, channel.set) }
  }
  const corners = projectUvInFrame(faces, selected, mapping, frame, identity)
  if (!Object.keys(corners).length) throw new Error('The selected faces have no usable UVW Map projection.')
  const uv = patchPrimitiveUvSource(input.uv, channelId, corners)
  assertPrimitiveUvSource(uv, input.mesh)
  return { ...input, uv }
}

/** Replay M42 UVW Map at the native stack stage. Geometry, materials, source
 * IDs and masks are borrowed unchanged; a disabled row passes input through. */
export class UvMapModifier extends PolyModifier {
  readonly descriptor = { type: 'uvwMap', label: 'UVW Map', category: 'UV', fields: [], addable: true } as const

  validate(): void { readUvMapSettings(this.settings) }

  protected evaluate(input: PolyStage): PolyStage {
    return evaluateUvMap(input, readUvMapSettings(this.settings))
  }
}
