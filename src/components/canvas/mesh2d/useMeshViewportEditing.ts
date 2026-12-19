import { addVertexPick } from './addVertexPick'
import { uid } from '@/lib/spline/util/uid'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { Layer, ChronoScene } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import { MeshComponentSelection, type MeshComponentMode } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import { meshSoftWeights } from '@/lib/geometry/mesh2d/selection/meshSoftSelection'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { transformAxisFrame, type TransformSpace } from '@/lib/canvas/math/transformAxes'
import { makeMeshTopologyCmd, makeTransformMeshGeometryCmd } from '@/lib/editor/modifiers/commands'
import { meshFaceSourceHint } from '@/lib/editor/modifiers/meshSelectionScope'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { UseCanvasDragReturn } from '../hooks/useCanvasDrag'
import type { SelectionRegion, SelectionMode } from '@/lib/selection/selectionGesture'
import { defaultMeshEditTools, type MeshEditTools, type MeshSelectionSummary } from './meshEditSelection'

type MeshSelectionBank = Record<MeshComponentMode, readonly string[]>
const emptyBank: MeshSelectionBank = { point: [], edge: [], border: [], face: [], object: [] }

/** Keeps the selection scoped to its document/layer/topology and routes
 * mode tools to the native Edit Mesh transaction. Soft weights are in local
 * pixels and frozen with the gesture's source. The preview does not accumulate. */
