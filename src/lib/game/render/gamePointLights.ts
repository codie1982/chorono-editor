import type { Vec2 } from '../../geometry/CoordinateSystem'
import type { GameActorFrame } from '../runtime/prepareLevel'
import type { GameLight2D } from '../types'
import { interpolateGameActorPose } from './interpolateGameActorPose'

/** A presentation light in the unprojected XY world. Radius is in design
 * units and remains circular here, including on scaled or mirrored Actors. */
export type GamePointLight = Readonly<GameLight2D & Vec2 & { id: string }>

export const GAME_POINT_LIGHT_BLEND = 'screen'

/** Sample visible point lights in Actor order without changing either frame.
 * Only the center interpolates, using the same pose sampler as the artwork.
 * A replaced Actor starts at its committed pose. The authored light values
 * are already validated by Game source admission. */
export function sampleGamePointLights(actors: readonly GameActorFrame[], previousActors: readonly GameActorFrame[] | undefined,
  alpha: number): readonly GamePointLight[] {
  const lights: GamePointLight[] = []
  actors.forEach((actor, index) => {
    const light = actor.light2d
    if (!light || actor.hidden || light.intensity === 0) return
    const previous = previousActors?.[index]
    const { x, y } = interpolateGameActorPose(actor, previous?.id === actor.id ? previous : undefined, alpha)
    lights.push({ ...light, id: actor.id, x, y })
  })
  return lights
}

/** Screen each linear radial field over already drawn world art. The caller's
 * affine transform projects the whole field and their clip limits the effect.
 * Each field falls from its own normalized intensity to zero at its radius.
 * Restores paint state even if the supplied context cannot draw the field. */
export function drawGamePointLights(ctx: CanvasRenderingContext2D, lights: readonly GamePointLight[]): void {
  if (!lights.length) return
  const alpha = ctx.globalAlpha
  ctx.save()
  try {
    ctx.globalCompositeOperation = GAME_POINT_LIGHT_BLEND
    for (const { x, y, radius, color, intensity } of lights) {
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius)
      gradient.addColorStop(0, color)
      gradient.addColorStop(1, `${color}00`)
      ctx.fillStyle = gradient
      ctx.globalAlpha = alpha * intensity
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2)
    }
  } finally { ctx.restore() }
}
