import type { ChronoScene } from '@/lib/types'
import type { GameAnimationSampler } from '../animation/contracts'
import { prepareGameAssemblyMotion, type GameAssemblyMotion } from '../assembly/gameAssemblyMotion'
import { GameBehaviorCompileError, type BoundGameBehavior } from '../behavior/compiler'
import { gameBehaviorReachableData } from '../behavior/dataPins'
import type { GameBehaviorPoints } from '../behavior/evaluateData'
import type { GameBehaviorExecutable } from '../behavior/engine'
import type { GameHandPoseSampler } from '../behavior/handPoseSampler'
import { gameBehaviorReachableInstructions, type GameBehaviorProgram } from '../behavior/program'
import { isGameBehaviorIKRead } from '../behavior/types'
import { gameTransformMatrix } from '../project'
import type { GameProjectSourceV1, Level } from '../types'
import { GAME_STEP_HZ } from './GameClock'
import { GameIKCommandError, type GameWorldAnimations } from './GameWorldAnimations'
import type { GameActorFrame } from './prepareLevel'

/** Own the simulation-clock sampler and stable source references for one Level.
 * Socket reads use the post-movement game poses and sample the pinned player
 * composition at most once per fixed tick with no rendering or media handles.
 * A bound Animation Controller lends its committed pose to the hand query. */
export class GameBehaviorSpatial {
  private readonly scene?: ChronoScene
  private readonly layers?: ReadonlySet<string>
  private sampler?: GameHandPoseSampler
  private sampledTick = -1
  private sampleFailure?: Error

  constructor(readonly motion: GameAssemblyMotion, private readonly playerIndex: number,
    private readonly compositionId: string | undefined, private readonly initialActors: readonly GameActorFrame[],
    private readonly samplesPlayer: boolean, private readonly executable?: GameBehaviorExecutable,
    private readonly animator?: GameAnimationSampler, private readonly animations?: GameWorldAnimations) {
    this.scene = compositionId ? executable?.compositionSources?.get(compositionId) : undefined
    if (this.scene) this.layers = new Set(this.scene.layers.map(layer => layer.id))
  }

  /** Validate only reachable instructions of a concrete graph binding. Reload
   * uses the same check against the originally admitted composition and hinges. */
  assertBinding(entityId: string, program: GameBehaviorProgram): void {
    if (program.version !== 2) return
    const compositionId = this.initialActors.find(actor => actor.id === entityId)?.compositionId ?? null
    const ops = gameBehaviorReachableInstructions(program, compositionId)
    const hinge = ops.find(pc => program.instructions[pc].type === 'moveHinge')
    if (hinge !== undefined && (!this.motion.hinge(entityId) || ops.some(pc => program.instructions[pc].type === 'moveDoor'))) {
      throw new GameBehaviorCompileError(program.id, 'Move Hinge needs an admitted Construction hinge and one motion owner.', program.nodeIds[hinge])
    }
    for (const pc of ops) {
      const node = program.instructions[pc]
      if (node.type !== 'setIKTarget' && node.type !== 'clearIKTarget') continue
      try {
        if (!this.animations) throw new Error('A prepared Game IK Controller is required.')
        this.animations.prepareIK(node.actorId ?? entityId, node.type === 'clearIKTarget',
          node.type === 'setIKTarget' ? node.target : undefined, node.chainId)
      } catch (cause) {
        throw new GameBehaviorCompileError(program.id, (cause as Error).message, program.nodeIds[pc], cause instanceof GameIKCommandError ? cause.pinId : 'target')
      }
    }
    for (const pc of gameBehaviorReachableData(program, compositionId)) {
      const node = program.dataNodes[pc]
      if (node.type === 'handPoint') {
        if (!this.samplesPlayer && !this.animator) throw new GameBehaviorCompileError(program.id, 'Restart Play to admit a new Hand Point source.', program.dataNodeIds[pc])
        if (this.compositionId !== node.compositionId || !this.layers?.has(node.layerId)) {
          throw new GameBehaviorCompileError(program.id, 'Hand Point needs a saved layer from the active Player’s linked 2D composition.', program.dataNodeIds[pc], 'layerId')
        }
        if (!this.animator && (this.scene?.stateMachines?.length || this.scene?.triggers?.length)) {
          throw new GameBehaviorCompileError(program.id, 'Hand Point currently samples 2D timelines and IK. Compositions with State Machines or Triggers require the shared Game Animation Controller.', program.dataNodeIds[pc], 'compositionId')
        }
        if (!this.animator && !this.executable?.createHandSampler) throw new GameBehaviorCompileError(program.id, 'The host cannot sample the active Player’s linked 2D composition.', program.dataNodeIds[pc])
      }
      if (node.type === 'gripPoint' && !this.motion.pointForMember(entityId, node.memberId, 0, 0, this.initialActors)) {
        throw new GameBehaviorCompileError(program.id, 'Grip Point needs a member of this Actor’s placed Assembly.', program.dataNodeIds[pc], 'memberId')
      }
      if (isGameBehaviorIKRead(node)) {
        try {
          if (!this.animations) throw new GameIKCommandError('A prepared Game IK Controller is required.', 'actorId')
          this.animations.assertIKRead(node.actorId ?? entityId, node.chainId)
        } catch (cause) {
          throw new GameBehaviorCompileError(program.id, (cause as Error).message, program.dataNodeIds[pc],
            cause instanceof GameIKCommandError ? cause.pinId : undefined)
        }
      }
    }
  }

