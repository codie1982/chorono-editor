import type { GameIKChainRef } from '../ik/types'
import type { ChronoScene } from '../../types'
import type { resolveGameAnimationBinding } from '../animation/animationBinding'
import type { GameAnimationSampler } from '../animation/contracts'
import type { GameHandPoseSampler } from './handPoseSampler'
import { GAME_BEHAVIOR_OPCODES, GAME_BEHAVIOR_PROGRAM_VERSION, isGameBehaviorBranchInstruction,
  type GameBehaviorInstruction, type GameBehaviorProgram } from './program'

/** Host result for one visited instruction. A false predicate and an ordinary
 * action advance with 0. True selects the other branch. Halt commits the invocation. */
export type GameBehaviorHostStep = 0 | 1 | 2

export type GameBehaviorExecution =
  | { readonly kind: 'complete'; readonly executed: number }
  | { readonly kind: 'budget' | 'invalid'; readonly executed: number; readonly pc: number }

/** Execute one program entry synchronously. The engine owns addresses and
 * budgets. The caller owns staged effects and decides whether to commit them.
 * Host exceptions propagate to the caller with no retry. Engines may not yield. */
export interface GameBehaviorEngine {
  run(program: GameBehaviorProgram, start: number, budget: number, host: (pc: number) => GameBehaviorHostStep): GameBehaviorExecution
}

/** Trusted executable resources shared by a run and its prepared levels. A
 * standalone package supplies its verified IR catalog. The editor compiles pinned source. */
export interface GameBehaviorExecutable {
  readonly engine: GameBehaviorEngine
  readonly programs?: ReadonlyMap<string, GameBehaviorProgram>
  readonly audioAssetIds?: readonly string[]
  readonly compositionSources?: ReadonlyMap<string, ChronoScene>
  readonly createHandSampler?: (scene: ChronoScene) => GameHandPoseSampler
  readonly createAnimator?: (scene: ChronoScene, binding?: ReturnType<typeof resolveGameAnimationBinding>, chains?: readonly GameIKChainRef[]) => GameAnimationSampler
}

/** Reference interpreter for the versioned instruction set. It visits each
 * instruction at most once per path in compiler output and also bounds corrupt IR. */
export const gameBehaviorReferenceEngine: GameBehaviorEngine = {
  run(program, start, budget, host) {
    let executed = 0
    let pc: number | undefined = start
    if ((program.version !== 1 && program.version !== GAME_BEHAVIOR_PROGRAM_VERSION) || !Number.isSafeInteger(budget) || budget < 0) {
      return { kind: 'invalid', executed, pc: start }
    }
    while (pc !== undefined) {
      const instruction: GameBehaviorInstruction | undefined = Number.isSafeInteger(pc) && pc >= 0 ? program.instructions[pc] : undefined
      if (!instruction || !Object.hasOwn(GAME_BEHAVIOR_OPCODES, instruction.type)
        || instruction.opcode !== GAME_BEHAVIOR_OPCODES[instruction.type]
        || (program.version === 1 && instruction.opcode >= GAME_BEHAVIOR_OPCODES.branchCondition)) return { kind: 'invalid', executed, pc }
      if (executed === budget) return { kind: 'budget', executed, pc }
      executed++
      const step = host(pc)
      if (step === 2) break
      if (isGameBehaviorBranchInstruction(instruction)) {
        if (step !== 0 && step !== 1) return { kind: 'invalid', executed, pc }
        pc = step === 1 ? instruction.ifTrue : instruction.ifFalse
      } else {
        if (step !== 0) return { kind: 'invalid', executed, pc }
        pc = instruction.next
      }
    }
    return { kind: 'complete', executed }
  },
}
