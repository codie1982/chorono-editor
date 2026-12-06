'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { GameBehaviorCompileError, type GameLevelRequest, type GameOutcome } from '@/lib/game/behavior'
import { GameBehaviorDebugger } from '@/lib/game/behavior/debugger'
import { pollGamepad } from '@/lib/game/input/browserGamepad'
import type { GameInputTraceRow } from '@/lib/game/input/gameInputTrace'
import { allowsGameInputDevice, type GamePreviewInputSource } from '@/lib/game/input/inputPresentation'
import type { GameBehaviorEvent, GameFrame, GameSession } from '@/lib/game/runtime'
import type { GameCheckpointSnapshot } from '@/lib/game/save'
import { dispatchGameFlowTransport, type GameFlowTransportAction } from '@/lib/game/setup/gameFlowTransport'
import type { GameBehaviorDebugBridge, GamePreviewMode } from './gameBehaviorDebugBridge'

export type { GamePreviewMode } from './gameBehaviorDebugBridge'
import type { GameDataSnapshot } from '@/lib/game/data/gameData'

export type GamePreviewFactory = (levelId: string, start?: { spawnId?: string; health?: number; consumed?: readonly string[]; data?: GameDataSnapshot }) => GameSession
export interface GamePreviewEntry { session: GameSession; spawnId?: string; tick?: number; consumed?: readonly string[] }

/** The authored location reported when the preview host cannot admit an executable graph. */
export interface GameBehaviorPreviewIssue {
  readonly graphId: string
  readonly nodeId: string
  readonly levelId?: string
  readonly pinId?: string
  readonly message: string
}

/** Keep authored coordinates separate from text for localization and exact navigation. */
function previewFailure(reason: unknown, levelId?: string): { message: string; location?: GameBehaviorPreviewIssue } {
  const message = reason instanceof Error ? reason.message : String(reason)
  return reason instanceof GameBehaviorCompileError && reason.nodeId
    ? { message, location: { graphId: reason.graphId, nodeId: reason.nodeId, pinId: reason.pinId, levelId, message } }
    : { message }
}

interface BehaviorTrace {
  readonly event: GameBehaviorEvent
  readonly entityName: string
  readonly levelId: string
}

const emptyInputCapture = { focused: false, gamepadConnected: false }
const inputTraceLimit = 32

