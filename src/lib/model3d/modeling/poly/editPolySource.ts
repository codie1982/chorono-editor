import type { ModelVector } from '../../content/types'
import type { PolyOperation } from '../stack/contracts'
import type { PrimitiveUvSource } from '../../uv/primitiveUvChannels'
import type { BoundaryDirection } from './boundaryExtrude'
import type { BridgeMode } from './bridgeFaces'
import { MAX_CONNECT_EDGES } from './edgeConnectTargets'

/** One replayable extrusion in object-local metres. Attribute overrides belong
 * to this evaluated stage, so later UV/material edits survive subsequent tools.
 * IDs and input fingerprint address logical entities rather than storage slots. */
export interface ExtrudeOperation extends PolyOperation {
  readonly kind: 'extrude-face'
  readonly toolVersion: 1
  readonly mode: 'polygon'
  readonly selectionIds: readonly [string]
  readonly parameters: { readonly distance: number }
  readonly uvOverride?: PrimitiveUvSource
  readonly faceSlotsOverride?: Readonly<Record<string, string>>
}

export interface InsetOperation extends Omit<ExtrudeOperation, 'kind'> { readonly kind: 'inset-face' }
export interface TargetWeldOperation extends PolyOperation {
  readonly kind: 'target-weld'; readonly toolVersion: 1; readonly mode: 'vertex'
  readonly selectionIds: readonly [string, string]; readonly parameters: Readonly<Record<string, never>>
  readonly uvOverride?: PrimitiveUvSource; readonly faceSlotsOverride?: Readonly<Record<string, string>>
}
export interface DissolveEdgeOperation extends Omit<TargetWeldOperation, 'kind' | 'mode' | 'selectionIds'> {
  readonly kind: 'dissolve-edge'; readonly mode: 'edge'; readonly selectionIds: readonly [string]
}
/** Ordered logical edge IDs. Two-edge v1 records retain their original replay
 * and identity. Larger selections connect every compatible opposite pair. */
export interface ConnectEdgesOperation extends Omit<TargetWeldOperation, 'kind' | 'mode' | 'selectionIds' | 'parameters'> {
  readonly kind: 'connect-edges'; readonly mode: 'edge'
  readonly selectionIds: readonly string[]
  readonly parameters: { readonly count?: number }
}
export const MAX_EDGE_CONNECTIONS = 8
export const MAX_EDGE_FILLET_SEGMENTS = 8
export const MIN_FACE_CAP_SCALE = 0.01
export const MAX_FACE_CAP_SCALE = 10
/** One segment with metric width measured along each incident face. */
export interface ChamferOperation extends Omit<TargetWeldOperation, 'kind' | 'mode' | 'selectionIds' | 'parameters'> {
  readonly kind: 'chamfer-edges'; readonly mode: 'edge'; readonly selectionIds: readonly string[]
  readonly parameters: { readonly width: number }
}

/** Circular profile in local metres, with independently bounded tessellation. */
export interface FilletOperation extends Omit<ChamferOperation, 'kind' | 'parameters'> {
  readonly kind: 'fillet-edges'; readonly parameters: { readonly radius: number; readonly segments: number }
}

/** Signed local-metre projection along a face/border normal or local axis. */
export interface ExtrudeBoundaryOperation extends Omit<ChamferOperation, 'kind' | 'mode' | 'parameters'> {
  readonly kind: 'extrude-boundary'; readonly mode: 'edge' | 'border'
  readonly parameters: { readonly distance: number; readonly direction: BoundaryDirection }
}

/** Offset and translate one polygon cap, keeping the retained cap identity. */
export interface BevelFaceOperation extends Omit<ExtrudeOperation, 'kind' | 'parameters'> {
  readonly kind: 'bevel-face'; readonly parameters: { readonly distance: number; readonly inset: number; readonly capScale?: number }
}

/** One oriented boundary cap or one strip joining disjoint selected sides. */
export interface CapBorderOperation extends Omit<TargetWeldOperation, 'kind' | 'mode' | 'selectionIds'> {
  readonly kind: 'cap-border'; readonly mode: 'border'; readonly selectionIds: readonly string[]
}
export interface BridgeOperation extends Omit<ChamferOperation, 'kind' | 'mode' | 'parameters'> {
  readonly kind: 'bridge'; readonly mode: BridgeMode; readonly parameters: { readonly twist: number }
}

