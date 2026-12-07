'use client'
import { TextInput } from '@/components/inputs/TextInput'
import { CheckboxControl } from '@/components/inputs/NativeFieldControls'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import { makeBakeModifierStackCmd, makeSetModifierSettingsCmd, makeMoveModifierCmd, makeRemoveModifierCmd,
  makeSetModifierSourceCmd, makeRenameModifierCmd, makeToggleModifierCmd, prepareAddModifier,
  hasConvertedSplineSourceEdits, makeRebuildModifierSourceCmd } from '@/lib/editor/modifiers/commands'
import { hasModifierParameterAnimation } from '@/lib/modifiers/parameterAnimation'
import { geometryModifierRegistry, modifierStackService, modifierOutputReadOnly, modifierSupportsSplineMode } from '@/lib/modifiers'
import type { Layer } from '@/lib/types'
import type { GeometryEditPanelProps } from './GeometryEditPanel'
import { ModifierPicker } from './ModifierPicker'
import { ModifierActionIcon } from './ModifierActionIcon'
import { DYNAMIC_MESH_MODIFIER } from '@/lib/mesh2d/surfaceMask/dynamicMask'
import { DynamicMeshPanel } from './DynamicMeshPanel'
import { ModifierSettingsForm } from './ModifierSettingsForm'
import { ModifierSourceSettings } from './ModifierSourceSettings'
import { useModifierStackSession } from './useModifierStackSession'
import { MESH_UV_MAP_TYPE } from '@/lib/modifiers/mesh/MeshUVMapModifier'
import { EditIconButton } from './EditIconButton'
import { WelcomeIcon } from '../welcome/WelcomeIcon'

const rowDragType = 'application/x-chorono-modifier-row'
const iconButton = 'border-transparent bg-transparent hover:bg-gray-700'

/** Registry-driven modifier controls. Valid settings immediately recompute the
 * complete stack through its native command and add one Undo entry. Rejected
 * input remains an editable local draft without changing source or history.
 * Modifier widgets isolate editor shortcuts. The embedded source tools
 * retain their own geometry shortcuts and native field-level guards. */
