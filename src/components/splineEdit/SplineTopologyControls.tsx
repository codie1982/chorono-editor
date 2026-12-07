'use client'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { useState, type ReactNode } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import { CalculationNumberInput } from '../inputs/CalculationNumberInput'
import ScrubInput from '../inputs/ScrubInput'
import type { SplineEditController } from './useSplineEditSelection'
import type { SplineTopologyActions } from './useSplineTopologyActions'
import { splineVertexTypes } from './tools/splineVertexTypes'
import type { SplineVertexType } from '@/lib/spline/edit/addVertex'
import { SplineActionButton } from './tools/SplineActionButton'
import { splineTopologyUi } from './tools/splineTopologyUi'
import { SplineObjectInterpolationControls } from './SplineObjectInterpolationControls'

/** Expose topology commands directly in the matching editing mode. Settings
 * stay transient until a command runs. Distances and parameters keep their
 * existing units (composition/local pixels and percent of edge parameter). */
export function SplineTopologyControls({ scene, layer, controller, actions, disabled, edgeSelection }: {
  scene: ChronoScene; layer: Layer; controller: SplineEditController; actions: SplineTopologyActions; disabled?: boolean
  edgeSelection?: ReactNode
}) {
  const [tolerance, setTolerance] = useState(5)
  const [copyX, setCopyX] = useState(20)
  const [copyY, setCopyY] = useState(20)
  const [sourceId, setSourceId] = useState('')
  const [objectTool, setObjectTool] = useState<'simplify' | 'subdivide' | 'interpolation' | 'copy' | 'attach'>()
  const toggleObjectTool = (tool: NonNullable<typeof objectTool>) => setObjectTool(current => current === tool ? undefined : tool)
  const sources = scene.layers.filter(item => item.id !== layer.id && item.type === 'spline' && item.spline)
  const sourceExists = sources.some(item => item.id === sourceId)
  const selected = controller.ids.length > 0
  const mode = controller.mode
  const configuredTool = mode === 'object' && selected && (objectTool === 'simplify' || objectTool === 'subdivide')
    ? actions.componentTools.find(tool => tool.id === objectTool)
    : undefined
  const native = splineTopologyUi(layer, scene, controller, actions, { disabled })
  const { edgeSettings, setEdgeSetting } = controller
  return <fieldset aria-label={`${mode} topology`} disabled={disabled} className="space-y-2 rounded border border-gray-700 p-2">
    <legend className="px-1 font-semibold">{mode === 'edge' ? 'Edge operations' : mode === 'point' ? 'Point operations' : 'Object operations'}</legend>
    <div className="flex flex-wrap gap-1.5">
      {actions.componentTools.map(tool => {
        const parameterized = tool.id === 'simplify' || tool.id === 'subdivide' || tool.id === 'interpolation' ? tool.id : undefined
        return <SplineActionButton key={tool.id} glyph={tool.id} label={tool.label} hint={tool.description} reason={tool.reason}
          active={parameterized ? objectTool === parameterized : tool.id === 'trim' || tool.id === 'extend' || tool.id === 'addVertex' ? !!tool.active : undefined}
          run={() => parameterized ? toggleObjectTool(parameterized) : tool.run()} />
      })}
      {mode === 'point' && <><SplineActionButton {...native.connect} /><SplineActionButton {...native.weld} /><SplineActionButton {...native.targetWeld} /></>}
      {mode === 'edge' && <><SplineActionButton {...native.refine} /><SplineActionButton {...native.divide} /><SplineActionButton {...native.edgeConnect} /></>}
      {mode === 'object' && <>
        <SplineActionButton {...native.close} /><SplineActionButton {...native.reverse} />
        <SplineActionButton label="Copy objects" glyph="duplicate" hint="Cmd/Ctrl+D" reason={selected ? undefined : 'Select spline Objects first.'}
          active={objectTool === 'copy'} run={() => toggleObjectTool('copy')} />
        <SplineActionButton label="Detach to new layer" glyph="detach" reason={selected && actions.canDetach ? undefined : 'Select Objects in a host that supports Detach.'}
          run={() => actions.perform({ kind: 'detach' })} />
        {!!sources.length && <SplineActionButton label="Attach layer" glyph="attach" active={objectTool === 'attach'} run={() => toggleObjectTool('attach')} />}
      </>}
      <SplineActionButton {...native.remove} />
    </div>
    {mode === 'edge' && <>
      {edgeSelection}
      <label className="block space-y-1">New point type<SelectControl aria-label="New point type" className="w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5"
        value={controller.vertexType} onChange={event => controller.setVertexType(event.target.value as SplineVertexType)}>
        {splineVertexTypes.map(choice => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
      </SelectControl></label>
      {selected && <div className="grid grid-cols-2 gap-2">
        <TopologyNumber label="Split position (%)" value={edgeSettings.splitPercent} min={.01} max={99.99} onChange={value => setEdgeSetting('splitPercent', value)} />
        <TopologyNumber label="Divide parts" value={edgeSettings.divideParts} min={2} max={64} step={1} onChange={value => setEdgeSetting('divideParts', value)} />
        <TopologyNumber label="Refine position (%)" value={edgeSettings.refinePercent} min={.01} max={99.99} onChange={value => setEdgeSetting('refinePercent', value)} />
        {controller.ids.length === 2 && controller.setEdgeConnectCount && <label className="block min-w-0 space-y-1">
          <span>Edge connections</span><ScrubInput fieldLabel="Edge connections" value={controller.edgeConnectCount ?? 1} min={1} max={32} integer onChange={controller.setEdgeConnectCount} />
        </label>}
      </div>}
    </>}
    {controller.edgeTool && <div role="status" className="flex items-center justify-between gap-2 rounded border border-orange-700 p-2 text-orange-200">
      {controller.edgeTool === 'addVertex' ? 'Click edges to add points.' : controller.edgeTool === 'trim' ? 'Pick a section, then a cutting spline.' : 'Pick an open end, then a boundary edge.'}
      <SplineActionButton label="Cancel edge tool" hint="Esc" glyph="cancel" run={() => controller.setEdgeTool(null)} />
    </div>}
    {mode === 'point' && !native.weld.reason && <TopologyNumber label="Weld radius (composition px)"
      value={controller.weldRadiusPx ?? tolerance} min={0} onChange={controller.setWeldRadiusPx ?? setTolerance} />}
    {mode === 'point' && controller.pointTool && <div className="flex items-center justify-between gap-2">
      <label className="flex items-center gap-1.5"><CheckboxControl checked={controller.reverseTargetWeld ?? false}
        onChange={event => controller.setReverseTargetWeld?.(event.target.checked)} /> Weld first point into second</label>
      <SplineActionButton label="Cancel Target Weld" hint="Esc" glyph="cancel" run={() => controller.setPointTool?.(null)} />
    </div>}
    {configuredTool && <div role="group" aria-label={`${configuredTool.label} settings`} className="flex items-end gap-2">
        <div className="min-w-0 flex-1">{objectTool === 'simplify'
          ? <TopologyNumber label="Simplify tolerance (local px)" value={controller.simplifyTolerancePx} min={.001} max={1000} onChange={controller.setSimplifyTolerancePx} />
          : <TopologyNumber label="Subdivide parts per edge" value={controller.subdivideParts} min={2} max={64} onChange={controller.setSubdivideParts} />}
        </div>
        <SplineActionButton label={`Apply ${configuredTool.label}`} glyph="apply" hint={configuredTool.description}
          reason={configuredTool.reason} run={() => configuredTool.run()} />
      </div>}
    {mode === 'object' && selected && objectTool === 'interpolation' && <SplineObjectInterpolationControls
      data={layer.spline!} ids={controller.ids} tool={actions.componentTools.find(tool => tool.id === 'interpolation')} />}
    {mode === 'object' && selected && objectTool === 'copy' && <div role="group" aria-label="Copy settings" className="flex items-end gap-2">
      <TopologyNumber label="Object copy offset X (local px)" value={copyX} onChange={setCopyX} />
      <TopologyNumber label="Object copy offset Y (local px)" value={copyY} onChange={setCopyY} />
      <SplineActionButton label="Apply Copy" glyph="apply" run={() => actions.perform({ kind: 'copy', x: copyX, y: copyY })} />
    </div>}
    {mode === 'object' && objectTool === 'attach' && !!sources.length && <div role="group" aria-label="Attach settings" className="flex items-end gap-2">
      <label className="min-w-0 flex-1 space-y-1">Attach source layer<SelectControl aria-label="Attach spline source"
        className="w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5" value={sourceExists ? sourceId : ''} onChange={event => setSourceId(event.target.value)}>
        <option value="">Choose a static spline…</option>{sources.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </SelectControl></label>
      <SplineActionButton label="Apply Attach" glyph="apply" reason={sourceExists ? undefined : 'Choose a static spline first.'}
        run={() => actions.perform({ kind: 'attach', sourceId })} />
    </div>}
  </fieldset>
}

/** Validate the transient number before submitting it to a topology command. */
function TopologyNumber({ label, value, onChange, min, max, step = 'any' }: { label: string; value: number; onChange(value: number): void; min?: number; max?: number; step?: number | 'any' }) {
  const change = (number: number) => { if (Number.isFinite(number) && (min === undefined || number >= min) && (max === undefined || number <= max)) onChange(number) }
  return <label className="block min-w-0 space-y-1"><span>{label}</span><CalculationNumberInput aria-label={label} value={value} min={min} max={max} step={step}
    className="min-w-0 w-full rounded border border-gray-600 bg-gray-800 px-2 py-1.5" onCalculate={change} onChange={event => { if (event.target.value !== '') change(+event.target.value) }} /></label>
}