export interface MoveVerticesOperation extends Omit<TargetWeldOperation, 'kind' | 'selectionIds' | 'parameters'> {
  readonly kind: 'move-vertices'
  readonly selectionIds: readonly string[]
  readonly parameters: { readonly offsets: readonly ModelVector[] }
}
export type EditPolyOperation = ExtrudeOperation | InsetOperation | TargetWeldOperation | DissolveEdgeOperation | ConnectEdgesOperation | ChamferOperation | FilletOperation | ExtrudeBoundaryOperation | BevelFaceOperation | CapBorderOperation | BridgeOperation | MoveVerticesOperation
type Request<T> = T extends EditPolyOperation ? Pick<T, 'kind' | 'mode' | 'selectionIds' | 'parameters'> : never
export type PolyEditRequest = Request<EditPolyOperation>

/** First M48 source profile. One target-owned stage replays at most 32 typed
 * operations in stored order. It owns no dense evaluated buffers or UI state. */
export interface EditPolySource {
  readonly version: 1
  readonly id: string
  readonly operations: readonly EditPolyOperation[]
}

/** Reject unknown tools, versions, unsafe IDs and nonfinite distances before
 * replay. Full topology and attribute validation occurs at each stage. */
export function assertEditPolySource(source: EditPolySource, allowEmpty = false): void {
  const only = (value: object, keys: string[]) => Object.keys(value).every(key => keys.includes(key))
  const validId = (value: unknown) => typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/.test(value)
  if (!source || source.version !== 1 || !validId(source.id) || !only(source, ['version', 'id', 'operations'])
    || !Array.isArray(source.operations) || !allowEmpty && !source.operations.length || source.operations.length > 32) throw new Error('Invalid Edit Poly source.')
  const ids = new Set<string>()
  for (const operation of source.operations) {
    if (!operation || !validId(operation.id) || ids.has(operation.id)
      || !only(operation, ['id', 'kind', 'toolVersion', 'mode', 'selectionIds', 'parameters', 'inputFingerprint', 'uvOverride', 'faceSlotsOverride'])
      || operation.toolVersion !== 1
      || typeof operation.inputFingerprint !== 'string' || operation.inputFingerprint.length > 2_000_000
      ) throw new Error('Invalid Edit Poly operation.')
    assertOperationTarget(operation, false)
    ids.add(operation.id)
  }
}

/** Validate a public operation request without accepting source IDs, versions
 * or attribute overrides. Identity parameters are admitted for native no-op
 * commands; stored operations use the same target parser with identity banned. */
export function assertPolyEditRequest(value: PolyEditRequest): void {
  if (!value || Object.keys(value).some(key => !['kind', 'mode', 'selectionIds', 'parameters'].includes(key))) throw new Error('Invalid Edit Poly request.')
  assertOperationTarget(value, true)
}

/** One authoritative target/parameter contract for both wire requests and
 * portable replay. IDs are logical strings; exact topology ownership is checked
 * by the kernel and inputFingerprint, never inferred from numeric ordinals. */
