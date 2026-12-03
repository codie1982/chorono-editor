'use client'

import { useEffect, useRef, useState } from 'react'
import type { GameBehaviorEvent, GameFrame, GameSession } from '@/lib/game/runtime'

export type GamePreviewMode = 'stopped' | 'playing' | 'paused'
export type GamePreviewFactory = (levelId: string, start?: { spawnId?: string; health?: number; consumed?: readonly string[] }) => GameSession

interface BehaviorTrace {
  readonly event: GameBehaviorEvent
  readonly entityName: string
  readonly levelId: string
}

/** Own one disposable game session. Browser frames supply elapsed milliseconds to the session's clock. */
export function useGamePreview(onActiveChange: (active: boolean) => void) {
  const session = useRef<GameSession | null>(null)
  const factory = useRef<GamePreviewFactory>()
  const levelId = useRef<string>()
  const consumed = useRef(new Set<string>())
  const [mode, setMode] = useState<GamePreviewMode>('stopped')
  const [frame, setFrame] = useState<GameFrame>()
  const [lastEvent, setLastEvent] = useState<GameFrame['events'][number]>()
  const [trace, setTrace] = useState<readonly BehaviorTrace[]>([])
  const [error, setError] = useState<string>()
  const activeChange = useRef(onActiveChange)
  activeChange.current = onActiveChange

  /** Keep the most recent gameplay event visible even after later, quiet ticks. */
  const publish = (next: GameFrame) => {
    setFrame(next)
    const event = next.events.at(-1)
    if (event) setLastEvent(event)
    const currentLevelId = levelId.current
    if (next.behaviorEvents.length && currentLevelId) {
      const appended = next.behaviorEvents.map(behavior => ({ event: behavior,
        entityName: next.actors.find(actor => actor.id === behavior.entityId)?.name ?? behavior.entityId,
        levelId: currentLevelId,
      }))
      setTrace(current => [...current, ...appended].slice(-12))
    }
  }

  /** Tear down the existing session and release the source editor even after an initialization failure. */
  const stop = () => {
    session.current?.stop()
    session.current = null
    factory.current = undefined
    levelId.current = undefined
    consumed.current.clear()
    setFrame(undefined)
    setLastEvent(undefined)
    setTrace([])
    setMode('stopped')
    onActiveChange(false)
  }

  /** Report failure at the runtime boundary and restore the source view. */
  const fail = (reason: unknown) => {
    stop()
    setError(reason instanceof Error ? reason.message : String(reason))
  }

  /** Begin playback from a fresh validated level snapshot. */
  const start = (startLevelId: string, prepare: GamePreviewFactory) => {
    if (session.current) return
    try {
      const next = prepare(startLevelId)
      session.current = next
      factory.current = prepare
      levelId.current = startLevelId
      next.play()
      publish(next.frame)
      setError(undefined)
      setMode('playing')
      onActiveChange(true)
    } catch (reason) { fail(reason) }
  }

  /** Stage a requested level at its spawn. Retain the active world if staging fails. */
  const transition = (current: GameSession, running: boolean) => {
    const request = current.takeLevelRequest()
    const prepare = factory.current
    if (!request || !prepare) return
    current.consumedEntityIds.forEach(id => consumed.current.add(id))
    try {
      const next = prepare(request.levelId, { spawnId: request.spawnId, health: current.frame.health, consumed: Array.from(consumed.current) })
      if (running) next.play()
      session.current = next
      levelId.current = request.levelId
      current.stop()
      setLastEvent(undefined)
      publish(next.frame)
      setError(undefined)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  /** Freeze or resume the simulation while preserving its snapshot. */
  const pause = () => {
    const current = session.current
    if (!current) return
    current.pause()
    publish(current.frame)
    setMode('paused')
  }

  const resume = () => {
    session.current?.play()
    setMode('playing')
  }

  /** Execute exactly one fixed tick. Retain the paused transport state. */
  const step = () => {
    const current = session.current
    if (mode !== 'paused' || !current) return
    try { publish(current.step()); transition(current, false) } catch (reason) { fail(reason) }
  }

  useEffect(() => () => {
    if (!session.current) return
    session.current.stop()
    session.current = null
    activeChange.current(false)
  }, [])

  useEffect(() => {
    if (mode !== 'playing') return
    let previous: number | undefined
    let request: number
    const advance = (now: number) => {
      if (!session.current) return
      try {
        if (previous !== undefined) {
          const current = session.current
          publish(current.advance(now - previous))
          transition(current, true)
        }
        previous = now
        request = window.requestAnimationFrame(advance)
      } catch (reason) { fail(reason) }
    }
    const onVisibility = () => { if (document.hidden && session.current) pause() }
    document.addEventListener('visibilitychange', onVisibility)
    request = window.requestAnimationFrame(advance)
    return () => {
      window.cancelAnimationFrame(request)
      document.removeEventListener('visibilitychange', onVisibility)
    }
    // The workspace supplies a stable active-state setter. Each play starts a new elapsed-time baseline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, onActiveChange])

  return { session, mode, frame, lastEvent, trace, levelId: levelId.current, error, start, pause, resume, step, stop }
}