export default function ModifierStackPanel(props: GeometryEditPanelProps & { layer: Layer; sourceControls?: ReactNode }) {
  const { layer } = props
  const stack = useMemo(() => modifierStackService.stackFor(layer), [layer])
  const localSession = useModifierStackSession(layer.id, props.getDocumentSignal())
  const { selected: storedSelection, setSelected, drafts, setDrafts } = props.modifierSession ?? localSession
  const selected = storedSelection === 'source' || storedSelection === 'result' || stack.modifiers.some(item => item.id === storedSelection)
    ? storedSelection : stack.modifiers.at(-1)?.id ?? 'source'
  const [error, setError] = useState(''), [status, setStatus] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const settingsId = useId()
  // Keep the bounded list independent from the dock. Reveal the active header
  // without moving focus or resetting scroll when its fields commit.
  useEffect(() => {
    const region = list.current
    if (!region) return
    if (selected === 'source') { region.scrollTop = 0; return }
    const row = Array.from(region.querySelectorAll<HTMLElement>('[data-modifier-id]'))
      .find(item => item.dataset.modifierId === selected)
    const header = row?.querySelector('button[aria-expanded="true"]')
    if (!header) return
    const view = region.getBoundingClientRect(), bounds = header.getBoundingClientRect()
    if (bounds.top < view.top) region.scrollTop += bounds.top - view.top
    else if (bounds.bottom > view.bottom) region.scrollTop += bounds.bottom - view.bottom
  }, [selected])
  useEffect(() => {
    setDrafts(before => {
      const valid = Object.entries(before).filter(([id, draft]) => stack.modifiers.find(item => item.id === id) === draft.base)
      return valid.length === Object.keys(before).length ? before : Object.fromEntries(valid)
    })
  }, [stack, setDrafts])
  const scene = props.getScene()
  const disabled = !!(props.conversionDisabled || layer.locked || layer.frozen || layer.hidden || layer.instanceOf)
  const input = useMemo(() => modifierStackService.evaluator.execute(stack, { layerId: layer.id }), [stack, layer.id])
  const mode = props.editMode?.active ? props.editMode.mode : undefined
  const splineMode = layer.type === 'spline' && mode !== 'face' && mode !== 'border' ? mode : undefined
  const meshComponentMode = layer.type === 'mesh2d' && mode !== 'object' ? mode : undefined
  const meshSelection = props.meshSelection?.layerId === layer.id && props.meshSelection.mode === meshComponentMode
    ? props.meshSelection : undefined
  const canAdd = !meshComponentMode || !!(meshSelection?.ids?.length && meshSelection.topologyHash)
  const frozenFrame = props.editOverrides ? { overrides: props.editOverrides } : undefined
  const animated = hasModifierParameterAnimation(scene, layer.id)
  const pointIds = props.selectedPointIds ?? (props.selectedPointId ? [props.selectedPointId] : [])
  const available = geometryModifierRegistry.list().filter(item => !item.legacySplineTool
    && (!item.spatial25d || props.viewportProjection === 'perspective')
    && item.addable && item.inputs.includes(input.kind)
    && (!splineMode || modifierSupportsSplineMode(item, splineMode))
    && (!meshComponentMode || item.meshVertexScope)
    && (!item.sourceEditing || !stack.modifiers.some(record => geometryModifierRegistry.get(record.type).descriptor.sourceEditing)))
  const choices = (['spline', 'mesh'] as const).map(category => ({ kind: category === 'spline' ? 'Spline' as const : 'Mesh' as const,
    items: available.filter(item => item.category === category).map(item => ({ id: item.type, label: item.label })) })).filter(group => group.items.length)
  const selectedRecord = stack.modifiers.find(item => item.id === selected)
  const selectedIndex = stack.modifiers.findIndex(item => item.id === selected)
  const selectedInput = useMemo(() => selectedIndex < 0 ? input : modifierStackService.evaluator.execute(stack, { layerId: layer.id }, selectedIndex), [stack, layer.id, selectedIndex, input])
  const selectedDescriptor = selectedRecord ? geometryModifierRegistry.get(selectedRecord.type).descriptor : undefined
  const activeDraft = selectedRecord && drafts[selectedRecord.id]?.base === selectedRecord ? { ...selectedRecord.settings, ...drafts[selectedRecord.id].patch } : selectedRecord?.settings
  const run = (create: () => EditorCommand, message: string) => {
    try {
      if (disabled || props.isTransactionActive() || props.getDocumentSignal().aborted) throw new Error('Finish the current edit before executing modifiers.')
      props.dispatchCommand(create()); setError(''); setStatus(message); return true
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); setStatus(''); return false }
  }
  const updateSettings = (patch: Readonly<Record<string, unknown>>) => {
    if (!selectedRecord) return
    const values = { ...(drafts[selectedRecord.id]?.base === selectedRecord ? drafts[selectedRecord.id].patch : {}), ...patch }
    const applied = run(() => makeSetModifierSettingsCmd(props.getScene(), layer.id, selectedRecord.id, values), 'Modifier updated.')
    setDrafts(before => applied
      ? Object.fromEntries(Object.entries(before).filter(([id]) => id !== selectedRecord.id))
      : { ...before, [selectedRecord.id]: { base: selectedRecord, patch: values } })
  }
  const add = (type: string) => {
    let id = '', warning = ''
    if (run(() => {
      if (meshComponentMode && (!meshSelection?.ids?.length || !meshSelection.topologyHash))
        throw new Error('Select mesh components first.')
      const scope = meshComponentMode && meshSelection?.ids && meshSelection.topologyHash
        ? { kind: 'meshComponents' as const, mode: meshComponentMode, ids: meshSelection.ids, topologyHash: meshSelection.topologyHash }
        : splineMode ? { mode: splineMode, pointIds, segmentIds: props.selectedSegmentIds,
        contourIds: props.selectedContourIds, objectIds: props.selectedObjectIds } : undefined
      const plan = prepareAddModifier(props.getScene(), layer.id, type, scope)
      id = plan.modifierId; warning = plan.warning ?? ''; return plan.command
    }, 'Modifier added.')) { setSelected(id); props.onQuickSelect?.({ kind: 'geometry', id }); if (warning) setError(warning) }
  }
  const showSource = props.quickSelection?.kind !== 'effect' && selected === 'source'
  const openSettings = props.quickSelection?.kind !== 'effect' && selectedRecord && selectedDescriptor && activeDraft
  const feedback = <>
    {error && <p id={settingsId + '-error'} role="alert" className="break-words rounded border border-amber-600/60 bg-amber-950/30 p-2 text-amber-200">{error}</p>}
    {status && <p role="status" className="text-gray-300">{status}</p>}
  </>
  const settings = openSettings && <div id={settingsId} role="group" aria-label={selectedDescriptor.label + ' settings'}
    aria-describedby={error ? settingsId + '-error' : undefined} className="min-w-0 space-y-3 border-t border-gray-700 p-2.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="min-w-0 break-words font-semibold">{selectedRecord.name ?? selectedDescriptor.label}</h4>
      <div className="flex items-center gap-2">
        <span className="text-gray-400">{selectedRecord.name && selectedRecord.name !== selectedDescriptor.label
          ? selectedDescriptor.label : selectedDescriptor.category === 'spline' ? 'Spline modifier' : 'Mesh modifier'}</span>
        {selectedDescriptor.type === MESH_UV_MAP_TYPE && props.onToggleMeshUV && <EditIconButton
          label="Edit UV" hint="Show the planar UV gizmo (T)"
          disabled={disabled || !selectedRecord.enabled || props.viewportProjection === 'perspective'}
          aria-pressed={props.meshUVEditId === selectedRecord.id}
          icon={<WelcomeIcon name="grid" size={16} />}
          onClick={() => props.onToggleMeshUV?.(selectedRecord.id)} />}
        {selectedDescriptor.type === 'meshDeformation' && <DocumentationHelp topic="editor/canvas/mesh2d#play-a-deformation-clip" compact />}
      </div>
    </div>
    {feedback}
    {selectedDescriptor.spatial25d && props.viewportProjection !== 'perspective' && <p className="text-amber-200">Spatial modifier settings are read-only in Flat view. Switch to Perspective.</p>}
    <div className="space-y-1">
      <span>Modifier name</span>
      <TextInput fieldLabel="Modifier name" key={selectedRecord.id} value={selectedRecord.name ?? selectedDescriptor.label} disabled={disabled}
        onChange={name => run(() => makeRenameModifierCmd(props.getScene(), layer.id, selectedRecord.id, name), 'Modifier renamed.')} />
    </div>
    {selectedDescriptor.description && <p className="text-gray-400">{selectedDescriptor.description}</p>}
    {selectedDescriptor.type === DYNAMIC_MESH_MODIFIER && props.surfaceMaskController
      ? <DynamicMeshPanel key={selectedRecord.id} controller={props.surfaceMaskController} layer={layer} row={selectedRecord}
        scene={scene} timeMs={props.editTime ?? 0} edit={props} disabled={disabled || props.viewportProjection === 'perspective'} onChange={updateSettings} />
      : <ModifierSettingsForm descriptor={selectedDescriptor} settings={activeDraft} disabled={disabled || !!selectedDescriptor.spatial25d && props.viewportProjection !== 'perspective'} assets={scene.assets}
        layer={layer} modifierId={selectedRecord.id} pointIds={pointIds} segmentIds={props.selectedSegmentIds} contourIds={props.selectedContourIds}
        objectIds={props.selectedObjectIds} inputObjects={selectedInput.kind === 'spline' ? Object.values(selectedInput.spline.subShapes) : []}
        onChange={updateSettings} />}
  </div>
  return <section aria-label="Modifier stack" className="min-w-0 space-y-3 rounded-lg border border-gray-700 bg-gray-950/20 p-3">
    <div data-editor-input-scope className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <h3 className="font-semibold">Modifier stack</h3>
        {layer.type === 'spline' && <DocumentationHelp topic="editor/canvas/spline-modeling#use-the-spline-modifier-stack" compact />}
        {layer.type === 'mesh2d' && <DocumentationHelp topic="editor/canvas/mesh2d#smooth-and-subdivide-the-mesh" compact />}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {choices.map(group => <ModifierPicker key={group.kind} kind={group.kind} items={group.items} showHeading={false}
          selected="" disabled={disabled || !canAdd} onSelect={type => { if (type) add(type) }} />)}
      </div>
    </div>
    {splineMode && <p className="text-gray-400">Add modifiers to the selected {splineMode === 'point' ? 'points' : splineMode === 'edge' ? 'edges' : 'objects'}.</p>}
    {meshComponentMode && <p className="text-gray-400">{canAdd ? 'Smooth moves the selected vertices, including shared corners.' : 'Select mesh components to add Smooth.'} Switch to Object mode for mesh-wide modifiers.</p>}
    {!openSettings && feedback}
    <div ref={list} role="region" tabIndex={props.sourceControls ? undefined : 0}
      data-editor-input-scope={props.sourceControls ? undefined : ''}
      className="min-w-0 space-y-1 overflow-y-auto overscroll-contain rounded border border-gray-700 bg-gray-950/40 p-2 focus-visible:outline focus-visible:outline-orange-300"
      style={{ maxHeight: 'min(18rem, 35vh)' }} aria-label="Ordered modifiers">
      <button type="button" onClick={() => { setSelected('source'); props.onQuickSelect?.(undefined); props.onShowSource?.() }}
        aria-pressed={showSource} aria-expanded={showSource} aria-controls={showSource ? settingsId + '-source' : undefined}
        className={`min-h-9 w-full rounded border px-2.5 py-1.5 text-left focus-visible:outline focus-visible:outline-orange-300 ${showSource ? 'border-orange-400/60 bg-orange-500/10' : 'border-gray-700 bg-gray-800'}`}>
        {props.view === 'combined'
          ? layer.type === 'spline' ? 'Edit Spline · Source' : layer.type === 'mesh2d' ? 'Edit Mesh · Source' : 'Edit Shape · Source'
          : 'Source · ' + (stack.source.kind === 'spline' ? 'Spline' : stack.source.kind === 'mesh2d' ? '2D Mesh'
            : stack.source.sources.length > 1 ? `Union (${stack.source.sources.length})` : 'Basic Shape')}
      </button>
      {showSource && <div id={settingsId + '-source'} className="min-w-0 space-y-2 px-1 pb-2">
        {stack.source.kind === 'shape' && <div data-editor-input-scope>
          <ModifierSourceSettings source={stack.source} disabled={disabled}
            onChange={source => run(() => makeSetModifierSourceCmd(props.getScene(), layer.id, source), 'Source updated.')} />
        </div>}
        {hasConvertedSplineSourceEdits(stack) && <button type="button" data-editor-input-scope disabled={disabled}
          className="min-h-8 rounded border border-gray-700 px-3 py-1.5 text-gray-300 focus-visible:outline focus-visible:outline-orange-300 disabled:opacity-40"
          title="Regenerate the converted spline from its original source and clear its edited points"
          onClick={() => {
            if (run(() => makeRebuildModifierSourceCmd(props.getScene(), layer.id), 'Source rebuilt.')) props.onClearPoint()
          }}>Rebuild from source</button>}
        {props.sourceControls}
      </div>}
      {stack.modifiers.map((record, index) => {
        const descriptor = geometryModifierRegistry.get(record.type).descriptor, rowDisabled=disabled||!!descriptor.spatial25d&&props.viewportProjection!=='perspective'
        const expanded = record.id === selected && !!openSettings
        return <div key={record.id} data-modifier-id={record.id} data-editor-input-scope
          onDragOver={event => { if (!rowDisabled && event.dataTransfer.types.includes(rowDragType)) event.preventDefault() }}
          onDrop={event => {
            event.preventDefault()
            const id = event.dataTransfer.getData(rowDragType)
            const from = stack.modifiers.findIndex(item => item.id === id)
            if (!rowDisabled && from >= 0 && from !== index)
              run(() => makeMoveModifierCmd(props.getScene(), layer.id, id, index - from), 'Modifier moved.')
          }} className={`min-w-0 rounded border ${expanded ? 'border-orange-400/60 bg-orange-500/10' : 'border-gray-700 bg-gray-800'}`}>
          <div className="flex min-w-0 flex-wrap items-center gap-0.5">
          <label title={record.enabled ? 'Disable modifier' : 'Enable modifier'} className="flex min-h-9 min-w-8 items-center justify-center">
            <CheckboxControl aria-label={`Enable ${descriptor.label} ${index + 1}`} checked={record.enabled} disabled={rowDisabled}
              className="accent-orange-400" onChange={e => run(() => makeToggleModifierCmd(props.getScene(), layer.id, record.id, e.currentTarget.checked), 'Modifier state updated.')} />
          </label>
          <button type="button" aria-pressed={expanded} aria-expanded={expanded} aria-controls={expanded ? settingsId : undefined}
            draggable={!rowDisabled} onDragStart={event => {
            event.dataTransfer.setData(rowDragType, record.id)
            event.dataTransfer.effectAllowed = 'move'
          }} onClick={() => { setSelected(record.id); props.onQuickSelect?.({ kind: 'geometry', id: record.id }) }} className={`min-h-9 min-w-16 flex-1 break-words px-1 py-1.5 text-left focus-visible:outline focus-visible:outline-orange-300 ${record.enabled ? '' : 'text-gray-400'}`}>
            <span className="mr-1 text-gray-500">{index + 1}.</span>{record.name ?? descriptor.label}{!record.enabled ? ' · Off' : ''}
          </button>
          <div className="ml-auto flex items-center gap-0.5">
            <EditIconButton label={`Move ${descriptor.label} up ${index + 1}`} icon={<ModifierActionIcon action="up" />}
              disabled={rowDisabled || index === 0} className={iconButton} onClick={() => run(() => makeMoveModifierCmd(props.getScene(), layer.id, record.id, -1), 'Modifier moved.')} />
            <EditIconButton label={`Move ${descriptor.label} down ${index + 1}`} icon={<ModifierActionIcon action="down" />}
              disabled={rowDisabled || index === stack.modifiers.length - 1} className={iconButton} onClick={() => run(() => makeMoveModifierCmd(props.getScene(), layer.id, record.id, 1), 'Modifier moved.')} />
            <EditIconButton label={`Remove ${descriptor.label} modifier ${index + 1}`} icon={<ModifierActionIcon action="remove" />}
              disabled={rowDisabled} className={iconButton + ' hover:!bg-red-950 hover:!text-red-200'} onClick={() => run(() => makeRemoveModifierCmd(props.getScene(), layer.id, record.id), 'Modifier removed.')} />
          </div></div>
          {expanded && settings}
        </div>
      })}
    </div>
    <div className="flex flex-wrap items-center justify-between gap-2">
      {!!choices.length && <h3 className="font-semibold">{choices.map(group => group.kind).join(' / ')} modifiers</h3>}
    </div>
    {layer.type === 'spline' && modifierOutputReadOnly(layer) && <p className="text-gray-400">Point editing needs an editable spline source. Collapse the stack to edit its result.</p>}
    {!!(layer.modifierStack?.modifiers.length || layer.geometryConversion) && <button type="button" data-editor-input-scope
      disabled={disabled || animated && !frozenFrame}
      className="min-h-8 rounded border border-gray-700 px-3 py-1.5 text-gray-300 focus-visible:outline focus-visible:outline-orange-300 disabled:opacity-40"
      title={animated ? 'Freeze the displayed frame as editable geometry and remove modifier animation'
        : 'Turn the evaluated result into editable geometry and remove the live modifiers'}
      onClick={() => {
        if (!run(() => {
          const current = props.getScene()
          if (animated && current !== scene) throw new Error('The scene changed. Collapse from the current frame.')
          return makeBakeModifierStackCmd(current, layer.id, frozenFrame)
        }, 'Stack collapsed to editable geometry.')) return
        setSelected('source')
        props.onQuickSelect?.(undefined)
        if (layer.type === 'spline') props.onSplineSourceBaked?.(layer.id)
      }}>{animated ? 'Collapse stack at playhead' : 'Collapse stack'}</button>}
  </section>
}
