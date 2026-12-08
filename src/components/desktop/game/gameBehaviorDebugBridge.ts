'use client'

import { useSyncExternalStore } from 'react'
import { GameBehaviorCompileError } from '@/lib/game/behavior/compiler'
import type { GameBehaviorBreakpoint, GameBehaviorDebugger, GameBehaviorDebugVisit } from '@/lib/game/behavior/debugger'
import type { GameBehaviorFlowRequest, GameBehaviorGraph } from '@/lib/game/behavior/types'
import type { GameFrame } from '@/lib/game/runtime'

export type GamePreviewMode = 'stopped' | 'playing' | 'paused'
export type GameDebugTransportAction = 'pause' | 'resume' | 'step' | 'stop'

type AppliedReload = { readonly graphId: string; readonly tick: number; readonly revision: string }
type ReloadResult = { readonly kind: 'applied' } & AppliedReload
  | { readonly kind: 'rejected'; readonly graphId: string; readonly message: string; readonly nodeId?: string }

export interface GameBehaviorDebugView {
  readonly mode: GamePreviewMode
  readonly menuOpen: boolean
  readonly tick: number
  readonly levelId?: string
  readonly worldGeneration: number
  readonly actors: GameFrame['actors']
  readonly animationEvents?: GameFrame['animationEvents']
  readonly flowRequests?: readonly GameBehaviorFlowRequest[]
  readonly health?: number
  readonly hit?: GameBehaviorDebugVisit
  readonly traceEnabled: boolean
  readonly breakpoints: readonly GameBehaviorBreakpoint[]
  readonly rows: readonly GameBehaviorDebugVisit[]
  readonly dropped: number
  readonly reload?: ReloadResult
}

const initialView: GameBehaviorDebugView = Object.freeze({ mode: 'stopped', menuOpen: false, tick: 0, worldGeneration: 0,
  actors: [], traceEnabled: false, breakpoints: [], rows: [], dropped: 0 })
const ignoreSubscription = () => () => undefined

interface DebugHost {
  transport(action: GameDebugTransportAction): void
  reload(graph: GameBehaviorGraph): AppliedReload
  revision(graphId: string): string | undefined
  releaseInput?(): void
}

/** Connect one document's Visual Code window to its current preview world.
 * Breakpoint preferences live outside source history. Trace and reload results
 * belong to the attached world and clear with its lifetime. The bridge only
 * publishes committed frames and cannot drive time without the preview host. */
export class GameBehaviorDebugBridge {
  private view = initialView
  private runtime?: GameBehaviorDebugger
  private host?: DebugHost
  private readonly listeners = new Set<() => void>()

  readonly getSnapshot = () => this.view
  readonly getMode = () => this.view.mode

  /** Subscribe to detached view changes without re-rendering the workspace. */
  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  /** Register the transport run by the viewport. Older cleanup cannot remove a new owner. */
  connect(host: DebugHost): () => void {
    this.host = host
    return () => { if (this.host === host) this.host = undefined }
  }

  /** Attach the current world's capture and apply any prearmed breakpoints. */
  attach(runtime: GameBehaviorDebugger, levelId: string, frame: GameFrame, mode: GamePreviewMode): void {
    this.runtime = runtime
    this.view = { ...this.view, levelId, worldGeneration: this.view.worldGeneration + 1, rows: initialView.rows,
      dropped: 0, reload: undefined, animationEvents: undefined, flowRequests: undefined }
    this.configure()
    this.publish(frame, mode, { attached: true })
  }

