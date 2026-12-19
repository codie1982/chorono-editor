import { componentKinds, componentTools, usesCutSettings, usesDistance } from '@/lib/geometry/mesh2d/edit/componentTools'
import type { ChronoScene, Layer } from '@/lib/types'
import type { Mesh2DGeometry } from '@/lib/types/mesh2d'
import { makeMeshTopologyCmd } from '@/lib/editor/modifiers/commands'
import { meshFaceSourceHint } from '@/lib/editor/modifiers/meshSelectionScope'
import { meshFaceFillEdges, type MeshToolKind } from '@/lib/geometry/mesh2d/edit/topologyEdit'
import { uid } from '@/lib/spline/util/uid'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { MenuActionItem } from '@/components/ui/ContextMenu'
import { defaultMeshEditTools, type MeshEditTools, type MeshSelectionSummary } from './meshEditSelection'

const tools: readonly [MeshToolKind, string, MeshSelectionSummary['mode']][] = [
  ['addVertex', 'Add Vertex', 'point'],
  ['connectVertices', 'Connect Vertices', 'point'],
  ['breakVertices', 'Break Vertices', 'point'],
  ['collapseVertices', 'Collapse Vertices', 'point'],
  ['deleteVertex', 'Delete Vertex', 'point'],
  ['weldVertices', 'Weld', 'point'],
  ['targetWeld', 'Target Weld', 'point'],
  ['extrudeVertex', 'Extrude', 'point'],
  ['chamferVertex', 'Chamfer', 'point'],
  ['deleteFace', 'Delete Face', 'face'],
  ['fill', 'Fill', 'face'],
  ['connectEdges', 'Connect Edges', 'edge'],
  ['splitEdge', 'Split Edge', 'edge'],
  ['flipEdge', 'Flip Edge', 'edge'],
  ['fill', 'Fill', 'edge'],
  ['fill', 'Fill', 'border'],
  ...componentKinds.map(kind => [kind,...componentTools[kind]] as [MeshToolKind,string,MeshSelectionSummary['mode']]),
]

export interface MeshActionOptions {
  readonly values?: MeshEditTools
  readonly deferPreview?: boolean
  readonly armAddVertex?: () => void
  readonly armTargetWeld?: () => void
}

/** A prepared action retains its exact scene snapshot. The inspector can
 * inspect the validated candidate without writing history. Apply must still
 * target that snapshot, including its document and component selection. */
export interface MeshTopologyAction extends MenuActionItem {
  readonly tool: MeshToolKind
  preview?(): Mesh2DGeometry
}

/** Menu and panel share selection admission and prepare the same native
 * command. A fresh scene read on activation protects against stale previews. */
