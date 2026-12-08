import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { transformBounds } from '@/lib/geometry/boundsMath'
import type { Vec2 } from '@/lib/geometry/CoordinateSystem'
import type { GameCamera2D, GameLevelProfile } from '@/lib/game/types'
import type { GameDisplaySettings } from '@/lib/game/setup/gameSettings'
import { gameCamera2DFollowBounds, gameCamera2DProjectedRect, gameWorldProjection } from '@/lib/game/render/gameCamera2D'
import { gameDisplayTransform } from '@/lib/game/render/gameDisplayTransform'

export interface GameViewportSize { readonly width: number; readonly height: number }
export type GameViewportProjection = GameLevelProfile
export interface GameEditorCamera { readonly zoom: number; readonly x: number; readonly y: number }

export const DEFAULT_GAME_EDITOR_CAMERA: GameEditorCamera = { zoom: 1, x: 0, y: 0 }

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
  camera: GameEditorCamera, camera2d?: GameCamera2D, useGameCamera = !!camera2d): GameViewportGeometry | undefined {
  if (available.width <= 0 || available.height <= 0) return
  const frameFit = Math.min(available.width / preview.width, available.height / preview.height, 2)
  const frame = { width: preview.width * frameFit, height: preview.height * frameFit }
  const designToFrame = Matrix2D.scale(frameFit).multiply(gameDisplayTransform(display, preview, display.scaling))

  const worldToProjected = gameWorldProjection(projection)
  const bounds = transformBounds({ x: 0, y: 0, ...world }, worldToProjected)
  const zoom = camera.zoom * Math.min(display.width / bounds.width, display.height / bounds.height)
  const projectedFrame = useGameCamera ? gameCamera2DProjectedRect(world, display, camera2d, projection) : undefined
  const projectedToDesign = projectedFrame
    ? Matrix2D.scale(display.height / projectedFrame.height).translate(-projectedFrame.x, -projectedFrame.y)
    : Matrix2D.translation(display.width / 2 + camera.x, display.height / 2 + camera.y)
      .scale(zoom).translate(-bounds.x - bounds.width / 2, -bounds.y - bounds.height / 2)
  return { frame, design: display, world, designToFrame, projectedToDesign, worldToProjected,
    worldToDesign: projectedToDesign.multiply(worldToProjected) }
}

/** Fit the whole editable world into the dock. Editor navigation uses the
 * dock's CSS-pixel dimensions independently of game and device resolutions. */
export function resolveGameSceneGeometry(available: GameViewportSize, world: GameViewportSize,
  projection: GameViewportProjection, camera: GameEditorCamera): GameViewportGeometry | undefined {
  return resolveGameViewportGeometry(available, world, { ...available, scaling: 'fit' }, available, projection, camera)
}

/** Transform the selected camera's guides into Scene pixels. The dead zone
 * belongs to the authored camera's projection. Bounds are rectangles in world
 * XY. Either guide can be inspected with a different editor projection. */
export function resolveGameCameraFollowGuides(world: GameViewportSize, profile: GameLevelProfile, camera: GameCamera2D,
  worldToDesign: Matrix2D): { deadZone: readonly Vec2[]; bounds?: readonly Vec2[] } | undefined {
  const follow = camera.follow
  if (!follow) return
  const projection = gameWorldProjection(profile)
  const center = projection.applyToPoint(camera)
  const { x, y } = follow.deadZone
  const deadZone = transformGuideRect({ x: center.x - x, y: center.y - y, width: x * 2, height: y * 2 },
    worldToDesign.multiply(projection.invert()))
  const bounds = gameCamera2DFollowBounds(world, follow.bounds)
  return { deadZone, bounds: bounds && transformGuideRect(bounds, worldToDesign) }
}

/** Map rectangle corners in order without expanding a projected guide to its AABB. */
function transformGuideRect(rect: Readonly<Vec2 & GameViewportSize>, placement: Matrix2D): readonly Vec2[] {
  const { x, y, width, height } = rect
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }]
    .map(point => placement.applyToPoint(point))
}

/** Center the editor view on a world rectangle using the current planar or
 * isometric projection. Reserve 20% margin for labels and selection. */
export function frameGameCamera(geometry: GameViewportGeometry, rect: Readonly<Vec2 & GameViewportSize>,
  space: 'world' | 'projected' = 'world'): GameEditorCamera {
  const projected = space === 'projected' ? rect : transformBounds(rect, geometry.worldToProjected)
  const world = transformBounds({ x: 0, y: 0, ...geometry.world }, geometry.worldToProjected)
  const { width, height } = geometry.design
  const base = Math.min(width / world.width, height / world.height)
  const fit = 0.8 * Math.min(width / projected.width, height / projected.height)
  const zoom = Math.min(8, Math.max(0.25, fit / base))
  return {
    zoom,
    x: (world.x + world.width / 2 - projected.x - projected.width / 2) * base * zoom,
    y: (world.y + world.height / 2 - projected.y - projected.height / 2) * base * zoom,
  }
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

/** Serialize an ordered outline whose points already share the overlay's CSS pixel space. */
export function gameViewportSvgPoints(points: readonly Vec2[]): string {
  return points.map(({ x, y }) => `${x},${y}`).join(' ')
}
