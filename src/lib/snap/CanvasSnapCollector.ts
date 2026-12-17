// ── Canvas Snap Collector ─────────────────────────────────────────────────
// Wraps the legacy AlignmentGuides math so SnapEngine doesn't have to know
// about the underlying axis-line representation. When BL-27/30 add new
// collectors (SplineSnapCollector, SmartGuideEngine), they implement the
// same shape and the engine treats them identically.
//
// Pure pass-through for now — the math itself stays in AlignmentGuides.ts
// because it's battle-tested via SceneCanvas. Future refactors can move
// the implementation in here without affecting callers.

import {
  buildSnapTargets, snapRect as snapRectLegacy,
  type Rect, type SnapTarget,
} from './AlignmentGuides'
import type { SnapResult, SnapRect, SplineVertexTarget } from './SnapCandidate'
import type { guideHelperTargets, HelperCurveTarget } from '../geometry/guides/ViewportMeasurement'
import type { SceneGuide } from '../geometry/guides/SceneGuide'
import type { GeometryQuery } from './geometryTargets'

export interface CanvasSnapContext {
  canvasWidth:  number
  canvasHeight: number
  /** Other layers on the canvas — the moving one(s) excluded by the caller. */
  otherLayers: Array<Rect & { id: string }>
  /** Optional persisted editor reference lines. Hidden guides are excluded;
   * locked guides remain snap targets. Values use composition pixels. */
  customGuides?: readonly SceneGuide[]
  helperTargets?: ReturnType<typeof guideHelperTargets>
  helperCurves?: readonly HelperCurveTarget[]
  /** Exclude moving helper IDs without masking an unrelated layer of the same name. */
  excludedHelperIds?: ReadonlySet<string>
  /** Engine-supplied policy; defaults preserve existing direct callers. */
  includeObjects?: boolean
  includePoints?: boolean
  /** Raster selection bounds may snap by edges only. Defaults to edges and centers. */
  includeCenterAnchors?: boolean
  parentBounds?: readonly Rect[]
  /** CSS pixels per composition pixel; the engine converts screen hit radius. */
  zoom?: number
  /** Optional prepared anchors; callers exclude moving geometry as needed. */
  splineVertices?: readonly SplineVertexTarget[]
  /** Optional evaluated flat geometry. Origin belongs to this gesture only. */
  geometry?: GeometryQuery
  origin?: { x: number; y: number }
}

/** Pluggable collector contract — every future collector implements this. */
export interface SnapCollector<TInput, TOutput> {
  collect(input: TInput): TOutput
}

export class CanvasSnapCollector implements SnapCollector<CanvasSnapContext, SnapTarget[]> {
  collect(ctx: CanvasSnapContext): SnapTarget[] {
    return [...(ctx.customGuides ?? []).filter(guide => !guide.hidden && Number.isFinite(guide.position))
        .map(guide => ({ axis: guide.axis, position: guide.position, source: 'custom-guide' as const, sourceId: guide.id })),
      ...buildSnapTargets(ctx.canvasWidth, ctx.canvasHeight, ctx.otherLayers, {
        edges: ctx.includeObjects !== false, centers: ctx.includePoints ?? (ctx.includeObjects !== false), parents: ctx.parentBounds })]
  }

  /** Apply object-snap (canvas + layer edges/centres) to a rectangle. */
  snapRect(rect: SnapRect, ctx: CanvasSnapContext, thresholdPx: number): SnapResult {
    const targets = this.collect(ctx)
    const res = snapRectLegacy(rect, targets, thresholdPx, ctx.includeCenterAnchors)
    const dx = res.x - rect.x
    const dy = res.y - rect.y
    return {
      snapped: res.guides.length > 0,
      point:   { x: res.x, y: res.y },
      delta:   { x: dx, y: dy },
      guides:  res.guides,
    }
  }
}

/** Singleton — collectors are stateless, no reason to re-instantiate. */
export const canvasSnap = new CanvasSnapCollector()
