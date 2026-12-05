import type { ChronoScene, Layer } from '@/lib/types'
import { makeMeshTopologyCmd } from '@/lib/editor/modifiers/commands'
import { meshFaceSourceHint } from '@/lib/editor/modifiers/meshSelectionScope'
import { meshFaceFillEdges, type MeshToolKind } from '@/lib/geometry/mesh2d/edit/topologyEdit'
import { uid } from '@/lib/spline/util/uid'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { MenuActionItem } from '@/components/ui/ContextMenu'
import { defaultMeshEditTools, type MeshEditTools, type MeshSelectionSummary } from './meshEditSelection'

const tools: readonly [MeshToolKind, string, MeshSelectionSummary['mode']][] = [
  ['weldVertices', 'Weld', 'point'],
  ['targetWeld', 'Target Weld', 'point'],
  ['extrudeVertex', 'Extrude', 'point'],
  ['chamferVertex', 'Chamfer', 'point'],
  ['deleteFace', 'Delete Face', 'face'],
  ['fill', 'Fill', 'face'],
  ['splitEdge', 'Split Edge', 'edge'],
  ['flipEdge', 'Flip Edge', 'edge'],
  ['fill', 'Fill', 'edge'],
  ['fill', 'Fill', 'border'],
]

export interface MeshActionOptions {
  readonly values?: MeshEditTools
  readonly deferPreview?: boolean
  readonly armTargetWeld?: () => void
}

/** Menu and panel share selection admission and prepare the same native
 * command. A fresh scene read on activation protects against stale previews. */
export function meshTopologyActions(
  layer: Layer,
  selection: Pick<MeshSelectionSummary, 'mode' | 'ids' | 'edgeIds' | 'modifierId' | 'topologyHash' | 'selectedVertexIsBoundary'>,
  getScene: () => ChronoScene,
  dispatch: (cmd: EditorCommand) => void,
  warning: (message: string) => void,
  t = 0.5,
  options: MeshActionOptions = {},
): (MenuActionItem & { tool: MeshToolKind })[] {
  const ids = (selection.mode === 'border' ? selection.edgeIds : selection.ids) ?? []
  const values = options.values ?? defaultMeshEditTools
  return tools
    .filter(([kind, , mode]) => mode === selection.mode && (kind !== 'targetWeld' || options.armTargetWeld))
    .map(([kind, label]) => {
      if (kind === 'targetWeld') return {
        kind: 'action', tool: kind, label: values.targetWeld ? 'Cancel Target Weld' : label, onSelect: options.armTargetWeld!,
        disabled: !selection.modifierId,
      }
      const scene = getScene()
      const cornerTool = kind === 'extrudeVertex' || kind === 'chamferVertex'
      const edgeTool = kind === 'splitEdge' || kind === 'flipEdge'
      const numeric = kind === 'weldVertices' ? { tolerance: values.weldTolerance }
        : kind === 'extrudeVertex' ? { distance: values.extrudeDistance }
        : kind === 'chamferVertex' ? { distance: values.chamferDistance } : {}
      const createsVertex = kind === 'splitEdge' || cornerTool
      const fillFromFaces = kind === 'fill' && selection.mode === 'face'
      const build = (source: ChronoScene) => {
        if (!selection.modifierId || !selection.topologyHash || !ids.length) throw new Error('Select mesh components first.')
        let edgeOrComponentIds = ids
        if (fillFromFaces) {
          const current = source.layers.find(item => item.id === layer.id)
          if (!current?.mesh2d || current.mesh2d.geometry.topology.topologyHash !== selection.topologyHash)
            throw new Error('Mesh topology changed. Select the components again.')
          edgeOrComponentIds = meshFaceFillEdges(current.mesh2d.geometry, ids, meshFaceSourceHint(current))
        }
        return makeMeshTopologyCmd(source, layer.id, selection.modifierId, {
          kind, ids: edgeOrComponentIds, topologyHash: selection.topologyHash, ...numeric,
          ...(kind === 'splitEdge' ? { t } : {}),
          ...(createsVertex ? { vertexId: uid('mesh-vertex') } : {}),
        })
      }
      let reason = !selection.modifierId || !selection.topologyHash || !ids.length ? 'Select mesh components first.'
        : cornerTool && (ids.length !== 1 || selection.selectedVertexIsBoundary === false) ? 'Select one boundary vertex.'
        : edgeTool && ids.length !== 1 ? 'Select one edge.'
        : kind === 'weldVertices' && ids.length < 2 ? 'Select at least two vertices.'
        : kind === 'fill' && !fillFromFaces && ids.length < 3 ? 'Select the complete boundary of a hole.' : undefined
      let prepared: EditorCommand | undefined
      if (!reason && selection.mode !== 'point' && !options.deferPreview) {
        try { prepared = build(scene) }
        catch (error) { reason = error instanceof Error ? error.message : String(error) }
      }
      return {
        kind: 'action',
        tool: kind,
        label,
        disabled: !!reason,
        disabledReason: reason,
        onSelect: () => {
          try {
            const current = getScene()
            dispatch(prepared && current === scene ? prepared : build(current))
            warning('')
          } catch (error) {
            warning(error instanceof Error ? error.message : String(error))
          }
        },
      }
    })
}

/** Choose the Shift-click traversal emitted by the viewport. */
export function meshPathActions(mode: MeshSelectionSummary['mode'], settings: MeshEditTools,
  change?: (patch: Partial<MeshEditTools>) => void): MenuActionItem[] {
  if (mode !== 'edge' || !change) return []
  return (['auto', 'ring', 'loop'] as const).map(pathMode => ({
    kind: 'action',
    label: pathMode === 'auto' ? 'Automatic path' : pathMode === 'ring' ? 'Edge Ring' : 'Edge Loop',
    description: settings.pathMode === pathMode ? 'Active selection path' : undefined,
    icon: settings.pathMode === pathMode ? '✓' : undefined,
    shortcut: 'Shift+Click',
    onSelect: () => change({ pathMode }),
  }))
}
