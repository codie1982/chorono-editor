'use client'

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import { createGameActorAnimator } from '@/lib/game/animation/GameActorAnimator'
import { appendGameAnimationEvents, type GameAnimationControllerSource, type GameAnimationEvent,
  type GameAnimationFrameSample, type GameAnimationSampler } from '@/lib/game/animation/contracts'
import { GameClock } from '@/lib/game/runtime/GameClock'
import type { ChronoScene } from '@/lib/types'

/** An animation preview runs the real Actor sampler on its own tick clock.
 * Preview speed, paused pose and trace are temporary and never enter history. */
export function useGameAnimationPreview(dialog: RefObject<HTMLDialogElement>, actorId: string,
  scene: ChronoScene, source: GameAnimationControllerSource | undefined, live: boolean) {
  const sampler = useRef<GameAnimationSampler>()
  const last = useRef<GameAnimationFrameSample>()
  const speedAtTick = useRef(0)
  const groundedAtTick = useRef<boolean>()
  const [sample, setSample] = useState<GameAnimationFrameSample>()
  const [trace, setTrace] = useState<readonly GameAnimationEvent[]>([])
  const [speed, setSpeed] = useState(0)
  const [grounded, setGrounded] = useState<boolean>()
  const [running, setRunning] = useState(false)
  const [issue, setIssue] = useState<string>()
  const [state, selectState] = useState<string>()
  const [revision, resetRevision] = useState(0)

  /** Commit every admitted preview tick and capture its semantic events in order. */
  const advance = useCallback((steps: number) => {
    if (!sampler.current || steps < 1) return
    const events: GameAnimationEvent[] = []
    try {
      for (let index = 0; index < steps; index += 1) {
        const frame = sampler.current.sample((last.current?.tick ?? -1) + 1, speedAtTick.current, groundedAtTick.current)
        last.current = frame
        appendGameAnimationEvents(events, actorId, frame)
      }
      setSample(last.current)
      if (events.length) setTrace(previous => [...previous, ...events].slice(-128))
    } catch (cause) {
      setIssue(cause instanceof Error ? cause.message : String(cause))
      setRunning(false)
    }
  }, [actorId])

  useEffect(() => {
    setRunning(false)
    setTrace([])
    setSample(undefined)
    setIssue(undefined)
    last.current = undefined
    if (!source || live) return
    const machine = state && source.machine.states.some(item => item.id === state)
      ? { ...source.machine, initialStateId: state, transitions: [] } : source.machine
    try {
      const active = createGameActorAnimator(scene, { ...source, machine })
      sampler.current = active
      advance(1)
      return () => { sampler.current = undefined; active.dispose() }
    } catch (cause) { setIssue(cause instanceof Error ? cause.message : String(cause)) }
  }, [scene, source, live, state, revision, advance])

  useEffect(() => {
    if (!running || live) return
    const owner = dialog.current?.ownerDocument.defaultView
    if (!owner) return
    const clock = new GameClock()
    let previous: number | undefined
    let requestId: number
    const draw = (now: number) => {
      if (previous !== undefined) advance(clock.advance(now - previous))
      previous = now
      requestId = owner.requestAnimationFrame(draw)
    }
    requestId = owner.requestAnimationFrame(draw)
    return () => owner.cancelAnimationFrame(requestId)
  }, [running, live, advance, dialog])

  return {
    sample, trace, speed, grounded, running, issue, state,
    setSpeed(next: number) { speedAtTick.current = next; setSpeed(next) },
    setGrounded(next: boolean) { groundedAtTick.current = next; setGrounded(next) },
    toggle() { if (sampler.current && !live && !issue) setRunning(current => !current) },
    step() { if (!running && !live && !issue) advance(1) },
    reset(nextState?: string) {
      selectState(nextState)
      resetRevision(current => current + 1)
      if (!nextState) {
        speedAtTick.current = 0
        groundedAtTick.current = undefined
        setSpeed(0)
        setGrounded(undefined)
      }
    },
  }
}
