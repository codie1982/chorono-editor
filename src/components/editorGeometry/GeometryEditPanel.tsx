'use client'
import { MeshLayerTools } from './MeshLayerTools'
import { MeshEditToolControls } from './MeshEditToolControls'

import { MeshSpatialControls } from './MeshSpatialControls'
import type { Depth25DView } from '@/lib/depth25d/authoringView'
import { useMemo, useState, type ReactNode } from 'react'
import Mesh2DSourcePanel, { type Mesh2DSettingsSection } from '@/components/PropertiesPanel/Mesh2DSourcePanel'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import SchemaPanel from '@/components/PropertiesPanel/SchemaPanel'
import type { SplineModelingPanelProps } from '@/components/panels/SplineModelingPanel'
import { geometryModifierRegistry, modifierOutputReadOnly } from '@/lib/modifiers'
import type { Layer } from '@/lib/types'
import { SplineSourceHistory } from './SplineSourceHistory'
import ModifierStackPanel from './ModifierStackPanel'
import type { GeometryEditMode } from './useGeometryEditMode'
import { meshTopologyActions } from '../canvas/mesh2d/topologyActions'
import { ComponentLayoutControls,type EditPivotProps } from './ComponentLayoutControls'
import { MeshComponentSelection } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import { componentLayout } from '@/lib/geometry/componentLayout'
import { makeMeshLayoutCmd } from '@/lib/editor/modifiers/commands'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import type { OverrideMap } from '@/lib/evaluator'
import { MeshFaceTopology } from '@/lib/geometry/mesh2d/selection/MeshFaceTopology'
import { defaultMeshEditTools, MESH_EDIT_LEVELS, type MeshEditTools, type MeshSelectionSummary } from '../canvas/mesh2d/meshEditSelection'
import { meshFaceSourceHint } from '@/lib/editor/modifiers/meshSelectionScope'
import type { EffectEdit } from '@/lib/editor/appearance/appearanceCommands'
import { EffectStackRows } from '../panels/EffectStackRows'

/** Viewport-only replacement for an unchanged committed layer. */
export type GeometryModifierPreview = { source: Layer; layer: Layer }
import { LayerScreenFilters } from '../panels/LayerScreenFilters'
import { MeshSkinPanel } from '../skin2d/MeshSkinPanel'
import type { SkinPaintSettings } from '../skin2d/SkinPaintSettings'
import { useModifierStackSession, type ModifierStackSession } from './useModifierStackSession'
import { EditIconButton } from './EditIconButton'
import { GeometryEditGlyph } from './GeometryEditGlyph'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'

export interface GeometryEditPanelProps extends Omit<SplineModelingPanelProps, 'operation'>, EditPivotProps {
  surfaceMaskController?: import('@/lib/mesh2d/surfaceMask/controller').SurfaceMaskController
  viewportProjection?:Depth25DView
  spatialTimelineId?:string
  spatialKeyTimeMs?:number
  onSelectSpatialVertices?:(ids:readonly string[])=>void
  skinPaint?: SkinPaintSettings | null
  onSkinPaint?: (settings: SkinPaintSettings | null) => void
  view?: 'tools' | 'modifiers' | 'combined'
  modifierSession?: ModifierStackSession
  meshUVEditId?: string
  onToggleMeshUV?(modifierId: string): void
  onOpenProperties?(): void
  quickSelection?: { kind: 'effect' | 'geometry'; id: string }
  onEditEffect?(layerId: string, operation: EffectEdit): void
  onQuickSelect?(selection: { kind: 'effect' | 'geometry'; id: string } | undefined): void
  onShowSource?(): void
  componentFrame?: 'local'|'scene'
  editTime?:number
  editOverrides?:OverrideMap
  readonly selectedPointIds?: readonly string[]
  readonly selectedSegmentIds?: readonly string[]
  readonly selectedContourIds?: readonly string[]
  readonly selectedObjectIds?: readonly string[]
  readonly selectedIds?: readonly string[]
  readonly conversionDisabled?: boolean
  readonly onLayerChange: (layer: Layer) => void
  readonly onEditMeshTexture?: (asset: import('@/lib/types').Asset, layerId: string) => void
  /** Optional canvas point inspector with its timeline and numeric context. */
  readonly splineSourceSettings?: ReactNode
  /** Shared mode toggles stay above the modifier picker and long properties. */
  readonly splineModeControls?: ReactNode
  /** Active context-menu tool preview; separate from persisted modifiers. */
  readonly splineToolPreview?: ReactNode
  /** Host-owned transient source-edit session; modifiers remain available outside it. */
  readonly editMode?: GeometryEditMode
  readonly meshSelection?: MeshSelectionSummary | null
  readonly meshEditTools?: MeshEditTools
  readonly onMeshEditToolsChange?: (patch: Partial<MeshEditTools>) => void
  /** Restore sub-object focus after Bake within an already active Edit session. */
  readonly onSplineSourceBaked?: (layerId: string) => void
}

