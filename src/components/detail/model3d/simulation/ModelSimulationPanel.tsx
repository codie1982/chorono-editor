'use client'

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { GraphCamera } from '@/components/graph/useGraphNavigation'
import type { Model3DData } from '@/lib/model3d/types'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import type { useModelSimulation } from './useModelSimulation'
import { createParticleSimulation } from '@/lib/particles/simulation/createParticleSimulation'
import { addModelParticleSource, changeModelParticleSystem, editModelParticleSystemGraph, type ModelEmitterBindings } from '@/lib/model3d/simulation/modelEmitterSource'
import type { ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import { ModelParticleAction } from './ModelParticleAction'
import { ModelParticleGraph, type AddParticleGraphSource } from './ModelParticleGraph'
import { ModelParticleNodeInspector } from './ModelParticleNodeInspector'
import { ModelParticleCapture } from './ModelParticleCapture'
import { ModelParticleBakePanel } from './ModelParticleBakePanel'
import type { useModelParticleBake } from './useModelParticleBake'
import { ParticleSimulationInspector } from '@/components/particles/ParticleSimulationInspector'
import styles from './ModelSimulation.module.css'

export type ModelSimulationRuntime = ReturnType<typeof useModelSimulation>
type InspectorView = 'system' | 'node' | 'inspect' | 'capture' | 'bake'
const views = [
  { id: 'system', label: 'System Settings' },
  { id: 'node', label: 'Node Settings' },
  { id: 'inspect', label: 'Inspect Particles' },
  { id: 'bake', label: 'Bake' },
  { id: 'capture', label: 'Record & Export' },
] as const

/** A dock surface over the model draft. Graph tabs own local navigation state
 * and share their active selection with the viewport and Inspector. Authored
 * changes retain the model workspace's Undo and Apply boundary. */
export function ModelSimulationPanel({ model, runtime, bake, onChange, disabled, surface }: {
  model: ModelClipEditor; runtime: ModelSimulationRuntime; onChange(data: Model3DData): void
  bake?: ReturnType<typeof useModelParticleBake>
  disabled: boolean; surface: 'graph' | 'inspector'
}) {
  const data = model.previewLayer.model3d!, systems = data.simulation?.systems ?? []
  const { active: system, selected, select, activate } = runtime
  const [error, setError] = useState('')
  const [view, setView] = useState<InspectorView>('system')
  const tabId = useId()
  const activeTab = useRef<HTMLButtonElement>(null)
  const graphCameras = useRef(new Map<string, GraphCamera>())
  const node = system?.source.asset.topology.nodes.find(n => n.id === selected[0])
  useEffect(() => { setView('system'); setError('') }, [system?.id])
  useEffect(() => { if (node) setView('node') }, [system?.id, node?.id])
  useEffect(() => { activeTab.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' }) }, [system?.id])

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
  /** Add and wire an emission source within one undoable edit. */
  const addSource: AddParticleGraphSource = (node, position) => {
    if (!system || disabled) return 'The particle system is read-only.'
    try { onChange(changeModelParticleSystem(data, system.id, current => addModelParticleSource(current, node, position))) }
    catch (failure) { return failure instanceof Error ? failure.message : String(failure) }
  }
  /** Create a graph with its own source identity and activate its new tab. */
  const createSystem = () => run(() => {
    const id = crypto.randomUUID()
    let number = systems.length + 1
    while (systems.some(s => s.name === `Particle System ${number}`)) number += 1
    onChange({ ...data, simulation: { version: 1, systems: [...systems, {
      id, name: `Particle System ${number}`, source: createParticleSimulation(id, 'world3d'),
    }] } })
    activate(id)
  })
  /** Match the dock's arrow and Home/End navigation without capturing modified shortcuts. */
  const moveSystemTab = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = systems.findIndex(candidate => candidate.id === system?.id)
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? systems.length - 1
      : event.key === 'ArrowLeft' ? (index + systems.length - 1) % systems.length
      : event.key === 'ArrowRight' ? (index + 1) % systems.length : -1
    if (next < 0 || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    event.stopPropagation()
    activate(systems[next].id)
    event.currentTarget.querySelectorAll<HTMLButtonElement>('button')[next]?.focus()
  }
  if (surface === 'graph') return <fieldset disabled={disabled} className={styles.graph} aria-label="Particle graph editor">
    <div className={styles.graphHeader}>
      {systems.length > 0 && <div className={styles.systemTabs} role="tablist" aria-label="Particle systems" onKeyDown={moveSystemTab}>
        {systems.map(candidate => {
          const active = candidate.id === system?.id
          return <button key={candidate.id} type="button" className={styles.systemTab} role="tab"
            ref={active ? activeTab : undefined} id={`${tabId}-${candidate.id}`} aria-selected={active}
            tabIndex={active ? 0 : -1} aria-controls={active ? `${tabId}-graph` : undefined}
            title={candidate.name} onClick={() => activate(candidate.id)}>{candidate.name}</button>
        })}
      </div>}
      <ModelParticleAction icon="plus" label="Create Particle System" className={styles.createSystem}
        hint={systems.length >= 8 ? 'The scene supports up to 8 particle systems.' : 'Create a new graph with its own particle sources and output.'}
        disabled={disabled || systems.length >= 8} onClick={createSystem} />
    </div>
    {diagnostic}
    {system ? <div className={styles.graphPanel} role="tabpanel" id={`${tabId}-graph`} aria-labelledby={`${tabId}-${system.id}`}>
      <ModelParticleGraph key={system.id} cameraKey={system.id} cameras={graphCameras.current} source={system.source} edit={edit}
        addSource={addSource} emitterBindings={system.emitterBindings} selected={selected} select={select} disabled={disabled} />
    </div> : <div className={styles.empty}>Create a particle system to start its graph.</div>}
  </fieldset>

  if (!system) return <div className={styles.empty}>Create a system in Particle Graph to edit or inspect it here.</div>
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
      <span>{status.stale ? 'Bake source changed' : status.recorded ? 'Recorded' :
        status.state === 'ready' ? status.playback ? 'Baked' : 'Ready' :
          status.state === 'preparing' ? 'Preparing' : status.state === 'failed' ? 'Needs attention' : 'Idle'}</span>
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
      {view === 'bake' && bake && <ModelParticleBakePanel bake={bake} system={system} disabled={disabled}
        ownerName={systems.find(candidate => candidate.id === bake.systemId)?.name} stale={status.stale}
        onPreview={timeMs => { model.playback.handlePause(); model.playback.handleSeek(timeMs) }} />}
    </div>
  </fieldset>
}
