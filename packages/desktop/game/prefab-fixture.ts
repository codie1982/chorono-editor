import { emptyScene } from '../../../src/lib/defaults'
import { initHistory } from '../../../src/lib/editor/history'
import { makeSessionProject } from '../../../src/lib/editor/session/SessionProject'
import type { GameBehaviorGraph } from '../../../src/lib/game/behavior/types'
import { DEFAULT_GAME_SETTINGS } from '../../../src/lib/game/setup/gameSettings'
import type { GameProjectSourceV1, SceneEntity } from '../../../src/lib/game/types'

/** Seed ordinary Actors and an existing graph so the native smoke can focus
 * on Prefab authoring. The nested sensor's graph references one member and
 * one outside Actor. Their different identities make remap behavior measurable. */
export function makePrefabEditorFixture() {
  const ids = { game: 'prefab-smoke', level: 'prefab-stage', root: 'blueprint-rig', plate: 'relay-plate',
    sensor: 'relay-sensor', outside: 'external-switch', graph: 'relay-checks', insideNode: 'check-relay',
    outsideNode: 'check-external' }
  const pose = { rotation: 0, scaleX: 1, scaleY: 1 }
  const entities: SceneEntity[] = [
    { id: ids.root, name: 'Relay Rig', transform: { ...pose, x: 120, y: 155 }, components: [
      { id: 'rig-shape', type: 'shape2d', kind: 'rectangle', width: 82, height: 104, color: '#263d70' },
    ] },
    { id: ids.plate, name: 'Relay plate', parentId: ids.root, transform: { ...pose, x: 0, y: -14 }, components: [
      { id: 'plate-shape', type: 'shape2d', kind: 'rectangle', width: 48, height: 24, color: '#62a8ff' },
      { id: 'plate-box', type: 'boxCollider2d', width: 48, height: 24 },
    ] },
    { id: ids.sensor, name: 'Relay sensor', parentId: ids.plate, transform: { ...pose, x: 0, y: 42 }, components: [
      { id: 'sensor-shape', type: 'shape2d', kind: 'ellipse', width: 18, height: 18, color: '#e9b364' },
      { id: 'sensor-area', type: 'trigger2d', width: 34, height: 22, priority: 1 },
    ] },
    { id: ids.outside, name: 'External switch', transform: { ...pose, x: 620, y: 100 }, components: [
      { id: 'external-shape', type: 'shape2d', kind: 'ellipse', width: 52, height: 52, color: '#63c69f' },
    ] },
  ]
  const graph: GameBehaviorGraph = { id: ids.graph, name: 'Relay checks', version: 1, entries: { interact: ids.insideNode }, nodes: [
    { id: ids.insideNode, type: 'branchSwitch', switchId: ids.plate, ifTrue: ids.outsideNode, ifFalse: ids.outsideNode },
    { id: ids.outsideNode, type: 'branchSwitch', switchId: ids.outside, ifTrue: 'relay-hint' },
    { id: 'relay-hint', type: 'hint', text: 'Relay ready.' },
  ] }
  const present: GameProjectSourceV1 = { version: 1, definitions: [], behaviorGraphs: [graph],
    games: [{ id: ids.game, name: 'Prefab acceptance', entryLevelId: ids.level, levelIds: [ids.level],
      settings: { ...DEFAULT_GAME_SETTINGS, display: { width: 720, height: 400, scaling: 'fit' } } }],
    levels: [{ id: ids.level, name: 'Prefab verification', width: 720, height: 400, profile: '2d', entities, exits: [], spawns: [],
      behaviors: [{ entityId: ids.sensor, graphId: ids.graph }] }],
  }
  const scene = emptyScene()
  const history = { ...initHistory(scene),
    gameWorkspace: { activeGameId: ids.game, activeLevelId: ids.level, present, past: [], future: [] } }
  return { portable: makeSessionProject(history, ids.game), ids }
}