function assertOperationTarget(value: PolyEditRequest, allowIdentity: boolean): void {
  if (!Array.isArray(value.selectionIds) || value.selectionIds.some(id => typeof id !== 'string' || !id || id.length > 160)
    || !value.parameters || typeof value.parameters !== 'object' || Array.isArray(value.parameters)) throw new Error('Invalid Edit Poly target or parameters.')
  if (value.kind === 'extrude-face' || value.kind === 'inset-face') {
    const distance = value.parameters.distance
    if (value.mode !== 'polygon' || value.selectionIds.length !== 1 || Object.keys(value.parameters).join(',') !== 'distance' || !allowIdentity && distance === 0) throw new Error('Invalid Extrude/Inset operation.')
    if (!Number.isFinite(distance) || Math.abs(distance) > 1000 || value.kind === 'inset-face' && distance < 0) throw new Error('Extrude/Inset distance must be finite and within its supported local-metre range.')
  } else if (value.kind === 'target-weld' || value.kind === 'dissolve-edge') {
    if (value.mode !== (value.kind === 'target-weld' ? 'vertex' : 'edge') || value.selectionIds.length !== (value.kind === 'target-weld' ? 2 : 1)
      || Object.keys(value.parameters).length || !allowIdentity && new Set(value.selectionIds).size !== value.selectionIds.length) throw new Error('Invalid Weld/Dissolve operation.')
  } else if (value.kind === 'connect-edges') {
    const count = value.parameters.count === undefined ? 1 : value.parameters.count
    if (value.mode !== 'edge' || value.selectionIds.length < 2 || value.selectionIds.length > MAX_CONNECT_EDGES
      || new Set(value.selectionIds).size !== value.selectionIds.length
      || Object.keys(value.parameters).some(key => key !== 'count') || !Number.isInteger(count) || count < 1 || count > MAX_EDGE_CONNECTIONS) {
      throw new Error(`Connect requires distinct edge IDs and a connection count of 1–${MAX_EDGE_CONNECTIONS}.`)
    }
  } else if (value.kind === 'chamfer-edges' || value.kind === 'fillet-edges' || value.kind === 'extrude-boundary' || value.kind === 'bevel-face' || value.kind === 'cap-border' || value.kind === 'bridge') {
    assertSurfaceOperation(value, allowIdentity)
  } else if (value.kind === 'move-vertices') {
    const offsets = value.parameters.offsets
    if (value.mode !== 'vertex' || !value.selectionIds.length || value.selectionIds.length > 8192
      || new Set(value.selectionIds).size !== value.selectionIds.length
      || Object.keys(value.parameters).join(',') !== 'offsets' || !Array.isArray(offsets) || offsets.length !== value.selectionIds.length
      || offsets.some(offset => !offset || typeof offset !== 'object' || Object.keys(offset).length !== 3
        || [offset.x, offset.y, offset.z].some(coordinate => !Number.isFinite(coordinate) || Math.abs(coordinate) > 1e5)))
      throw new Error('Use finite XYZ offsets and unique vertex IDs on the current mesh.')
  } else throw new Error('Unsupported Edit Poly operation.')
}

type SurfaceRequest = Request<ChamferOperation | FilletOperation | ExtrudeBoundaryOperation | BevelFaceOperation | CapBorderOperation | BridgeOperation>

/** Check mode, bounded unique logical IDs and explicit parameter units for
 * surface tools. UI identity previews remain valid without entering history. */
function assertSurfaceOperation(value: SurfaceRequest, allowIdentity: boolean): void {
  const count = value.selectionIds.length
  if (!count || count > 8192 || new Set(value.selectionIds).size !== count) throw new Error('Use distinct current mesh component IDs.')
  const keys = Object.keys(value.parameters).sort().join(',')
  const metric = (x: number) => Number.isFinite(x) && Math.abs(x) <= 1000
  switch (value.kind) {
    case 'chamfer-edges':
      if (value.mode === 'edge' && keys === 'width' && metric(value.parameters.width) && value.parameters.width >= 0
        && (allowIdentity || value.parameters.width > 0)) return
      break
    case 'fillet-edges':
      if (value.mode === 'edge' && keys === 'radius,segments' && metric(value.parameters.radius) && value.parameters.radius >= 0
        && (allowIdentity || value.parameters.radius > 0) && Number.isInteger(value.parameters.segments)
        && value.parameters.segments >= 2 && value.parameters.segments <= MAX_EDGE_FILLET_SEGMENTS) return
      break
    case 'extrude-boundary':
      if ((value.mode === 'edge' || value.mode === 'border' && count >= 3) && keys === 'direction,distance'
        && ['normal', 'x', 'y', 'z'].includes(value.parameters.direction) && metric(value.parameters.distance)
        && (allowIdentity || value.parameters.distance !== 0)) return
      break
    case 'bevel-face': {
      const scale = value.parameters.capScale === undefined ? 1 : value.parameters.capScale
      if (value.mode === 'polygon' && count === 1 && (keys === 'distance,inset' || keys === 'capScale,distance,inset') && metric(value.parameters.distance)
        && metric(value.parameters.inset) && Number.isFinite(scale) && scale >= MIN_FACE_CAP_SCALE && scale <= MAX_FACE_CAP_SCALE
        && (allowIdentity || value.parameters.distance !== 0)) return
      break
    }
    case 'cap-border':
      if (value.mode === 'border' && count >= 3 && !keys) return
      break
    case 'bridge':
      if ((value.mode === 'border' && count >= 6 || ['edge', 'polygon'].includes(value.mode) && count === 2)
        && keys === 'twist' && Number.isInteger(value.parameters.twist) && Math.abs(value.parameters.twist) <= 256
        && (value.mode !== 'edge' || value.parameters.twist === 0)) return
      break
  }
  throw new Error('The selected mode, selection or settings do not match the surface tool.')
}
