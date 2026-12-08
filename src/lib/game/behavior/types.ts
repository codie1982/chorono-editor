import type { GameDataOperation, GameDataState, GameDataValue } from '../data/gameData'
import type { GameIKTarget } from '../ik/types'
import type { GameParameterValue } from '../parameters/types'

export type GameParameterComparison = 'equal' | 'atMost' | 'atLeast'

/** Wire contract distinct from the selected field's stable identity. */
export type GameParameterPort = { readonly type: 'number'; readonly unit: string }
  | { readonly type: 'boolean' | 'option' | 'actor' }

/** Address one chain on the bound Actor or an explicitly named Actor. */
export interface GameBehaviorIKRead {
  readonly type: 'ikTipPosition' | 'ikTargetDistance' | 'ikTargetActive'
  readonly actorId?: string
  readonly chainId?: string
}

/** Identify commands that borrow a committed IK pose without changing it. */
export function isGameBehaviorIKRead(node: { readonly type: string }): node is GameBehaviorIKRead {
  return node.type === 'ikTipPosition' || node.type === 'ikTargetDistance' || node.type === 'ikTargetActive'
}

export type GameBehaviorEntry = 'interact' | 'enter' | 'exit' | 'doorOpened' | 'doorClosed' | 'overlap' | 'timelineEvent' | 'hudCommand'
export type GameOutcome = 'won' | 'lost'

type Branch = { readonly ifTrue: string; readonly ifFalse?: string }
type Action = { readonly next?: string }

/** Authored operations in the first bounded, synchronous Game behavior profile.
 * External switch and exit IDs can be bound per scene instance.
 */
