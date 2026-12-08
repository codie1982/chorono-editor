import { gameIKBindings } from '../../game/ik/types'
import type { ChronoScene } from '../../types'
import { resolveGameAnimationBinding } from '../../game/animation/animationBinding'
import { gameTimelineRouteIssue } from '../../game/animation/timelineEventPlayback'
import { gameVisualLinkKey, gameVisualLinkOptions, gameVisualLinkUses } from '../../game/gameVisualLinks'
import { resolveGameComponents } from '../../game/project'
import type { GameAnimationBinding, GameComponent, GameProjectSourceV1 } from '../../game/types'
import { gameUiScreenParameterCandidates } from '../../game/ui-screen/binding'
import type { GameHudCompositionLink } from '../../game/ui-screen/types'
import { resolveGameIKChain } from '../../game/ik/ikBinding'

/** A revision may change artwork, curves and graphs. The selected file must
 * retain existing clip and machine identities and cannot break a live Game
 * link. A preexisting broken link stays editable and can be repaired by import. */
export function assertCompositionReimportLinks(previous: ChronoScene, candidate: ChronoScene,
  project: GameProjectSourceV1 | null | undefined, id: string): void {
  requireRetainedIds(previous.timelines, candidate.timelines, 'Timeline')
  requireRetainedIds(previous.stateMachines ?? [], candidate.stateMachines ?? [], 'State Machine')
  if (!project) return
  const used = gameVisualLinkUses(project).filter(({ link }) => 'compositionId' in link && link.compositionId === id)
  const visualKeys = (scene: ChronoScene) => new Set(gameVisualLinkOptions({ assets: [] }, new Map([[id, scene]]))
    .map(({ link }) => gameVisualLinkKey(link)))
  if (used.length) {
    const before = visualKeys(previous), after = visualKeys(candidate)
    for (const { link, name } of used) {
      const key = gameVisualLinkKey(link)
      if (before.has(key) && !after.has(key)) {
        throw new Error(`"${name}" uses a 2D source removed by this revision (${'layerId' in link ? link.layerId : id}).`)
      }
    }
  }

  const checkController = (name: string, components: readonly GameComponent[]) => {
    const visual = components.find(component => component.type === 'visual2d')
    const controller = components.find(component => component.type === 'animationController2d')
    const ik = components.find(component => component.type === 'ikController2d')
    if (visual?.compositionId === id) for (const binding of gameIKBindings(ik)) {
      if (binding.compositionId !== id) continue
      try { resolveGameIKChain(previous, binding.chain) }
      catch { continue /* An existing broken binding can be repaired. */ }
      try { resolveGameIKChain(candidate, binding.chain) }
      catch (error) { throw new Error(`"${name}" IK Controller: ${(error as Error).message}`) }
    }
    if (visual?.compositionId !== id || !controller) return
    if (!supportsController(previous, controller)) return
    try {
      const previousMachine = previous.stateMachines?.find(machine => machine.id === controller.stateMachineId)
      const { machine } = resolveGameAnimationBinding(candidate, controller)
      const removed = previousMachine?.states.find(state => state.speedBlend &&
        !machine.states.some(next => next.id === state.id && next.speedBlend))
      if (removed) throw new Error(`The replacement file is missing the Speed Blend in state "${removed.name}".`)
    }
    catch (error) { throw new Error(`"${name}" Animation Controller: ${(error as Error).message}`) }
  }
  const definitions = new Map(project.definitions.map(definition => [definition.id, definition]))
  for (const definition of project.definitions) {
    checkController(definition.name, definition.components)
    for (const member of definition.assembly?.members ?? []) checkController(member.name, member.components)
  }
  for (const flow of project.setupFlows ?? []) for (const member of flow.members) {
    checkController(`${flow.name} / ${member.name}`, member.components)
  }
  const graphs = new Map(project.behaviorGraphs?.map(graph => [graph.id, graph]))
  for (const level of project.levels) for (const actor of level.entities) {
    const components = resolveGameComponents(actor, actor.definitionId ? definitions.get(actor.definitionId) : undefined)
    checkController(actor.name, components)
    const visual = components.find(component => component.type === 'visual2d')
    if (visual?.compositionId !== id || visual.sprite || visual.model || visual.emitterLayerId) continue
    const graph = graphs.get(level.behaviors?.find(binding => binding.entityId === actor.id)?.graphId ?? '')
    const routes = graph?.animationEvents?.filter(route => route.compositionId === id) ?? []
    if (!routes.length) continue
    const machineId = components.find(component => component.type === 'animationController2d')?.stateMachineId
    const previousMachine = previous.stateMachines?.find(machine => machine.id === machineId)
    const candidateMachine = candidate.stateMachines?.find(machine => machine.id === machineId)
    for (const route of routes) {
      if (gameTimelineRouteIssue([route], previous, id, previousMachine)) continue
      const issue = gameTimelineRouteIssue([route], candidate, id, candidateMachine)
      if (issue) throw new Error(`"${actor.name}" Animation Events: ${issue}`)
    }
  }

  const numericIds = (scene: ChronoScene) => new Set(gameUiScreenParameterCandidates(scene).map(parameter => parameter.id))
  const before = numericIds(previous), after = numericIds(candidate)
  const checkUiBinding = (name: string, link?: GameHudCompositionLink) => {
    const parameter = link?.parameterBinding?.parameterId
    if (link?.compositionId === id && parameter && before.has(parameter) && !after.has(parameter)) {
      throw new Error(`"${name}" uses missing or incompatible 2D parameter "${parameter}".`)
    }
  }
  for (const game of project.games) checkUiBinding(game.name, game.settings?.hudComposition)
  for (const screen of project.uiScreens ?? []) for (const element of screen.elements) {
    if (element.kind === 'composition') checkUiBinding(element.name, element)
  }
}

/** Display the exact identity that needs to remain in the replacement file. */
function requireRetainedIds(previous: readonly { id: string }[], candidate: readonly { id: string }[], label: string): void {
  const ids = new Set(candidate.map(item => item.id))
  const missing = previous.find(item => !ids.has(item.id))
  if (missing) throw new Error(`The replacement file is missing ${label} "${missing.id}".`)
}

/** Draft or unsupported controllers were already unavailable in Game Play. */
function supportsController(scene: ChronoScene, binding: GameAnimationBinding): boolean {
  try { resolveGameAnimationBinding(scene, binding); return true }
  catch { return false }
}
