import { GameIKPlayback, type ResolvedGameIKPoint } from '../ik/GameIKPlayback'
import { resolveGameIKTargetActor } from '../ik/ikTargets'
import { gameIKBindings, type GameIKTarget } from '../ik/types'
import type { RigGoal } from '../../rig2d/frame'
import { resolveGameAnimationBinding } from '../animation/animationBinding'
import { appendGameAnimationEvents, type GameAnimationSampler, type GameAnimationEvent } from '../animation/contracts'
import { GameTimelineEventPlayback } from '../animation/timelineEventPlayback'
import type { BoundGameBehavior } from '../behavior/compiler'
import type { GameBehaviorExecutable } from '../behavior/engine'
import type { Level } from '../types'
import { gameTransformMatrix } from '../project'
import { GAME_STEP_HZ } from './GameClock'
import type { GameActorFrame } from './prepareLevel'

/** Identifies the operand that could not bind in the resolved Level. */
export class GameIKCommandError extends Error {
  constructor(message: string, readonly pinId: 'actorId' | 'chainId') { super(message) }
}

interface BoundAnimator {
  readonly index: number
  readonly actorId: string
  readonly sampler: GameAnimationSampler
  readonly ik: ReadonlyMap<string, GameIKPlayback>
}

/** Own one lease per resolved Actor. Physics supplies the resulting velocity
 * in design units per second. The snapshot borrows a detached evaluated pose
 * for behavior sockets and both presentation hosts at the committed tick. */
export class GameWorldAnimations {
  private readonly indices: ReadonlyMap<string, number>

  constructor(private readonly leases: ReadonlyMap<string, BoundAnimator>, private readonly level: Pick<Level, 'entities'> = { entities: [] },
    private readonly markerClocks: ReadonlyMap<number, GameTimelineEventPlayback> = new Map()) {
    this.indices = new Map(level.entities.map((actor, index) => [actor.id, index]))
  }

  /** Admit a command against detached Level identities. Commit and solving
   * are separate so a rejected invocation cannot leave a partial goal. */
  prepareIK(actorId: string, clear: boolean, override?: GameIKTarget, chainId?: string): (tick: number) => void {
    const playback = this.requireIK(actorId, chainId)
    const goal = clear ? undefined : this.resolvePoint(override ?? playback.binding.target)
    return tick => playback.change(tick, goal)
  }

  /** Validate a read using the same implicit single-chain rule as Set and Clear. */
  assertIKRead(actorId: string, chainId?: string): void {
    this.requireIK(actorId, chainId)
    if (!this.leases.get(actorId)?.sampler.ikTip) {
      throw new GameIKCommandError(`Actor "${actorId}" cannot sample an IK tip on this Game host.`, 'chainId')
    }
  }

  /** Resolve the displayed tip and unblended target in Level design units.
   * Pose and goal both belong to the requested committed, post-physics tick. */
  readIK(tick: number, actors: readonly GameActorFrame[], actorId: string, chainId?: string) {
    const playback = this.requireIK(actorId, chainId)
    const lease = this.leases.get(actorId)!
    const actor = actors[lease.index]
    const sample = actor.animation
    if (!sample || sample.tick !== tick) throw new Error('The selected IK chain has no pose for this simulation tick.')
    const { sampler } = lease
    if (!sampler.ikTip) throw new Error('This Game host cannot sample the selected IK tip.')
    const tip = gameTransformMatrix(actor).applyToPoint(sampler.ikTip(sample, playback.binding.chain.upperId))
    if (!Number.isFinite(tip.x) || !Number.isFinite(tip.y)) throw new Error('The sampled IK tip is not finite.')
    return { tip, target: playback.sampledTarget(tick) }
  }

  /** Select a pinned, configured chain and preserve the diagnostic operand. */
  private requireIK(actorId: string, chainId?: string): GameIKPlayback {
    const chains = this.leases.get(actorId)?.ik
    if (!chains?.size) throw new GameIKCommandError(`Actor "${actorId}" needs a configured 2D IK Controller.`, 'actorId')
    if (!chainId && chains.size > 1) throw new GameIKCommandError(`Choose an IK Chain for Actor "${actorId}".`, 'chainId')
    const playback = chainId ? chains.get(chainId) : chains.values().next().value
    if (!playback) throw new GameIKCommandError(`IK chain "${chainId}" is not configured on Actor "${actorId}".`, 'chainId')
    return playback
  }

