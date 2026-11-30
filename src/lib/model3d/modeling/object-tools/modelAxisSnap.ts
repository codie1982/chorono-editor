import type { ModelVector } from '../../content/types'
import { snapIncrement } from '../../../snap/snapIncrement'

export interface ModelSnapTarget { readonly id: string; readonly type: 'origin' | 'vertex' | 'midpoint'; readonly point: ModelVector }
export interface ModelSnapScreenPoint { readonly x: number; readonly y: number }
export interface ModelAxisSnap { readonly delta: number; readonly point: ModelVector; readonly target?: ModelSnapTarget; readonly screen?: ModelSnapScreenPoint; readonly grid?: boolean }

/** Snap an object-origin translation on exactly one scene-local axis. The
 * projection adapter owns camera/clipping. Both acquisition and correction
 * must fit the CSS-pixel radius; no metre radius changes with zoom. Targets
 * align the constrained coordinate, never the other two. Ties prefer origin,
 * vertex, midpoint, grid, then stable ID. The collector excludes hidden targets.
 * Collapsed/clipped axes and invalid inputs preserve delta. Pure; no welding. */
export function modelAxisSnap(origin: ModelVector, axis: 'x' | 'y' | 'z', delta: number, targets: readonly ModelSnapTarget[],
  project: (point: ModelVector) => ModelSnapScreenPoint | undefined, radiusPx: number, gridStep = 0): ModelAxisSnap {
  const point = { ...origin, [axis]: origin[axis] + delta }, fallback = { delta, point }
  if (!Number.isFinite(delta) || !Number.isFinite(radiusPx) || radiusPx <= 0) return fallback
  const raw = project(point), a = project(origin), b = project({ ...origin, [axis]: origin[axis] + 1 })
  if (!raw || !a || !b || Math.hypot(a.x - b.x, a.y - b.y) < 1e-8) return fallback
  const choices = targets.map(target => ({ target, value: target.point[axis], priority: { origin: 0, vertex: 1, midpoint: 2 }[target.type] }))
  if (Number.isFinite(gridStep) && gridStep > 0) choices.push({ target: { id: 'grid', type: 'midpoint', point: { ...point, [axis]: snapIncrement(point[axis], gridStep) } }, value: snapIncrement(point[axis], gridStep), priority: 3 })
  let best: { distance: number; priority: number; id: string; result: ModelAxisSnap } | undefined
  for (const choice of choices) {
    const target = project(choice.target.point), snapped = { ...point, [axis]: choice.value }, screen = project(snapped)
    if (!target || !screen || !Object.values(snapped).every(Number.isFinite) || Math.abs(choice.value) > 1e5) continue
    const correction = Math.hypot(screen.x - raw.x, screen.y - raw.y), acquisition = Math.hypot(target.x - raw.x, target.y - raw.y)
    if (Math.max(correction, acquisition) > radiusPx) continue
    const distance = Math.max(correction, acquisition), id = choice.target.id
    if (!best || distance < best.distance - 1e-7 || Math.abs(distance - best.distance) <= 1e-7 && (choice.priority < best.priority || choice.priority === best.priority && id < best.id)) {
      best = { distance, priority: choice.priority, id, result: { delta: choice.value - origin[axis], point: snapped, screen,
        ...(choice.priority === 3 ? { grid: true } : { target: choice.target }) } }
    }
  }
  return best?.result ?? fallback
}
