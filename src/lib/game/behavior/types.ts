export type GameBehaviorEntry = 'interact' | 'enter' | 'exit' | 'doorOpened' | 'doorClosed'

type Branch = { readonly ifTrue: string; readonly ifFalse?: string }
type Action = { readonly next?: string }

/** Authored operations in the first bounded, synchronous Game behavior profile.
 * External switch and exit IDs can be bound per scene instance.
 */
export type GameBehaviorNode = { readonly id: string } & (
  | ({ readonly type: 'branchSwitch'; readonly switchId?: string } & Branch)
  | ({ readonly type: 'branchDoorOpen' } & Branch)
  | ((
      | { readonly type: 'toggleSwitch' }
      | { readonly type: 'moveDoor'; readonly mode: 'openOnce' | 'toggle'; readonly durationTicks: number; readonly openAngleDegrees: number }
      | { readonly type: 'setCollider'; readonly enabled: boolean }
      | { readonly type: 'hint'; readonly text: string }
      | { readonly type: 'heal'; readonly amount: number }
      | { readonly type: 'playSound'; readonly assetId: string }
      | { readonly type: 'requestLevel'; readonly exitId?: string }
    ) & Action)
)

/** Saved graph revision in the current operation schema. Runtime compilation
 * detaches the node values from the editable source.
 */
export interface GameBehaviorGraph {
  readonly id: string
  readonly name: string
  readonly version: 1
  readonly entries: Readonly<Partial<Record<GameBehaviorEntry, string>>>
  readonly nodes: readonly GameBehaviorNode[]
}

export interface GameBehaviorBinding {
  readonly entityId: string
  readonly graphId: string
  readonly switchId?: string
  readonly exitId?: string
}

/** A level-bound set of authored graphs and starting health for its one player. */
export interface GameBehaviorConfiguration {
  readonly graphs: readonly GameBehaviorGraph[]
  readonly bindings: readonly GameBehaviorBinding[]
  readonly initialHealth?: number
  readonly maxHealth?: number
  readonly initialConsumed?: readonly string[]
}

/** A Game host request, committed by the session at a safe tick boundary.
 * The host owns acquiring a new level and never infers success from this record.
 */
export interface GameLevelRequest {
  readonly tick: number
  readonly entityId: string
  readonly levelId: string
  readonly spawnId: string
}

export type GameBehaviorEvent = { readonly tick: number; readonly entityId: string } & (
  | { readonly kind: 'switch'; readonly value: boolean }
  | { readonly kind: 'doorStarted' | 'doorOpened' | 'doorClosed'; readonly revision: number }
  | { readonly kind: 'hint'; readonly text: string }
  | { readonly kind: 'heal'; readonly amount: number; readonly health: number }
  | { readonly kind: 'sound'; readonly assetId: string }
  | { readonly kind: 'levelRequest'; readonly levelId: string; readonly spawnId: string }
  | { readonly kind: 'fault'; readonly graphId: string; readonly nodeId: string; readonly message: string }
)