  /** Resolve point operands once, using the same identity contract as IK Editor. */
  private resolvePoint(target: GameIKTarget): ResolvedGameIKPoint {
    if (target.kind === 'world') return { point: { ...target.point } }
    const actor = resolveGameIKTargetActor(this.level, target)!
    return { index: this.indices.get(actor.id)!, offset: { ...target.offset } }
  }

  /** Read a bound sampler without handing out its mutable playback state. */
  samplerFor(actorId: string): GameAnimationSampler | undefined { return this.leases.get(actorId)?.sampler }

  /** Sample in Level Actor order, keeping existing frames for actors without a
   * controller. Sort-independent immutable event payloads retain Actor identity. */
  sample(tick: number, actors: readonly GameActorFrame[], events: GameAnimationEvent[],
    previous?: readonly GameActorFrame[]): readonly GameActorFrame[] {
    const result = this.leases.size ? actors.slice() : undefined
    this.leases.forEach(({ index, actorId, sampler, ik }) => {
      const actor = actors[index]
      const before = previous?.[index]
      const dx = before ? actor.x - before.x : 0
      const dy = before ? actor.y - before.y : 0
      const grounded = actor.grounded
      const speed = (grounded === undefined ? Math.hypot(dx, dy) : Math.abs(dx)) * GAME_STEP_HZ
      let goals: Map<string, RigGoal> | undefined
      ik.forEach((playback, chainId) => {
        const goal = playback.sample(tick, actor, actors)
        if (goal) (goals ??= new Map()).set(chainId, goal)
      })
      const animation = sampler.sample(tick, speed, grounded, goals)
      result![index] = { ...actor, animation }
      appendGameAnimationEvents(events, actorId, animation)
    })
    this.markerClocks.forEach((clock, index) => clock.sample(tick, events, result?.[index].animation))
    return result ?? actors
  }

  /** Release the fixed-tick adapters with the Level world lease. */
  dispose(): void { this.leases.forEach(({ sampler }) => sampler.dispose()) }
}

/** Admit every effective controller before a session owns its world. Missing
 * capabilities point to the authored Actor and its concrete controller field. */
export function prepareGameWorldAnimations(level: Level, executable?: GameBehaviorExecutable,
  behaviors?: ReadonlyMap<string, BoundGameBehavior>): GameWorldAnimations | undefined {
  const leases = new Map<string, BoundAnimator>()
  const markerClocks = new Map<number, GameTimelineEventPlayback>()
  const owner = new GameWorldAnimations(leases, level, markerClocks)
  try {
    level.entities.forEach((actor, index) => {
      const binding = actor.components.find(component => component.type === 'animationController2d')
      const rigs = gameIKBindings(actor.components.find(component => component.type === 'ikController2d'))
      const visual = actor.components.find(component => component.type === 'visual2d')
      const routes = behaviors?.get(actor.id)?.graph.animationEvents?.filter(route => route.compositionId === visual?.compositionId)
      if (!binding && !rigs.length && !routes?.length) return
      const scene = visual && executable?.compositionSources?.get(visual.compositionId)
      const context = `${level.name}/${actor.name}/${rigs.length ? 'IK Controller' : binding ? 'Animation Controller' : 'Timeline Events'}`
      if (!scene) throw new Error(`${context}: link an available 2D visual composition.`)
      try {
        const resolved = binding && resolveGameAnimationBinding(scene, binding)
        if (routes?.length) markerClocks.set(index, new GameTimelineEventPlayback(actor.id, visual.compositionId, scene, routes, resolved?.machine))
        if (!binding && !rigs.length) return
        if (!executable?.createAnimator) throw new Error('This Game host cannot sample the linked controller.')
        const ik = new Map<string, GameIKPlayback>()
        for (const rig of rigs) {
          if (visual.compositionId !== rig.compositionId || visual.sourceLayerId || visual.sprite || visual.model || visual.emitterLayerId) {
            throw new Error('The rig must belong to the Actor’s complete linked 2D composition.')
          }
          resolveGameIKTargetActor(level, rig.target)
          ik.set(rig.chain.upperId, new GameIKPlayback(rig, scene.composition.width, scene.composition.height))
        }
        const sampler = executable.createAnimator(scene, resolved, rigs.map(rig => rig.chain))
        leases.set(actor.id, { index, actorId: actor.id, sampler, ik })
      } catch (cause) {
        throw new Error(`${context}: ${(cause as Error).message}`)
      }
    })
    return leases.size || markerClocks.size ? owner : undefined
  } catch (cause) { owner.dispose(); throw cause }
}
