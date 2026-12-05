'use client'

import { useState } from 'react'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { MeshComponentMode } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import type { MeshToolKind } from '@/lib/geometry/mesh2d/edit/topologyEdit'
import type { MeshEditTools } from '@/components/canvas/mesh2d/meshEditSelection'
import type { meshTopologyActions } from '@/components/canvas/mesh2d/topologyActions'
import { EditIconButton } from './EditIconButton'
import { GeometryEditGlyph } from './GeometryEditGlyph'
import { MeshSoftSelectionControls } from './MeshSoftSelectionControls'

const vertexParameters = {
  weldVertices: { key: 'weldTolerance', label: 'Weld radius (px)', min: 0 },
  extrudeVertex: { key: 'extrudeDistance', label: 'Extrude distance (px)', min: .01 },
  chamferVertex: { key: 'chamferDistance', label: 'Chamfer distance (px)', min: .01 },
} as const

type ControlsProps = {
  mode: MeshComponentMode
  actions: ReturnType<typeof meshTopologyActions>
  settings: MeshEditTools
  onChange?: (patch: Partial<MeshEditTools>) => void
  targetWeldSource?: string
  selected: number
  disabled: boolean
}

/** Present tools for the active component level. Profile fields are transient
 * editor settings, while Apply delegates to the topology command validator. */
export function MeshEditToolControls({ mode, actions, settings, onChange, targetWeldSource, selected, disabled }: ControlsProps) {
  const [selectedAction, setSelectedAction] = useState<keyof typeof vertexParameters>()
  const parameter = selectedAction && vertexParameters[selectedAction]
  const applyAction = selectedAction && actions.find(action => action.tool === selectedAction)
  return <>
    {mode === 'edge' && onChange && <section className="space-y-1.5" aria-label="Mesh edge selection paths">
      <div className="flex items-center gap-1.5">
        {(['ring', 'loop'] as const).map(path => <EditIconButton key={path} aria-pressed={settings.pathMode === path}
          label={path === 'ring' ? 'Edge Ring' : 'Edge Loop'} hint="Shift-click a second edge" icon={<GeometryEditGlyph name={path} />}
          disabled={disabled} onClick={() => onChange({ pathMode: settings.pathMode === path ? 'auto' : path })} />)}
        <span className="text-gray-400">{settings.pathMode === 'auto' ? 'Shift-click for Ring or Loop' : `Shift-click for Edge ${settings.pathMode === 'ring' ? 'Ring' : 'Loop'}`}</span>
      </div>
    </section>}
    {mode === 'face' && <p className="text-gray-400">Shift-click along a row of quads to select a strip.</p>}
    {(mode === 'edge' || mode === 'face') && <p className="text-gray-400">Cmd/Ctrl-click to toggle individual selections.</p>}
    {mode === 'border' && <p className="text-gray-400">Click an outer or inner boundary to select its complete loop.</p>}
    {mode !== 'object' && onChange && <MeshSoftSelectionControls settings={settings.soft} disabled={disabled} onChange={soft => onChange({ soft })} />}
    {actions.length > 0 && <section aria-label="Mesh topology tools" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Topology tools</h3>
        <DocumentationHelp topic="editor/canvas/mesh2d#split-edges-and-edit-faces" compact />
      </div>
      {mode === 'edge' && selected === 1 && <label className="flex items-center gap-2">Split position (%)
        <ScrubInput value={settings.splitPercent} fieldLabel="Split position (%)" min={.01} max={99.99} step={.1} resetValue={50}
          disabled={disabled || !onChange} onChange={splitPercent => onChange?.({ splitPercent })} /></label>}
      <div className="flex flex-wrap gap-1">{actions.map(action => {
        const form = onChange && isVertexParameter(action.tool) ? action.tool : undefined
        return <EditIconButton key={action.tool} label={action.label} hint={action.disabledReason}
          disabled={disabled || action.disabled} icon={<GeometryEditGlyph name={action.tool} />}
          aria-pressed={action.tool === 'targetWeld' ? settings.targetWeld : form ? selectedAction === form : undefined}
          onClick={form ? () => setSelectedAction(previous => previous === form ? undefined : form) : action.onSelect} />
      })}</div>
      {mode === 'point' && settings.targetWeld && <p className="text-sky-200" role="status">
        {targetWeldSource ? 'Pick the target vertex.' : 'Pick the vertex to move.'} Press Esc to cancel.
      </p>}
      {parameter && applyAction && onChange && <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1">{parameter.label}<ScrubInput value={settings[parameter.key]} fieldLabel={parameter.label}
          min={parameter.min} step={.5} disabled={disabled} onChange={value => onChange({ [parameter.key]: value })} /></label>
        <EditIconButton label={`Apply ${applyAction.label}`} icon={<GeometryEditGlyph name="apply" />}
          disabled={disabled || applyAction.disabled} onClick={applyAction.onSelect} />
      </div>}
    </section>}
  </>
}

/** Match tools that own an inline geometric parameter. */
function isVertexParameter(kind: MeshToolKind): kind is keyof typeof vertexParameters {
  return Object.hasOwn(vertexParameters, kind)
}

