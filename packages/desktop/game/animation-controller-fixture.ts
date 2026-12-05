import { initHistory } from '../../../src/lib/editor/history'
import { dispatchGameCommand, makeGameCommand, selectGameLevel } from '../../../src/lib/editor/session/GameWorkspace'
import { makeSessionProject } from '../../../src/lib/editor/session/SessionProject'
import { makeGameAnimationFixture } from '../../../src/lib/game/runtime/__tests__/gameAnimationFixture'
import { makeGameSpeedBlendFixture } from '../../../src/lib/game/runtime/__tests__/gameSpeedBlendFixture'
import type { ChronoScene } from '../../../src/lib/types'

/** Use the runtime test's real source with an unbound Player and a bound
 * stationary Actor. A second color marks the static local pose so the native
 * canvas test can distinguish animation from movement of the whole Actor. */
export function makeAnimationControllerEditorFixture() {
  const { project, scene, ids } = makeGameAnimationFixture(false)
  const marker = scene.layers[0]
  const anchor = { ...marker, id: 'pose-anchor', name: 'Local pose anchor',
    transform: { ...marker.transform, y: 28 }, style: { fill: { type: 'solid' as const, color: '#29bfe8' } } }
  const authored = { ...scene, layers: [...scene.layers, anchor] }
  const alternateId = 'alternate-animation-source'
  const alternateName = 'Alternate animation source'
  const alternateMachine = scene.stateMachines!.find(machine => machine.id === ids.machine)!
  const alternate: ChronoScene = { ...authored, composition: { ...authored.composition, id: alternateName },
    parameters: [{ id: 'run-default', name: 'Run by default', type: 'boolean', defaultValue: true }],
    stateMachines: [{ ...alternateMachine, transitions: alternateMachine.transitions.map((transition, index) => ({ ...transition,
      guard: { param: 'run-default', op: '==', value: index === 0 } })) }] }
  const initial = { ...initHistory(authored), workspace2D: { activeId: ids.composition, scenes: [
    { id: ids.composition }, { id: alternateId, history: initHistory(alternate) },
  ] } }
  const seeded = dispatchGameCommand(initial, makeGameCommand('Prepare Animation Controller fixture', () => project))
  return { project: makeSessionProject(selectGameLevel(seeded, ids.level), 'animation-controller-acceptance'),
    ids: { ...ids, alternateId, alternateName } }
}

/** Start with an ordinary bound state. A fixed blue marker shows the local
 * origin, so the packaged player smoke can distinguish blend from movement. */
export function makeSpeedBlendEditorFixture() {
  const { project, scene, ids, unblended } = makeGameSpeedBlendFixture()
  const [marker] = scene.layers
  const anchor = { ...marker, id: 'gait-anchor', name: 'Gait origin',
    transform: { ...marker.transform, y: 29 }, style: { fill: { type: 'solid' as const, color: '#29bfe8' } } }
  const authored = { ...scene, layers: [marker, anchor], stateMachines: [unblended] }
  const initial = { ...initHistory(authored), workspace2D: { activeId: ids.composition, scenes: [{ id: ids.composition }] } }
  const seeded = dispatchGameCommand(initial, makeGameCommand('Prepare Speed Blend fixture', () => project))
  return { project: makeSessionProject(selectGameLevel(seeded, ids.level), 'speed-blend-acceptance'), ids }
}
