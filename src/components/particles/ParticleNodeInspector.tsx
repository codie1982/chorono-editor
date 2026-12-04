'use client'

import { useRef, useState } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import { PARTICLE_NODE_TYPE_KEYS } from '@/lib/particles/graph/ParticleNodeCatalog'
import type { ParticleGraphNode, ParticleNodeKind, ParticleNodeTypeOptions } from '@/lib/particles/graph'
import { DEFAULT_PARTICLE_GRID, particleParameterSchema, defaultParticleParameters } from '@/lib/particles/simulation/ParticleParameterSchema'
import type { ParticleNodeParameters, ParticleSimulationSource } from '@/lib/particles/simulation/ParticleSimulationSource'
import type { ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import { particleLifetimeRange } from '@/lib/particles/simulation/ParticleLifetimeRange'
import { helperLabels } from '@/lib/geometry/guides/ViewportMeasurement'
import { particleParameterChannels } from '@/lib/particles/simulation/ParticleParameterChannels'
import { ParticleTimelineNumberField } from './ParticleTimelineNumberField'
import { CheckboxControl, SelectControl } from '@/components/inputs/NativeFieldControls'
import { ParticleDistanceTargetField } from './ParticleDistanceTargetField'
import { particleNodeLabel } from './particleNodeLabel'

const control = 'min-h-11 w-full rounded border border-gray-600 bg-gray-950 px-2 text-xs text-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'
const typeChoices: Record<keyof ParticleNodeTypeOptions, readonly string[]> = {
  unit: ['1', 'm', 's', 'm/s', 'm/s2', '1/s', 'particle/s'], space: ['world', 'emitter'],
  attribute: ['position', 'velocity', 'age', 'lifetime', 'size'], windMode: ['acceleration', 'targetVelocity'],
  sampling: ['uniform', 'particle'], numeric: ['scalar', 'int'],
}
interface FieldSchema { type?: string; enum?: readonly string[]; minimum?: number; maximum?: number; exclusiveMinimum?: number }
const gridLabels: Record<string, string> = {
  gridColumns: 'Grid columns', gridRows: 'Grid rows',
  gridSpacingX: 'Grid spacing X (m)', gridSpacingY: 'Grid spacing Y (m)',
}
const distanceLabels: Record<string, string> = {
  distanceMeters: 'Distance range (m)', minVisualScale: 'Minimum visual scale', maxVisualScale: 'Maximum visual scale',
}

/** Numeric drafts remain local until blur/Enter; invalid or nonfinite input never reaches document history. */
export function ParticleNumberField({ value, onChange, schema = {}, label }: { value: number; onChange: (value: number) => void; schema?: FieldSchema; label: string }) {
  const [draft, setDraft] = useState(String(value)), [error, setError] = useState('')
  const cancelled = useRef(false)
  const commit = () => {
    if (cancelled.current) { cancelled.current = false; return }
    const number = Number(draft)
    if (!draft.trim() || !Number.isFinite(number) || schema.type === 'integer' && !Number.isInteger(number)
      || schema.minimum !== undefined && number < schema.minimum || schema.maximum !== undefined && number > schema.maximum
      || schema.exclusiveMinimum !== undefined && number <= schema.exclusiveMinimum) { setError('Enter a number in the allowed range'); return }
    setError(''); if (number !== value) onChange(number)
  }
  return <div><input aria-label={label} aria-invalid={!!error} className={control} inputMode="decimal" value={draft}
    onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => {
      if (event.key === 'Enter') event.currentTarget.blur()
      if (event.key === 'Escape') {
        event.stopPropagation(); cancelled.current = true; setDraft(String(value)); setError(''); event.currentTarget.blur()
      }
    }} />{error && <p role="alert" className="text-xs text-red-300">{error}</p>}</div>
}

