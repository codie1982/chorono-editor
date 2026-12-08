'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { pollGamepad } from '@/lib/game/input/browserGamepad'
import type { GameInputMap } from '@/lib/game/input/gameInputMap'
import type { GameInputDevice, GameInputTraceRow } from '@/lib/game/input/gameInputTrace'
import { GameClock } from '@/lib/game/runtime/GameClock'
import { GameInput } from '@/lib/game/runtime/GameInput'
import { formatGameInputVector } from './GameInputTraceTable'

const TRACE_LIMIT = 48

export interface GameInputTestScope {
  readonly map?: GameInputMap
  readonly sideScroller: boolean
  readonly source: 'Draft' | 'Saved' | 'Built-in'
  readonly levelName?: string
}

type PadDiagnostic = { readonly connection: string; readonly raw: string; readonly calibrated: string }
interface TestSnapshot {
  readonly scope: GameInputTestScope
  readonly running: boolean
  readonly status: string
  readonly tick: number
  readonly rows: readonly GameInputTraceRow[]
  readonly movement: string
  readonly device?: GameInputDevice
  readonly pad?: PadDiagnostic
  readonly error?: string
}
interface TestRun {
  readonly input: GameInput
  readonly clock: GameClock
  readonly rows: GameInputTraceRow[]
  frame: number
  tick: number
  time: number
  dirty: boolean
  snapshot: TestSnapshot
}

/** Present diagnostics from the same physical gamepad report delivered to the owner. */
function readPad(report: ReturnType<typeof pollGamepad>, scope: GameInputTestScope): PadDiagnostic | undefined {
  if (!report) return undefined
  const stick = scope.map?.gamepad.stick ?? 'left'
  const index = stick === 'right' ? 2 : 0
  const x = report.axes[index], y = report.axes[index + 1]
  return {
    connection: `Controller ${report.index + 1} · Standard mapping`,
    raw: stick === 'none' || !Number.isFinite(x) || !Number.isFinite(y) ? '—' : formatGameInputVector(x, y),
    calibrated: formatGameInputVector(report.sample.x, report.sample.y ?? 0),
  }
}

/** Dispose only the local tester. Detach the observer on unmount and keep the
 * final release rows available to the caller after an explicit stop. */
function releaseTestRun(run: TestRun): void {
  window.cancelAnimationFrame(run.frame)
  run.input.clear()
  run.input.setObserver(undefined)
}

/** Drive the actual input owner with a private 60 Hz clock. Each capture pins
 * its draft, has no Game world, and only publishes when visible diagnostics change. */
export function useGameInputTest() {
  const current = useRef<TestRun | null>(null)
  const [view, setView] = useState<TestSnapshot>()

  useEffect(() => () => {
    if (current.current) releaseTestRun(current.current)
    current.current = null
  }, [])

  /** Stop synchronously so blur and window visibility can race safely. */
  const stop = useCallback((status = 'Capture stopped.', error?: string) => {
    const run = current.current
    if (!run) return
    current.current = null
    releaseTestRun(run)
    setView({ ...run.snapshot, running: false, status, error, device: undefined,
      tick: run.tick, rows: run.rows.slice(), movement: '0, 0' })
  }, [])

  /** Flush fixed ticks and preserve the runtime observer's phase and sequence.
   * Transport requests are shown once and leave the test clock running. */
  const advance = (run: TestRun, time: number) => {
    if (current.current !== run) return
    try {
      const pad = readPad(pollGamepad(run.input, window.navigator), run.snapshot.scope)
      const count = run.clock.advance(Math.max(0, time - run.time))
      run.time = time
      run.input.takePause(run.tick)
      for (let step = 0; step < count; step++) run.input.sample(++run.tick)
      const device = run.input.activeDevice
      const motion = run.input.movement
      const movement = formatGameInputVector(motion.x, motion.y)
      const prior = run.snapshot
      if (run.dirty || device !== prior.device || movement !== prior.movement || pad?.connection !== prior.pad?.connection
        || pad?.raw !== prior.pad?.raw || pad?.calibrated !== prior.pad?.calibrated) {
        run.snapshot = { ...prior, tick: run.tick, rows: run.dirty ? run.rows.slice() : prior.rows, movement, device, pad }
        run.dirty = false
        setView(run.snapshot)
      }
      run.frame = window.requestAnimationFrame(now => advance(run, now))
    } catch (reason) {
      stop('Capture stopped.', reason instanceof Error ? reason.message : 'Input could not be sampled.')
    }
  }

  /** Pin one immutable map and profile. The initial standard-pad poll waits for
   * browser permission and the owner's neutral/rearm behavior. */
  const start = (scope: GameInputTestScope) => {
    if (current.current) return
    const started = window.performance.now()
    const run: TestRun = {
      input: new GameInput(scope.sideScroller, scope.map), clock: new GameClock(), rows: [],
      frame: 0, tick: 0, time: started, dirty: false,
      snapshot: { running: true, scope, status: 'Capturing input.', tick: 0, rows: [], movement: '0, 0' },
    }
    run.input.setObserver(row => {
      if (run.rows.length === TRACE_LIMIT) run.rows.shift()
      run.rows.push(row)
      run.dirty = true
    }, () => window.performance.now() - started)
    current.current = run
    setView(run.snapshot)
    run.frame = window.requestAnimationFrame(time => advance(run, time))
  }

  /** Clear diagnostics without discarding the runtime owner's held inputs. */
  const clearTrace = () => {
    const run = current.current
    if (run) {
      run.rows.length = 0
      run.dirty = false
      run.snapshot = { ...run.snapshot, rows: [] }
    }
    setView(previous => previous && { ...previous, rows: [] })
  }

  /** Access the admitted input owner only while the tester has a capture. */
  const activeInput = () => current.current?.input

  return { view, start, stop, clearTrace, activeInput }
}
