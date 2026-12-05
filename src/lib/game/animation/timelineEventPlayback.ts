import { computeTimelineCycleEnd, hasInfinitePlayback } from '../../timeline/playbackTime'
import type { ChronoScene, StateMachineDefinition, Timeline, TimelineEvent } from '../../types'
import { chronoStateTimelineIds } from '../../types/statemachine-chorono'
import type { GameTimelineEventRoute } from '../behavior/types'
import { GAME_STEP_HZ } from '../runtime/GameClock'
import type { GameAnimationEvent, GameAnimationFrameSample } from './contracts'

type SourceRoute = Readonly<Pick<GameTimelineEventRoute, 'compositionId' | 'timelineId' | 'eventId'>>
type PreparedRoute = Readonly<{ timeline: Timeline; event: TimelineEvent; ambient: boolean }>
type Occurrence = Readonly<{ route: PreparedRoute; offset: number }>

const stepMs = 1000 / GAME_STEP_HZ
const crossingEpsilon = 1e-9
const initialEdge = -2 * crossingEpsilon
const maxCrossingsPerTick = 256

/** Admit only the exact bound Event Track identities for this composition.
 * Controller-owned clips on another machine are intentionally inert. Plain
 * composition playback admits ambient tracks with its usual looping clock. */
function prepareRoutes(routes: readonly SourceRoute[], scene: ChronoScene, compositionId: string,
  machine?: StateMachineDefinition): PreparedRoute[] {
  const active = new Set(machine?.states.flatMap(chronoStateTimelineIds))
  const controlled = new Set((scene.stateMachines ?? []).flatMap(item => item.states.flatMap(chronoStateTimelineIds)))
  return routes.filter(route => route.compositionId === compositionId).map(route => {
    const target = `Timeline ${route.timelineId} · Event ${route.eventId}`
    const timelines = scene.timelines.filter(timeline => timeline.id === route.timelineId)
    const timeline = timelines[0]
    if (!timeline || timelines.length !== 1) throw new Error(`${target}: choose an existing unique 2D Timeline.`)
    const events = timeline.events?.filter(event => event.id === route.eventId) ?? []
    const event = events[0]
    if (!event || events.length !== 1) throw new Error(`${target}: choose an existing unique 2D Event Track marker.`)
    if (!Number.isFinite(timeline.durationMs) || timeline.durationMs <= 0 || (timeline.loopCount !== undefined
      && (!Number.isSafeInteger(timeline.loopCount) || timeline.loopCount < 0))
      || !Number.isFinite(computeTimelineCycleEnd(timeline))) {
      throw new Error(`${target}: the Timeline duration and repeat policy must be finite.`)
    }
    if (!Number.isFinite(event.timeMs) || event.timeMs < 0 || event.timeMs > timeline.durationMs) {
      throw new Error(`${target}: the Event time is outside the Timeline.`)
    }
    if (controlled.has(timeline.id) && !active.has(timeline.id)) {
      throw new Error(`${target}: select its 2D State Machine in Animation Controller.`)
    }
    if (!machine && Number.isFinite(scene.composition.durationMs) && scene.composition.durationMs > 0
      && event.timeMs > scene.composition.durationMs) {
      throw new Error(`${target}: the Event time is outside composition playback.`)
    }
    return { timeline, event, ambient: !active.has(timeline.id) }
  })
}

/** Read the same source-relative diagnostic used during Play and Build. */
export function gameTimelineRouteIssue(routes: readonly SourceRoute[], scene: ChronoScene, compositionId: string,
  machine?: StateMachineDefinition): string | undefined {
  try { prepareRoutes(routes, scene, compositionId, machine) }
  catch (cause) { return (cause as Error).message }
}

/** Emit forward-only crossings in (before, now], including time zero on
 * activation. Each ping-pong period has one forward leg and one silent return.
 * Epsilon makes equivalent millisecond boundaries stable under float rounding. */
function collectCrossings(route: PreparedRoute, before: number, now: number,
  output: (time: number) => void, movingBlend = false): void {
  if (now < 0 || now <= before) return
  const { timeline, event } = route
  const repeats = movingBlend || timeline.loop || timeline.pingPong || (timeline.loopCount ?? 0) > 0
  const period = timeline.durationMs * (timeline.pingPong && !movingBlend ? 2 : 1)
  const limit = movingBlend || hasInfinitePlayback([timeline]) ? Number.POSITIVE_INFINITY : Math.max(1, timeline.loopCount ?? 0) - 1
  const first = repeats ? Math.max(0, Math.floor((before + crossingEpsilon - event.timeMs) / period) + 1) : 0
  const last = repeats ? Math.min(limit, Math.floor((now + crossingEpsilon - event.timeMs) / period)) : 0
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first >= maxCrossingsPerTick) {
    throw new RangeError('The bound Timeline Event exceeds the fixed tick crossing budget.')
  }
  for (let loop = first; loop <= last; loop++) {
    const time = loop * period + event.timeMs
    if (before + crossingEpsilon < time && time <= now + crossingEpsilon) output(time)
  }
}

