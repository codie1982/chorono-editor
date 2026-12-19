// ── Shape Style System ────────────────────────────────────────────────────────
// fill and stroke are both optional — enabling fill-only, stroke-only, or both.

// ── Gradient ──────────────────────────────────────────────────────────────────

export interface GradientStop {
  /** Stable within the owning ramp. Legacy ramps resolve IDs lazily. */
  id?: string
  /** Position along the gradient axis: 0 (start) → 1 (end) */
  offset: number
  /** Hex colour string: '#rrggbb' or '#rrggbbaa' */
  color: string
  /** Stop alpha 0–100, multiplied by any alpha in color. Omitted means 100. */
  opacity?: number
  /** Position of the 50% color mix between this stop and the next by offset. Default 0.5. */
  midpoint?: number
}

export interface GradientFill {
  type: 'linear' | 'radial' | 'angle' | 'reflected' | 'diamond'
  /** Non-radial direction in degrees: 0 = left→right, 90 = top→bottom; retained legacy convention */
  angle?: number
  /** At least two stops required for a valid gradient */
  stops: GradientStop[]
}

// ── Fill ──────────────────────────────────────────────────────────────────────

export interface ShapeFill {
  type: 'solid' | 'gradient' | 'image' | 'none'
  /** Last active mode while type is None. Inactive payloads remain on this
   * fill; representation conversion can restore the exact paint without
   * guessing from stale gradient/image data. Optional for legacy scenes. */
  disabledType?: 'solid' | 'gradient' | 'image'
  /** Solid fill colour (hex) */
  color?: string
  /** Fill opacity 0–100, independent of layer opacity. Default 100. */
  opacity?: number
  /** Used when type === 'gradient' */
  gradient?: GradientFill
  /** Shared static image paint; inactive mode data is retained for switching. */
  image?: ImagePaint
}

/** Serializable image placement inside a local paint box. Fit is applied first,
 * then uniform scale/rotation around the box centre plus offsets in local px.
 * `fill` means Stretch in the UI. Assets are shared registry IDs, never decoded
 * pixels/URLs. Positive rotation is clockwise in Canvas coordinates. */
export interface ImagePaint {
  version: 1
  assetId: string
  fit?: 'cover' | 'contain' | 'fill'
  offsetX?: number
  offsetY?: number
  scale?: number
  rotationDeg?: number
  /** Repeat the placed image as a seamless 2D tile; omitted preserves image fit. */
  repeat?: boolean
}

// ── Stroke ────────────────────────────────────────────────────────────────────

export type StrokeAlignment = 'inside' | 'center' | 'outside'
export type LineCap  = 'butt' | 'round' | 'square'
export type LineJoin = 'miter' | 'round' | 'bevel'

// ── Trim Path ─────────────────────────────────────────────────────────────────

/**
 * Trims the visible portion of a stroke path.
 * All values are normalised 0–1 (fraction of total path length).
 *
 * Example — ring progress animation:
 *   start: 0, end: 0→1 (keyframed), offset: 0
 *
 * Example — rotating loader:
 *   start: 0, end: 0.25, offset: 0→1 (keyframed)
 */
export interface TrimPathDefinition {
  /** Start of visible segment (0 = path start). Animatable. */
  start: number
  /** End of visible segment (1 = path end). Animatable. */
  end: number
  /** Shifts the whole trim window along the path. Animatable. */
  offset: number
  /**
   * Trim mode:
   *   - 'static'        : start/end are absolute (default — current behavior)
   *   - 'movingSegment' : start/end + offset wrap around path end; use
   *                       segmentLength for a fixed-size window travelling
   *                       along the path (orbiting light, worm trail).
   */
  mode?: 'static' | 'movingSegment'
  /** Length of the visible window in `movingSegment` mode (0–1). */
  segmentLength?: number
}

export interface ShapeStroke {
  /** Omitted preserves legacy gradient-if-present behavior. None retains the
   * authored width/color/gradient/trim so existing keys survive re-enabling. */
  type?: 'solid' | 'gradient' | 'pattern' | 'none'
  color: string
  /** Stroke thickness in px */
  width: number
  /** Stroke opacity 0–100. Default 100. */
  opacity?: number
  /** Where to draw relative to path edge. Default 'center'. */
  alignment?: StrokeAlignment
  /** Dash pattern, e.g. [] = solid, [8,4] = dashed, [2,4] = dotted */
  dashArray?: number[]
  /** False retains the authored dash sequence but paints a solid stroke. */
  dashEnabled?: boolean
  lineCap?:  LineCap
  lineJoin?: LineJoin
  /** Optional trim — hides parts of the stroke for reveal / progress animations. */
  trim?: TrimPathDefinition
  /**
   * Optional gradient stroke. When set, the renderer uses this gradient as
   * the stroke style instead of `color`. Linear gradient uses `angle`,
   * radial uses the shape centre + min(w,h)/2.
   */
  gradient?: GradientFill
  /** Pattern stroke borrows the same registered image/placement as image fill. */
  image?: ImagePaint
}

// ── Unified ShapeStyle ────────────────────────────────────────────────────────

export interface ShapeStyle {
  /** undefined = no fill (fully transparent background) */
  fill?: ShapeFill
  /** undefined = no stroke (no border) */
  stroke?: ShapeStroke
  /** Rect only. 0 = sharp corners. Animatable. */
  cornerRadius?: number
}

// ── Scenario examples ─────────────────────────────────────────────────────────
/*
  Fill only (solid blue):
    style: { fill: { type: 'solid', color: '#3B82F6' } }

  Stroke only (border, no background):
    style: { stroke: { color: '#3B82F6', width: 2 } }

  Semi-transparent fill + inside border:
    style: {
      fill:   { type: 'solid', color: '#3B82F6', opacity: 40 },
      stroke: { color: '#ffffff', width: 1, alignment: 'inside' },
    }

  Linear gradient:
    style: {
      fill: {
        type: 'gradient',
        gradient: {
          type: 'linear', angle: 135,
          stops: [{ offset: 0, color: '#6366F1' }, { offset: 1, color: '#EC4899' }],
        },
      },
    }

  Dashed border, no fill:
    style: { stroke: { color: '#F59E0B', width: 2, dashArray: [8,4], lineCap: 'round' } }
*/
