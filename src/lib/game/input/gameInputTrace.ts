export type GameInputDevice = 'keyboard' | 'gamepad' | 'touch'
type TraceButton = 'jump' | 'interact' | 'pause'
type TraceContext = 'gameplay' | 'transport'
type TraceDevice = GameInputDevice | 'system'

/** An admission diagnostic. Gameplay rows use their consuming tick. Capture
 * and transport rows use the latest admitted tick, which is zero before Play. */
export interface GameInputTraceRow {
  readonly sequence: number
  readonly tick: number
  readonly device: TraceDevice
  readonly action: 'move' | TraceButton | 'capture'
  readonly phase: 'press' | 'release' | 'value' | 'clear' | 'connected' | 'disconnected'
  readonly context: TraceContext
  readonly control?: string
  readonly x?: number
  readonly y?: number
  readonly activeDevice?: GameInputDevice
  /** Time of observation when a host provides a clock. Use tick and sequence
   * for admission order, since transport may be published before pending rows. */
  readonly timestampMs?: number
}

export type GameInputTraceObserver = (row: GameInputTraceRow) => void
type Observation = Omit<GameInputTraceRow, 'sequence' | 'tick'> & { readonly pulse?: true }
type MoveValue = { readonly x: number; readonly y: number }
const maxPending = 1024

/** Opt-in diagnostics for the current input boundary. Holds already published
 * determine which cleanup edges to show. Raw DOM and device objects remain with
 * the host. A bounded pending queue cannot interfere with gameplay admission. */
export class GameInputTrace {
  private pending: Observation[] = []
  private sequence = 0
  private omitted = 0
  private lastTimestampMs?: number
  private readonly publishedHolds = new Map<TraceButton, Observation>()
  private publishedMove: MoveValue
  private lastMove: MoveValue

  /** Seed currently visible movement when observation starts mid-session. */
  constructor(private readonly observer: GameInputTraceObserver, private readonly now: (() => number) | undefined,
    movement: MoveValue) {
    this.lastMove = movement
    this.publishedMove = movement
  }

  /** Hold one observation until its assigned simulation or transport tick. */
  button(action: TraceButton, phase: 'press' | 'release', device: TraceDevice, control: string | undefined,
    activeDevice?: GameInputDevice): void {
    const context = action === 'pause' ? 'transport' : 'gameplay'
    if (phase === 'release' && !this.buttonWasObserved(action)) return
    this.enqueue({ action, phase, device, context, control, activeDevice, timestampMs: this.stamp() })
  }

  /** An activated touch or tooling button produces an ordered pair at one time. */
  pulse(action: TraceButton, device: TraceDevice, control: string | undefined, activeDevice?: GameInputDevice): void {
    const context = action === 'pause' ? 'transport' : 'gameplay'
    const row = { action, device, context, control, activeDevice, timestampMs: this.stamp(), pulse: true } as const
    this.enqueue({ ...row, phase: 'press' })
    this.enqueue({ ...row, phase: 'release' })
  }

  /** Queue only changed admitted motion values. Unchanging analog noise within
   * the device dead zone produces neither an activity nor a movement row. */
  move(value: MoveValue, device: TraceDevice, control?: string, activeDevice?: GameInputDevice): void {
    if (this.lastMove.x === value.x && this.lastMove.y === value.y) return
    this.lastMove = value
    this.enqueue({ action: 'move', phase: 'value', device, context: 'gameplay', control,
      ...value, activeDevice, timestampMs: this.stamp() })
  }

  /** Drop freshly queued observations owned by the disconnected device. */
  cancelDevice(device: GameInputDevice): void {
    this.pending = this.pending.filter(item => item.device !== device)
    const movement = this.lastPending('move')
    this.lastMove = movement?.x === undefined || movement.y === undefined ? this.publishedMove : { x: movement.x, y: movement.y }
  }