/** Edit the catalogue's actual parameters and type signatures through one atomic graph command per committed field. */
export function ParticleNodeInspector({ layer, node, source, scene, edit }: {
  layer: Layer; node: ParticleGraphNode; source: ParticleSimulationSource; scene: ChronoScene; edit: (edit: ParticleGraphEdit) => void
}) {
  const plane = source.asset.topology.spatialMode === 'plane2d'
  const supportsGrid = plane && node.kind === 'source.emitBurst'
  const parameters = {
    ...defaultParticleParameters(node.kind as ParticleNodeKind, plane ? 2 : 3),
    ...(supportsGrid ? DEFAULT_PARTICLE_GRID : {}),
    ...source.asset.parameters[node.id],
  }
  const schema = particleParameterSchema(node.kind as ParticleNodeKind) as { properties: Record<string, FieldSchema> }
  const patch = (key: string, value: unknown) => {
    const next = { [key]: value } as ParticleNodeParameters
    if (key === 'lifetimeMinSeconds' || key === 'lifetimeMaxSeconds') particleLifetimeRange({ ...parameters, ...next }, node.id)
    edit({ kind: 'parameters', nodeId: node.id, patch: next })
  }
  const fieldKind = node.kind === 'field.gravity' ? 'gravity' : 'wind'
  const helperOptions = (scene.editorGuides?.helpers ?? []).flatMap((helper, index) => helper.kind === fieldKind
    ? [{ id: helper.id, label: `${helperLabels[helper.kind]} ${index + 1}` }] : [])
  const linkedAcceleration = source.asset.topology.links.some(link => link.to.node === node.id && link.to.port === 'acceleration')
  const grid = supportsGrid && parameters.shape === 'grid'
  const distance = node.kind === 'output.distanceToPoint'
  const geometrySource = node.kind === 'source.emitMesh' || parameters.shape === 'path'
  const recordedSource = parameters.shape === 'recordedParticle'
  const channels = particleParameterChannels(layer).filter(channel => channel.nodeId === node.id)
  const geometryLayers = scene.layers.filter(layer => ['shape', 'path', 'spline', 'text', 'mesh2d'].includes(layer.type))
  const recordings = scene.layers.filter(layer => layer.particleEmitter?.playback?.enabled &&
    layer.particleEmitter.simulation?.asset.topology.spatialMode === 'plane2d')
  return <section className="space-y-3 border-t border-gray-700 p-3" aria-label="Node properties">
    <h3 className="text-sm font-semibold">{particleNodeLabel(node.kind)}</h3>
    {distance && <p className="text-xs text-gray-400">Changes visual size based on distance to the selected point.</p>}
    {(PARTICLE_NODE_TYPE_KEYS[node.kind as ParticleNodeKind] ?? []).map(key => <label className="block text-xs" key={key}>{key}
      <select className={control} value={node.types?.[key] ?? typeChoices[key][0]} onChange={event => edit({ kind: 'types', nodeId: node.id,
        types: { ...node.types, [key]: event.target.value } })}>
        {typeChoices[key].map(value => <option disabled={node.kind === 'state.writeAttribute' && key === 'attribute' && value === 'age'
          || !!parameters.helperId && key === 'windMode' && value === 'targetVelocity'} key={value}>{value}</option>)}
      </select></label>)}
    {Object.entries(schema.properties).map(([key, rule]) => {
      const channel = channels.find(candidate => candidate.field === key && candidate.axis === undefined)
      if (plane && key === 'lifetimeSeconds' && node.kind === 'state.initialize') return null
      if (!plane && (key === 'lifetimeMinSeconds' || key === 'lifetimeMaxSeconds')) return null
      if ((!grid && Object.hasOwn(gridLabels, key)) || (grid && (key === 'extent' || key === 'radius'))) return null
      if (grid && key === 'count') return <label className="block space-y-1 text-xs" key={key}>
        Burst count
        <output className="block font-medium tabular-nums" aria-label="Burst count">
          {(parameters.gridColumns ?? DEFAULT_PARTICLE_GRID.gridColumns) * (parameters.gridRows ?? DEFAULT_PARTICLE_GRID.gridRows)}
        </output>
        {source.asset.topology.links.some(link => link.to.node === node.id && link.to.port === 'count') &&
          <span className="block text-amber-300">Disconnect the Count input to use Grid.</span>}
      </label>
      const value = channel?.value ?? parameters[key as keyof ParticleNodeParameters]
      if (key === 'shape' && rule.enum) return <label key={key} className="block text-xs">Emission shape
        <SelectControl aria-label="Emission shape" className={control} value={String(value)} onChange={event => {
          const shape = event.target.value as ParticleNodeParameters['shape']
          edit({ kind: 'parameters', nodeId: node.id, patch: { shape, ...(shape !== 'path' && parameters.followSurface ? { followSurface: false } : {}) } })
        }}>
          {rule.enum.filter(option => option !== 'grid' || supportsGrid).map(option => <option disabled={(plane ? ['box', 'sphere'] : ['rectangle', 'circle', 'path', 'pointHelper', 'recordedParticle']).includes(option)}
            key={option} value={option}>{({ point: 'Point', rectangle: 'Rectangle', circle: 'Circle', path: 'Scene geometry', pointHelper: 'Point Helper',
              recordedParticle: 'Recorded Particle', grid: 'Grid', box: 'Box', sphere: 'Sphere' } as Record<string, string>)[option]}</option>)}
        </SelectControl></label>
      if (distance && key === 'targetLayerId') return null
      if (distance && key === 'pointHelperId') return <ParticleDistanceTargetField key={key} scene={scene}
        target={parameters} className={control} change={target => edit({ kind: 'parameters', nodeId: node.id, patch: target })} />
      if (key === 'sourceLayerId') return geometrySource && <label key={key} className="block text-xs">Source geometry
        <SelectControl aria-label="Source geometry" className={control} value={String(value ?? '')} onChange={event => patch(key, event.target.value)}>
          <option value="">Choose geometry</option>
          {value && !geometryLayers.some(layer => layer.id === value) && <option value={String(value)}>Missing geometry ({String(value)})</option>}
          {geometryLayers.map(layer => <option key={layer.id} value={layer.id}>{layer.name || layer.id}</option>)}
        </SelectControl></label>
      if (key === 'boundary') return geometrySource && <label key={key} className="block text-xs">Surface emission
        <SelectControl aria-label="Surface emission" className={control} value={String(value)} onChange={event => patch(key, event.target.value)}>
          <option value="outline">Boundary</option><option value="fill">Interior</option>
        </SelectControl></label>
      if (key === 'followSurface') return geometrySource && <label key={key} className="flex min-h-9 items-center gap-2 text-xs">
        <CheckboxControl aria-label="Follow Surface" checked={!!value} onChange={event => patch(key, event.target.checked)} />
        Follow Surface
        {!value && <span className="text-gray-400">Free</span>}
      </label>
      if (key === 'position' && parameters.followSurface) return null
      if (key === 'pointHelperId') return parameters.shape === 'pointHelper' && <label key={key} className="block text-xs">Point Helper
        <SelectControl aria-label="Point Helper" className={control} value={String(value ?? '')} onChange={event => patch(key, event.target.value)}>
          <option value="">Choose a Point Helper</option>
          {value && !scene.editorGuides?.helpers?.some(item => item.id === value && item.kind === 'point') &&
            <option value={String(value)}>Missing helper ({String(value)})</option>}
          {scene.editorGuides?.helpers?.flatMap((helper, index) => helper.kind === 'point'
            ? [<option key={helper.id} value={helper.id}>Point {index + 1}</option>] : [])}
        </SelectControl></label>
      if (key === 'recordingLayerId') return recordedSource && <label key={key} className="block text-xs">Recording source
        <SelectControl aria-label="Recording source" className={control} value={String(value ?? '')} onChange={event => patch(key, event.target.value)}>
          <option value="">Choose applied recording</option>
          {value && !recordings.some(layer => layer.id === value) && <option value={String(value)}>Missing recording ({String(value)})</option>}
          {recordings.map(layer => <option key={layer.id} value={layer.id}>{layer.name || layer.id}</option>)}
        </SelectControl></label>
      if (key === 'recordingParticleId' || key === 'recordingEventId') {
        if (!recordedSource || key === 'recordingEventId' && node.kind !== 'source.emitBurst') return null
        const label = key === 'recordingParticleId' ? 'Recorded particle ID' : 'Recorded event ID'
        return <label key={key} className="block text-xs">{label}
          <input aria-label={label} className={control} key={String(value)} defaultValue={String(value ?? '')}
            onBlur={event => { if (event.target.value.trim() !== (value ?? '')) patch(key, event.target.value.trim()) }} />
        </label>
      }
      if (key === 'timeSeconds' && recordedSource && parameters.recordingEventId && typeof value === 'number')
        return <ParticleNumberField key={`${node.id}:${key}:${value}`} label="Event delay (s)" value={value} schema={rule} onChange={next => patch(key, next)} />
      if (key === 'acceleration' && parameters.helperId) return null
      if (key === 'helperId') {
        if (source.asset.topology.spatialMode !== 'plane2d' || node.types?.windMode === 'targetVelocity') return null
        const chosen = String(value ?? '')
        return <label key={key} className="block text-xs">Acceleration source
          <select className={control} value={chosen} disabled={linkedAcceleration && !chosen} onChange={event => patch(key, event.target.value)}>
            <option value="">{linkedAcceleration ? 'Connected acceleration' : 'Node acceleration'}</option>
            {chosen && !helperOptions.some(helper => helper.id === chosen) && <option value={chosen}>Missing helper ({chosen})</option>}
            {helperOptions.map(helper => <option key={helper.id} value={helper.id}>{helper.label}</option>)}
          </select></label>
      }
      if (channel) return <div key={key} className="space-y-1 text-xs">
        <span>{channel.label}</span>
        <ParticleTimelineNumberField path={channel.path} label={channel.label} value={channel.value}
          min={channel.min} max={channel.max} step={0.01} onChange={next => patch(key, next)} />
      </div>
      const label = gridLabels[key] ?? distanceLabels[key] ?? key
      const bounds = key === 'minVisualScale' ? { ...rule, maximum: parameters.maxVisualScale }
        : key === 'maxVisualScale' ? { ...rule, minimum: parameters.minVisualScale } : rule
      const field = typeof value === 'number' ? <ParticleNumberField key={`${node.id}:${key}:${value}`} label={label} value={value} schema={bounds} onChange={next => patch(key, next)} />
        : typeof value === 'boolean' ? <input type="checkbox" className="h-6 w-6" checked={value} onChange={event => patch(key, event.target.checked)} />
        : rule.enum ? <select className={control} value={String(value ?? '')} onChange={event => patch(key, event.target.value)}>{rule.enum.map(option => <option disabled={key === 'shape' && (source.asset.topology.spatialMode === 'plane2d' ? ['box', 'sphere'] : ['rectangle', 'circle', 'path']).includes(option)} key={option}>{option}</option>)}</select>
        : key === 'colliderIds' || key === 'eventTypes' ? <div className="space-y-1">{(key === 'colliderIds' ? source.colliders.map(collider => collider.id) : ['birth', 'hit', 'contact-begin', 'contact-end', 'death']).map(option => <label key={option} className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={(value as readonly string[] ?? []).includes(option)} onChange={event => patch(key, event.target.checked ? [...(value as readonly string[] ?? []), option] : (value as readonly string[]).filter(item => item !== option))} />{option}</label>)}{key === 'colliderIds' && <p>Empty selection queries all enabled colliders.</p>}</div>
        : key === 'stops' ? <div>{parameters.stops?.map((stop, index) => <div className="grid grid-cols-2 gap-1" key={index}>{(['t', 'value'] as const).map(component => <ParticleNumberField key={`${component}:${stop[component]}`} label={`Curve ${index + 1} ${component}`} value={stop[component]} schema={component === 't' ? { minimum: 0, maximum: 1 } : {}} onChange={next => patch(key, parameters.stops!.map((item, at) => at === index ? { ...item, [component]: next } : item))} />)}</div>)}<button className={control} onClick={() => patch(key, [...(parameters.stops ?? []), { t: 1, value: 1 }])}>Add curve point</button></div>
        : Array.isArray(value) ? <div className="grid grid-cols-3 gap-1">{value.map((component, index) => {
          const axis = channels.find(candidate => candidate.field === key && candidate.axis === index)
          const commit = (next: number) => patch(key, value.map((item, at) => at === index ? next : item))
          return axis ? <ParticleTimelineNumberField key={axis.path} path={axis.path} label={axis.label}
            value={axis.value} min={axis.min} max={axis.max} step={0.01} onChange={commit} />
            : <ParticleNumberField key={`${index}:${component}`} label={`${key} ${'xyz'[index]}`} value={component as number} onChange={commit} />
        })}</div>
        : <input className={control} key={`${node.id}:${key}:${value}`} defaultValue={String(value ?? '')} onBlur={event => { if (event.target.value !== value) patch(key, event.target.value) }} />
      return <label key={key} className="block space-y-1 text-xs"><span>{label}</span>{field}</label>
    })}
    <p className="text-xs text-gray-400">Lengths: m · time: s · velocity: m/s · acceleration: m/s². Positions do not determine execution order. Changing an attribute resets an incompatible literal.</p>
  </section>
}
