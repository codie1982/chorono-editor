import { DEFAULT_TRANSFORM, emptyScene, newRectLayer, newTimeline } from '../../../defaults'
import type { ChronoScene, SceneParameter, StateMachineDefinition, Timeline } from '../../../types'
import type { GameProjectSourceV1, SceneEntity } from '../../types'
import { DEFAULT_GAME_SETTINGS } from '../../setup/gameSettings'

export const gameAnimationFixtureIds = {
  composition: 'locomotion-source', machine: 'locomotion', speed: 'speed', player: 'runner', spectator: 'static-actor',
  level: 'animation-level', game: 'animation-acceptance', idle: 'idle', run: 'run', idleClip: 'idle-clip', runClip: 'run-clip',
} as const

/** The two clips translate the same visible source layer differently. The
 * 120 ms cross-fade gives an independently calculable local X at each tick. */
export function makeGameAnimationFixture(withPlayerBinding = true) {
  const ids = gameAnimationFixtureIds
  const makeClip = (id: string, x: number, durationMs: number, loop: boolean): Timeline => ({
    ...newTimeline(), id, durationMs, loop, autoplay: false,
    layerIds: ['marker'], tracks: [{ target: 'layers.marker.transform.x', keyframes: [0, durationMs].map((timeMs, index) => ({
      id: `${id}-${index}`, timeMs, value: x, easing: { type: 'linear' },
    })) }],
  })
  const speed: SceneParameter = { id: ids.speed, name: 'Move speed', type: 'number', defaultValue: 0, min: 0, max: 30 }
  const machine: StateMachineDefinition = { id: ids.machine, name: 'Locomotion', initialStateId: ids.idle,
    states: [{ id: ids.idle, name: 'Idle', timelineId: ids.idleClip }, { id: ids.run, name: 'Run', timelineId: ids.runClip }],
    transitions: [
      { id: 'accelerate', from: ids.idle, to: ids.run, guard: { param: ids.speed, op: '>=', value: 10 }, blendMs: 120 },
      { id: 'brake', from: ids.run, to: ids.idle, guard: { param: ids.speed, op: '<=', value: 6 }, blendMs: 120 },
    ],
  }
  const empty = emptyScene()
  const marker = newRectLayer()
  const scene: ChronoScene = { ...empty,
    composition: { ...empty.composition, id: 'Locomotion source', width: 100, height: 100, durationMs: 2000 },
    layers: [{ ...marker, id: 'marker', name: 'Motion marker', size: { width: 10, height: 10 },
      transform: { ...DEFAULT_TRANSFORM, x: 50, y: 50 }, style: { fill: { type: 'solid', color: '#ed7917' } } }],
    timelines: [makeClip(ids.idleClip, 50, 120, true), makeClip(ids.runClip, 70, 150, false)],
    parameters: [speed], stateMachines: [{ id: 'other', name: 'Other machine', initialStateId: 'other-idle',
      states: [{ id: 'other-idle', name: 'Other', timelineId: ids.idleClip }], transitions: [] }, machine],
  }
  const transform = { x: 0, y: 50, scaleX: 1, scaleY: 1, rotation: 0 }
  const animated = (id: string, name: string, x: number, hasBinding: boolean): SceneEntity => ({ id, name,
    transform: { ...transform, x }, components: [{ id: `${id}-visual`, type: 'visual2d', compositionId: ids.composition },
      ...(hasBinding ? [{ id: `${id}-animation`, type: 'animationController2d' as const, stateMachineId: ids.machine,
        speedParameterId: ids.speed }] : [])],
  })
  const player = animated(ids.player, 'Player', 36, withPlayerBinding)
  const project: GameProjectSourceV1 = { version: 1, definitions: [], games: [{ id: ids.game, name: 'Animation acceptance',
    entryLevelId: ids.level, levelIds: [ids.level], settings: { ...DEFAULT_GAME_SETTINGS, display: { width: 960, height: 540, scaling: 'fit' } } }],
    levels: [{ id: ids.level, name: 'Locomotion test', width: 160, height: 100, spawns: [], exits: [],
      camera2d: { id: 'camera', name: 'Game Camera', x: 70, y: 50, viewHeight: 76 },
      entities: [{ ...player, components: [...player.components, { id: 'player-control', type: 'player2d', speed: 12 },
        { id: 'player-box', type: 'boxCollider2d', width: 4, height: 4 }] },
      animated(ids.spectator, 'Stationary Actor', 103, true),
      { id: 'wall', name: 'Wall', transform: { ...transform, x: 47 }, components: [{ id: 'wall-box', type: 'boxCollider2d', width: 2, height: 14 }] }],
    }],
  }
  return { project, scene, ids }
}
