import type { Vec2 } from '../../geometry/CoordinateSystem'
import { isGameSourceId, isGameSourceName } from '../sourceValidation'

/** Match all authored endpoints by stable ID, independent of display names. */
export interface GameIKChainRef {
  readonly upperId: string
  readonly lowerId: string
  readonly targetId: string
}

/** A point on a placed Assembly member, in its unscaled local design units. */
export interface GameIKMemberTarget {
  readonly kind?: undefined
  readonly rootId: string
  readonly memberId: string
  readonly offset: Readonly<Vec2>
}

/** A placed target by stable ID, or a fixed coordinate in Level design units.
 * Attachment points are placed child Actors or Assembly members. */
export type GameIKTarget = GameIKMemberTarget
  | { readonly kind: 'actor'; readonly actorId: string; readonly offset: Readonly<Vec2> }
  | { readonly kind: 'attachment'; readonly actorId: string; readonly pointId: string; readonly offset: Readonly<Vec2> }
  | { readonly kind: 'world'; readonly point: Readonly<Vec2> }

/** Authored Actor-local binding. Preview time and goals never enter the source. */
export interface GameIKBinding {
  readonly compositionId: string
  readonly chain: GameIKChainRef
  readonly target: GameIKTarget
  readonly goalWeight: number
  readonly blendInMs: number
  readonly blendOutMs: number
  readonly reachThreshold: number
}

/** Legacy single-chain storage and the multi-chain form share the same
 * binding records. The upper layer ID identifies a chain in its composition. */
export type GameIKBindings = { readonly binding?: GameIKBinding; readonly bindings?: never }
  | { readonly bindings: readonly GameIKBinding[]; readonly binding?: never }

/** Read Actor-local bindings from either portable form in authoring order. */
export function gameIKBindings(controller?: GameIKBindings): readonly GameIKBinding[] {
  return controller?.bindings ?? (controller?.binding ? [controller.binding] : [])
}

/** Keep one-element edits compatible with existing single-chain documents. */
export function gameIKBindingFields(bindings: readonly GameIKBinding[]): GameIKBindings {
  if (bindings.length === 0) return {}
  return bindings.length === 1 ? { binding: bindings[0] } : { bindings }
}

/** Check an Actor's independent chain identities and shared composition.
 * The 2D rig graph owns validation of dependencies between actual joints. */
export function isGameIKBindingList(value: unknown): value is readonly GameIKBinding[] {
  return Array.isArray(value) && value.every(isGameIKBinding)
    && new Set(value.map(binding => binding.chain.upperId)).size === value.length
    && value.every(binding => binding.compositionId === value[0].compositionId)
}

export const GAME_IK_FIELDS = {
  goalWeight: { label: 'Goal Weight', unit: '', min: 0, max: 1, step: .01, defaultValue: 1 },
  blendInMs: { label: 'Blend In', unit: 'ms', min: 0, max: 60_000, step: 1, defaultValue: 120 },
  blendOutMs: { label: 'Blend Out', unit: 'ms', min: 0, max: 60_000, step: 1, defaultValue: 160 },
  reachThreshold: { label: 'Reach Threshold', unit: 'du', min: 0, max: 32768, step: .1, defaultValue: 6 },
} as const

export const GAME_IK_POINT_LIMIT = 1e6

/** Check finite design-unit coordinates and the stable IDs of a portable target.
 * The absent discriminant identifies saved Assembly references. */
export function isGameIKTarget(value: unknown): value is GameIKTarget {
  const target = value as GameIKTarget | undefined
  if (!target) return false
  const point = target.kind === 'world' ? target.point : target.offset
  if (!point || ![point.x, point.y].every(n => Number.isFinite(n) && Math.abs(n) <= GAME_IK_POINT_LIMIT)) return false
  switch (target.kind) {
    case 'world': return true
    case 'actor': return isGameSourceId(target.actorId)
    case 'attachment': return isGameSourceId(target.actorId) && isGameSourceId(target.pointId) && target.pointId !== target.actorId
    case undefined: return isGameSourceId(target.rootId) && isGameSourceId(target.memberId)
    default: return false
  }
}

/** Validate portable field values before any Game project is adopted. A
 * structurally valid binding can reopen with an unresolved external source. */
export function isGameIKBinding(value: unknown): value is GameIKBinding {
  const binding = value as GameIKBinding | undefined
  if (!binding || !isGameSourceId(binding.compositionId)) return false
  const { chain, target } = binding
  if (!chain || ![chain.upperId, chain.lowerId, chain.targetId].every(isGameSourceName)
    || new Set([chain.upperId, chain.lowerId, chain.targetId]).size !== 3) return false
  if (!isGameIKTarget(target)) return false
  return Object.entries(GAME_IK_FIELDS).every(([key, field]) => {
    const number = binding[key as keyof typeof GAME_IK_FIELDS]
    return Number.isFinite(number) && number >= field.min && number <= field.max
  })
}
