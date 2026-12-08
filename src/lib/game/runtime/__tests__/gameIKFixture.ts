import { DEFAULT_TRANSFORM, emptyScene, newRectLayer } from '../../../defaults'
import { makePivotCommand } from '../../../rig2d/commands'
import type { ChronoScene } from '../../../types'
import type { GameBehaviorGraph } from '../../behavior/types'
import { gameIKChains } from '../../ik/ikBinding'
import type { GameIKBinding } from '../../ik/types'
import type { GameProjectSourceV1, SceneEntity } from '../../types'
import { DEFAULT_GAME_SETTINGS } from '../../setup/gameSettings'

const transform = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }

/** Author two perpendicular, asymmetric two-bone rigs. Each tip is a
 * linked layer that can be measured independently of the solver diagnostic. */
function rig(name: string, vertical: boolean, prefix = '', x = 0, y = 0): ChronoScene {
  const id = (layer: string) => prefix + layer
  const empty = emptyScene()
  const scene = { ...empty, composition: { ...empty.composition, id: name, width: 128, height: 128 },
    layers: [0, 20, 35, 35].map((position, index) => ({
      ...newRectLayer(), id: id(['upper', 'lower', 'source-goal', 'tip'][index]),
      name: index === 0 ? (vertical ? 'Thigh' : 'Upper arm') : index === 1 ? (vertical ? 'Shin' : 'Forearm')
        : index === 2 ? 'Authored target' : (vertical ? 'Toe' : 'Palm'),
      transform: { ...DEFAULT_TRANSFORM, x: 64 + x + (vertical ? 0 : position), y: 64 + y + (vertical ? position : 0) },
      size: { width: 7, height: 7 }, style: { fill: { type: 'solid' as const, color: index === 3 ? (vertical ? '#3ccad6' : '#fda74a') : '#709ac3' } },
    })),
  }
  const linked = makePivotCommand(scene, id('lower'), { kind: 'link', driverId: id('upper') }).execute(scene)
  const tipped = makePivotCommand(linked, id('tip'), { kind: 'link', driverId: id('lower') }).execute(linked)
  return makePivotCommand(tipped, id('upper'), { kind: 'ik', lowerId: id('lower'), targetId: id('source-goal') }).execute(tipped)
}

/** Independent reach and plant use cases. The graph belongs to a floor
 * sensor and can explicitly control either configured rigged Actor. */
