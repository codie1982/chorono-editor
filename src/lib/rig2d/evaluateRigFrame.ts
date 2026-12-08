import type { ChronoScene } from '../types'
import type { OverrideMap } from '../evaluator'
import { distance } from '../geometry/CoordinateSystem'
import { createEvaluatedWorldMatrixResolver } from '../geometry/evaluatedWorldMatrix'
import type { Matrix2D } from '../geometry/Matrix2D'
import { LayerIndex } from '../scene/LayerIndex'
import { applyPivotLinks, type RigGoalOverrides } from './frame'
import { evaluateFootContacts } from './contact2d/frame'
import type { FootContactState,FootContactIssue } from './contact2d/types'
import { EMPTY_IK_DIAGNOSTICS, type IKDiagnostic, type IKDiagnostics, type IKMeasurement, type LocalIKDiagnostic } from './diagnostics'

/** Map the solved chain through its parent. Anisotropic scale requires measuring
 * the projected endpoints in composition pixels, independent of viewport zoom. */
function project(local: IKMeasurement, parent: Matrix2D): IKMeasurement {
  const tip = parent.applyToPoint(local.tip), target = parent.applyToPoint(local.target)
  return { shoulder: parent.applyToPoint(local.shoulder), elbow: parent.applyToPoint(local.elbow),
    tip, target, distance: distance(tip, target) }
}

/** Express composition-space goals relative to the animated parent at this
 * constraint pass. Singular parents are diagnosed by the solver. */
export function localizeRigGoals(scene: ChronoScene, timeMs: number, base: OverrideMap, goals?: RigGoalOverrides): RigGoalOverrides | undefined {
  if (!goals || !Array.from(goals.values()).some(goal => goal.space === 'composition')) return goals
  const layers = new LayerIndex(scene.layers)
  const matrix = createEvaluatedWorldMatrixResolver(scene, timeMs, base, layers)
  return new Map(Array.from(goals, ([id, goal]) => {
    const parentId = layers.get(id)?.parentId
    const parent = parentId && layers.get(parentId)
    if (goal.space !== 'composition' || !parent) return [id, goal]
    const basis = matrix(parent)
    return [id, { ...goal, point: Math.abs(basis.determinant()) < 1e-9 ? goal.point : basis.invert().applyToPoint(goal.point) }]
  }))
}

/** Evaluate constraints once from pre-rig overrides. Project diagnostics after
 * every link has settled, since an ancestor can itself be driven by another rig.
 * All results belong to this frame. A rig-free scene borrows its original map. */
export function evaluateRigFrame(scene: ChronoScene, timeMs: number, base: OverrideMap, goals?: RigGoalOverrides):
  { overrides: OverrideMap; rigConstraintOverrides:OverrideMap; ikDiagnostics: IKDiagnostics; footContacts?:readonly FootContactState[];contactIssues?:readonly FootContactIssue[] } {
  let measurements: Map<string, LocalIKDiagnostic> | undefined
  let index: LayerIndex | undefined
  let baseMatrix: ReturnType<typeof createEvaluatedWorldMatrixResolver> | undefined
  const solve = (input:OverrideMap) => applyPivotLinks(scene.layers, input, (owner, state) => {
    (measurements ??= new Map()).set(owner.id, state)
  }, parentId => {
    index ??= new LayerIndex(scene.layers)
    const parent = index.get(parentId)
    if (!parent) return true
    // Links change translation and rotation only. The determinant is therefore
    // already final even for a parent whose own IK has yet to run.
    baseMatrix ??= createEvaluatedWorldMatrixResolver(scene, timeMs, base, index)
    return Math.abs(baseMatrix(parent).determinant()) < 1e-9
  }, undefined, localizeRigGoals(scene, timeMs, input, goals))
  const ordinary=solve(base)
  const contact=scene.layers.some(l=>l.footContact2d)?evaluateFootContacts(scene,timeMs,base,ordinary):undefined
  if(contact?.overrides!==undefined&&contact.overrides!==base)measurements=undefined
  const rigConstraintOverrides=contact?.overrides??base
  const overrides=contact&&contact.overrides!==base?solve(contact.overrides):ordinary
  const contacts=contact?{footContacts:contact.states,contactIssues:contact.issues}:{}
  if (!measurements) return { overrides, rigConstraintOverrides, ikDiagnostics: EMPTY_IK_DIAGNOSTICS,...contacts }
  index ??= new LayerIndex(scene.layers)
  const worldMatrix = createEvaluatedWorldMatrixResolver(scene, timeMs, overrides, index)
  const diagnostics = new Map<string, IKDiagnostic>()
  for (const [upperId, state] of Array.from(measurements)) {
    const upper = index.get(upperId)!
    const { lowerId, targetId } = upper.twoBoneIK2d!
    const ids = { upperId, lowerId, targetId }
    if (state.status === 'inactive') diagnostics.set(upperId, { ...ids, ...state })
    else {
      const parent = upper.parentId && index.get(upper.parentId)
      const parentBasis = parent ? worldMatrix(parent) : undefined
      diagnostics.set(upperId, { ...ids, ...state, parentBasis, composition: parentBasis ? project(state.local, parentBasis) : state.local })
    }
  }
  return { overrides, rigConstraintOverrides, ikDiagnostics: diagnostics,...contacts }
}
