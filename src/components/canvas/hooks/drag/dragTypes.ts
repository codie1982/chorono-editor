import type { ChronoScene } from '@/lib/types'
import type { Guide } from '@/lib/snap/AlignmentGuides'
import type { ViewportLayerChange } from '@/lib/editor/viewportKeyframes'
import type { CloneForestCommand } from '@/lib/editor/commands-clone-forest'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'

/** One source-layer edit. Explicit paths retain rendered edits whose desired
 * value happens to equal the authored fallback, but differs from an active key. */
export type CanvasLayerChange = ViewportLayerChange

/** Detached preview state owned by one gesture; overrides never enter scene JSON. */
export interface CanvasDragPreview {
  scene: ChronoScene
  changes: CanvasLayerChange[]
  overrides: Map<string, number>
  guides: Guide[]
  label?: string
  /** Actually reached handle/anchor in composition pixels; editor feedback only. */
  snapPoint?: { x: number; y: number }
  /** Exact prepared forest command behind a clone preview; IDs stay fixed. */
  cloneCommand?: CloneForestCommand
  /** Root-parent-local translation reached by this clone gesture. */
  cloneOffset?: { x: number; y: number }
  /** Complete canonical geometry-stack command; bypasses layer TRS/key editing. */
  geometryCommand?: EditorCommand
  /** Frame-local positions for a native spline point animation gesture. */
  splinePointPositions?: import('@/components/splineEdit/useSplinePointAuthoring').SplinePointPositions
}

/** Backward-compatible aliases; object and motion-key gestures share one
 * authoritative pointer/capture contract. */
export type { EditorPointerSample as CanvasPointerSample,
  EditorPointerStart as CanvasPointerStart } from '../../interactions/EditorPointerSession'
