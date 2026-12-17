import type { Layer } from '@/lib/types'
import type { CloneMode } from '@/lib/clone/CloneTypes'
import type { Matrix2D } from '@/lib/geometry/Matrix2D'
import type { RotationGesture } from '@/lib/canvas/math/rotationGesture'
import type { SelectionResizeHandle } from '@/lib/canvas/math/selectionResize'
import type { PreparedTransformTarget } from '@/lib/canvas/math/preparedTransforms'
import type { PathBounds } from '@/lib/geometry/computePathBounds'

/** Resize-handle identifiers (8-point selection frame). */
export type Handle = SelectionResizeHandle

export interface MoveState {
  /** Captured unit axes in composition space; omitted means legacy Scene. */
  axisFrame?: Matrix2D
  kind: 'move'
  /** Primary (the layer actually clicked). Used for snapshot + selection focus. */
  layerId: string
  originalLayer: Layer
  /** All layers being moved together — primary + multi-selection peers.
   *  baseX/baseY are the layer's DISPLAYED position at drag start (keyframe /
   *  motionPath / followPath evaluated), so a keyframed layer drags from where
   *  it's actually shown instead of jumping to its static transform value. */
  movingLayers: { id: string; originalLayer: Layer; baseX: number; baseY: number }[]
  startClientX: number
  startClientY: number
  width:  number
  height: number
  /** Visual box offset from transform origin for centered root splines. */
  boundsOffsetX?: number
  boundsOffsetY?: number
  /** Forced single-axis constraint (Move-mode axis arrows). Null = free.
   *  Distinct from Shift-while-dragging which dynamically picks the
   *  dominant axis — this is a hard lock set by the user clicking an arrow. */
  axisLock?: 'x' | 'y' | null
  /** Copy/instance gesture resolved from the shortcut registry at pointer-down.
   * After the CSS-pixel threshold the source remains in place while a prepared
   * forest is previewed with stable IDs. Release commits that exact copy and
   * every relevant timeline once; undefined means an ordinary source move. */
  cloneMode?: CloneMode
  /** Evaluated selection roots and parent inverses borrowed for this gesture. */
  perspectiveTargets?: readonly import('@/lib/canvas/math/perspectiveMove').PerspectiveMoveTarget[]
  targets?: readonly PreparedTransformTarget[]
}

export interface ResizeState {
  kind: 'resize'
  layerId: string
  originalLayer: Layer
  handle: Handle
  startClientX: number
  startClientY: number
  /** Complete displayed layer inverse; geometry dimensions are layer-local. */
  worldToLocal?: Matrix2D
  /** Evaluated layer-local TRS, when animation changes the visible pose. */
  displayTransform?: Layer['transform']
  /** Measured local text bounds at the start of the gesture, in pixels. */
  textSize?: NonNullable<Layer['size']>
}

export interface AnchorState {
  kind: 'anchor'
  layerId: string
  originalLayer: Layer
  startClientX: number
  startClientY: number
  parentWorld: Matrix2D
  displayTransform: Layer['transform']
}

/** Rotation drag — rotates the layer (or multi-select group) around a pivot. */
export interface RotateState {
  kind: 'rotate'
  layerId: string
  originalLayer: Layer
  /** Pointer position at drag start (shared with other drag kinds). */
  startClientX: number
  startClientY: number
  /** Initial angle (degrees) from anchor to pointer at drag start. */
  startAngle: number
  /** Original rotation (degrees) so we can add the delta on top. */
  originalRotation: number
  /** World coords of the layer's anchor (rotation pivot). */
  anchorWorldX: number
  anchorWorldY: number
  /** Single-layer rotation in the parent's displayed coordinate system. */
  gesture?: RotationGesture
  /** Evaluated selection roots; world-space composition is used for multi-rotate. */
  targets?: readonly PreparedTransformTarget[]
  /** BL-03: When set, the drag rotates EVERY layer here around the common
   *  pivot (anchorWorldX/Y, which is the selection center). Each layer's
   *  origin is stored so the rotated position is computed from a stable
   *  snapshot, not the live (intermediate-render) value. */
  multiLayerOrigins?: Array<{
    layerId: string
    originalLayer: Layer
    originalX: number
    originalY: number
    originalRotation: number
  }>
}

export interface PathPointDrag {
  kind: 'pathPoint'
  layerId: string
  originalLayer: Layer
  startClientX: number
  startClientY: number
  /** Index of the anchor being moved in layer.path.anchors */
  anchorIndex: number
  /** Transient multi-selection for a shared local displacement. */
  anchorIndices?: readonly number[]
  /** Which part of the anchor is being moved */
  part: 'anchor' | 'inHandle' | 'outHandle'
  /** Displayed composition-to-layer inverse captured before the edit. */
  worldToLocal: Matrix2D
}

/**
 * BL-66 — Pen Tool: placing a new anchor.
 *
 * On mousedown in pen mode (no hit), we begin a transaction and append a
 * provisional corner anchor at the click point. As the user drags, we
 * upgrade it to a smooth anchor with bezier handles (outHandle at the
 * cursor, inHandle mirrored). On mouseup with drag distance ≤ 5px we
 * commit a corner; otherwise we commit the smooth anchor.
 */