  /** Publish one safe runtime snapshot and the host's Pause screen state.
   * Quiet presentation frames with the same tick and debug state leave
   * subscribers alone. A frame can be republished after the host opens a menu. */
  publish(frame: GameFrame, mode: GamePreviewMode, { attached = false, menuOpen = false } = {}): void {
    if (!this.runtime) return
    const { rows, dropped } = this.runtime.snapshot()
    const lastFlowTick = this.view.flowRequests?.at(-1)?.tick ?? -1
    // The world publishes one accepted request per tick. A presentation or a
    // subsequent transport update can deliver that same committed event again.
    const requests: GameBehaviorFlowRequest[] = []
    if (this.view.traceEnabled) {
      for (const event of frame.behaviorEvents) {
        if (event.kind === 'flowRequest' && event.tick > lastFlowTick) requests.push(event)
      }
    }
    if (!attached && frame.tick === this.view.tick && mode === this.view.mode && menuOpen === this.view.menuOpen && rows === this.view.rows
      && frame.breakpoint === this.view.hit && dropped === this.view.dropped && !requests.length) return
    const animationEvents = frame.animationEvents?.length && (attached || frame.tick > this.view.tick)
      ? [...this.view.animationEvents ?? [], ...frame.animationEvents].slice(-128) : this.view.animationEvents
    const flowRequests = requests.length ? [...this.view.flowRequests ?? [], ...requests].slice(-128) : this.view.flowRequests
    this.update({ ...this.view, mode, menuOpen, tick: frame.tick, actors: frame.actors, health: frame.health, hit: frame.breakpoint,
      rows, dropped, animationEvents, flowRequests })
  }

  /** Drop the world data, retaining the document's capture and breakpoint settings for the next Play. */
  clear(): void {
    this.runtime = undefined
    const { traceEnabled, breakpoints, worldGeneration } = this.view
    this.update({ ...initialView, traceEnabled, breakpoints, worldGeneration })
  }

  /** Enable capture independently of breakpoints. An inactive trace never affects tick execution. */
  setTrace(enabled: boolean): void {
    if (enabled === this.view.traceEnabled) return
    this.view = { ...this.view, traceEnabled: enabled }
    this.configure()
    this.notify()
  }

  /** Toggle an authored node or a Level-scoped Actor's instance of it. */
  toggleBreakpoint(point: GameBehaviorBreakpoint): void {
    const matches = (candidate: GameBehaviorBreakpoint) => candidate.graphId === point.graphId && candidate.nodeId === point.nodeId
      && candidate.entityId === point.entityId && candidate.levelId === point.levelId
    const breakpoints = this.view.breakpoints.some(matches) ? this.view.breakpoints.filter(candidate => !matches(candidate))
      : [...this.view.breakpoints, { ...point }]
    this.view = { ...this.view, breakpoints }
    this.configure()
    this.notify()
  }

  /** Dispatch through the same host that handles the ordinary Play controls. */
  transport(action: GameDebugTransportAction): void { this.host?.transport(action) }

  /** A native dock may detach a focused viewport without sending a blur event. */
  readonly releaseInput = () => this.host?.releaseInput?.()

  /** Read the active world's compiled program revision for a source graph. */
  revision(graphId: string): string | undefined { return this.host?.revision(graphId) }

  /** Synchronously admit a candidate at the paused world boundary. A rejected
   * candidate is diagnostic only and leaves the previous program live. */
  reload(graph: GameBehaviorGraph): void {
    let reload: ReloadResult
    try {
      if (!this.host || this.view.mode !== 'paused') throw new Error('Pause Play before reloading a graph.')
      reload = { kind: 'applied', ...this.host.reload(graph) }
    } catch (error) {
      reload = { kind: 'rejected', graphId: graph.id, message: error instanceof Error ? error.message : String(error),
        nodeId: error instanceof GameBehaviorCompileError ? error.nodeId : undefined }
    }
    this.update({ ...this.view, reload })
  }

  /** Limit instance breakpoints to the world that owns the Actor. */
  private configure(): void {
    this.runtime?.configure({ trace: this.view.traceEnabled,
      breakpoints: this.view.breakpoints.filter(point => !point.levelId || point.levelId === this.view.levelId) })
  }

  private update(view: GameBehaviorDebugView): void { this.view = view; this.notify() }
  private notify(): void { this.listeners.forEach(listener => listener()) }
}

/** Observe live proof data only in debug-facing controls. */
export function useGameBehaviorDebug(bridge?: GameBehaviorDebugBridge): GameBehaviorDebugView {
  return useSyncExternalStore(bridge?.subscribe ?? ignoreSubscription, bridge?.getSnapshot ?? (() => initialView), () => initialView)
}