export type GameBehaviorNodeV1 = { readonly id: string } & (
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

/** Execution operations supported by the second source profile. A missing
 * successor ends an invocation. A condition reads a connected Boolean pin. */
export type GameBehaviorNode = GameBehaviorNodeV1 | { readonly id: string } & (
  | { readonly type: 'branchCondition'; readonly mode: 'true' | 'rising'; readonly ifTrue?: string; readonly ifFalse?: string }
  | ({ readonly type: 'moveHinge'; readonly mode: 'openOnce' | 'toggle'; readonly durationTicks: number } & Action)
  | ({ readonly type: 'pauseGame' } & Action)
  | ({ readonly type: 'finishGame'; readonly outcome: GameOutcome } & Action)
  | ({ readonly type: 'setIKTarget'; readonly actorId?: string; readonly chainId?: string; readonly target?: GameIKTarget } & Action)
  | ({ readonly type: 'clearIKTarget'; readonly actorId?: string; readonly chainId?: string } & Action)
  | ({ readonly type: 'setGameData'; readonly fieldId: string; readonly operation: GameDataOperation; readonly value: GameDataValue } & Action)
  | ({ readonly type: 'emitHudEvent'; readonly portId: string } & Action)
  | { readonly type: 'branchHudCommand'; readonly portId: string; readonly ifTrue?: string; readonly ifFalse?: string }
  | ({ readonly type: 'setParameter'; readonly parameterId: string; readonly value: GameParameterValue; readonly port?: GameParameterPort } & Action)
)

/** Pure authored data operations. Socket offsets are local design units on
 * their source layer or assembly member. World points are resolved by Play. */
export type GameBehaviorDataNode = { readonly id: string } & (
  | { readonly type: 'handPoint'; readonly compositionId: string; readonly layerId: string; readonly x: number; readonly y: number }
  | { readonly type: 'gripPoint'; readonly memberId: string; readonly x: number; readonly y: number }
  | GameBehaviorIKRead
  | { readonly type: 'distance2d' }
  | { readonly type: 'distanceConstant'; readonly value: number }
  | { readonly type: 'atMost' }
  | { readonly type: 'booleanConstant'; readonly value: boolean }
  | { readonly type: 'readParameter'; readonly parameterId: string; readonly compare: GameParameterComparison; readonly value: GameParameterValue }
  | { readonly type: 'parameterValue'; readonly parameterId: string; readonly port: GameParameterPort }
  | { readonly type: 'compareValue'; readonly port: GameParameterPort; readonly compare: GameParameterComparison }
)

export interface GameBehaviorDataPort {
  readonly nodeId: string
  readonly pinId: string
}

/** A stable authored output-to-input data connection. Exec connections remain
 * on the owning instruction so the two pin families cannot share a target. */
export interface GameBehaviorDataLink {
  readonly from: GameBehaviorDataPort
  readonly to: GameBehaviorDataPort
}

/** One saved 2D event admits a single execution route in its exact source. */
export interface GameTimelineEventRoute {
  readonly compositionId: string
  readonly timelineId: string
  readonly eventId: string
  readonly nodeId: string
}

interface GameBehaviorGraphSource {
  readonly id: string
  readonly name: string
  readonly entries: Readonly<Partial<Record<GameBehaviorEntry, string>>>
  readonly nodes: readonly GameBehaviorNode[]
  readonly animationEvents?: readonly GameTimelineEventRoute[]
  /** Authored TypeScript for a Code Component. Saved with its lowered graph. */
  readonly code?: { readonly version: 1; readonly text: string }
}

/** Saved graphs keep their original version. Draft v2 sockets and unconnected
 * pins can be repaired in the editor before an executable graph is admitted. */
export type GameBehaviorGraph = GameBehaviorGraphSource & (
  | { readonly version: 1; readonly dataNodes?: never; readonly dataLinks?: never }
  | { readonly version: 2; readonly dataNodes: readonly GameBehaviorDataNode[]; readonly dataLinks: readonly GameBehaviorDataLink[] }
)

export interface GameBehaviorBinding {
  readonly entityId: string
  readonly graphId: string
  readonly switchId?: string
  readonly exitId?: string
  readonly parameterBindings?: readonly { readonly id: string; readonly parameterId: string }[]
  /** Rebind authored Actor literals when placement or Level IDs are copied. */
  readonly parameterActorRemaps?: readonly { readonly id: string; readonly actorId: string }[]
}

/** A level-bound set of authored graphs and starting health for its one player. */
export interface GameBehaviorConfiguration {
  readonly graphs: readonly GameBehaviorGraph[]
  readonly bindings: readonly GameBehaviorBinding[]
  readonly initialHealth?: number
  readonly maxHealth?: number
  readonly initialConsumed?: readonly string[]
  readonly gameData?: GameDataState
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

/** One authored transport request from a successful invocation. The world
 * exposes the first request at its committed tick for the host to consume. */
export type GameBehaviorFlowRequest = {
  readonly tick: number
  readonly entityId: string
  readonly graphId: string
  readonly nodeId: string
} & ({ readonly action: 'pause' } | { readonly action: 'finish'; readonly outcome: GameOutcome })

export type GameBehaviorEvent = { readonly tick: number; readonly entityId: string } & (
  | { readonly kind: 'gameData'; readonly fieldId: string; readonly value: GameDataValue }
  | { readonly kind: 'hudSignal'; readonly portId: string }
  | { readonly kind: 'parameter'; readonly parameterId: string; readonly value: GameParameterValue }
  | { readonly kind: 'switch'; readonly value: boolean }
  | { readonly kind: 'doorStarted' | 'doorOpened' | 'doorClosed'; readonly revision: number }
  | { readonly kind: 'hint'; readonly text: string }
  | { readonly kind: 'heal'; readonly amount: number; readonly health: number }
  | { readonly kind: 'sound'; readonly assetId: string }
  | { readonly kind: 'levelRequest'; readonly levelId: string; readonly spawnId: string }
  | ({ readonly kind: 'flowRequest' } & GameBehaviorFlowRequest)
  | { readonly kind: 'fault'; readonly graphId: string; readonly nodeId: string; readonly message: string }
)
