// ── Layer Effects ─────────────────────────────────────────────────────────────
// CSS-filter-equivalent effects applied per layer via ctx.filter.
// All values are animatable (see ANIMATABLE_PROPERTIES in editor.ts).

export interface LayerEffects {
  /** Gaussian blur in px. 0 = no blur. Range 0–50. */
  blur?: number
  /** Brightness percentage. 100 = normal. Range 0–200. */
  brightness?: number
  /** Contrast percentage. 100 = normal. Range 0–200. */
  contrast?: number
  /** Saturation percentage. 100 = normal. Range 0–200. */
  saturate?: number
}

/**
 * Plugin-based effect (glow, shadow, etc.). Applied AFTER the layer is
 * rendered to an offscreen canvas. See lib/effects/EffectRegistry.ts.
 */
export interface PluginEffect {
  id:      string
  type:    string
  enabled: boolean
  params:  Record<string, unknown>
}

// ── Motion Blur ───────────────────────────────────────────────────────────────
// Temporal trail effect: renders N low-opacity copies of a layer at past time
// positions, driven by the layer's velocity. Computed in CanvasRenderer
// (not in effectsChain — requires temporal evaluation).

export interface MotionBlurConfig {
  enabled: boolean
  /** Number of trail copies rendered behind the layer (3–12). Default 6. */
  trailCount: number
  /** ms between each trail step. 0 = auto (1000 / composition.frameRate). */
  frameInterval: number
  /** Opacity of the nearest trail (0–1). Farthest trail opacity → 0. Default 0.6. */
  maxOpacity: number
  /** Min px/interval speed to activate trails. Prevents static flicker. Default 0.5. */
  velocityThreshold: number
  /** When true, real-time evaluation is skipped — bakedGroupId layers are used. */
  baked: boolean
  /** Id of the group layer containing time-shifted instanceOf trail layers. */
  bakedGroupId?: string
}

// ── Motion Path ───────────────────────────────────────────────────────────────
// Animate a layer along an SVG cubic-bezier path.
// The path itself is NOT animatable — it is a static design decision.
// Animate position by keyframing the track 'motionPath.offset' (0→1).

export interface MotionPath {
  /** SVG path string, e.g. "M 0 0 C 100 50 200 50 300 0" */
  pathData: string
  /** When true, rotate layer to align with the path tangent direction */
  autoRotate?: boolean
}

/**
 * Follow Path binding — drives a target layer from an existing Path,
 * Spline or Path Stroke. Distinct from MotionPath (which uses an inline SVG path
 * string): FollowPath REFERENCES an existing path layer in the scene, so
 * editing the path updates every follower.
 */
export interface FollowPath {
  /** Id of a path-type layer in the scene. */
  pathLayerId: string
  /** New bindings put the follower pivot on the curve. Omitted on older
   * projects, where the unpivoted transform origin followed the curve. */
  attachment?: 'pivot'
  /** Additional displacement in unprojected composition pixels (right/down).
   * Independent of tangent, parent scaling and viewport tool axes. */
  offsetX?: number
  offsetY?: number
  /** 0–1 arc-length progress along the path. Animatable via the
   *  `followPath.progress` track on the timeline. `assignMotionPathToLayer`
   *  seeds 0 → 1 keyframes on assign so the motion is editable visually. */
  progress?: number
  /** Rotate the layer to face along the path tangent. */
  orientToPath?: boolean
  /** Face the screen-space right normal (ty, -tx) instead of the tangent. */
  orientToNormal?: boolean
  /** Extra rotation added on top of tangent (degrees). */
  rotationOffset?: number
  /** Perpendicular offset from the path (px). */
  perpendicularOffset?: number
}

// ── Canvas filter builder (used by renderer) ──────────────────────────────────
// Pure function — no side effects, safe to call every frame.
/** Convert composition-pixel blur to backing pixels. Percentage filters retain their units. */
export function buildEffectsFilter(e?: LayerEffects, pixelScale = 1): string {
  if (!e) return 'none'
  const parts: string[] = []
  if (e.blur       != null) parts.push(`blur(${e.blur * pixelScale}px)`)
  if (e.brightness != null) parts.push(`brightness(${e.brightness}%)`)
  if (e.contrast   != null) parts.push(`contrast(${e.contrast}%)`)
  if (e.saturate   != null) parts.push(`saturate(${e.saturate}%)`)
  return parts.length ? parts.join(' ') : 'none'
}
