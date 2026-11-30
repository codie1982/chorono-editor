import type { ModelVector } from '../../content/types'
import type { PolyOperation } from '../stack/contracts'
import type { PrimitiveUvSource } from '../../uv/primitiveUvChannels'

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
export interface MoveVerticesOperation extends Omit<TargetWeldOperation, 'kind' | 'selectionIds' | 'parameters'> {
  readonly kind: 'move-vertices'
  readonly selectionIds: readonly string[]
  readonly parameters: { readonly offsets: readonly ModelVector[] }
}
export type EditPolyOperation = ExtrudeOperation | InsetOperation | TargetWeldOperation | DissolveEdgeOperation | MoveVerticesOperation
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
