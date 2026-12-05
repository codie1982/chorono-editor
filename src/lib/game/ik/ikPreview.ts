import { evaluateTimelines } from '../../evaluator'
import { distance, type Vec2 } from '../../geometry/CoordinateSystem'
import type { Matrix2D } from '../../geometry/Matrix2D'
import { evaluateSceneFrame } from '../../runtime/evaluateSceneFrame'
import type { RigGoal, RigGoalOverrides } from '../../rig2d/frame'
import type { ChronoScene } from '../../types'
import { resolveGameIKChain } from './ikBinding'
import { resolveGameIKTargetActor } from './ikTargets'
import type { Level } from '../types'
import { gameWorldMatrices } from '../project'
import type { GameIKChainRef, GameIKTarget } from './types'

/** Resolve the Actor canvas and Assembly member independently in level space.
 * The composition's midpoint sits at the Actor origin, as in Game Scene. */
export function gameIKPreviewSpace(level: Level, actorId: string, scene: ChronoScene) {
  const matrices = gameWorldMatrices(level)
  const actor = matrices.get(actorId)
  if (!actor) throw new Error('The Actor is no longer in this level.')
  const compositionToWorld = actor.translate(-scene.composition.width / 2, -scene.composition.height / 2)
  const worldToComposition = compositionToWorld.invert()
  return { compositionToWorld, worldToComposition, matrices }
}

/** Borrow the target's current authored matrix and return its chosen point in
 * composition coordinates. Assembly edit poses have already been published. */
export function gameIKPreviewTarget(level: Level, space: ReturnType<typeof gameIKPreviewSpace>, target: GameIKTarget): Vec2 {
  const point = target.kind === 'world' ? target.point
    : space.matrices.get(resolveGameIKTargetActor(level, target)!.id)!.applyToPoint(target.offset)
  return space.worldToComposition.applyToPoint(point)
}

/** Evaluate the selected clip at explicit local milliseconds. Convert a
 * composition point through the fully evaluated parent before the shared IK
 * pass. Neither the source's goal layer nor another Actor's frame is changed. */
export function sampleGameIKPreview(scene: ChronoScene, chain: GameIKChainRef, target: Vec2 | undefined,
  weight: number, timeMs: number, timelineId: string, compositionToWorld: Matrix2D, otherGoals?: RigGoalOverrides) {
  const { upper } = resolveGameIKChain(scene, chain)
  const clip = scene.timelines.find(timeline => timeline.id === timelineId)
  const baseOverrides = clip ? evaluateTimelines([clip], timeMs, { timelineId, localTimeMs: timeMs }) : new Map()
  const goals = new Map<string, RigGoal>(otherGoals)
  if (target) goals.set(upper.id, { point: target, weight, space: 'composition' })
  const frame = evaluateSceneFrame(scene, timeMs, { baseOverrides, rigGoalOverrides: goals })
  const diagnostic = frame.ikDiagnostics.get(upper.id)
  const worldDistance = diagnostic && diagnostic.status !== 'inactive' ? distance(
    compositionToWorld.applyToPoint(diagnostic.composition.tip), compositionToWorld.applyToPoint(diagnostic.composition.target)) : undefined
  return { diagnostic, diagnostics: frame.ikDiagnostics, worldDistance, sample: { timeMs, overrides: frame.overrides, paramValues: frame.paramValues } }
}
