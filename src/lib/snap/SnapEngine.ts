// ── Snap Engine — central precision motor ─────────────────────────────────
// Single entry point for every snap operation across the editor. Stateless
// (settings + context passed per call) so the existing snapRef pattern in
// SceneCanvas keeps working unchanged.
//
// BL-26 scope (this file):
//   - snapRect()   — canvas object snap (delegates to CanvasSnapCollector)
//   - resolvePoint()/snapPoint() — complete spline vertices + axis targets
//   - snapAngle()  — rotate gizmo angle snap (BL-28 will activate)
//   - snapScale()  — scale gizmo/selection percentage increments
//
// Future BLs add collectors (Spline/Modifier/Timeline) without touching
// callers — they receive the same SnapResult shape via the same API.

import { canvasSnap, type CanvasSnapContext } from './CanvasSnapCollector'
import type { SnapResult, SnapRect, Vec2 } from './SnapCandidate'
import { snapRect as resolveTargets } from './AlignmentGuides'
import { validGridSpacing, gridSnappingEnabled } from './gridSettings'
import { nearestSplineVertex } from './splineVertexSnap'
import { snapIncrement as snapToStep } from './snapIncrement'
import { nearestHelperCurvePoint } from '../geometry/guides/ViewportMeasurement'
import { geometryHits, geometryLabels } from './geometryTargets'
import type { GeometryKind } from './geometryTargets'
import type { SnapPrecision } from './SnapPreferences'
import { constructionTargets } from './constructionTargets'

export const DEFAULT_SNAP_RADIUS_PX = 12

/** Engine settings — mirrors useSnapSettings hook, decoupled from React. */
export interface SnapEngineSettings {
  precision?: SnapPrecision
  cycle?: number
  single?: GeometryKind
  scopeLayerId?: string
  enabled:  boolean
  radiusPx: number
  targets: {
    grid:    boolean
    objects: boolean
    /** Immediate parent bounds; absent preserves older settings records. */
    parent?: boolean
    points:  boolean
    guides:  boolean
    pixel:   boolean
    vertex:  boolean
    segment: boolean
  }
  grid:  { sizePx: number; subdivisions?: number; visible?: boolean }
  angle: { enabled: boolean; stepDeg: number }
  scale: { enabled: boolean; stepPercent: number }
}

/** No-op result for when snap is disabled — keeps the call site branch-free. */
function noSnap(p: Vec2): SnapResult {
  return { snapped: false, point: p, delta: { x: 0, y: 0 }, guides: [] }
}

export class SnapEngine {
  constructor(private settings: SnapEngineSettings) {}

  /** Hot-swap settings (after a panel toggle). Stateless engine so we just
   *  replace the reference; no caches to invalidate yet. */
  setSettings(s: SnapEngineSettings) { this.settings = s }

  /** Prepare only geometry requested by this active flat editor. */
  get geometryKinds() { return this.settings.enabled ? this.settings.precision?.geometry : undefined }

  /** Current hit radius in composition pixels at the given CSS viewport zoom. */
  radiusWorld(zoom = 1): number {
    const scale = Number.isFinite(zoom) && zoom > 0 ? zoom : 1
    return Number.isFinite(this.settings.radiusPx) ? Math.max(0, this.settings.radiusPx) / scale : 0
  }