  /** Borrow points from one fixed tick. The renderer's centered composition
   * convention is applied before the Game Actor's world transform. */
  points(tick: number, actors: readonly GameActorFrame[]): GameBehaviorPoints {
    if (!this.animator && this.samplesPlayer && this.scene) this.sample(tick, this.scene)
    let ikReads: Map<string, ReturnType<GameWorldAnimations['readIK']>> | undefined
    return {
      hand: (compositionId, layerId, point) => {
        const player = actors[this.playerIndex]
        if (this.sampleFailure) throw this.sampleFailure
        if (!player || player.compositionId !== compositionId) throw new Error('The player hand source is unavailable.')
        if (this.animator && player.animation?.tick === tick) {
          return gameTransformMatrix(player).applyToPoint(this.animator.point(player.animation, layerId, point))
        }
        if (!this.sampler) throw new Error('The player hand pose is unavailable.')
        return gameTransformMatrix(player).applyToPoint(this.sampler.point(layerId, point))
      },
      grip: (actorId, memberId, point, angle) => {
        const result = this.motion.pointForMember(actorId, memberId, point.x, point.y, actors, angle)
        if (!result) throw new Error('The placed Actor’s grip member is unavailable.')
        return result
      },
      ik: (actorId, chainId, output) => {
        if (!this.animations) throw new Error('A prepared Game IK Controller is required.')
        const key = JSON.stringify([actorId, chainId])
        const reads = ikReads ??= new Map()
        let pose = reads.get(key)
        if (!pose) {
          pose = this.animations.readIK(tick, actors, actorId, chainId)
          reads.set(key, pose)
        }
        if (output === 'ikTipPosition') return pose.tip
        if (output === 'ikTargetActive') return !!pose.target
        if (!pose.target) throw new Error('The selected IK chain has no active Game target. Check IK Target Active before reading distance.')
        const distance = Math.hypot(pose.target.x - pose.tip.x, pose.target.y - pose.tip.y)
        if (!Number.isFinite(distance)) throw new Error('The sampled IK target distance is not finite.')
        return distance
      },
    }
  }

  /** Sample the tick-zero pose and each subsequent admitted physics tick. */
  private sample(tick: number, scene: ChronoScene): void {
    try {
      this.sampler ??= this.executable!.createHandSampler!(scene)
      for (let step = this.sampledTick + 1; step <= tick; step++) {
        this.sampler.sample(step * 1000 / GAME_STEP_HZ)
      }
      this.sampleFailure = undefined
    } catch (cause) { this.sampleFailure = cause instanceof Error ? cause : new Error(String(cause)) }
    this.sampledTick = tick
  }

  /** Release a headless player when the Level leaves the runtime. */
  dispose(): void { this.sampler?.dispose(); this.sampler = undefined }
}

/** Build a single detached spatial lease for bindings that use v2. The
 * resolved Level already includes the chosen spawn and world-space Actor poses. */
export function prepareGameBehaviorSpatial(source: GameProjectSourceV1, authored: Level, resolved: Level,
  bindings: ReadonlyMap<string, BoundGameBehavior>, executable?: GameBehaviorExecutable,
  animations?: GameWorldAnimations): GameBehaviorSpatial {
  const hingeRoots = new Set<string>()
  const hingeNodes = new Map<string, { graphId: string; nodeId: string }>()
  const compositions = new Map(resolved.entities.map(entity => [entity.id,
    entity.components.find(component => component.type === 'visual2d')?.compositionId]))
  let samplesPlayer = false
  for (const [entityId, { graph }] of Array.from(bindings)) {
    if (graph.version !== 2) continue
    const compositionId = compositions.get(entityId) ?? null
    samplesPlayer ||= gameBehaviorReachableData(graph, compositionId).some(pc => graph.dataNodes[pc].type === 'handPoint')
    const pc = gameBehaviorReachableInstructions(graph, compositionId).find(address => graph.instructions[address].type === 'moveHinge')
    if (pc !== undefined) {
      hingeRoots.add(entityId)
      hingeNodes.set(entityId, { graphId: graph.id, nodeId: graph.nodeIds[pc] })
    }
  }
  const motion = prepareGameAssemblyMotion(source, authored, resolved, hingeRoots, (entityId, error) => {
    const node = hingeNodes.get(entityId)!
    throw new GameBehaviorCompileError(node.graphId, error.message, node.nodeId)
  })
  const playerIndex = resolved.entities.findIndex(entity => entity.components.some(component => component.type === 'player2d'))
  const player = resolved.entities[playerIndex]
  const compositionId = player?.components.find(component => component.type === 'visual2d')?.compositionId
  const spatial = new GameBehaviorSpatial(motion, playerIndex, compositionId, resolved.entities.map(entity => ({ ...entity.transform,
    id: entity.id, name: entity.name, compositionId: compositions.get(entity.id), isPlayer: false })), samplesPlayer, executable,
  player && animations?.samplerFor(player.id), animations)
  for (const [entityId, { graph }] of Array.from(bindings)) spatial.assertBinding(entityId, graph)
  return spatial
}
