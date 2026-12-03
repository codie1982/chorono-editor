import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { transformBounds } from '@/lib/geometry/boundsMath'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { GameDisplaySettings } from '@/lib/game/setup/gameSettings'

export interface GameViewportSize { readonly width: number; readonly height: number }
export type GameViewportProjection = '2d' | '2.5d'
export interface GameEditorCamera { readonly zoom: number; readonly x: number; readonly y: number }

export const DEFAULT_GAME_EDITOR_CAMERA: GameEditorCamera = { zoom: 1, x: 0, y: 0 }

const isometric = new Matrix2D(1, 0.5, -1, 0.5, 0, 0)
const planar = Matrix2D.identity()

interface GameViewportGeometry {
  readonly frame: GameViewportSize
  readonly design: GameViewportSize
  readonly world: GameViewportSize
  readonly designToFrame: Matrix2D
  readonly projectedToDesign: Matrix2D
  readonly worldToProjected: Matrix2D
  readonly worldToDesign: Matrix2D
}

/** Place the authored game screen inside a simulated device frame. Layout is
 * expressed in CSS pixels, while the editor camera receives level design units.
 * The isometric view projects the original plane with an affine matrix. It
 * leaves object coordinates and planar simulation in their source space. */
export function resolveGameViewportGeometry(available: GameViewportSize, world: GameViewportSize,
  display: GameDisplaySettings, preview: GameViewportSize, projection: GameViewportProjection,
  camera: GameEditorCamera): GameViewportGeometry | undefined {
  if (available.width <= 0 || available.height <= 0) return
  const frameFit = Math.min(available.width / preview.width, available.height / preview.height, 2)
  const frame = { width: preview.width * frameFit, height: preview.height * frameFit }
  const x = preview.width / display.width
  const y = preview.height / display.height
  const fit = Math.min(x, y)
  const uniform = display.scaling === 'fill' ? Math.max(x, y)
    : display.scaling === 'integer' && fit >= 1 ? Math.floor(fit) : fit
  // Small previews use Fit when a whole pixel multiple cannot fit.
  const scaleX = frameFit * (display.scaling === 'stretch' ? x : uniform)
  const scaleY = frameFit * (display.scaling === 'stretch' ? y : uniform)
  const designToFrame = Matrix2D.translation((frame.width - display.width * scaleX) / 2,
    (frame.height - display.height * scaleY) / 2).scale(scaleX, scaleY)

  const worldToProjected = projection === '2.5d' ? isometric : planar
  const bounds = transformBounds({ x: 0, y: 0, ...world }, worldToProjected)
  const zoom = camera.zoom * Math.min(display.width / bounds.width, display.height / bounds.height)
  const projectedToDesign = Matrix2D.translation(display.width / 2 + camera.x, display.height / 2 + camera.y)
    .scale(zoom).translate(-bounds.x - bounds.width / 2, -bounds.y - bounds.height / 2)
  return { frame, design: display, world, designToFrame, projectedToDesign, worldToProjected,
    worldToDesign: projectedToDesign.multiply(worldToProjected) }
}

/** Convert stage-relative CSS pixels to authored camera pixels. Divide
 * each diagonal independently to preserve Stretch and fractional fits. */
export function gameFrameToDesign(geometry: GameViewportGeometry, point: Vec2): Vec2 {
  const t = geometry.designToFrame
  return { x: (point.x - t.e) / t.a, y: (point.y - t.f) / t.d }
}

/** Invert the rendered camera and plane transform for a placement. The
 * letterbox and points beyond the level reject drops without modifying it. */
export function gameFrameToWorld(geometry: GameViewportGeometry, point: Vec2): Vec2 | undefined {
  const inside = (value: Vec2, size: GameViewportSize) => (
    value.x >= 0 && value.x <= size.width && value.y >= 0 && value.y <= size.height)
  const design = gameFrameToDesign(geometry, point)
  if (!inside(point, geometry.frame) || !inside(design, geometry.design)) return
  const camera = geometry.projectedToDesign
  const world = geometry.worldToProjected.invert().applyToPoint({
    x: (design.x - camera.e) / camera.a,
    y: (design.y - camera.f) / camera.d,
  })
  return inside(world, geometry.world) ? world : undefined
}

/** Zoom about one authored-screen point. Keeping the CSS frame and projection
 * independent makes this work for letterboxed and stretched views alike. */
export function zoomGameEditorCamera(camera: GameEditorCamera, factor: number, offset: Vec2): GameEditorCamera {
  const zoom = Math.min(8, Math.max(0.25, camera.zoom * factor))
  if (zoom === camera.zoom) return camera
  const ratio = zoom / camera.zoom
  return { zoom, x: camera.x * ratio + offset.x * (1 - ratio), y: camera.y * ratio + offset.y * (1 - ratio) }
}
