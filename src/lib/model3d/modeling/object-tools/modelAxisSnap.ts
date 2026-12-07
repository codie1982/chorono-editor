import type { ModelVector } from '../../content/types'
import { snapIncrement } from '../../../snap/snapIncrement'
import { modelSceneBasis } from '../../inspection/modelTransformSpace'

export interface ModelSnapTarget { readonly id: string; readonly type: 'origin' | 'vertex' | 'midpoint' | 'scene-origin'; readonly point: ModelVector }
export interface ModelSnapScreenPoint { readonly x: number; readonly y: number }
export interface ModelAxisSnap { readonly delta: number; readonly point: ModelVector; readonly target?: ModelSnapTarget; readonly screen?: ModelSnapScreenPoint; readonly grid?: boolean }

/** Authored scene-local (0, 0, 0), shared by object drags and work planes. */
export const modelSceneOriginSnapTarget: ModelSnapTarget = Object.freeze({
  id: 'scene-origin', type: 'scene-origin', point: Object.freeze({ x: 0, y: 0, z: 0 }),
})
const targetPriority = { origin: 0, vertex: 1, midpoint: 2, 'scene-origin': 3 } as const
const gridPriority = 4

/** Snap an object-origin translation on exactly one scene-local axis. The
 * projection adapter owns camera/clipping. Both acquisition and correction
 * must fit the CSS-pixel radius; no metre radius changes with zoom. Targets
 * align the constrained coordinate, never the other two. Ties prefer object
 * origin, vertex, midpoint, scene origin, grid, then stable ID.
 * Collapsed/clipped axes and invalid inputs preserve delta. Pure; no welding. */
export function modelAxisSnap(origin: ModelVector, axis: 'x' | 'y' | 'z', delta: number, targets: readonly ModelSnapTarget[],
  project: (point: ModelVector) => ModelSnapScreenPoint | undefined, radiusPx: number, gridStep = 0, direction = modelSceneBasis[axis]): ModelAxisSnap {
  const coordinate = (point: ModelVector) => point.x * direction.x + point.y * direction.y + point.z * direction.z
  const along = (distance: number) => ({ x: origin.x + distance * direction.x, y: origin.y + distance * direction.y, z: origin.z + distance * direction.z })
  const from = coordinate(origin), point = along(delta), fallback = { delta, point }
  if (!Number.isFinite(delta) || !Number.isFinite(radiusPx) || radiusPx <= 0) return fallback
  const raw = project(point), a = project(origin), b = project(along(1))
  if (!raw || !a || !b || Math.hypot(a.x - b.x, a.y - b.y) < 1e-8) return fallback
  const choices: { target: ModelSnapTarget; value: number; priority: number }[] =
    targets.map(target => ({ target, value: coordinate(target.point), priority: targetPriority[target.type] }))
  if (Number.isFinite(gridStep) && gridStep > 0) {
    const value = snapIncrement(from + delta, gridStep)
    choices.push({ target: { id: 'grid', type: 'midpoint', point: along(value - from) }, value, priority: gridPriority })
  }
  let best: { distance: number; priority: number; id: string; result: ModelAxisSnap } | undefined
  for (const choice of choices) {
    const target = project(choice.target.point), snapped = along(choice.value - from), screen = project(snapped)
    if (!target || !screen || !Object.values(snapped).every(Number.isFinite) || Math.abs(choice.value) > 1e5) continue
    const correction = Math.hypot(screen.x - raw.x, screen.y - raw.y), acquisition = Math.hypot(target.x - raw.x, target.y - raw.y)
    if (Math.max(correction, acquisition) > radiusPx) continue
    const distance = Math.max(correction, acquisition), id = choice.target.id
    if (!best || distance < best.distance - 1e-7 || Math.abs(distance - best.distance) <= 1e-7 && (choice.priority < best.priority || choice.priority === best.priority && id < best.id)) {
      best = { distance, priority: choice.priority, id, result: { delta: choice.value - from, point: snapped, screen,
        ...(choice.priority === gridPriority ? { grid: true } : { target: choice.target }) } }
    }
  }
  return best?.result ?? fallback
}
