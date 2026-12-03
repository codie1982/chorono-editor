import type { ChronoScene } from '../../types'
import { ChronoPlayer } from '../../player/ChronoPlayer'
import { CanvasRenderAdapter } from '../../player/RenderAdapter'

/** Bind one visual instance to a borrowed canvas and the host's simulation time.
 * One independent player owns local animation state and media pins per instance.
 * The host must dispose the visual when its entity or session leaves the viewport. */
export function createGameVisualPlayback(canvas: HTMLCanvasElement, scene: ChronoScene) {
  const context = canvas.getContext('2d')
  if (!context) throw new Error('A 2D canvas is unavailable.')
  let now = 0
  const adapter = new CanvasRenderAdapter(context, { background: 'transparent' })
  try {
    const player = new ChronoPlayer(scene, adapter, { now: () => now })
    return {
      sample(timeMs: number) {
        now = timeMs
        const duration = scene.composition.durationMs
        player.tick(duration > 0 ? timeMs % duration : timeMs)
      },
      dispose: () => player.destroy(),
    }
  } catch (error) {
    adapter.dispose()
    throw error
  }
}