export interface NewAnchorDrawDrag {
  kind: 'newAnchorDraw'
  layerId: string
  originalLayer: Layer
  /** Layer-local anchor position (where the user clicked). */
  anchorX: number
  anchorY: number
  /** Client-space mousedown position to compute drag distance. */
  startClientX: number
  startClientY: number
  /** Index of the anchor that was provisionally appended. */
  anchorIndex: number
  /** Displayed composition-to-layer inverse; legacy root callers may omit it. */
  worldToLocal?: Matrix2D
}

/** Scale-mode axis gizmo drag — modifies transform.scaleX / scaleY
 *  rather than the layer's width/height (which is what ResizeState does). */
export interface ScaleAxisState {
  /** Captured unit axes in composition space; omitted means legacy Scene. */
  axisFrame?: Matrix2D
  kind: 'scaleAxis'
  layerId: string
  originalLayer: Layer
  /** Which axis the user grabbed: x / y / both (centre uniform). */
  axis: 'x' | 'y' | 'both'
  startClientX: number
  startClientY: number
  /** BL-03: When set, the drag scales EVERY layer here around (pivotX, pivotY).
   *  Each layer's origin snapshot is captured at drag start so positions are
   *  recomputed from a stable baseline. */
  multiLayerOrigins?: Array<{
    layerId: string
    originalLayer: Layer
    originalX: number
    originalY: number
    originalScaleX: number
    originalScaleY: number
  }>
  pivotX?: number
  pivotY?: number
  /** Evaluated selection roots and their complete parent coordinate systems. */
  targets?: readonly PreparedTransformTarget[]
  /** A common selection-frame handle scales all roots around the opposite
   * world edge/corner. Bounds/handle are immutable gesture-start values. */
  selectionResize?: { bounds: PathBounds; handle: Handle }
}

/** BL-73 Sprint 4 — dragging a spline on-curve point. */
export interface SplinePointDrag {
  /** Captured unit axes in composition space; omitted means legacy Scene. */
  axisFrame?: Matrix2D
  /** Existing timeline edit context for an evaluated point pose. */
  pointPose?: import('@/components/splineEdit/useSplinePointAuthoring').SplinePointPoseDrag
  kind: 'splinePoint'
  /** Optional multi-point selection; omitted preserves the legacy single-point drag. */
  pointIds?: readonly string[]
  layerId: string
  originalLayer: Layer
  pointId: string
  startClientX: number
  startClientY: number
  /** Local point position at drag start. */
  startX: number
  startY: number
  /** Rendered inverse at drag start, including the complete parent chain. */
  worldToLocal: Matrix2D
}

/** BL-73 Sprint 4 — dragging a spline bezier handle. */
export interface SplineHandleDrag {
  /** A native keyed handle gesture borrows the same pose recorder as Point. */
  pointPose?: import('@/components/splineEdit/useSplinePointAuthoring').SplineHandlePoseDrag
  /** Captured unit axes in composition space; omitted means legacy Scene. */
  axisFrame?: Matrix2D
  kind: 'splineHandle'
  layerId: string
  originalLayer: Layer
  pointId: string
  handleKind: 'in' | 'out'
  startClientX: number
  startClientY: number
  /** Local handle position at drag start. */
  startX: number
  startY: number
  /** Rendered inverse at drag start, including the complete parent chain. */
  worldToLocal: Matrix2D
}

/** Local sub-object transform. The complete inverse and local anchor pivot are
 * pinned at gesture start, with unique point IDs and immutable source geometry.
 * No layer transform or keyframe target is edited by this drag. */
export interface SplineGeometryDrag {
  /** Point-level keyed pose owns source admission and recording when present. */
  pointPose?: import('@/components/splineEdit/useSplinePointAuthoring').SplinePointPoseDrag
  /** Captured unit axes in composition space; omitted means legacy Scene. */
  axisFrame?: Matrix2D
  kind: 'splineGeometry'
  layerId: string
  originalLayer: Layer
  pointIds: readonly string[]
  operation: 'move' | 'rotate' | 'scale'
  /** Hard X/Y constraint in the captured toolbox axis frame. */
  axisLock?: 'x' | 'y' | null
  startClientX: number
  startClientY: number
  startLocal: { x: number; y: number }
  pivot: { x: number; y: number }
  worldToLocal: Matrix2D
}

/** Whole-mesh local geometry gesture; its stable modifier ID belongs to this
 * preview/commit session. Layer placement, anchor, topology and UVs stay fixed. */
export interface MeshGeometryDrag extends Omit<SplineGeometryDrag, 'kind' | 'pointIds' | 'pointPose'> {
  kind: 'meshGeometry'
  /** Selected stable vertices; omission preserves whole-mesh Object editing. */
  vertexIds?: readonly string[]
  /** Snapshot of local influence at gesture start. */
  weights?: ReadonlyMap<string, number>
  modifierId: string
}

export type ActiveDrag =
  | MoveState
  | ResizeState
  | AnchorState
  | PathPointDrag
  | NewAnchorDrawDrag
  | RotateState
  | ScaleAxisState
  | SplinePointDrag
  | SplineHandleDrag
  | SplineGeometryDrag
  | MeshGeometryDrag

/** CSS cursor for each resize handle (diagonal pairs share a cursor). */
export const HANDLE_CURSORS: Record<Handle, string> = {
  nw: 'nwse-resize', se: 'nwse-resize',
  ne: 'nesw-resize', sw: 'nesw-resize',
  n:  'ns-resize',   s:  'ns-resize',
  e:  'ew-resize',   w:  'ew-resize',
}
