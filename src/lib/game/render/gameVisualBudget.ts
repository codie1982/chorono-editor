import type { ChronoScene } from '../../types'
import type { GameFrame } from '../runtime'
import { prepareGameLayerArtwork } from './gameLayerVisual'

export const GAME_VISUAL_CANVAS_PIXELS = 16_777_216

/** Admit one linked visual and return the cumulative number of backing pixels.
 * Each runtime instance owns its own canvas, even when it shares a source. */
export function gameVisualCanvasPixels(scene: ChronoScene, owner: string, used = 0): number {
  const { width, height } = scene.composition
  const total = used + width * height
  if (![width, height].every(Number.isSafeInteger) || width < 1 || height < 1 || width > 4096 || height > 4096
    || total > GAME_VISUAL_CANVAS_PIXELS) throw new Error(`${owner}: Game composition canvas budget exceeded.`)
  return total
}

/** Admit a runtime world's Actor canvases after reserving the screen resources.
 * Validate before exposing a candidate world or publishing its Game package. */
export function assertGameWorldVisualBudget(frame: GameFrame, sources: ReadonlyMap<string, ChronoScene>, reserved: number): void {
  for (const actor of frame.actors) {
    if (!actor.compositionId) continue
    const source = sources.get(actor.compositionId)
    if (!source) throw new Error(`Missing composition for ${actor.name}.`)
    if (actor.sourceLayerId) {
      try { prepareGameLayerArtwork(source, actor.sourceLayerId) }
      catch (error) { throw new Error(`${actor.name}: ${(error as Error).message}`) }
    }
    reserved = gameVisualCanvasPixels(source, actor.name, reserved)
  }
}
