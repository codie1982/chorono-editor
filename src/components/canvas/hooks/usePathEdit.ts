import { depth25DInspectionScene } from '@/lib/depth25d/authoringView'
import { useCallback, useRef, useState, useEffect, type MutableRefObject } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { ActiveDrag } from '../types/canvasDragTypes'
import {
  setAnchor, hitTestPath, hitTestSegment, insertAnchorOnSegment, togglePathClosed,
} from '@/lib/path/pathOps'
import { makeUpdateLayerCmd } from '@/lib/editor/commands-layer'
import type { OverrideMap } from '@/lib/evaluator'
import { resolvePathEditGeometry } from '../pathEditGeometry'
import { snapToGrid } from '@/lib/canvas/math/coordinateMath'
import { getEditablePath, canEditPathPoints, withEditedPath } from '@/lib/path/editablePath'

export interface UsePathEditOptions {
  editorRef: { current: EditorStateReturn }
  sceneRef: { current: ChronoScene }
  dragRef: MutableRefObject<ActiveDrag | null>
  /** Attach the window pointer listeners (from useCanvasDrag). */
  startDrag: (event?: { pointerId: number; currentTarget: Element }) => void
  toolMode?: string
  timeMs: number
  overrides?: OverrideMap
  zoom: number
  selectedId?: string | null
  gridStep?: number
}

export type PathAction = 'Draw' | 'Edit' | 'Add Point' | 'Remove Point'
export interface UsePathEditReturn {
  mode: PathAction
  setMode(mode: PathAction): void
  selected: readonly number[]
  changePoints(operation: 'Remove' | 'Corner' | 'Smooth' | 'Bézier'): void
  /**
   * Pen / path-edit pointerdown on the selected path layer. Returns true if it
   * handled the event (anchor/handle drag, segment insert, or new-anchor draw);
   * false if the caller should fall through to normal layer selection.
   */
  tryStartPathEdit: (
    selectedLayer: Layer,
    cx: number,
    cy: number,
    e: React.PointerEvent,
  ) => boolean
}

/**
 * BL-03 / BL-66 Pen tool for paths and Custom strokes. Drags anchors / bezier handles,
 * inserts anchors on segments, closes a new contour on returning to the
 * first anchor, and appends new anchors (corner → smooth on drag) in pen mode.
 */
