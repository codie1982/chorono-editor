import { initHistory } from '../../../src/lib/editor/history'
import { dispatchGameCommand, makeGameCommand, selectGameLevel } from '../../../src/lib/editor/session/GameWorkspace'
import { makeSessionProject } from '../../../src/lib/editor/session/SessionProject'
import { makeGameIKFixture, makeGameMultiIKFixture } from '../../../src/lib/game/runtime/__tests__/gameIKFixture'

/** Put both independent rigs in the same project. Interact is left free so
 * the native smoke can author the explicit world position through Visual Code. */
export function makeIKTargetsEditorFixture() {
  const { project, scenes, graph } = makeGameIKFixture()
  const initial = { ...initHistory(scenes.get('arm-rig')!), workspace2D: { activeId: 'arm-rig', scenes: [
    { id: 'arm-rig' }, { id: 'leg-rig', history: initHistory(scenes.get('leg-rig')!) },
  ] } }
  const { interact: _interact, ...entries } = graph.entries
  const source = { ...project, behaviorGraphs: [{ ...graph, entries, nodes: graph.nodes.filter(node => node.id !== 'plant-world') }] }
  const seeded = dispatchGameCommand(initial, makeGameCommand('Prepare IK target fixture', () => source))
  return makeSessionProject(selectGameLevel(seeded, 'level'), 'ik-target-acceptance')
}


/** Use one source rig and leave both bindings and graph chain selections
 * for the native authoring smoke to commit through normal controls. */
export function makeMultiIKEditorFixture() {
  const { project, scene, graph, compositionId } = makeGameMultiIKFixture()
  const [level] = project.levels
  const source = { ...project, levels: [{ ...level, entities: level.entities.map(actor => actor.id !== 'courier' ? actor : {
    ...actor, components: actor.components.filter(component => component.type !== 'ikController2d'),
  }) }], behaviorGraphs: [{ ...graph, nodes: graph.nodes.map(node => ({ ...node, chainId: undefined })) }] }
  const initial = { ...initHistory(scene), workspace2D: { activeId: compositionId, scenes: [{ id: compositionId }] } }
  const seeded = dispatchGameCommand(initial, makeGameCommand('Prepare multi-chain IK fixture', () => source))
  return makeSessionProject(selectGameLevel(seeded, level.id), 'multi-ik-editor-acceptance')
}