/** Edit dock exposes the selected layer's ordered modifiers independently of
 * the transient source-edit session. Only active sessions mount native geometry
 * tools; toggling Edit retains modifier selection/drafts. Scene/history remain
 * editor-owned, and Bake outside Edit never starts a sub-object session. */
export default function GeometryEditPanel(props: GeometryEditPanelProps) {
  const { layer } = props
  const localSession = useModifierStackSession(layer?.id, props.getDocumentSignal())
  const stackSession = props.modifierSession ?? localSession
  const multiple = (props.selectedIds?.length ?? 1) > 1
  const supported = layer && ['shape', 'spline', 'mesh2d'].includes(layer.type)
  const editing = !props.editMode || props.editMode.active
  if (props.view === 'modifiers' || props.view === 'combined') {
    const sourceControls = props.view === 'combined' && !multiple && layer?.type === 'spline' && layer.spline
      ? <SplineSettings key={layer.id} {...props} view="tools" layer={layer} />
      : props.view === 'combined' && !multiple && layer?.type === 'mesh2d' && layer.mesh2d
        ? <MeshSettings key={layer.id} {...props} view="tools" layer={layer} /> : undefined
    const hasStages = layer && (layer.modifierStack?.modifiers.length || layer.effectsChain?.length)
    const showResult = props.view === 'combined' && !multiple && !!hasStages
    return <div data-panel={props.view === 'combined' ? 'geometry-edit' : 'geometry-modifiers'} className="h-full min-w-0 space-y-3 overflow-auto p-3 text-xs text-gray-200">
      {!multiple && layer && <h2 className="truncate font-semibold">{layer.name}</h2>}
      {!multiple && supported ? <ModifierStackPanel {...props} layer={layer} modifierSession={stackSession} sourceControls={sourceControls}
        onSplineSourceBaked={editing ? props.onSplineSourceBaked : undefined} />
        : !layer || multiple ? <p className="text-gray-400">Select one layer to edit its geometry and modifiers.</p> : null}
      {!multiple && layer && <LayerScreenFilters layer={layer} onChange={props.onLayerChange} disabled={props.conversionDisabled} />}
      {!multiple && layer && props.onQuickSelect && props.onEditEffect && <EffectStackRows layer={layer} layers={props.getScene().layers}
        onEdit={operation => props.onEditEffect?.(layer.id, operation)} disabled={props.conversionDisabled}
        selectedId={props.quickSelection?.kind === 'effect' ? props.quickSelection.id : undefined}
        onSelect={id => props.onQuickSelect?.({ kind: 'effect', id })} />}
      {showResult && <button type="button"
        className="min-h-9 w-full rounded border border-gray-700 px-2.5 text-left focus-visible:outline focus-visible:outline-orange-300 aria-pressed:border-orange-400/60 aria-pressed:bg-orange-500/10"
        aria-pressed={stackSession.selected === 'result' && !props.quickSelection} onClick={() => {
          stackSession.setSelected('result')
          props.onQuickSelect?.(undefined)
          props.editMode?.exit()
        }}>Result</button>}
    </div>
  }
  return <div className="h-full min-h-0 space-y-4 overflow-auto bg-gray-900 p-3 text-xs text-gray-200" data-panel="geometry-edit">
    {supported && <header className="flex items-center justify-between gap-2">
      <h2 className="truncate font-semibold" title={layer.name}>{multiple ? `${props.selectedIds!.length} objects selected` : layer.name}</h2>
      {!multiple && <div className="flex shrink-0 items-center gap-2">
        <span className="text-gray-400">{layer.type === 'shape' ? 'Basic Shape' : layer.type === 'spline' ? 'Spline' : '2D Mesh'}</span>
        {layer.type === 'mesh2d' && <DocumentationHelp topic="editor/canvas/mesh2d#select-vertices-edges-and-faces" compact />}
      </div>}
    </header>}
    {!multiple && layer?.type === 'spline' && layer.spline && <SplineSettings key={layer.id} {...props} layer={layer}
      onSplineSourceBaked={editing ? props.onSplineSourceBaked : undefined} />}
    {!multiple && layer?.type === 'mesh2d' && layer.mesh2d && <MeshSettings key={layer.id} {...props} layer={layer} />}
    {!multiple && layer?.type === 'shape' && props.view !== 'tools' && layer.modifierStack && <ModifierStackPanel {...props} layer={layer} />}
    {!multiple && layer?.type === 'shape' && <div className="space-y-2">
      <p className="text-gray-400">Set size and corners in Properties. Convert to Spline or 2D Mesh for component editing.</p>
      {props.onOpenProperties && <button type="button" onClick={props.onOpenProperties}
        className="rounded border border-gray-600 px-2 py-1 focus-visible:outline focus-visible:outline-sky-300">Open Properties</button>}
    </div>}
    {!supported && <p className="text-gray-400">Select a Spline or 2D Mesh to edit its geometry.</p>}
  </div>
}

