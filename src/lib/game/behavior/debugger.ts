import { canonicalJson, hashCanonicalRecords } from '@/lib/hash/CanonicalRecordHash'
import type { GameBehaviorProgram } from './program'
import type { GameBehaviorEntry } from './types'
import type { GameBehaviorDataValue } from './evaluateData'
import type { GameTimelineMarkerEvent } from '../animation/contracts'

export interface GameBehaviorBreakpoint {
  readonly graphId: string
  readonly nodeId: string
  readonly entityId?: string
  /** The editor host filters world scope before attaching the breakpoint. */
  readonly levelId?: string
}

export interface GameBehaviorDebugConfiguration {
  readonly trace: boolean
  readonly breakpoints: readonly GameBehaviorBreakpoint[]
}

/** Identify one invocation within a committed tick. Actor IDs belong to the
 * current world. The entry preserves ordering between completions and contacts. */
export interface GameBehaviorDebugInvocation {
  readonly tick: number
  readonly entityId: string
  readonly entry: GameBehaviorEntry
  readonly invocation: number
  readonly timelineEvent?: Pick<GameTimelineMarkerEvent, 'compositionId' | 'timelineId' | 'eventId' | 'eventName' | 'eventTimeMs' | 'activation'>
}

export interface GameBehaviorDebugVisit extends GameBehaviorDebugInvocation {
  readonly graphId: string
  readonly nodeId: string
  readonly pc: number
  readonly phase: 'behavior'
  readonly revision: string
  readonly outcome: 'committed' | 'discarded'
  readonly message?: string
  readonly value?: GameBehaviorDataValue
  readonly valuePort?: import('./types').GameParameterPort
}

export interface GameBehaviorDebugSnapshot {
  readonly rows: readonly GameBehaviorDebugVisit[]
  readonly dropped: number
}

/** An execution address or an evaluated operand in invocation order. */
export type GameBehaviorObservedOperation = number | { readonly nodeId: string; readonly value: GameBehaviorDataValue }

const capacity = 256
const revisions = new WeakMap<GameBehaviorProgram, string>()

/** Derive a revision from the canonical compiled program. Equivalent source
 * order and a display-only rename produce the same executable revision. */
export function gameBehaviorProgramRevision(program: GameBehaviorProgram): string {
  const cached = revisions.get(program)
  if (cached) return cached
  const revision = hashCanonicalRecords(`game-behavior-program-v${program.version}`, [canonicalJson(program)])
  revisions.set(program, revision)
  return revision
}

/** Collect bounded opt-in observations of one world. A breakpoint records the
 * first matching node in the tick without controlling the call stack. Session
 * transport decides whether to stop after commits and physics have finished. */
export class GameBehaviorDebugger {
  private recording = false
  private readonly breakpoints = new Map<string, Map<string, Set<string | undefined>>>()
  private readonly visits: GameBehaviorDebugVisit[] = []
  private offset = 0
  private dropped = 0
  private cached?: GameBehaviorDebugSnapshot
  private hit?: GameBehaviorDebugVisit

  /** Replace debug settings without altering the currently captured history. */
  configure({ trace, breakpoints }: GameBehaviorDebugConfiguration): void {
    this.recording = trace
    this.breakpoints.clear()
    for (const { graphId, nodeId, entityId } of breakpoints) {
      const nodes = this.breakpoints.get(graphId) ?? new Map<string, Set<string | undefined>>()
      const targets = nodes.get(nodeId) ?? new Set<string | undefined>()
      targets.add(entityId)
      nodes.set(nodeId, targets)
      this.breakpoints.set(graphId, nodes)
    }
  }

  /** Allow the engine host to skip all visit allocations for unobserved graphs. */
  observes(graphId: string): boolean {
    return this.recording || !this.hit && this.breakpoints.has(graphId)
  }

  /** Publish visits after the invocation outcome is known. A rejection before
   * the next instruction runs has a trace diagnostic but cannot hit its breakpoint. */
  record(program: GameBehaviorProgram, invocation: GameBehaviorDebugInvocation, operations: readonly GameBehaviorObservedOperation[],
    fault?: { readonly pc: number; readonly message: string; readonly nodeId?: string }): void {
    const targets = this.breakpoints.get(program.id)
    const address = (id: string) => program.version === 2 ? program.nodeIds.length + program.dataNodeIds.indexOf(id) : -1
    const outcome = fault ? 'discarded' : 'committed'
    for (const operation of operations) {
      if (typeof operation === 'number') {
        this.visit(program, invocation, operation, targets, outcome, fault?.pc === operation && !fault.nodeId ? fault.message : undefined)
      } else {
        this.visit(program, invocation, address(operation.nodeId), targets, outcome, undefined, operation.nodeId, operation.value)
      }
    }
    if (fault && !fault.nodeId && !operations.includes(fault.pc) && this.recording) {
      this.visit(program, invocation, fault.pc, undefined, 'discarded', fault.message)
    }
    if (fault?.nodeId && this.recording) {
      this.visit(program, invocation, address(fault.nodeId), undefined, 'discarded', fault.message, fault.nodeId)
    }
  }

  /** Consume the first hit once the session has completed the tick. */
  takeBreakpoint(): GameBehaviorDebugVisit | undefined {
    const result = this.hit
    this.hit = undefined
    return result
  }

  /** Return an immutable snapshot ordered from oldest to newest kept record. */
  snapshot(): GameBehaviorDebugSnapshot {
    this.cached ??= Object.freeze({
      rows: Object.freeze([...this.visits.slice(this.offset), ...this.visits.slice(0, this.offset)]), dropped: this.dropped,
    })
    return this.cached
  }

  /** Release world observations while preserving optional debugger configuration. */
  reset(): void {
    this.hit = undefined
    this.visits.length = 0
    this.offset = 0
    this.dropped = 0
    this.cached = undefined
  }

  /** Match the visit's concrete actor and retain only the bounded trace suffix. */
  private visit(program: GameBehaviorProgram, invocation: GameBehaviorDebugInvocation, pc: number,
    nodes: ReadonlyMap<string, ReadonlySet<string | undefined>> | undefined,
    outcome: GameBehaviorDebugVisit['outcome'], message?: string, nodeId = program.nodeIds[pc], value?: GameBehaviorDataValue): void {
    if (nodeId === undefined) return
    const selected = nodes?.get(nodeId)
    const hit = !this.hit && (selected?.has(undefined) || selected?.has(invocation.entityId))
    if (!this.recording && !hit) return
    const data = program.version === 2 ? program.dataNodes[pc - program.nodeIds.length] : undefined
    const row = Object.freeze({ ...invocation, graphId: program.id, nodeId, pc, phase: 'behavior' as const,
      revision: gameBehaviorProgramRevision(program), outcome, ...(message !== undefined && { message }),
      ...(data?.type === 'parameterValue' && { valuePort: data.port }),
      ...(value !== undefined && { value: value && typeof value === 'object' ? Object.freeze({ ...value }) : value }) })
    if (hit) this.hit = row
    if (!this.recording) return
    if (this.visits.length < capacity) this.visits.push(row)
    else {
      this.visits[this.offset] = row
      this.offset = (this.offset + 1) % capacity
      this.dropped++
    }
    this.cached = undefined
  }
}
