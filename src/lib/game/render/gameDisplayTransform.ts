import { Matrix2D } from '../../geometry/Matrix2D'
import type { GameDisplaySettings } from '../setup/gameSettings'

/** Center positive design dimensions in a positive device area. Sizes share
 * the caller's pixel basis. The returned affine transform maps design to
 * device coordinates. Integer falls back to Fit below one whole multiple. */
export function gameDisplayTransform(design: Readonly<{ width: number; height: number }>,
  device: Readonly<{ width: number; height: number }>, scaling: GameDisplaySettings['scaling']): Matrix2D {
  const x = device.width / design.width
  const y = device.height / design.height
  const fit = Math.min(x, y)
  const uniform = scaling === 'fill' ? Math.max(x, y)
    : scaling === 'integer' && fit >= 1 ? Math.floor(fit) : fit
  const scaleX = scaling === 'stretch' ? x : uniform
  const scaleY = scaling === 'stretch' ? y : uniform
  return Matrix2D.translation((device.width - design.width * scaleX) / 2,
    (device.height - design.height * scaleY) / 2).scale(scaleX, scaleY)
}
