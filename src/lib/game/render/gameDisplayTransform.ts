import type { PathBounds } from '../../geometry/computePathBounds'
import { Matrix2D } from '../../geometry/Matrix2D'
import type { GameDisplaySettings } from '../setup/gameSettings'

export type GameDisplaySize = Readonly<{ width: number; height: number }>

/** Insets as fractions of the whole authored display's width or height. */
export type GameDisplayInsets = Readonly<{ top: number; right: number; bottom: number; left: number }>

export const GAME_DISPLAY_SAFE_AREA_MAX = 0.2

/** Center positive design dimensions in a positive device area. Sizes share
 * the caller's pixel basis. The returned affine transform maps design to
 * device coordinates. Integer falls back to Fit below one whole multiple. */
export function gameDisplayTransform(design: GameDisplaySize, device: GameDisplaySize,
  scaling: GameDisplaySettings['scaling']): Matrix2D {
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

/** Intersect the authored display and optional safe insets with the device's
 * visible rectangle. The output is in unscaled design pixels. Placement must
 * come from gameDisplayTransform for these positive design and device sizes. */
export function visibleGameDesignBounds(design: GameDisplaySize, device: GameDisplaySize,
  placement: Matrix2D, insets?: GameDisplayInsets): PathBounds {
  // Invert the two scale/translation axes directly so very small valid preview
  // scales do not hit Matrix2D's general singular-affine tolerance.
  const x = Math.max(design.width * (insets?.left ?? 0), -placement.e / placement.a)
  const y = Math.max(design.height * (insets?.top ?? 0), -placement.f / placement.d)
  const right = Math.min(design.width * (1 - (insets?.right ?? 0)), (device.width - placement.e) / placement.a)
  const bottom = Math.min(design.height * (1 - (insets?.bottom ?? 0)), (device.height - placement.f) / placement.d)
  return { x, y, width: Math.max(0, right - x), height: Math.max(0, bottom - y) }
}
