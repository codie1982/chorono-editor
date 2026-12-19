'use client'

import { useEffect, useRef, useState } from 'react'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
import ScrubInput from '@/components/inputs/ScrubInput'
import type { MeshComponentMode } from '@/lib/geometry/mesh2d/selection/MeshComponentSelection'
import { usesCutSettings } from '@/lib/geometry/mesh2d/edit/componentTools'
import { maxConnectSegments } from '@/lib/geometry/mesh2d/edit/connectEdges'
import type { MeshToolKind } from '@/lib/geometry/mesh2d/edit/topologyEdit'
import type { MeshEditTools } from '@/components/canvas/mesh2d/meshEditSelection'
import type { meshTopologyActions } from '@/components/canvas/mesh2d/topologyActions'
import { EditIconButton } from './EditIconButton'
import { GeometryEditGlyph } from './GeometryEditGlyph'
import { MeshSoftSelectionControls } from './MeshSoftSelectionControls'
import { MeshTopologyPreview } from './MeshTopologyPreview'
import { defaultMeshEditTools } from '../canvas/mesh2d/meshEditSelection'

const connectParameters = [
  { key: 'segments', label: 'Segments', min: 1, max: maxConnectSegments },
  { key: 'pinch', label: 'Pinch (%)', min: -99, max: 99 },
  { key: 'slide', label: 'Slide (%)', min: -99, max: 99 },
] as const

const vertexParameters = {
  extrudeEdge: { key:'extrudeDistance',label:'Extrude distance (px)',min:.01 },
  extrudeFace: { key:'extrudeDistance',label:'Extrude distance (px)',min:.01 },
  extrudeBorder: { key:'extrudeDistance',label:'Extrude distance (px)',min:.01 },
  chamferEdge: { key:'chamferDistance',label:'Chamfer distance (px)',min:.01 },
  insetFace: { key:'chamferDistance',label:'Inset distance (px)',min:.01 },
  slideEdge: { key:'edgeSlide',label:'Slide (%)',min:-99 },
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
  const [selectedAction, setSelectedAction] = useState<MeshToolKind>()
  const parameter = selectedAction && isVertexParameter(selectedAction) && vertexParameters[selectedAction]
  const applyAction = selectedAction && actions.find(action => action.tool === selectedAction)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    const owner = panel.current?.ownerDocument.defaultView
    if (!selectedAction || !owner) return
    const cancel = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (event.key !== 'Escape' || event.defaultPrevented || target?.closest?.('input,select,textarea,[role="menu"],[role="dialog"]')) return
      event.preventDefault()
      event.stopImmediatePropagation()
      setSelectedAction(undefined)
    }
    owner.addEventListener('keydown', cancel, true)
    return () => owner.removeEventListener('keydown', cancel, true)
  }, [selectedAction])
  return <>
    {actions.length > 0 && <section ref={panel} aria-label="Mesh topology tools" className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold">Topology tools</h3>
        <DocumentationHelp topic="editor/canvas/mesh2d#split-edges-and-edit-faces" compact />
      </div>
      {mode === 'edge' && selected === 1 && <label className="flex items-center gap-2">Split position (%)
        <ScrubInput value={settings.splitPercent} fieldLabel="Split position (%)" min={.01} max={99.99} step={.1} resetValue={50}
          disabled={disabled || !onChange} onChange={splitPercent => onChange?.({ splitPercent })} /></label>}
      <div className="flex flex-wrap gap-1">{actions.map(action => {
        return <EditIconButton key={action.tool} label={action.label} hint={action.disabledReason}
          disabled={disabled || action.disabled} icon={<GeometryEditGlyph name={action.tool} />}
          aria-pressed={action.tool === 'targetWeld' ? settings.targetWeld : action.tool === 'addVertex' ? settings.addVertex : selectedAction === action.tool}
          onClick={() => {
            if (!action.preview) { setSelectedAction(undefined); action.onSelect(); return }
            if (settings.targetWeld || settings.addVertex) onChange?.({ targetWeld: false, addVertex: false })
            setSelectedAction(previous => previous === action.tool ? undefined : action.tool)
          }} />
      })}</div>
      {mode === 'edge' && selected >= 2 && !selectedAction && <p className="text-sky-200">
        {actions.find(action => action.tool === 'connectEdges')?.disabledReason ?? 'Choose Connect Edges to preview cuts.'}
      </p>}
      {selectedAction && usesCutSettings(selectedAction) && onChange && <>
        <div className="grid gap-2" style={{gridTemplateColumns: 'repeat(auto-fit,minmax(min(100%,8rem),1fr))'}}>
          {connectParameters.map(({ key,label,min,max }) => <label key={key} className="min-w-0">{label}
            <ScrubInput fieldLabel={label} value={settings[key]} min={min} max={max} step={1}
              resetValue={defaultMeshEditTools[key]} disabled={disabled}
              onChange={value => onChange({ [key]: key === 'segments' ? Math.round(value) : value })} />
          </label>)}
        </div>
        <p className="text-gray-400">{selectedAction === 'divideEdge' ? 'Segments sets the new points on this edge.' : 'Segments adds that many internal edges per quad.'} Positive Pinch brings them closer together.</p>
      </>}
      {mode === 'point' && settings.addVertex && <p className="text-sky-200" role="status">
        Click an edge or inside a face. Each click adds one vertex. Press Esc to stop.
      </p>}
      {selectedAction === 'deleteVertex' && <p className="text-amber-200">This removes all faces touching the selection.</p>}
      {selectedAction === 'breakVertices' && <p className="text-sky-200">Detach one complete face, keeping its UVs.</p>}
      {mode === 'point' && settings.targetWeld && <p className="text-sky-200" role="status">
        {targetWeldSource ? 'Pick the target vertex.' : 'Pick the vertex to move.'} Press Esc to cancel.
      </p>}
      {parameter && applyAction && onChange && <div className="flex items-end gap-2">
        <label className="min-w-0 flex-1">{parameter.label}<ScrubInput value={settings[parameter.key]} fieldLabel={parameter.label}
          min={parameter.min} max={parameter.key === 'edgeSlide' ? 99 : 1e6} step={.5} resetValue={defaultMeshEditTools[parameter.key]} disabled={disabled}
          onChange={value => onChange({ [parameter.key]: value })} /></label>
      </div>}
      {!disabled && applyAction && <MeshTopologyPreview action={applyAction} cancel={() => setSelectedAction(undefined)} />}
    </section>}
    {mode !== 'object' && onChange && <details className="space-y-2">
      <summary className="min-h-8 cursor-pointer font-semibold">Soft Selection{settings.soft.enabled ? ' · On' : ''}</summary>
      <MeshSoftSelectionControls settings={settings.soft} disabled={disabled} onChange={soft => onChange({ soft })} />
    </details>}
    {mode !== 'object' && mode !== 'point' && <details className="space-y-2">
      <summary className="min-h-8 cursor-pointer font-semibold">Selection Options</summary>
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
    </details>}
  </>
}

/** Match tools that own an inline geometric parameter. */
function isVertexParameter(kind: MeshToolKind): kind is keyof typeof vertexParameters {
  return Object.hasOwn(vertexParameters, kind)
}