export function useMeshViewportEditing(options: {
  editPivot?: { x: number; y: number } | null
  active: boolean; mode: MeshComponentMode; layer: Layer | null; scene: ChronoScene; editor: EditorStateReturn
  timeMs: number; overrides?: OverrideMap; zoom: number; transformSpace: TransformSpace; toolMode?: string
  drag: Pick<UseCanvasDragReturn, 'dragRef' | 'startDrag'>; modifierId: string | null
  canvasRef?: import('react').RefObject<HTMLCanvasElement>
  selectionOnly?: boolean
  warning(message: string): void
  tools?: MeshEditTools
  changeTools?(patch: Partial<MeshEditTools>): void
  onSelectionChange?(summary: MeshSelectionSummary | null): void
}) {
  const { layer, mode, editor, tools = defaultMeshEditTools } = options, mesh = layer?.mesh2d
  const modifierId = options.selectionOnly ? null : options.modifierId
  const active = options.active && layer?.type === 'mesh2d' && !!mesh
  const matrix = useMemo(() => active && layer ? resolveLayerWorldMatrix(layer, options.scene, options.timeMs, options.overrides) : null,
    [active, layer, options.scene, options.timeMs, options.overrides])
  const hint = layer ? meshFaceSourceHint(layer) : undefined
  const model = useMemo(() => matrix && mesh ? new MeshComponentSelection(mesh.geometry, matrix, hint) : null, [matrix, mesh?.geometry, hint])
  const [bank, setBank] = useState<MeshSelectionBank>(emptyBank)
  const [targetWeldSource, setTargetWeldSource] = useState<string>()
  const [targetWeldPointer, setTargetWeldPointer] = useState<{ x: number; y: number }>()
  const pendingSelection = useRef<{ hash: string; layerId: string; document: AbortSignal; ids: readonly string[] } | undefined>(undefined)
  const rangeAnchor = useRef<Partial<Record<MeshComponentMode, string>>>({})
  const topologyHash = mesh?.geometry.topology.topologyHash, document = editor.getDocumentSignal()
  useEffect(() => {
    const pending = pendingSelection.current
    pendingSelection.current = undefined
    setBank(pending && pending.hash === topologyHash && pending.document === document && pending.layerId === layer?.id
      ? { ...emptyBank, edge: pending.ids } : emptyBank)
    rangeAnchor.current = {}
    setTargetWeldSource(undefined)
    setTargetWeldPointer(undefined)
  }, [layer?.id, topologyHash, document, options.active, options.selectionOnly])
  useEffect(() => {
    if (!tools.targetWeld || mode !== 'point') {
      setTargetWeldSource(undefined)
      setTargetWeldPointer(undefined)
    }
  }, [tools.targetWeld, mode])
  const ids = active ? bank[mode] : emptyBank[mode]
  const vertices = useMemo(() => model?.vertices(mode, ids) ?? [], [model, mode, ids])
  const drag = options.drag.dragRef.current
  const meshDrag = drag?.kind === 'meshGeometry' && drag.layerId === layer?.id ? drag : undefined
  const weightGeometry = active && !meshDrag ? mesh?.geometry : undefined
  const computedWeights = useMemo(() => weightGeometry && meshSoftWeights(weightGeometry, vertices, tools.soft),
    [weightGeometry, vertices, tools.soft])
  const weights = meshDrag ? meshDrag.weights : computedWeights
  const select = (incoming: ReadonlySet<string>, policy: SelectionMode) => setBank(before => {
    const next = new Set(policy === 'replace' ? [] : before[mode])
    for (const id of Array.from(incoming)) policy === 'subtract' ? next.delete(id) : next.add(id)
    return { ...before, [mode]: Array.from(next) }
  })
  const clear = () => {
    rangeAnchor.current[mode] = undefined
    setBank(before => ({ ...before, [mode]: [] }))
    options.warning('')
  }
  const selectionKey = JSON.stringify([active, layer?.id, mode, ids, topologyHash, options.modifierId, targetWeldSource,
    model?.points.length, model?.edges.length, model?.faces.length])
  useEffect(() => {
    options.onSelectionChange?.(active && layer && model ? {
      onConnected: (hash, ids) => { pendingSelection.current = { hash, ids, layerId: layer.id, document } },
      layerId: layer.id, mode, ids, edgeIds: mode === 'border' ? model.selectedEdges(mode, ids) : undefined,
      selectedVertexIsBoundary: mode === 'point' && ids.length === 1 ? model.isBoundaryVertex(ids[0]) : undefined,
      targetWeldSource, topologyHash, modifierId, selected: ids.length,
      vertices: model.points.length, edges: model.edges.length, faces: model.faces.length,
      quads: model.faces.filter(face => face.kind === 'quad').length,
    } : null)
    // Report only selection/connectivity changes, not position preview frames.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectionKey, document, options.onSelectionChange])
  const selectAll = () => { if (model) select(new Set(model.allIds(mode)), 'replace') }
  const cancelPickTool = () => {
    if (mode !== 'point' || (!tools.targetWeld && !tools.addVertex)) return false
    setTargetWeldSource(undefined)
    setTargetWeldPointer(undefined)
    options.changeTools?.({ targetWeld: false, addVertex: false })
    options.warning('')
    return true
  }

  const pointerDown = (x: number, y: number, event: React.PointerEvent): boolean => {
    if (!active || !model || !matrix || !layer || (!options.selectionOnly && !modifierId)) return false
    if (mode === 'point' && tools.addVertex && modifierId && topologyHash) {
      event.preventDefault(); event.stopPropagation()
      if (editor.isTransactionActive()) return true
      try {
        const edit = addVertexPick(model,matrix,{ x,y },options.zoom,topologyHash,uid('mesh-vertex'))
        editor.dispatchCommand(makeMeshTopologyCmd(editor.getScene(),layer.id,modifierId,edit))
        options.warning('')
      } catch (error) { options.warning(error instanceof Error ? error.message : String(error)) }
      return true
    }
    const hit = model.pick(mode, { x, y }, 8 / options.zoom)
    if (!hit) return mode === 'point' && tools.targetWeld
    event.preventDefault(); event.stopPropagation()
    if (options.modifierId && !options.selectionOnly && mode === 'point' && tools.targetWeld) {
      if (!targetWeldSource) {
        setTargetWeldSource(hit)
        select(new Set([hit]), 'replace')
      } else if (hit !== targetWeldSource && topologyHash && !editor.isTransactionActive()) {
        try {
          editor.dispatchCommand(makeMeshTopologyCmd(editor.getScene(), layer.id, options.modifierId,
            { kind: 'targetWeld', ids: [targetWeldSource, hit], topologyHash }))
          cancelPickTool()
        } catch (error) { options.warning(error instanceof Error ? error.message : String(error)) }
      }
      return true
    }
    options.warning('')
    if (event.shiftKey && !event.metaKey && !event.ctrlKey && (mode === 'edge' || mode === 'face')) {
      const anchor = rangeAnchor.current[mode]
      const from = anchor && ids.includes(anchor) ? anchor : ids.at(-1)
      if (from && from !== hit) {
        const route = model.range(mode, from, hit, tools.pathMode)
        if (route.status === 'found') {
          select(new Set(route.ids), 'add')
          rangeAnchor.current[mode] = hit
        } else if (route.status === 'ambiguous') {
          options.warning(mode === 'edge' && tools.pathMode === 'auto'
            ? 'Several paths match. Choose Ring or Loop, or pick a closer edge.'
            : 'Several paths match. Pick a closer endpoint.')
        } else {
          options.warning(mode === 'face' ? 'No quad strip connects those faces.' : 'No Ring or Loop connects those edges.')
        }
        return true
      }
    }
    rangeAnchor.current[mode] = hit
    if (event.shiftKey || event.ctrlKey || event.metaKey) {
      select(new Set([hit]), ids.includes(hit) ? 'subtract' : 'add')
      return true
    }
    const chosen = ids.includes(hit) ? ids : [hit]
    if (!ids.includes(hit)) select(new Set(chosen), 'replace')
    if (!modifierId || !['select', 'move', 'rotate', 'scale', undefined].includes(options.toolMode) || editor.isTransactionActive() || options.drag.dragRef.current) return true
    try {
      const chosenVertices = model.vertices(mode, chosen)
      const influence = mesh && mode !== 'object' ? (chosen === ids ? weights : meshSoftWeights(mesh.geometry, chosenVertices, tools.soft)) : undefined
      const vertexIds = mode === 'object' ? undefined : influence ? Array.from(influence.keys()) : chosenVertices
      const pivot = options.editPivot ?? (mode === 'object' ? { x: layer.transform.anchorX, y: layer.transform.anchorY } : model.pivot(chosenVertices))
      if (!pivot || Math.abs(matrix.determinant()) < 1e-9) return true
      const operation = options.toolMode === 'rotate' ? 'rotate' : options.toolMode === 'scale' ? 'scale' : 'move'
      const inverse = matrix.invert(), startLocal = inverse.applyToPoint({ x, y })
      if (operation !== 'move' && Math.hypot(startLocal.x - pivot.x, startLocal.y - pivot.y) < 1e-6) return true
      makeTransformMeshGeometryCmd(editor.getScene(), layer.id, modifierId,
        { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, pivotX: pivot.x, pivotY: pivot.y }, vertexIds, influence)
      editor.beginTransaction()
      options.drag.dragRef.current = { kind: 'meshGeometry', layerId: layer.id, originalLayer: layer, modifierId: modifierId,
        vertexIds, weights: influence, operation, pivot, startLocal, worldToLocal: inverse, axisFrame: transformAxisFrame(options.transformSpace, matrix),
        startClientX: event.clientX, startClientY: event.clientY }
      options.drag.startDrag(event)
    } catch (error) { options.warning(error instanceof Error ? error.message : String(error)) }
    return true
  }
  const pivotWorld = options.editPivot && matrix ? matrix.applyToPoint(options.editPivot) : null
  const hoverPickTool = (x: number, y: number): boolean => {
    if (!active || mode !== 'point' || !tools.targetWeld) return false
    if (targetWeldSource && model) {
      const hit = model.pick('point', { x, y }, 8 / options.zoom)
      const target = hit && model.points.find(point => point.id === hit)
      setTargetWeldPointer(target || { x, y })
    }
    return true
  }
  const targetWeldStart = targetWeldSource && model?.points.find(point => point.id === targetWeldSource)
  return {
    active, model, pivotWorld, mode, ids, vertices, weights, targetWeldSource, clear, select, selectAll, pointerDown, cancelPickTool,
    hoverPickTool, clearPickHover: () => setTargetWeldPointer(undefined),
    targetWeldGuide: targetWeldStart && targetWeldPointer ? { from: targetWeldStart, to: targetWeldPointer } : undefined,
    query: (region: SelectionRegion, containment: 'inside' | 'touching') => model?.query(mode, region, containment) ?? new Set<string>(),
  }
}