/** Keep mode controls available for a selected spline in the dedicated Edit
 * tab. Component tools still require an active source-edit session. */
function SplineSettings({ layer, splineModeControls, splineSourceSettings, splineToolPreview, ...props }: GeometryEditPanelProps & { layer: Layer }) {
  const editing = !props.editMode || props.editMode.active
  const legacyOnly = !!layer.modifierStack?.modifiers.some(record => geometryModifierRegistry.get(record.type).descriptor.legacySplineTool)
    && !layer.modifierStack.modifiers.some(record => { const descriptor = geometryModifierRegistry.get(record.type).descriptor; return descriptor.category === 'spline' && descriptor.addable && !descriptor.legacySplineTool })
  return <>
    {splineModeControls && (editing || props.view === 'tools') && <section className="space-y-2" aria-label="Spline editing mode">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-semibold">Edit mode</h3>
          <DocumentationHelp topic="editor/canvas/splines#select-points-edges-or-objects" compact />
        </div>
        {splineModeControls}
      </section>}
    {editing && (splineSourceSettings ?? splineToolPreview)}
    {props.view !== 'tools' && !legacyOnly && <ModifierStackPanel {...props} layer={layer} />}
    <SplineSourceHistory {...props} layer={layer} showStack={props.view !== 'tools' && legacyOnly} />
    {editing && !splineSourceSettings && !modifierOutputReadOnly(layer) && <p className="text-gray-400">Choose Point, Edge or Object to edit this Spline in the viewport.</p>}
  </>
}

/** Mesh-only modifier list and separate source/texture/pin settings. Modifier
 * registration owns the available algorithms; native source controls retain
 * their command contracts and are mounted only during an Edit session. */
