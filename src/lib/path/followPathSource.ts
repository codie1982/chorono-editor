import type { Layer } from '../types'
import type { PathDefinition } from '../geometry/PathCommand'
import { bezierPathToPathDefinition } from './bezierToPathDefinition'
import { splineToPathDefinition } from '../spline/splineToPath'
import { pathStrokeGeometry } from './pathStrokeGeometry'

/** Reject non-finite paths and collapsed segments. A loop that returns to
 * its start still has length when any Bézier control leaves the start. */
function drawable(path?: PathDefinition): path is PathDefinition {
  if (!path) return false
  let start: { x: number; y: number } | undefined, length = false
  for (const c of path.commands) {
    if (c.type === 'Z') continue
    if (!Number.isFinite(c.x) || !Number.isFinite(c.y)) return false
    if (c.type === 'M') { start = c; continue }
    if (!start) return false
    if (c.x !== start.x || c.y !== start.y) length = true
    if (c.type === 'C' || c.type === 'Q') {
      if (!Number.isFinite(c.x1) || !Number.isFinite(c.y1)) return false
      if (c.x1 !== start.x || c.y1 !== start.y) length = true
    }
    if (c.type === 'C') {
      if (!Number.isFinite(c.x2) || !Number.isFinite(c.y2)) return false
      if (c.x2 !== start.x || c.y2 !== start.y) length = true
    }
  }
  return length
}

/** Read the complete local contour. A collapsed or unfinished edit leaves
 * the follower transform usable, without discarding its existing binding. */
export function followPathGeometry(layer: Layer): PathDefinition | undefined {
  const path = layer.type === 'path' && layer.path && layer.path.anchors.length >= 2
    ? bezierPathToPathDefinition(layer.path, 2)
    : layer.type === 'spline' && layer.spline ? splineToPathDefinition(layer.spline)
    : layer.type === 'pathStroke' && layer.pathStroke ? pathStrokeGeometry(layer.pathStroke.path) : undefined
  return drawable(path) ? path : undefined
}

/** The inspector, canvas picker and assignment command use the same geometry. */
export function isFollowPathSource(layer: Layer | undefined): boolean {
  return !!layer && !!followPathGeometry(layer)
}

/** Build a single eligibility check for one follower. A path cannot depend
 * on its own follower through a transform parent, another motion path, or a
 * combination of both. Memoization keeps a full picker scan linear in the
 * dependency graph. Broken references have no outgoing dependencies. */
export function motionSourcePredicate(layers: readonly Layer[], targetId: string) {
  const layersById = new Map(layers.map(layer => [layer.id, layer]))
  const valid = new Map<string, boolean>([[targetId, false]])
  const independent = (id: string | undefined): boolean => {
    if (!id) return true
    const known = valid.get(id)
    if (known !== undefined) return known
    const layer = layersById.get(id)
    valid.set(id, false)
    const result = independent(layer?.parentId) && independent(layer?.followPath?.pathLayerId)
    valid.set(id, result)
    return result
  }
  return (candidate: Layer) => isFollowPathSource(candidate) && independent(candidate.id)
}