  /**
   * Resolve all enabled geometric targets together, independently per axis.
   * Nearest distance wins inside a constant screen-pixel radius. Exact ties
   * prefer custom guides, parent bounds, ordinary bounds/centers, then grid.
   * Raster callers can omit source-center anchors. Grid aligns the source origin to the same zero-origin composition lattice
   * drawn in the viewport. Pixel rounding is fallback only, preserving exact
   * fractional edge/grid hits. No target can overwrite an earlier axis winner.
   */
  snapRect(rect: SnapRect, ctx: CanvasSnapContext): SnapResult {
    const s = this.settings
    if (!s.enabled) return noSnap({ x: rect.x, y: rect.y })

    const targets = canvasSnap.collect({ ...ctx, includeObjects: s.targets.objects, includePoints: s.targets.points,
      parentBounds: s.targets.parent ? ctx.parentBounds : undefined,
      customGuides: s.targets.guides && !s.scopeLayerId ? ctx.customGuides?.filter(row => s.precision?.locked !== false || !row.locked) : undefined })
    if (gridSnappingEnabled(s) && validGridSpacing(s.grid.sizePx)) targets.push(
      { axis: 'v', position: snapToStep(rect.x, s.grid.sizePx), source: 'grid', originOnly: true },
      { axis: 'h', position: snapToStep(rect.y, s.grid.sizePx), source: 'grid', originOnly: true })
    const zoom = ctx.zoom && Number.isFinite(ctx.zoom) && ctx.zoom > 0 ? ctx.zoom : 1
    const radius = this.radiusWorld(zoom)
    if (rect.width && rect.height && ctx.geometry?.kinds.length) {
      const center = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }
      const hit = this.resolvePoint(center, ctx)
      if (hit.candidate) return { ...hit, point: { x: rect.x + hit.delta.x, y: rect.y + hit.delta.y } }
      if (s.single) return noSnap(rect)
    }
    if (s.precision?.spacing && rect.width && rect.height) {
      const smart = constructionTargets(rect, ctx.otherLayers, { x: ctx.canvasWidth / 2, y: ctx.canvasHeight / 2 }, radius)
      for (const hit of smart) if (hit.kind !== 'size') targets.push({ axis: hit.axis === 'x' ? 'v' : 'h',
        position: hit.value, source: 'layer-edge', sourceId: hit.sourceId, originOnly: true })
    }
    const resolved = resolveTargets(rect, targets, radius, ctx.includeCenterAnchors), guides = resolved.guides
    let nx = resolved.x, ny = resolved.y
    if (s.targets.pixel) {
      if (!guides.some(g => g.axis === 'v')) { nx = Math.round(nx); guides.push({ axis: 'v', position: nx, source: 'pixel' }) }
      if (!guides.some(g => g.axis === 'h')) { ny = Math.round(ny); guides.push({ axis: 'h', position: ny, source: 'pixel' }) }
    }
    return { snapped: guides.length > 0, point: { x: nx, y: ny }, delta: { x: nx - rect.x, y: ny - rect.y }, guides }
  }

  /**
   * Snap a clone translation to the nearest composition axis when the
   * pointer is already travelling almost horizontally or vertically.
   *
   * The tolerance combines the configured screen-pixel snap radius with an
   * 8° angular corridor. It is intentionally gated by the master snap switch
   * and does not affect ordinary move drags; clone callers opt into this
   * interaction-specific rule explicitly.
   */
  snapTranslationAxis(delta: Vec2, zoom = 1): Vec2 {
    if (!this.settings.enabled || !Number.isFinite(delta.x) || !Number.isFinite(delta.y)) return delta
    const radius = this.radiusWorld(zoom)
    const angular = Math.tan(8 * Math.PI / 180)
    const horizontalTolerance = Math.max(radius, Math.abs(delta.x) * angular)
    const verticalTolerance = Math.max(radius, Math.abs(delta.y) * angular)
    if (Math.abs(delta.x) >= Math.abs(delta.y) && Math.abs(delta.y) <= horizontalTolerance) {
      return { x: delta.x, y: 0 }
    }
    if (Math.abs(delta.y) > Math.abs(delta.x) && Math.abs(delta.x) <= verticalTolerance) {
      return { x: 0, y: delta.y }
    }
    return delta
  }

  /** Point acquisition prefers the nearest complete spline anchor or helper
   * point/curve within the CSS-pixel radius, then falls back to per-axis
   * targets. Exact ties preserve complete vertex or fixed helper anchors.
   * Disabled snapping preserves the cursor even with an equal-size resize origin.
   * Rectangle movement retains its old bounds-only contract. No cursor warp. */
  resolvePoint(point: Vec2, context: CanvasSnapContext): SnapResult {
    const radius = this.radiusWorld(context.zoom)
    const { precision, single, scopeLayerId, cycle = 0 } = this.settings
    const vertex = !single && this.settings.enabled && this.settings.targets.vertex
      ? nearestSplineVertex(context.splineVertices ?? [], point, radius) : undefined
    let distance = vertex ? Math.hypot(vertex.x - point.x, vertex.y - point.y) : radius
    let helper: NonNullable<CanvasSnapContext['helperTargets']>[number] | undefined
    if (this.settings.enabled && this.settings.targets.guides && !single && !scopeLayerId) {
      for (const target of context.helperTargets ?? []) {
        if (context.excludedHelperIds?.has(target.helperId) || target.locked && precision?.locked === false) continue
        const delta = Math.hypot(target.point.x - point.x, target.point.y - point.y)
        if (delta < distance || delta === distance && helper && (target.helperId < helper.helperId ||
            target.helperId === helper.helperId && target.partId < helper.partId)) { helper = target; distance = delta }
      }
      for (const curve of context.helperCurves ?? []) {
        if (context.excludedHelperIds?.has(curve.helperId) || curve.locked && precision?.locked === false) continue
        const projected = nearestHelperCurvePoint(curve, point)
        if (!projected) continue
        const delta = Math.hypot(projected.x - point.x, projected.y - point.y)
        if (delta < distance || delta === distance && helper?.partId === 'curve' && curve.helperId < helper.helperId) {
          helper = { point: projected, kind: curve.kind, helperId: curve.helperId, partId: 'curve', locked: curve.locked }
          distance = delta
        }
      }
    }
    if (this.settings.enabled && context.geometry?.kinds.length) {
      const sources = context.geometry.sources.filter(source => source.helper ?
        !scopeLayerId && this.settings.targets.guides && !context.excludedHelperIds?.has(source.id) &&
          (precision?.locked !== false || !source.locked) : !scopeLayerId || source.id === scopeLayerId)
      const hits = geometryHits({ ...context.geometry, sources, kinds: single ? [single] : context.geometry.kinds,
        origin: context.origin ?? context.geometry.origin,
        fraction: precision?.fraction ?? context.geometry.fraction }, point, radius)
      const hit = hits[(cycle % hits.length + hits.length) % hits.length]
      const fixed = vertex || helper && helper.partId !== 'curve'
      if (hit && (single || cycle || precision?.priority === 'geometry' || (!(precision?.priority === 'anchors' && fixed) &&
          (hit.distance < distance || hit.distance === distance && !fixed)))) {
        return { snapped: true, point: hit.point, delta: { x: hit.point.x - point.x, y: hit.point.y - point.y }, guides: [],
          candidate: { type: hit.kind === 'tangent' ? 'pathTangent' : 'geometry', point: hit.point,
            ...(hit.source.helper ? { sourceHelperId: hit.source.id } : { sourceLayerId: hit.source.id }),
            partId: hit.kind + ':' + hit.part, distancePx: hit.distance, priority: 2, label: geometryLabels[hit.kind],
            options: hits.length } }
      }
    }
    if (helper) return { snapped: true, point: helper.point, delta: { x: helper.point.x - point.x, y: helper.point.y - point.y },
      guides: [], candidate: { type: helper.kind === 'tangent' ? 'pathTangent' : 'guide', point: helper.point,
        sourceHelperId: helper.helperId, partId: helper.partId, distancePx: distance,
        priority: helper.partId === 'curve' ? 1 : 2, label: helper.kind === 'tangent' ? 'Tangent contact' : 'Viewport helper' } }
    if (vertex) return { snapped: true, point: { x: vertex.x, y: vertex.y }, delta: { x: vertex.x - point.x, y: vertex.y - point.y }, guides: [],
      candidate: { type: 'vertex', point: { x: vertex.x, y: vertex.y }, priority: 3, label: 'Spline vertex', sourceLayerId: vertex.layerId,
        partId: vertex.pointId, distancePx: distance, vertex } }
    if (single) return noSnap(point)
    const result = this.snapRect({ ...point, width: 0, height: 0 }, context)
    if (this.settings.enabled && precision?.spacing && context.origin) {
      const { origin } = context
      const sizes = constructionTargets({ ...origin, width: Math.abs(point.x - origin.x), height: Math.abs(point.y - origin.y) },
        context.otherLayers, origin, radius)
      for (const axis of ['x', 'y'] as const) {
        const target = sizes.find(hit => hit.kind === 'size' && hit.axis === axis && hit.value > 0)
        const key = axis === 'x' ? 'v' : 'h'
        if (!target || result.guides.some(guide => guide.axis === key) && target.distance >= Math.abs(result.delta[axis])) continue
        const position = origin[axis] + Math.sign(point[axis] - origin[axis]) * target.value
        result.point[axis] = position; result.delta[axis] = position - point[axis]; result.snapped = true
        result.guides = result.guides.filter(guide => guide.axis !== key)
        result.guides.push({ axis: key, source: 'layer-edge', sourceId: target.sourceId, position })
      }
    }
    return result
  }

  /**
   * With a prepared context, use the same vertex/axis acquisition contract.
   * Legacy context-free callers retain their unconditional grid/pixel policy.
   * Guide curves are projected only in prepared composition contexts.
   */
  snapPoint(p: Vec2, context?: CanvasSnapContext): Vec2 {
    if (context) return this.resolvePoint(p, context).point
    const s = this.settings
    if (!s.enabled) return p
    let nx = p.x, ny = p.y
    if (gridSnappingEnabled(s)) {
      nx = snapToStep(nx, s.grid.sizePx)
      ny = snapToStep(ny, s.grid.sizePx)
    }
    if (s.targets.pixel) {
      nx = Math.round(nx)
      ny = Math.round(ny)
    }
    return { x: nx, y: ny }
  }

  /**
   * Snap a rotation angle (degrees). BL-28: when angle.enabled, rounds to
   * the nearest stepDeg multiple. Identity otherwise.
   */
  snapAngle(deg: number): number {
    if (!this.angleSnappingEnabled) return deg
    return snapToStep(deg, this.settings.angle.stepDeg)
  }

  /** Rotation is independently enabled; Move's switch does not gate it. */
  get angleSnappingEnabled(): boolean {
    const cfg = this.settings.angle
    return cfg.enabled && Number.isFinite(cfg.stepDeg) && cfg.stepDeg > 0
  }

  /**
   * Snap a scale factor. BL-29: when scale.enabled, rounds to the nearest
   * stepPercent multiple (5% step → snaps to 1.00, 1.05, 1.10, …).
   */
  snapScale(s: number): number {
    const cfg = this.settings.scale
    if (!this.scaleSnappingEnabled) return s
    const step = cfg.stepPercent / 100
    return snapToStep(s, step)
  }

  /** Scale increments are independent of Move's point/edge snapping switch. */
  get scaleSnappingEnabled(): boolean {
    const cfg = this.settings.scale
    return cfg.enabled && Number.isFinite(cfg.stepPercent) && cfg.stepPercent > 0
  }
}