export function makeGameIKFixture() {
  const hand = rig('Courier Arm', false), foot = rig('Courier Leg', true)
  const scenes = new Map([['arm-rig', hand], ['leg-rig', foot]])
  const common = { goalWeight: 1, blendInMs: 50, blendOutMs: 50, reachThreshold: 1 }
  const armBinding: GameIKBinding = { ...common, compositionId: 'arm-rig', chain: gameIKChains(hand)[0].ref,
    target: { kind: 'actor', actorId: 'book', offset: { x: 0, y: 0 } } }
  const footBinding: GameIKBinding = { ...common, compositionId: 'leg-rig', chain: gameIKChains(foot)[0].ref,
    target: { kind: 'attachment', actorId: 'step', pointId: 'tread', offset: { x: -2, y: 0 } } }
  const actor = (id: string, name: string, x: number, y: number, components: SceneEntity['components'] = []): SceneEntity => ({
    id, name, transform: { ...transform, x, y }, components,
  })
  const bound = (binding: GameIKBinding): SceneEntity['components'] => [
    { id: 'visual', type: 'visual2d', compositionId: binding.compositionId },
    { id: 'ik', type: 'ikController2d', binding },
  ]
  const graph: Extract<GameBehaviorGraph, { version: 2 }> = { id: 'station-flow', name: 'Reach and Plant', version: 2,
    entries: { enter: 'reach', interact: 'plant-world', exit: 'release' }, nodes: [
      { id: 'reach', type: 'setIKTarget', actorId: 'arm', next: 'plant' },
      { id: 'plant', type: 'setIKTarget', actorId: 'leg' },
      { id: 'plant-world', type: 'setIKTarget', actorId: 'leg', target: { kind: 'world', point: { x: 127, y: 130 } } },
      { id: 'release', type: 'clearIKTarget', actorId: 'arm', next: 'release-foot' },
      { id: 'release-foot', type: 'clearIKTarget', actorId: 'leg' },
    ], dataNodes: [], dataLinks: [] }
  const book = actor('book', 'Book', 140, 104, [{ id: 'move', type: 'player2d', speed: 120 }, { id: 'book-box', type: 'boxCollider2d', width: 4, height: 4 }])
  const project: GameProjectSourceV1 = { version: 1, definitions: [], games: [{ id: 'ik-game', name: 'IK reach and plant',
    levelIds: ['level'], entryLevelId: 'level', settings: { ...DEFAULT_GAME_SETTINGS, display: { width: 960, height: 540, scaling: 'fit' } } }], behaviorGraphs: [graph], levels: [
    { id: 'level', name: 'Library', width: 360, height: 260, spawns: [], exits: [],
      camera2d: { id: 'camera', name: 'Game Camera', x: 150, y: 110, viewHeight: 100 },
      behaviors: [{ entityId: 'station', graphId: graph.id }], entities: [
        actor('station', 'Station sensor', 140, 104, [{ id: 'sense', type: 'trigger2d', width: 28, height: 40, priority: 0 }]),
        book, actor('step', 'Step', 132, 132), { ...actor('tread', 'Tread', 4, 0), parentId: 'step' },
        actor('arm', 'Reaching Actor', 123, 103, bound(armBinding)),
        actor('leg', 'Planting Actor', 130, 105, bound(footBinding)),
      ] },
  ] }
  return { project, scenes, graph, armBinding, footBinding }
}


/** Put both independent rigs on one source and one Actor. A single sensor
 * stages both goals together. Interact releases the arm while the foot stays. */
export function makeGameMultiIKFixture() {
  const fixture = makeGameIKFixture()
  const arm = rig('Courier', false, 'arm-'), leg = rig('Courier', true, 'leg-', 7, 2)
  const scene = { ...arm, layers: [...arm.layers, ...leg.layers] }
  const [upper, lower] = gameIKChains(scene)
  const compositionId = 'courier-rig'
  const handBinding = { ...fixture.armBinding, compositionId, chain: upper.ref }
  const footBinding = { ...fixture.footBinding, compositionId, chain: lower.ref }
  const [base] = fixture.project.levels
  const entities = base.entities.filter(actor => actor.id !== 'leg').map((actor): SceneEntity => actor.id === 'arm' ? {
    ...actor, id: 'courier', name: 'Courier',
    components: [{ id: 'visual', type: 'visual2d', compositionId },
      { id: 'ik', type: 'ikController2d', bindings: [handBinding, footBinding] }],
  } : actor)
  const graph: Extract<GameBehaviorGraph, { version: 2 }> = { ...fixture.graph, name: 'Reach and Plant Together',
    entries: { enter: 'reach', interact: 'release-hand', exit: 'release-foot' },
    nodes: [
      { id: 'reach', type: 'setIKTarget', actorId: 'courier', chainId: upper.ref.upperId, next: 'plant' },
      { id: 'plant', type: 'setIKTarget', actorId: 'courier', chainId: lower.ref.upperId },
      { id: 'release-hand', type: 'clearIKTarget', actorId: 'courier', chainId: upper.ref.upperId },
      { id: 'release-foot', type: 'clearIKTarget', actorId: 'courier', chainId: lower.ref.upperId },
    ] }
  const project: GameProjectSourceV1 = { ...fixture.project, behaviorGraphs: [graph], levels: [{ ...base, entities }] }
  return { project, scenes: new Map([[compositionId, scene]]), scene, graph, handBinding, footBinding, compositionId }
}
