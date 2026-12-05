import type { ChronoSpeedBlend } from '../../../types/statemachine-chorono'
import type { SceneEntity } from '../../types'
import { makeGameAnimationFixture } from './gameAnimationFixture'

/** Two authored gait periods share the same touchdown and apex. Distinct
 * horizontal poses make the blended pose measurable apart from Actor motion. */
export function makeGameSpeedBlendFixture() {
  const base = makeGameAnimationFixture()
  const { ids } = base
  const walkId = 'walk-clip'
  const [idle, original] = base.scene.timelines
  const makeGait = (id: string, durationMs: number, x: number) => ({
    ...original, id, durationMs, loop: true,
    tracks: [original.tracks[0], { ...original.tracks[0], target: 'layers.marker.transform.y' }].map((track, axis) => ({
      ...track, keyframes: (axis ? [50, 60, 50] : [x, x, x]).map((value, i) => ({
        id: `${id}-${axis}-${i}`, timeMs: durationMs * i / 2, value, easing: { type: 'linear' as const },
      })),
    })),
  })
  const axis: ChronoSpeedBlend = { version: 1, samples: [
    { speed: 0, timelineId: idle.id }, { speed: 80, timelineId: walkId }, { speed: 200, timelineId: original.id },
  ] }
  const [other, source] = base.scene.stateMachines!
  const state = { ...source.states[0], name: 'Grounded' }
  const machine = { ...source, states: [{ ...state, speedBlend: axis }], transitions: [] }
  const unblended = { ...machine, states: [state] }
  const scene = { ...base.scene,
    timelines: [idle, makeGait(walkId, 1200, 60), makeGait(original.id, 800, 100)],
    parameters: base.scene.parameters.map(parameter => ({ ...parameter, max: 300 })),
    stateMachines: [other, machine],
  }
  const [level] = base.project.levels
  const entities = level.entities.map((actor): SceneEntity => {
    if (actor.id === 'wall') return { ...actor, transform: { ...actor.transform, x: 183 } }
    if (actor.id === ids.spectator) return { ...actor, transform: { ...actor.transform, x: 270 } }
    return { ...actor, components: actor.components.map(component => component.type === 'player2d'
      ? { ...component, speed: 110 } : component) }
  })
  const project = { ...base.project, levels: [{ ...level, width: 320, entities }] }
  return { ...base, project, scene, machine, unblended, axis, walkId }
}