export function meshTopologyActions(
  layer: Layer,
  selection: Pick<MeshSelectionSummary, 'mode' | 'ids' | 'edgeIds' | 'modifierId' | 'topologyHash' | 'selectedVertexIsBoundary' | 'onConnected'>,
  getScene: () => ChronoScene,
  dispatch: (cmd: EditorCommand) => void,
  warning: (message: string) => void,
  t = 0.5,
  options: MeshActionOptions = {},
): MeshTopologyAction[] {
  const ids = (selection.mode === 'border' ? selection.edgeIds : selection.ids) ?? []
  const values = options.values ?? defaultMeshEditTools
  const mesh = layer.mesh2d
  const blocked = !mesh || layer.locked || layer.hidden || layer.frozen || layer.instanceOf
    ? 'Select an unlocked independent mesh.'
    : !selection.modifierId ? 'Enter Mesh Edit in Flat view.'
    : mesh.geometry.topology.topologyHash !== selection.topologyHash ? 'Mesh topology changed. Select the components again.'
    : mesh.pins?.vertexIds.length || mesh.deformation || mesh.skin || mesh.spatial
      ? 'Remove pins, skin, deformation or vertex Z bindings before changing topology.' : undefined
  return tools
    .filter(([kind, , mode]) => mode === selection.mode && (kind !== 'targetWeld' || options.armTargetWeld)
      && (kind !== 'addVertex' || options.armAddVertex))
    .map(([kind, label]) => {
      if (kind === 'addVertex') return {
        kind: 'action', tool: kind, label: values.addVertex ? 'Stop Adding Vertices' : label, onSelect: options.armAddVertex!,
        disabled: !!blocked && !values.addVertex, disabledReason: values.addVertex ? undefined : blocked,
      }
      if (kind === 'targetWeld') return {
        kind: 'action', tool: kind, label: values.targetWeld ? 'Cancel Target Weld' : label, onSelect: options.armTargetWeld!,
        disabled: !!blocked && !values.targetWeld, disabledReason: values.targetWeld ? undefined : blocked,
      }
      const scene = getScene()
      const cornerTool = kind === 'extrudeVertex' || kind === 'chamferVertex'
      const edgeTool = selection.mode === 'edge' && !['connectEdges','bridgeEdges','fill'].includes(kind)
      const numeric = usesCutSettings(kind) ? { segments: values.segments, pinch: values.pinch, slide: values.slide }
        : kind === 'weldVertices' ? { tolerance: values.weldTolerance }
        : usesDistance(kind) ? { distance: kind.startsWith('chamfer') || kind === 'insetFace' ? values.chamferDistance : values.extrudeDistance }
        : kind === 'slideEdge' ? { slide: values.edgeSlide } : {}
      const createsVertex = usesDistance(kind) || usesCutSettings(kind) || ['splitEdge','breakVertices','subdivideFace','detachFace','mapFaceUV'].includes(kind)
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
      let reason = blocked ?? (!ids.length ? 'Select mesh components first.'
        : kind === 'connectEdges' && ids.length < 2 ? 'Select two opposite edges or a continuous quad ring.'
        : (kind === 'collapseVertices' || kind === 'connectVertices') && ids.length !== 2 ? 'Select two vertices.'
        : kind === 'breakVertices' && (ids.length < 3 || ids.length > 4) ? 'Select all corners of one face to detach it.'
        : cornerTool && (ids.length !== 1 || selection.selectedVertexIsBoundary === false) ? 'Select one boundary vertex.'
        : selection.mode === 'face' && !['fill','deleteFace'].includes(kind) && ids.length !== 1 ? 'Select one face.'
        : kind === 'bridgeEdges' && ids.length !== 2 ? 'Select two facing boundary edges.'
        : edgeTool && ids.length !== 1 ? 'Select one edge.'
        : kind === 'weldVertices' && ids.length < 2 ? 'Select at least two vertices.'
        : kind === 'fill' && !fillFromFaces && ids.length < 3 ? 'Select the complete boundary of a hole.' : undefined)
      let prepared: ReturnType<typeof makeMeshTopologyCmd> | undefined
      // A rejected numeric Connect draft must remain editable after Cancel,
      // even if the last slide or spread would leave the current face.
      // Construct the larger set of component previews on demand. Eagerly
      // evaluating every full-mesh recipe on every ScrubInput tick is costly.
      const editedCuts = Object.hasOwn(componentTools,kind) || usesCutSettings(kind) && (values.pinch || values.slide || values.segments !== 1)
      if (!reason && selection.mode !== 'point' && !editedCuts && !options.deferPreview) {
        try { prepared = build(scene) }
        catch (error) { reason = error instanceof Error ? error.message : String(error) }
      }
      const candidate = () => {
        if (reason) throw new Error(reason)
        if (getScene() !== scene) throw new Error('Scene changed. Check your selection before applying.')
        return prepared ??= build(scene)
      }
      return {
        kind: 'action',
        tool: kind,
        label,
        disabled: !!reason,
        disabledReason: reason,
        preview: () => candidate().execute(scene).layers.find(item => item.id === layer.id)!.mesh2d!.geometry,
        onSelect: () => {
          try {
            const cmd = candidate()
            if ((kind === 'connectEdges' || kind === 'loopCut') && selection.onConnected) {
              const after = cmd.execute(scene).layers.find(item => item.id === layer.id)!.mesh2d!
              selection.onConnected(after.geometry.topology.topologyHash, cmd.changes.joinedEdges)
            }
            dispatch(cmd)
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
