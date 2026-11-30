'use client'

import { useEffect, useId, useState, type KeyboardEvent } from 'react'
import { addModelParticleDemo } from '@/lib/model3d/simulation/modelParticleDemo'
import type { ModelInventory } from '@/lib/model3d/content/types'
import type { Model3DData } from '@/lib/model3d/types'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import type { useModelSimulation } from './useModelSimulation'
import { createParticleSimulation } from '@/lib/particles/simulation/createParticleSimulation'
import { changeModelParticleSystem, editModelParticleSystemGraph, type ModelEmitterBindings } from '@/lib/model3d/simulation/modelEmitterSource'
import type { ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import { ModelParticleAction } from './ModelParticleAction'
import { ModelParticleGraph } from './ModelParticleGraph'
import { ModelParticleNodeInspector } from './ModelParticleNodeInspector'
import { ModelParticleCapture } from './ModelParticleCapture'
import { ParticleSimulationInspector } from '@/components/particles/ParticleSimulationInspector'
import styles from './ModelSimulation.module.css'

export type ModelSimulationRuntime = ReturnType<typeof useModelSimulation>
type InspectorView = 'system' | 'node' | 'inspect' | 'capture'
const views = [
  { id: 'system', label: 'System Settings' },
  { id: 'node', label: 'Node Settings' },
  { id: 'inspect', label: 'Inspect Particles' },
  { id: 'capture', label: 'Record & Export' },
] as const

/** A dock surface over the model draft. All three panels share one selection,
 * and authored changes retain the model workspace's Undo and Apply boundary. */
export function ModelSimulationPanel({ model, runtime, onChange, disabled, inventory, surface }: {
  model: ModelClipEditor; runtime: ModelSimulationRuntime; onChange(data: Model3DData): void
  disabled: boolean; inventory?: ModelInventory; surface: 'systems' | 'graph' | 'inspector'
}) {
  const data = model.previewLayer.model3d!, systems = data.simulation?.systems ?? []
  const { active: system, selected, select, activate } = runtime
  const [error, setError] = useState('')
  const [view, setView] = useState<InspectorView>('system')
  const tabId = useId()
  const node = system?.source.asset.topology.nodes.find(n => n.id === selected[0])
  useEffect(() => { setView('system'); setError('') }, [system?.id])
  useEffect(() => { if (node) setView('node') }, [node?.id])

  /** Report a rejected graph/source edit on its originating surface. */
  const run = (operation: () => void) => {
    try { operation(); setError('') }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const message = error || runtime.error
  const diagnostic = message && <p className={styles.error} role="alert">{message}</p>
  /** Commit one authored system update, leaving siblings and scene objects alone. */
  const update = (source: NonNullable<typeof system>['source']) => {
    if (!system) return
    onChange({ ...data, simulation: { version: 1, systems: systems.map(s => s.id === system.id ? { ...s, source } : s) } })
  }
  /** Return rejected graph commands to the initiating editor without changing the draft. */
  const edit = (operation: ParticleGraphEdit, bindings?: ModelEmitterBindings): string | undefined => {
    if (!system || disabled) return 'The particle system is read-only.'
    try { onChange(changeModelParticleSystem(data, system.id, current => editModelParticleSystemGraph(current, operation, bindings))) }
    catch (failure) { return failure instanceof Error ? failure.message : String(failure) }
  }

  if (surface === 'systems') return <fieldset disabled={disabled} className={styles.shelf} aria-label="Simulation systems">
    <div className={styles.section}>
      <ModelParticleAction fullWidth icon="plus" label="Create Particle System" className={styles.primary}
        hint="Create an editable 3D graph with emission, gravity, motion, and a particle output." disabled={systems.length >= 8} onClick={() => run(() => {
        const id = crypto.randomUUID()
        onChange({ ...data, simulation: { version: 1, systems: [...systems, {
          id, name: `Particle System ${systems.length + 1}`, source: createParticleSimulation(id, 'world3d'),
        }] } })
        activate(id)
      })} />
      <ModelParticleAction fullWidth icon="spark" label="Load Bounce & Sparks Demo"
        hint="Add a floor, bouncing particles, and sparks that spawn on impact." disabled={!inventory || systems.length >= 8} onClick={() => run(() => {
        const id = crypto.randomUUID()
        onChange(addModelParticleDemo(data, inventory!, id))
        activate(id)
      })} />
      {error && <p className={styles.error} role="alert">{error}</p>}
    </div>
    {systems.length ? <ul className={styles.systemList} aria-label="Particle systems">
      {systems.map(s => <li key={s.id}>
        <button type="button" className={styles.systemRow} aria-pressed={system?.id === s.id} onClick={() => activate(s.id)}>
          <span>{s.name}</span>
          <small>{s.source.asset.topology.nodes.length} nodes · {s.source.settings.stepHz} Hz</small>
        </button>
      </li>)}
    </ul> : <p className={styles.muted}>The demo adds a floor, bouncing particles and sparks on impact.</p>}
  </fieldset>

  if (surface === 'graph') return <fieldset disabled={disabled} className={styles.graph} aria-label="Particle graph editor">
    {diagnostic}
    {system ? <ModelParticleGraph key={system.id} source={system.source} edit={edit} emitterBindings={system.emitterBindings} selected={selected} select={select} disabled={disabled} />
      : <div className={styles.empty}><strong>Particle Graph</strong><p>Create a particle system in the Systems panel.</p></div>}
  </fieldset>

  if (!system) return <div className={styles.empty}><strong>Simulation Inspector</strong><p>Select a particle system to edit or inspect it.</p></div>
  const { source } = system
  const layerId = runtime.layerId(system.id)
  const status = runtime.session.getStatus(layerId)
  const colliders = (data.modeling?.objects ?? []).filter(o => o.geometry.kind === 'box' || o.geometry.kind === 'sphere' || o.geometry.kind === 'plane')
  const activeIndex = views.findIndex(item => item.id === view)
  /** Follow the dock's tab keyboard order with wraparound and Home/End. */
  const moveTab = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? views.length - 1
      : event.key === 'ArrowLeft' ? (activeIndex + views.length - 1) % views.length
      : event.key === 'ArrowRight' ? (activeIndex + 1) % views.length : -1
    if (next < 0 || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    setView(views[next].id)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[next]?.focus()
  }

  return <fieldset disabled={disabled} className={styles.inspector} aria-label="Simulation inspector">
    <header className={styles.title}>
      <h2>{system.name}</h2>
      <span>{status.recorded ? 'Recorded' : status.state === 'ready' ? 'Ready' : status.state === 'preparing' ? 'Preparing' : status.state === 'failed' ? 'Needs attention' : 'Idle'}</span>
    </header>
    <div className={styles.tabs} role="tablist" aria-label="Simulation inspector views" onKeyDown={moveTab}>
      {views.map(item => <button type="button" key={item.id} role="tab" id={`${tabId}-${item.id}`} aria-selected={view === item.id}
        aria-controls={view === item.id ? `${tabId}-panel` : undefined} tabIndex={view === item.id ? 0 : -1}
        onClick={() => setView(item.id)}>{item.label}</button>)}
    </div>
    <div className={`${styles.section} ${styles.inspectorContent}`} role="tabpanel" id={`${tabId}-panel`} aria-labelledby={`${tabId}-${view}`}>
      {diagnostic}
      {view === 'system' && <>
        <dl className={styles.metrics}>
          <div><dt>Step rate</dt><dd>{source.settings.stepHz} Hz</dd></div>
          <div><dt>Duration</dt><dd>{source.settings.durationSeconds} s</dd></div>
          <div><dt>Seed</dt><dd>{source.instance.seed}</dd></div>
        </dl>
        <section className={styles.section} aria-label="3D colliders">
          <h3>Colliders</h3>
          {!colliders.length && <p className={styles.muted}>Add a box, sphere or plane in the 3D Viewport to use it as a collider.</p>}
          {colliders.map(object => <label key={object.id} className={styles.collider}>
            <input type="checkbox" checked={source.colliders.some(c => c.objectId === object.id && c.enabled)} onChange={event => run(() => {
              const remaining = source.colliders.filter(c => c.objectId !== object.id)
              const profile = object.geometry.kind === 'box' ? 'box3d' : object.geometry.kind === 'sphere' ? 'sphere3d' : 'plane3d'
              update({ ...source, colliders: event.target.checked ? [...remaining, {
                id: object.id, objectId: object.id, enabled: true, thicknessMeters: 0, profile,
              }] : remaining })
            })} />
            <span>{object.name}<small>{object.geometry.kind === 'plane' ? 'Infinite plane' : object.geometry.kind}</small></span>
          </label>)}
          {colliders.length > 0 && <p className={styles.muted}>Collision requires Query Collision and Resolve Collision in the graph.</p>}
        </section>
        <details className={styles.options}>
          <summary>System actions</summary>
          <div className={styles.section}>
            <ModelParticleAction icon="refresh" label="Reset Generation" hint="Restart the live solver with a new generation of particle IDs."
              disabled={status.playback || status.recorded} onClick={() => runtime.session.reset(layerId)} />
            <ModelParticleAction icon="trash" label="Remove System" hint="Remove this particle system from the scene draft." onClick={() => onChange({ ...data, simulation: {
              version: 1, systems: systems.filter(s => s.id !== system.id),
            } })} />
          </div>
        </details>
      </>}
      {view === 'node' && (node ? <ModelParticleNodeInspector key={node.id} node={node} source={source} editorData={data} onChange={onChange} emitterEditor={runtime} colliderNames={new Map((data.modeling?.objects ?? []).map(object => [object.id, object.name]))} edit={edit} />
        : <p className={styles.muted}>Select a node in Particle Graph to edit its properties.</p>)}
      {view === 'inspect' && <ParticleSimulationInspector key={system.id}
        view="inspect" session={runtime.session} layerId={layerId} stepHz={source.settings.stepHz}
        totalTicks={Math.round(source.settings.durationSeconds * source.settings.stepHz)}
        timeMs={model.playback.currentTimeMs} startMs={0} onSeek={model.playback.handleSeek} onPause={model.playback.handlePause} />}
      {view === 'capture' && <ModelParticleCapture key={system.id} session={runtime.session} layerId={layerId}
        stepHz={source.settings.stepHz} maxTick={Math.round(source.settings.durationSeconds * source.settings.stepHz)}
        onSeek={model.playback.handleSeek} onPause={model.playback.handlePause} />}
    </div>
  </fieldset>
}
