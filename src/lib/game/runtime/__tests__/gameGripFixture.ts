import { DEFAULT_TRANSFORM, emptyScene, newRectLayer, newTimeline } from '../../../defaults'
import { makePivotCommand } from '../../../rig2d/commands'
import type { ChronoScene, Layer } from '../../../types'
import { placeGameAssembly } from '../../assembly'
import type { GameBehaviorDataLink, GameBehaviorGraph } from '../../behavior/types'
import type { GameProjectSourceV1, GameTransform2D } from '../../types'
import { assertGameProject } from '../../validation'
import type { GameFrame } from '../GameSession'

const compositionId = 'player-rig'
export { compositionId as gripCompositionId }
const transform: GameTransform2D = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }

/** Author a fixed-size scene joint in composition pixels. */
function joint(id: string, x: number): Layer {
  const joint = newRectLayer()
  return { ...joint, id, name: id, size: { width: 8, height: 8 }, transform: { ...DEFAULT_TRANSFORM, x, y: 64 },
    style: { ...joint.style, fill: { type: 'solid', color: id === 'hand' ? '#ff5489' : '#709ac3' } } }
}

/** Bind actual 2D layers using the editor's joint commands, then animate the
 * IK target. The hand layer's static bind pose alone would pass the reach test. */
function playerComposition(): ChronoScene {
  const empty = emptyScene()
  const source = { ...empty, composition: { ...empty.composition, id: compositionId, width: 128, height: 128, durationMs: 2000 },
    layers: [joint('upper', 64), joint('lower', 94), joint('target', 106), joint('hand', 106)] }
  const lower = makePivotCommand(source, 'lower', { kind: 'link', driverId: 'upper' }).execute(source)
  const hand = makePivotCommand(lower, 'hand', { kind: 'link', driverId: 'lower' }).execute(lower)
  const rig = makePivotCommand(hand, 'upper', { kind: 'ik', lowerId: 'lower', targetId: 'target' }).execute(hand)
  return { ...rig, timelines: [{ ...newTimeline(), id: 'reach', durationMs: 2000, autoplay: true, loop: false, layerIds: ['target'],
    tracks: [{ target: 'layers.target.transform.x', keyframes: [[0, 98], [17, 98], [32, 106], [2000, 106]].map(([timeMs, value]) => ({
      id: `target-${timeMs}`, timeMs, value, easing: { type: 'linear' },
    })) }],
  }] }
}

/** Connect one typed output to one typed input on the persisted graph. */
function connect(from: string, output: string, to: string, input: string): GameBehaviorDataLink {
  return { from: { nodeId: from, pinId: output }, to: { nodeId: to, pinId: input } }
}

/** Author two shared assemblies and one saved typed graph. Only the first
 * assembly sensor overlaps the player. All members have independent IDs. */
export function makeGameGripFixture({ mode = 'openOnce', gripMemberId = 'handle', durationTicks = 48 }: {
  mode?: 'openOnce' | 'toggle'; gripMemberId?: string; durationTicks?: number
} = {}) {
  const graph: Extract<GameBehaviorGraph, { version: 2 }> = {
    id: 'reach-graph', version: 2, name: 'Hand reaches handle', entries: { overlap: 'reach-test', interact: 'hinge-motion' },
    nodes: [{ id: 'reach-test', type: 'branchCondition', mode: 'rising', ifTrue: 'hinge-motion' },
      { id: 'hinge-motion', type: 'moveHinge', mode, durationTicks }],
    dataNodes: [{ id: 'hand-socket', type: 'handPoint', compositionId, layerId: 'hand', x: 0, y: 0 },
      { id: 'grip-socket', type: 'gripPoint', memberId: gripMemberId, x: 0, y: 0 },
      { id: 'distance', type: 'distance2d' }, { id: 'reach-limit', type: 'distanceConstant', value: 24 },
      { id: 'within-range', type: 'atMost' }],
    dataLinks: [connect('hand-socket', 'point', 'distance', 'from'), connect('grip-socket', 'point', 'distance', 'to'),
      connect('distance', 'distance', 'within-range', 'value'), connect('reach-limit', 'distance', 'within-range', 'limit'),
      connect('within-range', 'result', 'reach-test', 'condition')],
  }
  const source: GameProjectSourceV1 = { version: 1, games: [],
    definitions: [{ id: 'assembly', name: 'Assembly', revision: 1, components: [], assembly: { version: 1,
      hinge: { memberId: 'leaf', pivot: { x: -20, y: 0 }, angleDegrees: 90, initialPose: 'closed' },
      members: [{ id: 'frame', name: 'Frame', transform: { ...transform, y: -35 }, components: [
        { id: 'frame-box', type: 'boxCollider2d', width: 8, height: 34 },
      ] }, { id: 'leaf', name: 'Leaf', transform: { ...transform, x: 50 }, components: [
        { id: 'leaf-shape', type: 'shape2d', kind: 'rectangle', width: 40, height: 12, color: '#65b4ff' },
      ] }, { id: 'handle', name: 'Handle', parentId: 'leaf', transform: { ...transform, x: 16 }, components: [
        { id: 'handle-shape', type: 'shape2d', kind: 'rectangle', width: 8, height: 8, color: '#f9c36d' },
      ] }],
    } }], levels: [{ id: 'level', name: 'Level', width: 400, height: 400, spawns: [], exits: [],
      entities: [{ id: 'player', name: 'Player', transform: { ...transform, x: 150, y: 110 }, components: [
        { id: 'player-controller', type: 'player2d', speed: 60 }, { id: 'player-box', type: 'boxCollider2d', width: 8, height: 8 },
        { id: 'player-visual', type: 'visual2d', compositionId },
      ] }],
    }],
  }
  let index = 0
  const id = () => `member-${++index}`
  const root = (rootId: string, x: number) => ({ id: rootId, name: rootId, definitionId: 'assembly', transform: { ...transform, x, y: 110 },
    components: [{ id: `${rootId}-sensor`, type: 'trigger2d' as const, width: 120, height: 80, priority: 0 }] })
  const first = placeGameAssembly(source, 'level', root('first', 150), id)
  const both = placeGameAssembly(first, 'level', root('second', 280), id)
  const level = { ...both.levels[0], behaviors: ['first', 'second'].map(entityId => ({ entityId, graphId: graph.id })) }
  const project = { ...both, levels: [level], behaviorGraphs: [graph] }
  assertGameProject(project)
  const member = (frame: GameFrame, rootId: string, sourceId: string) => {
    const actor = level.entities.find(entity => entity.assemblyMember?.rootId === rootId && entity.assemblyMember.memberId === sourceId)!
    return frame.actors.find(item => item.id === actor.id)!
  }
  return { project, graph, member, scene: playerComposition() }
}
