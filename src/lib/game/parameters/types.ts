import type { GameComponentNumericField } from '../types'

/** Shared authoring fields. Names may change without invalidating Actor links. */
export type GameParameter = {
  readonly id: string
  readonly name: string
  readonly exposed: boolean
  readonly writable?: boolean
} & (
  | { readonly type: 'number'; readonly defaultValue: number; readonly unit: string; readonly min?: number; readonly max?: number }
  | { readonly type: 'boolean'; readonly defaultValue: boolean }
  | { readonly type: 'option'; readonly defaultValue: string; readonly options: readonly { id: string; name: string }[] }
  | { readonly type: 'actor'; readonly defaultValue: null }
)

export type GameParameterValue = number | boolean | string | null

/** A Level-local source resolved from the same detached authoring snapshot. */
export type GameParameterSource = { readonly actorId: string } & (
  | { readonly kind: 'parameter'; readonly parameterId: string }
  | { readonly kind: 'component'; readonly field: GameComponentNumericField }
)

/** Missing input uses the current definition default. */
export type GameParameterInput = { readonly id: string } & (
  | { readonly kind: 'value'; readonly value: GameParameterValue }
  | { readonly kind: 'source'; readonly source: GameParameterSource }
)

export interface GameParameterSchema {
  readonly version: 1
  readonly fields: readonly GameParameter[]
  readonly setup?: readonly GameSetupBinding[]
}

/** Stable Assembly member slots driven by a numeric parameter in design units. */
export type GameSetupField = 'shape2d.width' | 'shape2d.height' | 'boxCollider2d.width'
  | 'boxCollider2d.height' | 'trigger2d.width' | 'trigger2d.height' | 'transform.x' | 'transform.y'

export interface GameSetupBinding {
  readonly id: string
  readonly parameterId: string
  readonly memberId: string
  readonly field: GameSetupField
}
