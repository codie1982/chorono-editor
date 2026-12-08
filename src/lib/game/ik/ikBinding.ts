import { hasInvalidPivotLink } from '../../rig2d/frame'
import type { ChronoScene, Layer } from '../../types'
import { resolveGameComponents } from '../project'
import type { GameProjectSourceV1, SceneEntity } from '../types'
import { resolveGameIKTargetActor } from './ikTargets'
import { gameIKBindingFields, gameIKBindings, isGameIKBindingList, type GameIKBinding, type GameIKChainRef } from './types'

/** Resolve the exact authored endpoints and let the rig owner admit its constraint graph. */
export function resolveGameIKChain(scene: ChronoScene, ref: GameIKChainRef) {
  const upper = scene.layers.find(layer => layer.id === ref.upperId)
  const ik = upper?.twoBoneIK2d
  const lower = scene.layers.find(layer => layer.id === ref.lowerId)
  const target = scene.layers.find(layer => layer.id === ref.targetId)
  if (!upper || !ik || !lower || !target || ik.lowerId !== ref.lowerId || ik.targetId !== ref.targetId
    || hasInvalidPivotLink(scene.layers, ref.upperId)) throw new Error(`2D IK chain "${ref.upperId}" is missing or incompatible.`)
  return { upper, lower, target, ik }
}

/** List only valid authored chains, ordered like the 2D source layers. */
export function gameIKChains(scene: ChronoScene) {
  const byId = new Map(scene.layers.map(layer => [layer.id, layer]))
  return scene.layers.flatMap((upper: Layer) => {
    const ik = upper.twoBoneIK2d
    if (!ik || hasInvalidPivotLink(scene.layers, upper.id)) return []
    const lower = byId.get(ik.lowerId), target = byId.get(ik.targetId)
    return lower && target ? [{ upper, lower, target, ik, ref: {
      upperId: upper.id, lowerId: lower.id, targetId: target.id,
    } }] : []
  })
}

/** Read the effective component and an uncropped 2D composition on the selected Actor. */
export function gameIKActorSource(project: GameProjectSourceV1, actor: SceneEntity) {
  const components = resolveGameComponents(actor, project.definitions.find(definition => definition.id === actor.definitionId))
  const visual = components.find(component => component.type === 'visual2d')
  const compositionId = visual && !visual.sourceLayerId && !visual.emitterLayerId && !visual.sprite && !visual.model
    ? visual.compositionId : undefined
  return { compositionId, controller: components.find(component => component.type === 'ikController2d') }
}

/** Apply a validated Actor-local override in one Game command. The captured
 * effective controller prevents an older dialog from replacing a newer edit. */
export function setGameIKBindings(project: GameProjectSourceV1, levelId: string, actorId: string, scene: ChronoScene,
  bindings: readonly GameIKBinding[], expected: ReturnType<typeof gameIKActorSource>['controller'], createId: () => string): GameProjectSourceV1 {
  const level = project.levels.find(item => item.id === levelId)
  const actor = level?.entities.find(item => item.id === actorId)
  if (!level || !actor) throw new Error('The Actor is no longer in this level.')
  const current = gameIKActorSource(project, actor)
  if (!current.compositionId || current.controller !== expected || bindings.some(binding => binding.compositionId !== current.compositionId)) {
    throw new Error('The Actor IK source changed. Reopen IK Editor.')
  }
  if (!isGameIKBindingList(bindings)) throw new Error('Invalid or duplicate 2D IK chain bindings.')
  for (const binding of bindings) {
    resolveGameIKChain(scene, binding.chain)
    resolveGameIKTargetActor(level, binding.target)
  }
  if (JSON.stringify(gameIKBindings(current.controller)) === JSON.stringify(bindings)) return project
  const component = { type: 'ikController2d' as const, id: current.controller?.id ?? createId(), ...gameIKBindingFields(bindings) }
  const components = [...actor.components.filter(item => item.type !== component.type), component]
  return { ...project, levels: project.levels.map(item => item === level
    ? { ...level, entities: level.entities.map(entity => entity === actor ? { ...actor, components } : entity) } : item) }
}
