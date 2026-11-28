'use client'

import { useState } from 'react'
import type { ChronoScene } from '@/lib/types'
import { PARTICLE_NODE_TYPE_KEYS } from '@/lib/particles/graph/ParticleNodeCatalog'
import type { ParticleGraphNode, ParticleNodeKind, ParticleNodeTypeOptions } from '@/lib/particles/graph'
import { particleParameterSchema, defaultParticleParameters } from '@/lib/particles/simulation/ParticleParameterSchema'
import type { ParticleNodeParameters, ParticleSimulationSource } from '@/lib/particles/simulation/ParticleSimulationSource'
import type { ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'

const control = 'min-h-11 w-full rounded border border-gray-600 bg-gray-950 px-2 text-xs text-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'
const typeChoices: Record<keyof ParticleNodeTypeOptions, readonly string[]> = {
  unit: ['1', 'm', 's', 'm/s', 'm/s2', '1/s', 'particle/s'], space: ['world', 'emitter'],
  attribute: ['position', 'velocity', 'age', 'lifetime', 'size'], windMode: ['acceleration', 'targetVelocity'],
  sampling: ['uniform', 'particle'], numeric: ['scalar', 'int'],
}
interface FieldSchema { type?: string; enum?: readonly string[]; minimum?: number; maximum?: number; exclusiveMinimum?: number }

/** Numeric drafts remain local until blur/Enter; invalid or nonfinite input never reaches document history. */
export function ParticleNumberField({ value, onChange, schema = {}, label }: { value: number; onChange: (value: number) => void; schema?: FieldSchema; label: string }) {
  const [draft, setDraft] = useState(String(value)), [error, setError] = useState('')
  const commit = () => {
    const number = Number(draft)
    if (!draft.trim() || !Number.isFinite(number) || schema.type === 'integer' && !Number.isInteger(number)
      || schema.minimum !== undefined && number < schema.minimum || schema.maximum !== undefined && number > schema.maximum
      || schema.exclusiveMinimum !== undefined && number <= schema.exclusiveMinimum) { setError('Enter a number in the allowed range'); return }
    setError(''); if (number !== value) onChange(number)
  }
  return <div><input aria-label={label} aria-invalid={!!error} className={control} inputMode="decimal" value={draft}
    onChange={event => setDraft(event.target.value)} onBlur={commit} onKeyDown={event => {
      if (event.key === 'Enter') event.currentTarget.blur()
      if (event.key === 'Escape') { setDraft(String(value)); setError(''); event.currentTarget.blur() }
    }} />{error && <p role="alert" className="text-xs text-red-300">{error}</p>}</div>
}

/** Edit the catalogue's actual parameters and type signatures through one atomic graph command per committed field. */
export function ParticleNodeInspector({ node, source, scene, edit }: {
  node: ParticleGraphNode; source: ParticleSimulationSource; scene: ChronoScene; edit: (edit: ParticleGraphEdit) => void
}) {
  const parameters = { ...defaultParticleParameters(node.kind as ParticleNodeKind, source.asset.topology.spatialMode === 'plane2d' ? 2 : 3), ...source.asset.parameters[node.id] }
  const schema = particleParameterSchema(node.kind as ParticleNodeKind) as { properties: Record<string, FieldSchema> }
  const patch = (key: string, value: unknown) => edit({ kind: 'parameters', nodeId: node.id, patch: { [key]: value } as ParticleNodeParameters })
  return <section className="space-y-3 border-t border-gray-700 p-3" aria-label="Node properties">
    <h3 className="text-sm font-semibold">{node.kind}</h3>
    {(PARTICLE_NODE_TYPE_KEYS[node.kind as ParticleNodeKind] ?? []).map(key => <label className="block text-xs" key={key}>{key}
      <select className={control} value={node.types?.[key] ?? typeChoices[key][0]} onChange={event => edit({ kind: 'types', nodeId: node.id,
        types: { ...node.types, [key]: event.target.value } })}>
        {typeChoices[key].map(value => <option disabled={node.kind === 'state.writeAttribute' && key === 'attribute' && value === 'age'} key={value}>{value}</option>)}
      </select></label>)}
    {Object.entries(schema.properties).map(([key, rule]) => {
      const value = parameters[key as keyof ParticleNodeParameters]
      const field = typeof value === 'number' ? <ParticleNumberField key={`${node.id}:${key}:${value}`} label={key} value={value} schema={rule} onChange={next => patch(key, next)} />
        : typeof value === 'boolean' ? <input type="checkbox" className="h-6 w-6" checked={value} onChange={event => patch(key, event.target.checked)} />
        : rule.enum ? <select className={control} value={String(value ?? '')} onChange={event => patch(key, event.target.value)}>{rule.enum.map(option => <option disabled={key === 'shape' && (source.asset.topology.spatialMode === 'plane2d' ? ['box', 'sphere'] : ['rectangle', 'circle', 'path']).includes(option)} key={option}>{option}</option>)}</select>
        : key === 'sourceLayerId' ? <select className={control} value={String(value ?? '')} onChange={event => patch(key, event.target.value)}><option value="">Choose geometry</option>{scene.layers.filter(layer => layer.type !== 'particleEmitter').map(layer => <option key={layer.id} value={layer.id}>{layer.name || layer.id}</option>)}</select>
        : key === 'colliderIds' || key === 'eventTypes' ? <div className="space-y-1">{(key === 'colliderIds' ? source.colliders.map(collider => collider.id) : ['birth', 'hit', 'contact-begin', 'contact-end', 'death']).map(option => <label key={option} className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={(value as readonly string[] ?? []).includes(option)} onChange={event => patch(key, event.target.checked ? [...(value as readonly string[] ?? []), option] : (value as readonly string[]).filter(item => item !== option))} />{option}</label>)}{key === 'colliderIds' && <p>Empty selection queries all enabled colliders.</p>}</div>
        : key === 'stops' ? <div>{parameters.stops?.map((stop, index) => <div className="grid grid-cols-2 gap-1" key={index}>{(['t', 'value'] as const).map(component => <ParticleNumberField key={`${component}:${stop[component]}`} label={`Curve ${index + 1} ${component}`} value={stop[component]} schema={component === 't' ? { minimum: 0, maximum: 1 } : {}} onChange={next => patch(key, parameters.stops!.map((item, at) => at === index ? { ...item, [component]: next } : item))} />)}</div>)}<button className={control} onClick={() => patch(key, [...(parameters.stops ?? []), { t: 1, value: 1 }])}>Add curve point</button></div>
        : Array.isArray(value) ? <div className="grid grid-cols-3 gap-1">{value.map((component, index) => <ParticleNumberField key={`${index}:${component}`} label={`${key} ${'xyz'[index]}`} value={component as number} onChange={next => patch(key, value.map((item, at) => at === index ? next : item))} />)}</div>
        : <input className={control} key={`${node.id}:${key}:${value}`} defaultValue={String(value ?? '')} onBlur={event => { if (event.target.value !== value) patch(key, event.target.value) }} />
      return <label key={key} className="block space-y-1 text-xs"><span>{key}</span>{field}</label>
    })}
    <p className="text-xs text-gray-400">Lengths: m · time: s · velocity: m/s · acceleration: m/s². Positions do not determine execution order. Changing an attribute resets an incompatible literal.</p>
  </section>
}