  /** Report a controller lifecycle event at the already committed tick. */
  connection(tick: number, phase: 'connected' | 'disconnected', control: string, activeDevice?: GameInputDevice): void {
    this.emit(tick, { action: 'capture', phase, device: 'gamepad', context: 'transport', control,
      activeDevice, timestampMs: this.stamp() })
  }

  /** Publish one admission batch in receipt order. Observer failures are
   * isolated from physics, transport decisions and pending device state. */
  flush(tick: number, context: TraceContext): void {
    if (this.pending.length) {
      const batch = this.pending.filter(row => row.context === context)
      this.pending = this.pending.filter(row => row.context !== context)
      for (const row of batch) this.emit(tick, row)
    }
    if (context === 'gameplay' && this.omitted) {
      const count = this.omitted
      this.omitted = 0
      this.emit(tick, { action: 'capture', phase: 'value', device: 'system', context: 'transport',
        control: `${count} input trace observations omitted`, timestampMs: this.stamp() })
      if (this.publishedMove.x !== this.lastMove.x || this.publishedMove.y !== this.lastMove.y) {
        this.emit(tick, { action: 'move', phase: 'value', device: 'system', context: 'gameplay',
          control: 'Final movement sample', ...this.lastMove, timestampMs: this.stamp() })
      }
    }
  }

  /** Empty pending work and immediately describe the release of previously
   * observed holds. Cleanup rows do not simulate another Gameplay tick. */
  clear(tick: number, control: string, activeDevice?: GameInputDevice): void {
    this.pending = []
    this.omitted = 0
    const timestampMs = this.stamp()
    this.emit(tick, { action: 'capture', phase: 'clear', device: 'system', context: 'transport', control,
      activeDevice, timestampMs })
    // Collect first so each observer sees one stable cleanup result even if it detaches.
    const holds = Array.from(this.publishedHolds.values())
    for (const row of holds) this.emit(tick, { ...row, phase: 'release', context: 'transport', activeDevice, timestampMs })
    if (this.publishedMove.x || this.publishedMove.y) {
      this.emit(tick, { action: 'move', phase: 'value', device: 'system', context: 'transport', control,
        x: 0, y: 0, activeDevice, timestampMs })
    }
    this.lastMove = this.publishedMove
  }

  /** Check delivered and still-pending holds after source-specific cancellation. */
  private buttonWasObserved(action: TraceButton): boolean {
    const last = this.lastPending(action)
    return last ? last.phase === 'press' : this.publishedHolds.has(action)
  }

  /** Find the latest pending state change without treating pulses as holds. */
  private lastPending(action: Observation['action']): Observation | undefined {
    for (let index = this.pending.length - 1; index >= 0; index--) {
      const row = this.pending[index]
      if (row.action === action && !row.pulse) return row
    }
  }

  /** Bound diagnostic work even if a source is held before the first tick. */
  private enqueue(row: Observation): void {
    if (this.pending.length < maxPending) this.pending.push(row)
    else this.omitted++
  }

  /** A host clock is optional and never participates in input evaluation. */
  private stamp(): number | undefined {
    try {
      const value = this.now?.()
      if (value !== undefined && Number.isFinite(value)) this.lastTimestampMs = Math.max(value, this.lastTimestampMs ?? value)
    } catch { /* A diagnostics clock cannot interrupt input admission. */ }
    return this.lastTimestampMs
  }

  /** Deliver an owned row with monotonic publication order. */
  private emit(tick: number, row: Observation): void {
    if (row.action === 'move' && row.x !== undefined && row.y !== undefined) this.publishedMove = { x: row.x, y: row.y }
    if (!row.pulse && (row.action === 'jump' || row.action === 'interact' || row.action === 'pause')) {
      if (row.phase === 'press') this.publishedHolds.set(row.action, row)
      if (row.phase === 'release') this.publishedHolds.delete(row.action)
    }
    const { pulse: _pulse, ...publicRow } = row
    try { this.observer({ ...publicRow, sequence: ++this.sequence, tick }) }
    catch { /* Diagnostic consumers do not own transport or simulation. */ }
  }
}
