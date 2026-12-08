import { evaluateSceneFrame } from '@/lib/runtime/evaluateSceneFrame'
import { buildParamValues } from '@/lib/runtime/paramResolver'
import type { ChronoScene, SceneParameterValue } from '@/lib/types'
import type { GameVisualSample } from './GameVisualPlayback'

/** Sample a linked UI composition on the Game presentation clock in milliseconds.
 * Timelines and property bindings share the 2D evaluator. Game values override
 * parameter defaults by stable ID only for this sample. Game Flow owns events. */
export function sampleGameUiComposition(scene: ChronoScene, elapsedMs: number,
  parameters?: ReadonlyMap<string, SceneParameterValue>): GameVisualSample {
  const duration = scene.composition.durationMs
  const timeMs = duration > 0 ? elapsedMs % duration : elapsedMs
  const paramValues = buildParamValues(scene.parameters, new Map(parameters))
  const { overrides } = evaluateSceneFrame(scene, timeMs, { paramValues })
  return { timeMs, overrides, paramValues }
}
