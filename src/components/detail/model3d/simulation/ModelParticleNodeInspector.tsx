'use client'

import { useId, useState, type ReactNode } from 'react'
import { PARTICLE_NODE_TYPE_KEYS } from '@/lib/particles/graph/ParticleNodeCatalog'
import { particleNodeDefinition, type ParticleGraphNode, type ParticleNodeKind, type ParticleNodeTypeOptions } from '@/lib/particles/graph'
import { particleParameterSchema, defaultParticleParameters } from '@/lib/particles/simulation/ParticleParameterSchema'
import type { ParticleNodeParameters, ParticleSimulationSource } from '@/lib/particles/simulation/ParticleSimulationSource'
import type { ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import { ModelEmitterSourceControls } from './ModelEmitterSourceControls'
import type { ModelSimulationRuntime } from './ModelSimulationPanel'
import type { EmitterPoint } from '@/lib/model3d/simulation/modelEmitterGeometry'
import type { Model3DData } from '@/lib/model3d/types'
import { ModelParticleAction, ParticleHint } from './ModelParticleAction'
import { changedConnectedParticlePorts, particleNodePresentation, particlePortDetails, particlePortLabel } from './particleNodePresentation'
import { particlePropertyLabels, showParticleProperty } from './particlePropertyPresentation'

const control = 'min-h-11 w-full rounded border border-[var(--desktop-line,#475569)] bg-[var(--desktop-bg,#0f172a)] px-2 text-xs text-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'
const typeChoices: Record<keyof ParticleNodeTypeOptions, readonly string[]> = {
  unit: ['1', 'm', 's', 'm/s', 'm/s2', '1/s', 'particle/s'], space: ['world', 'emitter'],
  attribute: ['position', 'velocity', 'age', 'lifetime', 'size'], windMode: ['acceleration', 'targetVelocity'],
  sampling: ['uniform', 'particle'], numeric: ['scalar', 'int'],
}
const typeLabels: Record<keyof ParticleNodeTypeOptions, string> = {
  unit: 'Value Unit', space: 'Coordinate Space', attribute: 'Particle Attribute', windMode: 'Wind Mode',
  sampling: 'Sampling Mode', numeric: 'Number Type',
}
const optionLabels: Record<string, string> = {
  '1': 'Unitless', m: 'Metres (m)', s: 'Seconds (s)', 'm/s2': 'm/s²', int: 'Integer',
  lt: 'Less than', lte: 'Less than or equal', gt: 'Greater than', gte: 'Greater than or equal', eq: 'Equal',
  kill: 'Remove particle', 'force-then-drag': 'Apply forces, then drag',
}
const eventTypes = ['birth', 'hit', 'contact-begin', 'contact-end', 'death']
type Parameter = keyof ParticleNodeParameters
interface FieldSchema { type?: string; enum?: readonly string[]; minimum?: number; maximum?: number; exclusiveMinimum?: number }

/** Numeric drafts commit once on blur/Enter. Escape restores the committed value without sending an edit. */
export function ParticleNumberField({ value, onChange, schema = {}, label, descriptionId }: {
  value: number; onChange: (value: number) => void; schema?: FieldSchema; label: string; descriptionId?: string
}) {
  const [draft, setDraft] = useState(String(value)), [error, setError] = useState('')
  const errorId = useId()
  const commit = () => {
    const number = Number(draft)
    if (!draft.trim() || !Number.isFinite(number) || schema.type === 'integer' && !Number.isSafeInteger(number)
      || schema.minimum !== undefined && number < schema.minimum || schema.maximum !== undefined && number > schema.maximum
      || schema.exclusiveMinimum !== undefined && number <= schema.exclusiveMinimum) {
      const minimum = schema.minimum ?? schema.exclusiveMinimum
      const lower = minimum === undefined ? '' : ` ${schema.exclusiveMinimum !== undefined ? 'Greater than' : 'Minimum'} ${minimum}.`
      const upper = schema.maximum === undefined ? '' : ` Maximum ${schema.maximum}.`
      setError(`Enter a valid ${schema.type === 'integer' ? 'integer' : 'number'}.${lower}${upper}`)
      return
    }
    setError(''); setDraft(String(number)); if (number !== value) onChange(number)
  }
  return <div><input aria-label={label} aria-invalid={!!error}
    aria-describedby={[descriptionId, error ? errorId : undefined].filter(Boolean).join(' ') || undefined}
    className={control} inputMode="decimal" value={draft} onChange={event => setDraft(event.target.value)}
    onBlur={commit} onKeyDown={event => {
      if (event.key === 'Enter') { event.preventDefault(); event.currentTarget.blur() }
      if (event.key === 'Escape') { event.stopPropagation(); setDraft(String(value)); setError('') }
    }} />{error && <p id={errorId} role="alert" className="text-xs text-red-300">{error}</p>}</div>
}

/** Render one visible label and associate its contextual help with the relevant form control. */
function Setting({ label, hint, children }: { label: string; hint?: string; children(id?: string): ReactNode }) {
  return <div className="min-w-0 space-y-1 text-xs">
    <span className="block font-medium">{label}</span>
    {hint ? <ParticleHint text={hint} className="block">{children}</ParticleHint> : children()}
  </div>
}

/** Derive node-specific controls and port details from the same schema and defaults as the graph compiler. */
export function ModelParticleNodeInspector({ node, source, colliderNames, editorData, onChange, emitterEditor, edit }: {
  node: ParticleGraphNode; source: ParticleSimulationSource
  colliderNames?: ReadonlyMap<string, string>
  editorData: Model3DData
  onChange(data: Model3DData): void
  emitterEditor: ModelSimulationRuntime
  edit: (edit: ParticleGraphEdit) => string | undefined
}) {
  const [error, setError] = useState('')
  const kind = node.kind as ParticleNodeKind
  const [title, , description] = particleNodePresentation[kind]
  const parameters = { ...defaultParticleParameters(kind, 3), ...source.asset.parameters[node.id] }
  const schema = particleParameterSchema(kind) as { properties: Record<Parameter, FieldSchema> }
  const emitter = emitterEditor.emitter
  const keys = (Object.keys(schema.properties) as Parameter[]).filter(key =>
    key !== 'sourceLayerId' && key !== 'boundary' && (key !== 'shape' || emitter?.mode === 'volume' && !emitter.binding)
    && showParticleProperty(kind, key, parameters, node.types?.windMode === 'targetVelocity'))
  const types = PARTICLE_NODE_TYPE_KEYS[kind] ?? []
  const ports = particleNodeDefinition(node)!
  const patch = (key: Parameter, value: unknown) => {
    if (key === 'position' && emitter) {
      try { onChange(emitterEditor.move(editorData, value as EmitterPoint)); setError('') }
      catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
      return
    }
    setError(edit({ kind: 'parameters', nodeId: node.id, patch: { [key]: value } as ParticleNodeParameters }) ?? '')
  }

  /** Reject a signature edit with live affected links, leaving the original selection and ports intact. */
  const changeType = (key: keyof ParticleNodeTypeOptions, value: string) => {
    const types = { ...node.types, [key]: value }
    const affected = changedConnectedParticlePorts(source, node, { ...node, types })
    if (affected.length) { setError(`Disconnect ${affected.join(', ')} before changing ${typeLabels[key]}.`); return }
    setError(edit({ kind: 'types', nodeId: node.id, types }) ?? '')
  }

  /** Preserve ordered normalized times so a curve remains runnable after editing or inserting a point. */
  const editCurve = (points: NonNullable<ParticleNodeParameters['stops']>) => {
    if (points.some((point, index) => index > 0 && point.t <= points[index - 1].t)) {
      setError('Curve times must increase from 0 to 1.'); return
    }
    patch('stops', points)
  }
  const addCurvePoint = () => {
    const points = parameters.stops ?? []
    const bounds = [0, ...points.map(point => point.t), 1]
    let gap = 0
    for (let i = 1; i < bounds.length - 1; i++) {
      if (bounds[i + 1] - bounds[i] > bounds[gap + 1] - bounds[gap]) gap = i
    }
    const t = (bounds[gap] + bounds[gap + 1]) / 2
    const value = ((points[gap - 1]?.value ?? points[gap]?.value ?? 1) + (points[gap]?.value ?? points[gap - 1]?.value ?? 1)) / 2
    editCurve([...points.slice(0, gap), { t, value }, ...points.slice(gap)])
  }

  /** Use concrete controls for validated schema values and keep compound inputs individually labeled. */
  const renderField = (key: Parameter, label: string, id?: string) => {
    const value = key === 'position' && emitter ? emitter.center : parameters[key], rule = schema.properties[key]
    if (typeof value === 'number') {
      const integer = kind === 'data.scalar' && node.types?.numeric === 'int'
      return <ParticleNumberField key={`${key}:${value}:${integer}`} label={label} descriptionId={id}
        value={value} schema={integer ? { ...rule, type: 'integer' } : rule} onChange={next => patch(key, next)} />
    }
    if (typeof value === 'boolean') return <input type="checkbox" className="h-6 w-6" aria-label={label} aria-describedby={id}
      checked={value} onChange={event => patch(key, event.target.checked)} />
    if (rule.enum) return <select className={control} aria-label={label} aria-describedby={id} value={String(value ?? '')}
      onChange={event => patch(key, event.target.value)}>{rule.enum.filter(option => key !== 'shape' || option === 'box' || option === 'sphere').map(option => <option key={option} value={option}>
        {optionLabels[option] ?? particlePortLabel(option.replaceAll('-', ' '))}
      </option>)}</select>
    if (key === 'colliderIds' || key === 'eventTypes') {
      const choices = Array.from(new Set([...(key === 'colliderIds' ? source.colliders.map(collider => collider.id) : eventTypes), ...(value as readonly string[] ?? [])]))
      const display = (option: string) => {
        if (key === 'eventTypes') return particlePortLabel(option.replaceAll('-', ' '))
        const collider = source.colliders.find(item => item.id === option)
        return collider ? colliderNames?.get(collider.objectId) ?? option : `Missing collider · ${option}`
      }
      return <div role="group" aria-label={label} aria-describedby={id} className="space-y-1">
        {choices.map(option => <label key={option} className="flex min-h-11 items-center gap-2 break-all">
          <input type="checkbox" checked={(value as readonly string[] ?? []).includes(option)}
            onChange={event => patch(key, event.target.checked ? [...(value as readonly string[] ?? []), option] : (value as readonly string[]).filter(item => item !== option))} />
          {display(option)}
        </label>)}
        {key === 'colliderIds' && <p className="text-gray-300">With no filter, all enabled colliders are included.</p>}
      </div>
    }
    if (key === 'stops') {
      const points = parameters.stops ?? []
      return <div role="group" aria-label={label} className="space-y-2">
        {points.map((stop, index) => <div className="grid grid-cols-2 gap-1" key={index}>
          {(['t', 'value'] as const).map(component => <ParticleNumberField key={`${component}:${stop[component]}`}
            label={`Curve point ${index + 1} ${component === 't' ? 'normalized time' : 'value'}`} value={stop[component]}
            schema={component === 't' ? { minimum: 0, maximum: 1 } : {}}
            onChange={next => editCurve(points.map((item, at) => at === index ? { ...item, [component]: next } : item))} />)}
        </div>)}
        <ModelParticleAction icon="plus" label="Add Curve Point" hint="Insert a point in the widest interval between existing normalized times."
          disabled={points.length >= 128} onClick={addCurvePoint} />
      </div>
    }
    if (Array.isArray(value)) return <div role="group" aria-label={label} className="grid grid-cols-[repeat(auto-fit,minmax(58px,1fr))] gap-2">
      {(value as readonly number[]).map((component, index) => <div key={index} className="space-y-1">
        <span aria-hidden="true">{'XYZ'[index]}</span>
        <ParticleNumberField key={component} label={`${label} ${'XYZ'[index]}`} descriptionId={id}
          value={key === 'position' ? Number(component.toFixed(5)) : component}
          schema={key === 'extent' || key === 'velocityJitter' ? { minimum: 0 } : {}}
          onChange={next => patch(key, value.map((item, at) => at === index ? next : item))} />
      </div>)}
    </div>
    return <input className={control} aria-label={label} aria-describedby={id} key={String(value ?? '')} defaultValue={String(value ?? '')}
      onBlur={event => { if (event.target.value !== value) patch(key, event.target.value) }} />
  }

  return <section className="min-w-0 space-y-3 text-xs" aria-label="Node properties">
    <header className="space-y-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="text-gray-300">{description}</p>
      <code className="break-all text-[11px] text-gray-400">{kind}</code>
    </header>
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {emitter && <ModelEmitterSourceControls editor={emitterEditor} />}
    {types.map(key => <Setting label={typeLabels[key]} key={key}>
      {() => <select aria-label={typeLabels[key]} className={control} value={node.types?.[key] ?? typeChoices[key][0]}
        onChange={event => changeType(key, event.target.value)}>
        {typeChoices[key].map(value => <option key={value} value={value}
          disabled={kind === 'state.writeAttribute' && key === 'attribute' && value === 'age'}>
          {optionLabels[value] ?? particlePortLabel(value)}
        </option>)}
      </select>}
    </Setting>)}
    {keys.map(key => {
      const label = key === 'velocity' && kind === 'field.wind' ? 'Target Wind Velocity (m/s)' : particlePropertyLabels[key]
      const hint = key === 'radiusMeters' ? 'Sets the visible sphere radius and the radius used by collision queries.'
        : key === 'restitution' ? '0 absorbs normal velocity. 1 keeps its magnitude after a bounce.' : undefined
      return <Setting label={label} hint={hint} key={key}>{id => renderField(key, label, id)}</Setting>
    })}
    {!keys.length && !types.length && <p className="text-gray-300">This node is controlled through its connections.</p>}
    <details className="border-t border-[var(--desktop-line,#475569)] pt-2" open={!keys.length && !types.length || undefined}>
      <summary className="min-h-8 cursor-pointer font-medium">Inputs and Outputs</summary>
      <dl className="space-y-2">
        {([['Inputs', ports.inputs], ['Outputs', ports.outputs]] as const).map(([direction, items]) => <div key={direction}>
          <dt className="font-medium">{direction}</dt>
          <dd className="text-gray-300">{items.length ? <ul className="mt-1 space-y-1">{items.map(port => <li key={port.id}>
            {particlePortLabel(port.id)} · {particlePortDetails(port.type)}
          </li>)}</ul> : 'None'}</dd>
        </div>)}
      </dl>
    </details>
  </section>
}