/** Match the ordinary Game visual player's composition wrap while preserving
 * each inner Timeline's repeat policy and never replaying a boundary twice. */
function collectCompositionCrossings(route: PreparedRoute, before: number, now: number, period: number,
  output: (time: number) => void): void {
  if (!Number.isFinite(period) || period <= 0) { collectCrossings(route, before, now, output); return }
  const first = Math.max(0, Math.floor((before + crossingEpsilon) / period))
  const last = Math.floor((now + crossingEpsilon) / period)
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last - first >= maxCrossingsPerTick) {
    throw new RangeError('The bound composition exceeds the fixed tick crossing budget.')
  }
  for (let cycle = first; cycle <= last; cycle++) {
    const offset = cycle * period
    collectCrossings(route, cycle === first ? before - offset : initialEdge, Math.min(period, now - offset), time => output(time + offset))
  }
}

/** One marker clock per Actor and world. The current committed controller
 * sample owns the active/dominant clip. Outgoing cross-fades contribute visuals
 * only. A fixed tick is observed once, and inspector or render seeks never call it. */
export class GameTimelineEventPlayback {
  private readonly routes: PreparedRoute[]
  private readonly states: ReadonlyMap<string, StateMachineDefinition['states'][number]>
  private previous?: GameAnimationFrameSample
  private previousActivationTick = 0
  private lastTick = 0

  constructor(private readonly actorId: string, private readonly compositionId: string, private readonly scene: ChronoScene,
    routes: readonly SourceRoute[], private readonly machine?: StateMachineDefinition) {
    this.routes = prepareRoutes(routes, scene, compositionId, machine)
    this.states = new Map(machine?.states.map(state => [state.id, state]))
  }

  /** Append only Game-bound crossings from this fixed tick in time/identity order. */
  sample(tick: number, events: GameAnimationEvent[], frame?: GameAnimationFrameSample): void {
    if (tick <= this.lastTick) return
    this.lastTick = tick
    const fresh = frame && this.previous?.activation !== frame.activation && (this.previous !== undefined || frame.activation !== 1)
    if (fresh) this.previousActivationTick = tick
    const occurrences: Occurrence[] = []
    const worldBefore = tick === 1 ? initialEdge : (tick - 1) * stepMs
    const worldNow = tick * stepMs
    const moving = frame?.speedBlend?.clips.some(clip => clip.timelineId === frame.clipId && clip.speed > 0)
    for (const route of this.routes) {
      if (!route.ambient && route.timeline.id !== frame?.clipId) continue
      const state = frame && this.states.get(frame.stateId)
      const clipMoves = !route.ambient && moving
      const age = (tick - this.previousActivationTick) * stepMs * (state?.speed ?? 1)
      const previousAge = (tick - 1 - this.previousActivationTick) * stepMs * (state?.speed ?? 1)
      const firstTick = fresh || tick === 1
      const crossedLoops = frame?.speedBlendLooped ? frame.speedBlendLooped.loop - frame.speedBlendLooped.previousLoop : 0
      const before = route.ambient ? worldBefore : firstTick ? initialEdge : clipMoves
        ? (this.previous?.speedBlend?.phase ?? 0) * route.timeline.durationMs : previousAge
      const now = route.ambient ? worldNow : clipMoves
        ? ((frame?.speedBlend?.phase ?? 0) + crossedLoops) * route.timeline.durationMs : age
      let lastCrossing = Number.NEGATIVE_INFINITY
      const push = (time: number) => {
        if (Math.abs(lastCrossing - time) <= crossingEpsilon) return
        lastCrossing = time
        if (occurrences.length >= maxCrossingsPerTick) throw new RangeError('The Actor exceeds the fixed tick Timeline Event budget.')
        occurrences.push({ route, offset: (time - before) / (now - before) })
      }
      if (!this.machine) collectCompositionCrossings(route, before, now, this.scene.composition.durationMs, push)
      else collectCrossings(route, before, now, push, clipMoves)
    }
    occurrences.sort((a, b) => a.offset - b.offset || orderId(a.route.timeline.id, b.route.timeline.id)
      || b.route.event.timeMs - a.route.event.timeMs || orderId(a.route.event.id, b.route.event.id))
    for (const { route: { timeline, event } } of occurrences) events.push({ type: 'timelineEvent', tick,
      actorId: this.actorId, compositionId: this.compositionId, timelineId: timeline.id, eventId: event.id,
      eventName: event.name, eventTimeMs: event.timeMs, activation: frame?.activation ?? 1,
      stateId: frame?.stateId ?? '', speed: frame?.speed ?? 0, clipTimeMs: event.timeMs,
      ...(frame?.grounded !== undefined && { grounded: frame.grounded }) })
    this.previous = frame
  }
}

/** Identifier order avoids host locale variation at tied event times. */
function orderId(a: string, b: string): number { return a === b ? 0 : a < b ? -1 : 1 }
