import type { PathBounds } from '../../geometry/computePathBounds'
import type { Matrix2D } from '../../geometry/Matrix2D'
import { gameDisplayTransform, visibleGameDesignBounds, type GameDisplaySize } from '../render/gameDisplayTransform'
import type { GameUiScreenElement, GameUiScreenV1 } from './types'

/** Device placement and unscaled bounds owned by one layout sample. The
 * elements preserve source order and visibility metadata for editor picking. */
export interface GameUiScreenLayout {
  readonly safeArea: Readonly<PathBounds>
  readonly placement: Matrix2D
  readonly elements: readonly { element: GameUiScreenElement; bounds: Readonly<PathBounds> }[]
}

/** Solve one axis of an anchor against the chosen area's leading edge, center
 * or trailing edge. Keep authored size and signed offsets even if they overflow. */
function anchorPosition(start: number, extent: number, size: number, offset: number,
  anchor: GameUiScreenElement['anchorX' | 'anchorY']): number {
  if (anchor === 'right' || anchor === 'bottom') return start + extent - size - offset
  if (anchor === 'center') return start + (extent - size) / 2 + offset
  return start + offset
}

/** Sample an authored screen in an optional device frame. The Game's display
 * transform supplies Fit, Fill, Stretch and Integer scaling and clipping.
 * Anchors target the visible design or its intersection with the authored safe
 * area. The output stays in design pixels and keeps original layer sizes.
 * Device sizes must be finite, positive and yield representable axis scales. */
export function resolveGameUiScreenLayout(screen: GameUiScreenV1, device: GameDisplaySize = screen.display): GameUiScreenLayout {
  if (![device.width, device.height].every(size => Number.isFinite(size) && size > 0)) {
    throw new RangeError('UI Screen layout requires positive finite device sizes.')
  }
  const placement = gameDisplayTransform(screen.display, device, screen.display.scaling)
  if (![placement.a, placement.d].every(scale => Number.isFinite(scale) && scale > 0)) {
    throw new RangeError('UI Screen device scale is outside the supported range.')
  }
  const visible = visibleGameDesignBounds(screen.display, device, placement)
  const safeArea = visibleGameDesignBounds(screen.display, device, placement, screen.safeArea)
  const elements = screen.elements.map(element => {
    const area = element.safeArea ? safeArea : visible
    const { width, height, x, y, anchorX, anchorY } = element
    return { element, bounds: {
      x: anchorPosition(area.x, area.width, width, x, anchorX),
      y: anchorPosition(area.y, area.height, height, y, anchorY),
      width, height,
    } }
  })
  return { safeArea, placement, elements }
}
