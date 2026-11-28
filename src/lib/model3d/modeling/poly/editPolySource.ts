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

/** First M48 source profile. One target-owned stage replays at most 32 typed
 * operations in stored order. It owns no dense evaluated buffers or UI state. */
export interface EditPolySource {
  readonly version: 1
  readonly id: string
  readonly operations: readonly ExtrudeOperation[]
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
      || operation.kind !== 'extrude-face' || operation.toolVersion !== 1 || operation.mode !== 'polygon'
      || !Array.isArray(operation.selectionIds) || operation.selectionIds.length !== 1 || typeof operation.selectionIds[0] !== 'string'
      || typeof operation.inputFingerprint !== 'string' || operation.inputFingerprint.length > 2_000_000
      || !operation.parameters || !only(operation.parameters, ['distance']) || !Number.isFinite(operation.parameters.distance)
      || Math.abs(operation.parameters.distance) > 1000 || operation.parameters.distance === 0) throw new Error('Invalid Extrude operation.')
    ids.add(operation.id)
  }
}
