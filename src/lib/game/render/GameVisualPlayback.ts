import type { ChronoScene, SceneParameterValue } from '../../types'
import type { MotionGameEventInput } from '../../animation/gameInterface'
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
  let hudWorld: object | undefined
  let hudPlayer: ChronoPlayer | undefined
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
    /** Apply the committed values first, then admit the HUD pulses in order.
     * Only this visual owns the Motion player and its state machines. */
    renderHud(timeMs: number, parameters: ReadonlyMap<string, SceneParameterValue> | undefined,
      events: readonly MotionGameEventInput[], world?: object) {
      now = timeMs
      if (hudWorld !== world) {
        hudWorld = world
        hudPlayer?.destroy()
        hudPlayer = undefined
      }
      const host = hudPlayer ??= new ChronoPlayer(scene, null, { now: () => now, assets })
      // Apply only host-owned inputs. Unbound parameters can be animated or
      // changed by the composition's own triggers and state machines.
      parameters?.forEach((value, id) => host.setParam(id, value))
      for (const event of events) {
        if (event.kind === 'segment') host.playSegment(event.timelineId, event.segmentId)
        else host.dispatch(event.event, event.machineId)
      }
      const duration = scene.composition.durationMs
      const sampleTime = duration > 0 ? timeMs % duration : timeMs
      const { overrides, paramValues } = host.tick(sampleTime)
      adapter.render({ scene, timeMs: sampleTime, overrides, paramValues, assets })
    },
    dispose() {
      hudPlayer?.destroy()
      if (player) player.destroy()
      else adapter.dispose()
    },
  }
}
