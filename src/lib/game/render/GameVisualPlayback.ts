import type { ChronoScene } from '../../types'
import type { AssetElementMap } from '../../renderer'
import { ChronoPlayer } from '../../player/ChronoPlayer'
import { assertPlaybackCompatibility } from '../../player/PlaybackCompatibility'
import { CanvasRenderAdapter } from '../../player/RenderAdapter'
import type { GameAnimationFrameSample } from '../animation/contracts'

/** Evaluated 2D drawing inputs shared by Actor poses and screen compositions. */
export type GameVisualSample = Pick<GameAnimationFrameSample, 'timeMs' | 'overrides' | 'paramValues'>

/** Bind one visual instance to a borrowed canvas and the host's simulation time.
 * Game-owned poses use the same canvas adapter with no second player clock.
 * Compositions with ordinary timeline playback lazily use an independent player.
 * The host must dispose the visual when its entity or session leaves the viewport. */
export function createGameVisualPlayback(canvas: HTMLCanvasElement, scene: ChronoScene, onResourceRedraw?: () => void) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('A 2D canvas is unavailable.')
  assertPlaybackCompatibility(scene)
  let now = 0
  let player: ChronoPlayer | undefined
  const assets: AssetElementMap = new Map()
  const adapter = new CanvasRenderAdapter(context, { background: 'transparent', onResourceRedraw })
  return {
    sample(timeMs: number) {
      now = timeMs
      player ??= new ChronoPlayer(scene, adapter, { now: () => now, assets })
      const duration = scene.composition.durationMs
      player.tick(duration > 0 ? timeMs % duration : timeMs)
    },
    renderSample({ timeMs, overrides, paramValues }: GameVisualSample) {
      adapter.render({ scene, timeMs, overrides, paramValues, assets })
    },
    dispose() {
      if (player) player.destroy()
      else adapter.dispose()
    },
  }
}