/** Own one disposable game session. Browser frames supply elapsed milliseconds to the session's clock. */
export function useGamePreview(onActiveChange: (active: boolean) => void, debug?: GameBehaviorDebugBridge, onReleaseInput?: () => void,
  viewport?: RefObject<HTMLElement>, inputSource: GamePreviewInputSource = 'auto', hasPauseScreen = false, deferTransitions = false) {
  const session = useRef<GameSession | null>(null)
  const factory = useRef<GamePreviewFactory>()
  const levelId = useRef<string>()
  const fromSavedEntry = useRef(false)
  const spawnId = useRef<string>()
  const elapsedTicks = useRef(0)
  const consumed = useRef(new Set<string>())
  const [mode, setMode] = useState<GamePreviewMode>('stopped')
  const [menuOpen, setMenuOpen] = useState(false)
  const [outcome, setOutcome] = useState<GameOutcome>()
  const result = useRef<GameOutcome>()
  const [pendingLevel, setPendingLevel] = useState<GameLevelRequest>()
  const pending = useRef<{ request: GameLevelRequest; session: GameSession; running: boolean }>()
  const inMenu = useRef(false)
  const pauseAvailable = useRef(hasPauseScreen)
  pauseAvailable.current = hasPauseScreen
  const [frame, setFrame] = useState<GameFrame>()
  const [lastEvent, setLastEvent] = useState<GameFrame['events'][number]>()
  const [trace, setTrace] = useState<readonly BehaviorTrace[]>([])
  const [inputTrace, setInputTrace] = useState<readonly GameInputTraceRow[]>([])
  const [inputCapture, setInputCapture] = useState(emptyInputCapture)
  const inputCaptureRef = useRef(emptyInputCapture)
  const admittedSource = useRef(inputSource)
  const [failure, setFailure] = useState<ReturnType<typeof previewFailure>>()
  const debugHost = useRef<Parameters<GameBehaviorDebugBridge['connect']>[0]>()
  const activeChange = useRef(onActiveChange)
  activeChange.current = onActiveChange

  /** Reflect focus and the observed controller without publishing per-frame noise. */
  const publishInputCapture = (focused: boolean, gamepadConnected: boolean) => {
    const previous = inputCaptureRef.current
    if (previous.focused === focused && previous.gamepadConnected === gamepadConnected) return
    const next = { focused, gamepadConnected }
    inputCaptureRef.current = next
    setInputCapture(next)
  }

  /** Keep a bounded trace for the admitted world. Time is elapsed in the
   * viewport's clock domain, and the runtime supplies the applying tick. */
  const attachInputTrace = (current: GameSession) => {
    setInputTrace([])
    const clock = viewport?.current?.ownerDocument.defaultView?.performance ?? performance
    const startTime = clock.now()
    current.input.setObserver(row => {
      if (session.current === current) setInputTrace(rows => [...rows, row].slice(-inputTraceLimit))
    }, () => clock.now() - startTime)
  }

  /** Release both runtime holds and host pointer captures at an input boundary. */
  const clearInput = (reason?: string) => {
    session.current?.input.clear(reason)
    onReleaseInput?.()
  }

  useEffect(() => {
    if (admittedSource.current === inputSource) return
    admittedSource.current = inputSource
    clearInput('Preview input source changed')
    publishInputCapture(false, false)
    // Both callbacks read stable refs for the viewport's live session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputSource])

  /** Keep the most recent gameplay event visible even after later, quiet ticks. */
  const publish = (next: GameFrame) => {
    setFrame(next)
    debug?.publish(next, session.current?.isPaused ? 'paused' : 'playing', { menuOpen: inMenu.current })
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

  /** Attach an optional fresh capture to the committed world. Breakpoint
   * configuration belongs to the document and is copied into this world. */
  const attachDebugger = (next: GameSession, id: string) => {
    if (!debug) return
    const capture = new GameBehaviorDebugger()
    next.setBehaviorDebugger(capture)
    debug.attach(capture, id, next.frame, next.isPaused ? 'paused' : 'playing')
  }

  /** Tear down the existing session and release the source editor even after an initialization failure. */
  const stop = () => {
    session.current?.input.setObserver(undefined)
    session.current?.stop()
    onReleaseInput?.()
    session.current = null
    factory.current = undefined
    levelId.current = undefined
    fromSavedEntry.current = false
    result.current = undefined
    pending.current = undefined
    setOutcome(undefined)
    setPendingLevel(undefined)
    spawnId.current = undefined
    elapsedTicks.current = 0
    consumed.current.clear()
    debug?.clear()
    setFrame(undefined)
    setLastEvent(undefined)
    setTrace([])
    setInputTrace([])
    publishInputCapture(false, false)
    setMode('stopped')
    inMenu.current = false
    setMenuOpen(false)
    onActiveChange(false)
  }

  /** Report failure at the runtime boundary and restore the source view. */
  const fail = (reason: unknown, failedLevel = levelId.current) => {
    stop()
    setFailure(previewFailure(reason, failedLevel))
  }

  /** Admit a fresh entry or retry after Result. Keep the finished world if a
   * retry fails and use the entry factory to honor the authored spawn.
   */
  const start = (startLevelId: string, prepare: GamePreviewFactory, enter?: () => GamePreviewEntry, keepMenuOnFailure = false): boolean => {
    const previousWorld = session.current
    if (previousWorld && !result.current) return false
    let entry: GamePreviewEntry
    try {
      entry = enter ? enter() : { session: prepare(startLevelId) }
    } catch (reason) {
      if (keepMenuOnFailure || previousWorld) setFailure(previewFailure(reason, startLevelId))
      else fail(reason, startLevelId)
      return false
    }
    try {
      const next = entry.session
      next.play()
      previousWorld?.input.setObserver(undefined)
      previousWorld?.stop()
      session.current = next
      result.current = undefined
      setOutcome(undefined)
      onReleaseInput?.()
      factory.current = prepare
      levelId.current = startLevelId
      fromSavedEntry.current = enter !== undefined
      spawnId.current = entry.spawnId
      elapsedTicks.current = entry.tick ?? 0
      consumed.current = new Set(entry.consumed)
      attachInputTrace(next)
      attachDebugger(next, startLevelId)
      publish(next.frame)
      setFailure(undefined)
      setMode('playing')
      onActiveChange(true)
      return true
    } catch (reason) { fail(reason, startLevelId); return false }
  }

  /** Capture the current committed tick at its named spawn for preview-only storage. */
  const checkpoint = (gameId: string): GameCheckpointSnapshot | undefined => {
    const current = session.current
    const currentLevel = levelId.current
    const currentSpawn = spawnId.current
    if (!current || !currentLevel || !currentSpawn || !fromSavedEntry.current || pending.current || result.current) return
    return { version: 1, gameId, levelId: currentLevel, spawnId: currentSpawn, tick: elapsedTicks.current + current.frame.tick,
      progress: { health: current.frame.health ?? 100 }, consumed: Array.from(new Set(Array.from(consumed.current).concat(current.consumedEntityIds))) }
  }

  /** Admit a requested level at its spawn. Retain the active world if staging fails. */
  const enterLevel = (current: GameSession, request: GameLevelRequest, running: boolean) => {
    const prepare = factory.current
    if (!prepare || session.current !== current) return
    current.consumedEntityIds.forEach(id => consumed.current.add(id))
    try {
      const next = prepare(request.levelId, { spawnId: request.spawnId, health: current.frame.health, data: current.frame.data, consumed: Array.from(consumed.current) })
      if (running) next.play()
      session.current = next
      levelId.current = request.levelId
      spawnId.current = request.spawnId
      elapsedTicks.current += current.frame.tick
      current.input.setObserver(undefined)
      current.stop()
      onReleaseInput?.()
      attachInputTrace(next)
      attachDebugger(next, request.levelId)
      setLastEvent(undefined)
      setTrace([])
      publish(next.frame)
      setFailure(undefined)
    } catch (reason) {
      setFailure(previewFailure(reason, request.levelId))
    }
  }

  /** Present the destination at a complete tick before the host commits it. */
  const transition = (current: GameSession, running: boolean) => {
    const request = current.takeLevelRequest()
    if (!request) return
    if (!deferTransitions) { enterLevel(current, request, running); return }
    clearInput('Preparing next level')
    pending.current = { request, session: current, running }
    setPendingLevel(request)
  }

  /** Resolve or cancel only the still-pending request for this world. */
  const completeTransition = (admit: boolean) => {
    const next = pending.current
    if (!next) return
    pending.current = undefined
    setPendingLevel(undefined)
    if (admit) enterLevel(next.session, next.request, next.running && !next.session.isPaused)
  }

  /** Freeze or resume the simulation while preserving its snapshot. */
  const pause = (showMenu = false) => {
    const current = session.current
    if (!current || current.isPaused) return
    const inputViewport = viewport?.current
    const focused = inputViewport?.ownerDocument.activeElement
    if (focused?.matches('[data-gameplay-control]') && inputViewport?.contains(focused)) {
      inputViewport.focus({ preventScroll: true })
    }
    current.pause()
    inMenu.current = showMenu
    setMenuOpen(showMenu)
    onReleaseInput?.()
    publish(current.frame)
    setMode('paused')
  }

  const resume = () => {
    const current = session.current
    if (!current?.isPaused || pending.current || result.current) return
    if (current.input.map || inMenu.current) clearInput('Preview resumed')
    inMenu.current = false
    setMenuOpen(false)
    current.play()
    if (consumeBehaviorFlow(current, true)) return
    // A hit and a transition may commit on the same tick. The inspected
    // world stays active until transport explicitly allows its replacement.
    transition(current, true)
    const next = session.current
    if (next) {
      setFrame(next.frame)
      debug?.publish(next.frame, 'playing')
    }
    setMode('playing')
  }

  /** Author-facing UI actions and mapped Pause emit the same transport request. */
  const requestFlowAction = (action: GameFlowTransportAction) => {
    const current = session.current
    if (!current || pending.current || result.current) return false
    return dispatchGameFlowTransport(action, current.isPaused ? 'paused' : 'playing',
      { pause: () => pause(pauseAvailable.current), resume })
  }

  /** Apply the first committed request from the active world, after a
   * breakpoint has released its tick and before any level handoff. */
  const consumeBehaviorFlow = (current: GameSession, running: boolean): boolean => {
    if (session.current !== current) return false
    const request = current.takeFlowRequest()
    if (!request || request.tick !== current.frame.tick) return false
    if (request.action === 'pause') return running && requestFlowAction('pause')
    current.takeLevelRequest()
    result.current = request.outcome
    setOutcome(request.outcome)
    clearInput('Game finished')
    current.pause()
    publish(current.frame)
    setMode('paused')
    return true
  }

  /** Dispatch an authored Pause edge at the transport boundary. A frame that
   * changes transport does not begin a simulation tick. */
  const consumeInputPause = () => {
    const current = session.current
    if (!current?.input.takePause(current.frame.tick) || inMenu.current) return false
    return requestFlowAction(current.isPaused ? 'resume' : 'pause')
  }

  /** Execute exactly one fixed tick. Retain the paused transport state. */
  const step = () => {
    let current = session.current
    if (!current?.isPaused || inMenu.current || pending.current || result.current) return
    try {
      if (current.frame.flowRequest || current.frame.levelRequest) {
        current.step()
        if (consumeBehaviorFlow(current, false)) return
        transition(current, false)
        current = session.current
        if (!current || pending.current) return
      }
      publish(current.step())
      if (consumeBehaviorFlow(current, false)) return
      transition(current, false)
    } catch (reason) { fail(reason) }
  }

  debugHost.current = {
    transport(action) {
      if (action === 'pause') pause()
      else if (action === 'resume') resume()
      else if (action === 'step') step()
      else stop()
    },
    reload(graph) {
      const current = session.current
      if (!current?.isPaused) throw new Error('Pause Play before reloading a graph.')
      return current.reloadBehaviorGraph(graph)
    },
    revision: graphId => session.current?.behaviorGraphRevision(graphId),
    releaseInput() {
      if (!session.current) return
      clearInput('Input released by editor')
    },
  }
  useEffect(() => debug?.connect({
    transport: action => debugHost.current?.transport(action),
    reload: graph => {
      if (!debugHost.current) throw new Error('The Game preview is unavailable.')
      return debugHost.current.reload(graph)
    },
    revision: graphId => debugHost.current?.revision(graphId),
    releaseInput: () => debugHost.current?.releaseInput?.(),
  }), [debug])

  useEffect(() => () => {
    if (!session.current) return
    session.current.input.setObserver(undefined)
    session.current.stop()
    session.current = null
    debug?.clear()
    activeChange.current(false)
  }, [debug])

  useEffect(() => {
    if (mode === 'stopped' || menuOpen || pendingLevel || outcome) return
    const map = session.current?.input.map
    if (mode === 'paused' && (!map?.devices.gamepad || map.gamepad.buttons.pause === undefined)) return
    const owner = viewport?.current?.ownerDocument ?? document
    const view = owner.defaultView ?? window
    let previous: number | undefined
    let request: number
    const advance = (now: number) => {
      const current = session.current
      if (!current || pending.current || result.current) return
      try {
        const activeElement = owner.activeElement
        const ownsInput = !owner.hidden && owner.hasFocus() && !!activeElement && viewport?.current?.contains(activeElement) === true
        const allowGamepad = allowsGameInputDevice(admittedSource.current, 'gamepad', current.input.map, current.input.supportsJump)
        const report = pollGamepad(current.input, ownsInput && allowGamepad ? view.navigator : undefined, current.isPaused)
        publishInputCapture(ownsInput, !!report)
        if (consumeInputPause()) return
        if (!current.isPaused && previous !== undefined) {
          publish(current.advance(now - previous))
          if (current.isPaused) {
            onReleaseInput?.()
            setMode('paused')
            return
          }
          if (consumeBehaviorFlow(current, true)) return
          transition(current, true)
        }
        previous = now
        request = view.requestAnimationFrame(advance)
      } catch (reason) { fail(reason) }
    }
    const onVisibility = () => { if (owner.hidden && session.current?.isPaused === false) pause() }
    owner.addEventListener('visibilitychange', onVisibility)
    request = view.requestAnimationFrame(advance)
    return () => {
      view.cancelAnimationFrame(request)
      owner.removeEventListener('visibilitychange', onVisibility)
    }
    // The workspace supplies a stable active-state setter. Each play starts a new elapsed-time baseline.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, menuOpen, pendingLevel, outcome, onActiveChange, viewport])

  return { session, mode, menuOpen, outcome, pendingLevel, completeTransition, frame, lastEvent, trace, inputTrace, inputCapture, levelId: levelId.current, fromSavedEntry: fromSavedEntry.current,
    error: failure?.message, errorLocation: failure?.location, clearError: () => setFailure(undefined), start,
    canCheckpoint: fromSavedEntry.current && !!spawnId.current && !pendingLevel && !outcome, checkpoint, pause: () => pause(), requestFlowAction,
    resume, consumeInputPause, step, stop, releaseInput: clearInput }
}
