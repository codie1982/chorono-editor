import { depth25DInspectionScene } from '@/lib/depth25d/authoringView'
import { useEffect, type RefObject } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { Layer } from '@/lib/types'
import type { OverrideMap } from '@/lib/evaluator'
import type { ShortcutContext } from '@/lib/shortcuts'
import { hasVisibleKeyboardScope } from '@/lib/shortcuts/keyboardScope'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { makeTransformMeshGeometryCmd } from '@/lib/editor/modifiers/commands'

/** Capture geometry-mode keys before layer shortcuts. Mesh nudges edit local
 * geometry through native stack commands; copy/delete/group never accidentally
 * target the whole layer. Input fields, modal scopes, transactions and inactive
 * canvas scopes retain their existing owners. Listeners release on mode exit. */
export function useGeometryEditKeyboard(options: {
  active: boolean; layer: Layer | null; editor: EditorStateReturn; timeMs: number; overrides?: OverrideMap
  canvasRef: RefObject<HTMLCanvasElement>; getContext?: () => ShortcutContext
  spatial?:boolean
  selectedVertexIds?: readonly string[]
  /** Apply the same whole-geometry affine as Object mode's pointer gesture. */
  wholeMesh?: boolean
  weights?: ReadonlyMap<string, number>
  hasSelection?: boolean
  onEscapeTool?: () => boolean
  clearSelection?: () => void
  selectAll?: () => void
  modifierId: string | null
  exit?: () => void; warning(message: string): void
}) {
  useEffect(() => {
    if (!options.active) return
    const keydown = (event: KeyboardEvent) => {
      const { editor, layer } = options, target = event.target instanceof Element ? event.target : null
      if (!layer || editor.isTransactionActive() || hasVisibleKeyboardScope() || options.canvasRef.current?.closest('[inert]')
        || target?.closest('input,textarea,select,[contenteditable=true],[data-editor-input-scope]') || options.getContext && options.getContext() !== 'canvas') return
      const navigation = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)
      const sourceAction = (event.ctrlKey || event.metaKey) && ['a', 'd', 'c', 'v', 'x', 'g'].includes(event.key.toLowerCase())
      if (!navigation && !sourceAction && !['Escape', 'Delete', 'Backspace'].includes(event.key)) return
      event.preventDefault(); event.stopImmediatePropagation()
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') { options.selectAll?.(); return }
      if (event.key === 'Escape') {
        if (options.onEscapeTool?.()) return
        if (options.hasSelection ?? !!options.selectedVertexIds?.length) options.clearSelection?.()
        else options.exit?.()
        return
      }
      if (!navigation || layer.type !== 'mesh2d' || !options.modifierId) { options.warning('Exit Edit mode to use layer commands.'); return }
      if (options.hasSelection === false || (options.selectedVertexIds && !options.selectedVertexIds.length)) return
      if(options.spatial){options.warning('Use the vertex Z controls in Perspective; XY nudges belong to Flat view.');return}
      try {
        const scene = editor.getScene(), step = event.shiftKey ? 10 : 1
        const matrix = resolveLayerWorldMatrix(layer,depth25DInspectionScene(scene,editor.viewportProjection??(scene.composition.depth25d?.enabled?'perspective':'flat2d')), options.timeMs, options.overrides)
        if (Math.abs(matrix.determinant()) < 1e-9) throw new Error('The mesh transform is singular.')
        const delta = matrix.invert().applyToVector({ x: event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0,
          y: event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0 })
        const vertexIds = options.weights ? Array.from(options.weights.keys()) : options.selectedVertexIds
        const command = makeTransformMeshGeometryCmd(scene, layer.id, options.modifierId, { x: delta.x, y: delta.y,
          rotation: 0, scaleX: 1, scaleY: 1, pivotX: layer.transform.anchorX, pivotY: layer.transform.anchorY }, options.wholeMesh ? undefined : vertexIds, options.weights)
        editor.dispatchCommand(command)
      } catch (error) { options.warning(error instanceof Error ? error.message : String(error)) }
    }
    window.addEventListener('keydown', keydown, true)
    return () => window.removeEventListener('keydown', keydown, true)
  }, [options.active, options.spatial, options.layer, options.editor, options.timeMs, options.overrides, options.getContext, options.exit, options.modifierId, options.selectedVertexIds, options.wholeMesh, options.hasSelection, options.weights, options.onEscapeTool, options.clearSelection, options.selectAll])
}