export function usePathEdit(opts: UsePathEditOptions): UsePathEditReturn {
  const { editorRef, sceneRef, dragRef, startDrag, toolMode, timeMs, overrides, zoom } = opts

  const { selectedId, gridStep = 0 } = opts
  const [mode, setMode] = useState<PathAction>('Draw')
  const [selected, select] = useState<number[]>([])
  const drawing = useRef<string | null>(null)
  useEffect(() => {
    drawing.current = null
    closePathClickRef.current = null
    select([])
    setMode('Draw')
  }, [selectedId, toolMode])

  /** One immutable command per selection, with lengths computed in layer pixels. */
  const changePoints: UsePathEditReturn['changePoints'] = operation => {
    const editor = editorRef.current
    const layer = editor.getScene().layers.find(row => row.id === selectedId)
    if (!layer || editor.isTransactionActive() || !canEditPathPoints(layer, true) || !selected.length) return
    let path = getEditablePath(layer)!
    const points = path.anchors
    if (selected.some(i => !points[i])) return
    if (operation === 'Remove') {
      const anchors = points.filter((_, i) => !selected.includes(i))
      path = { ...path, closed: path.closed && anchors.length >= 2, anchors }
      select([])
    } else for (const index of selected) {
      const point = points[index]
      if (operation === 'Corner') {
        path = setAnchor(path, index, { pointType: 'corner', inX: undefined, inY: undefined, outX: undefined, outY: undefined })
        continue
      }
      const before = points[index - 1] ?? (path.closed ? points.at(-1)! : point)
      const after = points[index + 1] ?? (path.closed ? points[0] : point)
      const dx = (after.x - before.x) / 6, dy = (after.y - before.y) / 6
      path = setAnchor(path, index, { pointType: operation === 'Smooth' ? 'smooth' : 'corner',
        inX: point.inX ?? point.x - dx, inY: point.inY ?? point.y - dy,
        outX: point.outX ?? point.x + dx, outY: point.outY ?? point.y + dy })
    }
    editor.dispatchCommand(makeUpdateLayerCmd(layer.id, withEditedPath(layer, path), layer))
  }

  // Pen-tool close-path double-click detection. First click on the path's first
  // anchor stores the timestamp; a second click within 350ms on the same anchor
  // triggers togglePathClosed instead of starting a drag.
  const closePathClickRef = useRef<{ layerId: string; timeMs: number } | null>(null)

  const tryStartPathEdit = useCallback((
    selectedLayer: Layer, cx: number, cy: number, e: React.PointerEvent,
  ): boolean => {
    const editor = editorRef.current
    const geometry = resolvePathEditGeometry(selectedLayer, depth25DInspectionScene(editor.getScene(),editor.viewportProjection??(editor.getScene().composition.depth25d?.enabled?'perspective':'flat2d')), timeMs, overrides)
    if (!geometry) return false
    const path = geometry.localPath
    const { x: lx, y: ly } = geometry.worldToLocal.applyToPoint({ x: snapToGrid(cx, gridStep), y: snapToGrid(cy, gridStep) })
    const penHit = hitTestPath(geometry.worldPath, cx, cy, 8 / Math.max(zoom, 1e-6))
    if (penHit) {
      if (toolMode === 'pen' && mode === 'Add Point') return true
      if (toolMode === 'pen' && mode === 'Remove Point') {
        if (penHit.type === 'anchor') {
          const anchors = path.anchors.filter((_, i) => i !== penHit.anchorIndex)
          editor.dispatchCommand(makeUpdateLayerCmd(selectedLayer.id,
            withEditedPath(selectedLayer, { ...path, closed: path.closed && anchors.length >= 2, anchors }), selectedLayer))
          select([])
        }
        return true
      }
      // BL-03: Pen-tool double-click on FIRST anchor of an open path closes it.
      // We detect "quick second click" via the click-time ref so the first
      // click still starts a normal anchor drag — the second-within-350ms
      // upgrades to a close action and bypasses the drag.
      if (
        toolMode === 'pen' && mode === 'Draw' && !e.shiftKey &&
        penHit.type === 'anchor' &&
        penHit.anchorIndex === 0 &&
        !path.closed &&
        path.anchors.length >= 2
      ) {
        const now = performance.now()
        const last = closePathClickRef.current
        if (drawing.current === selectedLayer.id || (last && last.layerId === selectedLayer.id && now - last.timeMs <= 350)) {
          drawing.current = null
          select([])
          // Second click → close the path
          closePathClickRef.current = null
          const closed = togglePathClosed(path)
          editor.dispatchCommand(makeUpdateLayerCmd(
            selectedLayer.id,
            withEditedPath(selectedLayer, closed),
            selectedLayer,
          ))
          return true
        }
        closePathClickRef.current = { layerId: selectedLayer.id, timeMs: now }
        // Fall through — start the normal anchor drag for the first click
      }

      const index = penHit.anchorIndex
      const indices = e.shiftKey && !selected.includes(index) ? [...selected, index]
        : selected.includes(index) ? selected : [index]
      select(indices)
      editor.beginTransaction()
      dragRef.current = {
        kind: 'pathPoint', anchorIndices: indices,
        layerId: selectedLayer.id,
        originalLayer: selectedLayer,
        startClientX: e.clientX,
        startClientY: e.clientY,
        anchorIndex: penHit.anchorIndex,
        part: penHit.type,
        worldToLocal: geometry.worldToLocal,
      }
      startDrag(e)
      return true
    }

    // Pen mode + click on a SEGMENT (not an anchor) → insert anchor at the
    // click point so the curve is unchanged but the user can now grab a
    // new control point. Standard Figma/Illustrator behavior. (BL-03)
    if (toolMode === 'pen') {
      if (mode === 'Edit' || mode === 'Remove Point') { select([]); return true }
      const segHit = hitTestSegment(geometry.worldPath, cx, cy, 6 / Math.max(zoom, 1e-6))
      if (segHit) {
        select([segHit.segmentIndex + 1])
        const nextPath = insertAnchorOnSegment(path, segHit.segmentIndex, segHit.t)
        editor.dispatchCommand(makeUpdateLayerCmd(
          selectedLayer.id,
          withEditedPath(selectedLayer, nextPath),
          selectedLayer,
        ))
        return true
      }

      if (mode === 'Add Point' || path.closed) return true
      drawing.current = selectedLayer.id
      select([path.anchors.length])
      // BL-66 — Click on empty area: APPEND a provisional corner anchor and
      // start a `newAnchorDraw` drag. If the user drags > 5px before release,
      // we upgrade it to a smooth anchor with bezier handles (outHandle at
      // cursor, inHandle mirrored). Pure-click commits as a corner.
      const provisionalPath = {
        ...path,
        anchors: [...path.anchors, { x: lx, y: ly, pointType: 'corner' as const }],
      }
      const provisional = withEditedPath(selectedLayer, provisionalPath)
      editor.beginTransaction()
      editor.previewTransaction({
        ...sceneRef.current,
        layers: sceneRef.current.layers.map(l => l.id === selectedLayer.id ? provisional : l),
      })
      dragRef.current = {
        kind: 'newAnchorDraw',
        layerId: selectedLayer.id,
        originalLayer: selectedLayer,
        anchorX: lx,
        anchorY: ly,
        startClientX: e.clientX,
        startClientY: e.clientY,
        anchorIndex: provisionalPath.anchors.length - 1,
        worldToLocal: geometry.worldToLocal,
      }
      startDrag(e)
      return true
    }

    return false
  }, [editorRef, sceneRef, dragRef, startDrag, toolMode, timeMs, overrides, zoom, gridStep, mode, selected])

  return { tryStartPathEdit, mode, setMode, selected, changePoints }
}
