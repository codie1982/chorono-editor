import { createEvaluatedWorldMatrixResolver } from '../geometry/evaluatedWorldMatrix'
import { evaluateStrands } from '../rig2d/strand2d/frame'
import { applyPivotLinks, type RigGoalOverrides } from '../rig2d/frame'
import { evaluateRigFrame, localizeRigGoals } from '../rig2d/evaluateRigFrame'
import type { IKDiagnostics } from '../rig2d/diagnostics'
import type { ChronoScene } from '../types'
import { evaluateTimelines, mergeOverrides, type OverrideMap } from '../evaluator'
import { applyParamBindingsToOverrides, buildParamValues, type ParamValueMap } from './paramResolver'
import { evaluateBindings } from './bindingEvaluator'
import { propertyExpressionEvaluator, type ExpressionClock, type SceneDriverResult } from '../expression/properties/evaluatePropertyExpressions'
import { modelContentClock, modelParameterFrame } from '../model3d/animation/modelContentClock'
import { modelContentFrame } from '../model3d/animation/modelClipFrame'

export interface SceneFrameOptions extends Omit<ExpressionClock, 'globalTimeMs'> {
  /** Stateful host's already evaluated SM/timeline map; never ticked again. */
  readonly baseOverrides?: OverrideMap
  /** Transient authored drag channels take precedence over animation before IK. */
  readonly rigDragOverrides?: Map<string, number>
  /** Actor-local goals consumed by the solver, separate from authored layer properties. */
  readonly rigGoalOverrides?: RigGoalOverrides
  /** Host-resolved parameter frame. Defaults are used only when absent. */
  readonly paramValues?: ParamValueMap
}
export interface SceneFrameResult extends SceneDriverResult {
  readonly strandPoses?:readonly import('../rig2d/strand2d/types').StrandPose[]
  readonly strandIssues?:readonly import('../rig2d/strand2d/types').StrandIssue[]
  readonly footContacts?:readonly import('../rig2d/contact2d/types').FootContactState[]
  readonly contactIssues?:readonly import('../rig2d/contact2d/types').FootContactIssue[]
  readonly ikDiagnostics: IKDiagnostics
  readonly paramValues: ParamValueMap
  /** Pre-solve channels after contact goals/pelvis, for constraint orchestration. */
  readonly rigConstraintOverrides:OverrideMap
  /** Authored local channels before contact, pivot links and IK. Borrowed. */
  readonly rigSourceOverrides: OverrideMap
  readonly wireSourceOverrides: OverrideMap
}

/** Deterministic shared scene-property frame in composition milliseconds.
 * Order: timelines/host base → owner-local model clips → parameter bindings →
 * linear bindings → jointly planned Wire/live-expression drivers → rigid pivot links and two-bone IK. Does not advance a clock, SM or event
 * queue and never writes source/history. Hosts own any stateful base/parameters;
 * offline renderer/export uses explicit time and authored defaults. */
function evaluateAuthoredFrame(scene: ChronoScene, timeMs: number, options: SceneFrameOptions = {}): SceneFrameResult {
  const base = modelContentFrame(scene, timeMs, options.baseOverrides ?? evaluateTimelines(scene.timelines, timeMs, options.externalTime))
  const paramValues = options.paramValues ?? buildParamValues(scene.parameters ?? [], new Map())
  const parameters = applyParamBindingsToOverrides(scene.layers, paramValues, modelContentClock(scene, timeMs, base))
  const bindings = evaluateBindings(scene.bindings ?? [], parameters, paramValues, scene)
  const evaluated = propertyExpressionEvaluator.evaluate(scene, bindings, paramValues, { ...options, globalTimeMs: timeMs })
  const source = modelParameterFrame(scene, evaluated.overrides)
  const rigSourceOverrides = options.rigDragOverrides?.size ? mergeOverrides(source, options.rigDragOverrides) : source
  const rig = evaluateRigFrame(scene, timeMs, rigSourceOverrides, options.rigGoalOverrides)
  return { ...evaluated, ...rig, rigSourceOverrides,
    wireSourceOverrides: bindings, paramValues }
}

/** Shared frame plus deterministic bone/skin secondary motion. Authored input
 * history is evaluated without recursively invoking strands or ticking host
 * clocks. This preserves the ordinary no-strand return contract/map identity. */
export function evaluateSceneFrame(scene:ChronoScene,timeMs:number,options:SceneFrameOptions={}):SceneFrameResult {
  const frame=evaluateAuthoredFrame(scene,timeMs,options)
  if(!scene.layers.some(l=>l.strand2d?.enabled))return frame
  const secondary=evaluateStrands(scene,timeMs,frame.overrides,t=>evaluateAuthoredFrame(scene,t).overrides)
  const input=new Map(frame.rigConstraintOverrides)
  for(const id of Array.from(secondary.fixed))for(const field of ['x','y','rotationDeg']){const key='layers.'+id+'.transform.'+field;input.set(key,secondary.overrides.get(key)!)}
  const world=createEvaluatedWorldMatrixResolver(scene,timeMs,frame.overrides)
  return {...frame,overrides:secondary.fixed.size?applyPivotLinks(scene.layers,input,undefined,id=>{const parent=scene.layers.find(l=>l.id===id);return !!parent&&Math.abs(world(parent).determinant())<1e-9},secondary.fixed,
    localizeRigGoals(scene,timeMs,input,options.rigGoalOverrides)):frame.overrides,
    strandPoses:secondary.poses,strandIssues:secondary.issues}
}