function MeshSettings({ layer, ...props }: GeometryEditPanelProps & { layer: Layer }) {
  const [selected, setSelected] = useState<Exclude<Mesh2DSettingsSection, 'pins'>>('source')
  const editing = !props.editMode || props.editMode.active
  const scene = props.getScene()
  const mesh = layer.mesh2d!, hint = meshFaceSourceHint(layer)
  const faces = useMemo(() => new MeshFaceTopology(mesh.geometry, hint).faces, [mesh.geometry.topology, hint])
  const quads = faces.filter(face => face.kind === 'quad').length
  const selection = props.meshSelection?.layerId === layer.id
    && (!props.editMode || props.meshSelection.mode === props.editMode.mode)
    && props.meshSelection.topologyHash === mesh.geometry.topology.topologyHash ? props.meshSelection : null
  const [warning, setWarning] = useState('')
  const mode = props.editMode?.mode ?? selection?.mode ?? 'face'
  const modeLabel = MESH_EDIT_LEVELS.find(level => level.mode === mode)!.label
  const settings = props.meshEditTools ?? defaultMeshEditTools
  const changeSettings = props.onMeshEditToolsChange
  const actions = useMemo(
    () =>
      editing && selection?.mode === mode
        ? meshTopologyActions(layer, selection, props.getScene, props.dispatchCommand, setWarning, settings.splitPercent / 100, {
          values: settings,
          armAddVertex: changeSettings ? () => changeSettings({ addVertex: !settings.addVertex, targetWeld: false }) : undefined,
          armTargetWeld: changeSettings ? () => changeSettings({ targetWeld: !settings.targetWeld, addVertex: false }) : undefined,
        }) : [],
    [editing, scene, layer, selection, mode, props.getScene, props.dispatchCommand, settings, changeSettings],
  )
  const localModel = useMemo(
    () => (selection?.ids?.length ? new MeshComponentSelection(mesh.geometry, Matrix2D.identity(), hint) : null),
    [mesh.geometry, hint, selection],
  )
  const groups = useMemo(() => {
    if (!localModel || !selection?.ids) return []
    if (selection.mode === 'border' || selection.mode === 'object') {
      const mode = selection.mode
      return selection.ids.map(id => localModel.vertices(mode, [id]))
    }
    const wanted = new Set(selection.ids)
    if (selection.mode === 'point') return localModel.points.filter((p) => wanted.has(p.id)).map((p) => [p.id])
    const vertices =
      selection.mode === 'edge'
        ? localModel.edges.filter((e) => wanted.has(e.id)).map((e) => [e.a, e.b])
        : localModel.faces.filter((f) => wanted.has(f.id)).map((f) => f.vertices)
    return vertices.map((group) => group.map((i) => localModel.points[i].id))
  }, [selection, localModel])
  const center = localModel?.pivot(groups.flat())
  const frame =
    props.componentFrame === 'scene'
      ? resolveLayerWorldMatrix(layer, scene, props.editTime ?? 0, props.editOverrides)
      : Matrix2D.identity()
  const disabled = !!(props.conversionDisabled || layer.locked || layer.hidden || layer.frozen || layer.instanceOf)
  const nouns = { point: 'Vertices', edge: 'Edges', face: 'Faces', border: 'Borders', object: 'Objects' }
  const selectedNoun = nouns[props.editMode?.mode ?? selection?.mode ?? 'face']
  return <section aria-label="Mesh editing" className="space-y-3">
    {props.editMode && <div role="group" aria-label="Mesh selection mode" className="flex flex-wrap gap-1.5">
      {MESH_EDIT_LEVELS.map(({ mode, label, key }) => <EditIconButton key={mode} disabled={disabled}
        label={`Mesh ${label.toLowerCase()} mode`} hint={`Shortcut ${key}`}
        icon={<GeometryEditGlyph name={mode === 'point' ? 'vertex' : mode} />}
        aria-pressed={editing && props.editMode!.mode === mode} aria-keyshortcuts={key}
        onClick={() => {
          const editMode = props.editMode
          if (editMode?.active && editMode.mode === mode) editMode.exit()
          else editMode?.enter(mode)
        }} />)}
    </div>}
    <div className="space-y-1 border-b border-gray-700 pb-3 text-gray-300" role="status" aria-label="Mesh component summary">
      <p>{editing ? `${modeLabel} selection · ${selection?.selected ?? 0} selected · Move / Rotate / Scale` : 'Choose Vertex, Edge, Border, Face or Object.'}</p>
    </div>
    {editing && <MeshEditToolControls key={JSON.stringify([layer.id, mode, selection?.topologyHash, selection?.ids])}
      mode={mode} actions={actions} settings={settings} onChange={changeSettings}
      selected={selection?.selected ?? 0} disabled={disabled}
      targetWeldSource={selection?.targetWeldSource} />}
    <details className="space-y-2">
      <summary className="min-h-8 cursor-pointer font-semibold">Mesh Information</summary>
      <p>{mesh.geometry.positions.length / 2} vertices · {faces.length} faces ({quads} quads · {faces.length - quads} triangles)</p>
      <p className="text-gray-400">Component transforms accumulate in Edit Mesh.</p>
    </details>
    {editing && selection && selection.selected === 1 && (mode === 'face' || mode === 'border') &&
      <MeshLayerTools scene={scene} layerId={layer.id} selection={selection} faces={faces.length}
        disabled={disabled} dispatch={props.dispatchCommand} warning={setWarning} />}
    {editing && center && localModel && selection?.modifierId && <ComponentLayoutControls count={groups.length}
      frame={frame} center={center} pivot={props.pivot} setPivot={props.setPivot} disabled={disabled} apply={action=>{
        try {
          const deltas=componentLayout(groups,new Map(localModel.points.map(p=>[p.id,p])),frame,action)
          const cmd=makeMeshLayoutCmd(props.getScene(),layer.id,selection.modifierId!,deltas)
          if(cmd)props.dispatchCommand(cmd)
          setWarning('')
        } catch(error){setWarning(error instanceof Error?error.message:String(error))}
      }}/>}
    {warning && <p role="alert">{warning}</p>}

    {props.view !== 'tools' && <ModifierStackPanel {...props} layer={layer} />}
    {props.viewportProjection === 'perspective' && <MeshSpatialControls layer={layer} scene={scene} view={props.viewportProjection} disabled={disabled} vertexIds={Array.from(new Set(groups.flat()))} onSelectVertices={props.onSelectSpatialVertices}
      dispatch={props.dispatchCommand} timelineId={props.spatialTimelineId} keyTimeMs={props.spatialKeyTimeMs??props.editTime} overrides={props.editOverrides}/>}
    <fieldset disabled={disabled} className="rounded border border-gray-700 p-2">
      <Mesh2DSourcePanel layer={layer} allLayers={scene.layers} allAssets={scene.assets} onLayerChange={props.onLayerChange}
        section="pins" editIcons selectedVertexIds={Array.from(new Set(groups.flat()))} />
    </fieldset>
    {!editing && <details className="rounded border border-gray-700 p-2">
      <summary className="cursor-pointer font-semibold">Texture</summary>
      <Mesh2DSourcePanel layer={layer} allLayers={scene.layers} allAssets={scene.assets}
        onLayerChange={props.onLayerChange} section="texture"
        onEditTexture={props.onEditMeshTexture?asset=>props.onEditMeshTexture!(asset,layer.id):undefined} />
    </details>}
    {editing && <>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Mesh settings">
        {([{ id: 'source', label: 'Geometry', icon: <GeometryEditGlyph name="face" /> },
          { id: 'texture', label: 'Texture', icon: <WelcomeIcon name="image" size={16} /> }] as const).map(item =>
          <EditIconButton key={item.id} label={item.label} icon={item.icon}
            aria-pressed={selected === item.id} onClick={() => setSelected(item.id)} />)}
        {selected === 'source' && <DocumentationHelp topic="editor/canvas/mesh2d#create-or-convert-a-2d-mesh" compact />}
      </div>
      {!((layer.geometryConversion || layer.modifierStack) && selected === 'source') && <Mesh2DSourcePanel key={selected} layer={layer} allLayers={scene.layers}
        allAssets={scene.assets} onLayerChange={props.onLayerChange} section={selected} editIcons
        onEditTexture={props.onEditMeshTexture?asset=>props.onEditMeshTexture!(asset,layer.id):undefined} />}
      {selected === 'source' && ((layer.geometryConversion || layer.modifierStack) && layer.mesh2d ? <p className="text-gray-400">
        {layer.mesh2d.geometry.positions.length / 2} vertices · {layer.mesh2d.geometry.topology.triangleIndices.length / 3} triangles.
        {props.view === 'tools' ? 'Use the Modifiers tab to change the source or modifier settings.' : 'Select a modifier or Source above to change the geometry.'}
      </p> : <SchemaPanel layer={layer} onLayerChange={props.onLayerChange} filterGroup={group => group.title === 'Geometry'} />)}
    </>}
  </section>
}
