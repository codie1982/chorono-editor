import type { GameBehaviorDataNode, GameBehaviorEntry, GameBehaviorIKRead, GameBehaviorNode, GameBehaviorNodeV1, GameTimelineEventRoute } from './types'

export const GAME_BEHAVIOR_PROGRAM_VERSION = 2
export const GAME_BEHAVIOR_REGISTRY_VERSION = 11
export const GAME_BEHAVIOR_NODE_LIMIT = 128

/** Stable event order for program encoding and editor display. */
export const GAME_BEHAVIOR_ENTRIES = ['interact', 'enter', 'exit', 'doorOpened', 'doorClosed', 'overlap', 'timelineEvent', 'hudCommand'] as const satisfies readonly GameBehaviorEntry[]

/** Stable opcode numbers across both profiles. Zero is reserved for no instruction. */
export const GAME_BEHAVIOR_OPCODES = {
  toggleSwitch: 1, branchSwitch: 2, moveDoor: 3, setCollider: 4, branchDoorOpen: 5,
  hint: 6, heal: 7, playSound: 8, requestLevel: 9,
  branchCondition: 10, moveHinge: 11, pauseGame: 12, setIKTarget: 13, clearIKTarget: 14, setParameter: 15, finishGame: 16, setGameData: 17,
  emitHudEvent: 18, branchHudCommand: 19,
} as const satisfies Record<GameBehaviorNode['type'], number>

export const GAME_BEHAVIOR_NODE_LABELS = {
  hint: 'Show hint', toggleSwitch: 'Toggle dial', branchSwitch: 'Switch condition', branchDoorOpen: 'Door condition',
  moveDoor: 'Move door', setCollider: 'Set collider', heal: 'Restore health', playSound: 'Play sound', requestLevel: 'Request level',
  branchCondition: 'Branch', moveHinge: 'Move hinge', pauseGame: 'Pause Game', setIKTarget: 'Set IK Target', clearIKTarget: 'Clear IK Target',
  setParameter: 'Set Parameter', finishGame: 'Finish Game', setGameData: 'Set Game Data',
  emitHudEvent: 'Send HUD Event', branchHudCommand: 'Match HUD Command',
} as const satisfies Record<GameBehaviorNode['type'], string>

type InstructionType = GameBehaviorNode['type']
type InstructionOf<Type extends InstructionType> = Omit<
  Extract<GameBehaviorNode, { readonly type: Type }>, 'id' | 'next' | 'ifTrue' | 'ifFalse'
> & { readonly opcode: typeof GAME_BEHAVIOR_OPCODES[Type] } & (
  Type extends 'branchCondition'
    ? { readonly ifTrue?: number; readonly ifFalse?: number; readonly condition?: number }
    : Type extends 'branchHudCommand'
    ? { readonly ifTrue?: number; readonly ifFalse?: number }
    : Type extends 'setParameter'
      ? { readonly next?: number; readonly input?: number }
    : Type extends 'branchSwitch' | 'branchDoorOpen'
    ? { readonly ifTrue: number; readonly ifFalse?: number }
    : { readonly next?: number }
)

/** Detached authored operands and zero-based instruction addresses. An absent
 * optional edge ends the current invocation. Actor and asset IDs are bound by the host. */
export type GameBehaviorInstruction = { [Type in InstructionType]: InstructionOf<Type> }[InstructionType]
type LegacyInstruction = { [Type in GameBehaviorNodeV1['type']]: InstructionOf<Type> }[GameBehaviorNodeV1['type']]

/** Each data instruction has one typed output. Its dependencies are indexes
 * into the program's independent data table. Missing inputs occur only in
 * drafts or unreachable records. */
export type GameBehaviorDataInstruction = (
  | Omit<Extract<GameBehaviorDataNode, { type: 'handPoint' }>, 'id'>
  | Omit<Extract<GameBehaviorDataNode, { type: 'gripPoint' }>, 'id'>
  | GameBehaviorIKRead
  | Omit<Extract<GameBehaviorDataNode, { type: 'distanceConstant' }>, 'id'>
  | Omit<Extract<GameBehaviorDataNode, { type: 'booleanConstant' }>, 'id'>
  | Omit<Extract<GameBehaviorDataNode, { type: 'readParameter' }>, 'id'>
  | Omit<Extract<GameBehaviorDataNode, { type: 'parameterValue' }>, 'id'>
  | (Omit<Extract<GameBehaviorDataNode, { type: 'compareValue' }>, 'id'> & { readonly left?: number; readonly right?: number })
  | { readonly type: 'distance2d'; readonly from?: number; readonly to?: number }
  | { readonly type: 'atMost'; readonly value?: number; readonly limit?: number }
)

interface GameBehaviorProgramBase {
  readonly id: string
  readonly entries: Readonly<Partial<Record<GameBehaviorEntry, number>>>
  readonly nodeIds: readonly string[]
  readonly animationEvents?: readonly GameBehaviorTimelineRoute[]
}

/** Timeline route with its checked execution address. */
export type GameBehaviorTimelineRoute = Omit<GameTimelineEventRoute, 'nodeId'> & { readonly target: number }

/** Derived, level-independent program. Each instruction's index is its entry
 * address and position in the source map. The graph source remains the saved record. */
export interface GameBehaviorProgramV1 extends GameBehaviorProgramBase {
  readonly version: 1
  readonly instructions: readonly LegacyInstruction[]
}

/** Version-two execution table and detached data graph. Reachability is pinned
 * so the runtime admits only sockets whose outputs can actually be read. */
export interface GameBehaviorProgramV2 extends GameBehaviorProgramBase {
  readonly version: 2
  readonly instructions: readonly GameBehaviorInstruction[]
  readonly dataNodes: readonly GameBehaviorDataInstruction[]
  readonly dataNodeIds: readonly string[]
  readonly reachableData: readonly number[]
}

export type GameBehaviorProgram = GameBehaviorProgramV1 | GameBehaviorProgramV2
type BranchInstruction = Extract<GameBehaviorInstruction, { type: 'branchSwitch' | 'branchDoorOpen' | 'branchCondition' | 'branchHudCommand' }>

/** Identify the operation whose host result selects one of two successors. */
export function isGameBehaviorBranchInstruction(instruction: GameBehaviorInstruction): instruction is BranchInstruction {
  return instruction.type === 'branchSwitch' || instruction.type === 'branchDoorOpen' || instruction.type === 'branchCondition'
    || instruction.type === 'branchHudCommand'
}

/** Return the ordered reachable execution addresses. Omit compositionId for
 * graph-wide compilation and package analysis. Null identifies an Actor without a 2D visual. */
export function gameBehaviorReachableInstructions(program: Pick<GameBehaviorProgram, 'entries' | 'instructions' | 'animationEvents'>,
  compositionId?: string | null): readonly number[] {
  const seen = new Set<number>()
  const visit = (pc: number | undefined) => {
    if (pc === undefined || seen.has(pc)) return
    seen.add(pc)
    const instruction = program.instructions[pc]
    if (isGameBehaviorBranchInstruction(instruction)) {
      visit(instruction.ifTrue)
      visit(instruction.ifFalse)
    } else visit(instruction.next)
  }
  GAME_BEHAVIOR_ENTRIES.forEach(entry => { if (entry !== 'timelineEvent') visit(program.entries[entry]) })
  program.animationEvents?.forEach(route => {
    if (compositionId === undefined || route.compositionId === compositionId) visit(route.target)
  })
  return Array.from(seen).sort((a, b) => a - b)
}
