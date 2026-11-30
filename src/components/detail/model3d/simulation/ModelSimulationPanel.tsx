'use client'
import { useState } from 'react'
import { addModelParticleDemo } from '@/lib/model3d/simulation/modelParticleDemo'
import type { ModelInventory } from '@/lib/model3d/content/types'
import type { Model3DData } from '@/lib/model3d/types'
import type { ModelClipEditor } from '../../ModelContentTimeline'
import type { useModelSimulation } from './useModelSimulation'
import { createParticleSimulation } from '@/lib/particles/simulation/createParticleSimulation'
import { editParticleGraph, type ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import { ParticleGraphEditor } from '@/components/particles/ParticleGraphEditor'
import { ParticleNodeInspector } from '@/components/particles/ParticleNodeInspector'
import { ParticleSimulationInspector } from '@/components/particles/ParticleSimulationInspector'

const button = 'min-h-11 rounded border border-slate-600 bg-slate-800 px-3 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'
type Runtime = ReturnType<typeof useModelSimulation>

/** Task-specific 3D simulation controls; edits use the model draft's existing
 * validation, Undo and Apply transaction. Graph and measured capture are reused. */
export function ModelSimulationPanel({ model, runtime, onChange, disabled, inventory, graph = false }: {
  model: ModelClipEditor; runtime: Runtime; onChange(data: Model3DData): void; disabled: boolean; graph?: boolean; inventory?: ModelInventory
}) {
  const data = model.previewLayer.model3d!, systems = data.simulation?.systems ?? []
  const { systemId: id, setSystemId: setId, selected, select } = runtime
  const [error, setError] = useState('')
  const system = systems.find(s => s.id === id) ?? systems[0]
  const run = (fn: () => void) => { try { fn(); setError('') } catch (failure) { setError(String(failure)) } }
  const update = (source: typeof system.source) => onChange({ ...data, simulation: { version: 1,
    systems: systems.map(s => s.id === system.id ? { ...s, source } : s) } })
  const edit = (operation: ParticleGraphEdit) => run(() => update(editParticleGraph(system.source, operation)))
  if (graph) return system ? <fieldset disabled={disabled} className="min-w-0"><ParticleGraphEditor source={system.source} edit={edit} selected={selected} select={select} /></fieldset>
    : <p className="p-4 text-sm text-slate-400">Add a 3D particle system in the Simulation inspector.</p>
  const node = system?.source.asset.topology.nodes.find(n => n.id === selected[0])
  return <fieldset disabled={disabled} className="min-w-0 space-y-3 text-xs" aria-label="3D simulation">
    <h2 className="text-sm font-semibold">Simulation · 3D world</h2>
    <p className="text-slate-400">Y-up · metres · fixed-step CPU · one-way primitive collision</p>
    {(error || runtime.error) && <p role="alert" className="text-red-300">{error || runtime.error}</p>}
    <button className={button} disabled={systems.length >= 8} onClick={() => run(() => {
      const id = crypto.randomUUID()
      onChange({ ...data, simulation: { version: 1, systems: [...systems, { id, name: '3D Particle System', source: createParticleSimulation(id, 'world3d') }] } })
      setId(id)
    })}>Add 3D particle system</button>
    <button className={button} disabled={!inventory || systems.length >= 8} onClick={() => run(() => {
      const id = crypto.randomUUID()
      onChange(addModelParticleDemo(data, inventory!, id)); setId(id)
    })}>Add bounce and hit demo</button>
    {system && <>
      <label className="block">System<select className={button} value={system.id} onChange={e => setId(e.target.value)}>
        {systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      <button className={button} onClick={() => onChange({ ...data, simulation: { version: 1, systems: systems.filter(s => s.id !== system.id) } })}>Remove system</button>
      <p>Colliders: native box, sphere or infinite plane. Enable explicitly; visibility does not change physics.</p>
      {(data.modeling?.objects ?? []).filter(o => ['box', 'sphere', 'plane'].includes(o.geometry.kind)).map(o => <label key={o.id} className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={system.source.colliders.some(c => c.objectId === o.id && c.enabled)}
          onChange={e => run(() => update({ ...system.source, colliders: [...system.source.colliders.filter(c => c.objectId !== o.id),
            ...(e.target.checked ? [{ id: o.id, objectId: o.id, enabled: true, thicknessMeters: 0,
              profile: o.geometry.kind === 'box' ? 'box3d' as const : o.geometry.kind === 'sphere' ? 'sphere3d' as const : 'plane3d' as const }] : [])] }))} />
        {o.name}{o.geometry.kind === 'plane' ? ' (infinite plane)' : ''}
      </label>)}
      <p className="text-slate-400">Connect queryCollision and resolveCollision nodes to enable collision response.</p>
      {node && <ParticleNodeInspector node={node} source={system.source} scene={runtime.scene} edit={edit} />}
      <ParticleSimulationInspector session={runtime.session} layerId={runtime.layerId(system.id)} stepHz={system.source.settings.stepHz}
        totalTicks={Math.ceil(system.source.settings.durationSeconds * system.source.settings.stepHz)}
        timeMs={model.playback.currentTimeMs} startMs={0} onSeek={model.playback.handleSeek} onPause={model.playback.handlePause} />
    </>}
  </fieldset>
}

/** Playback uses the same private 3D clock as Animation; seek pauses first. */
export function ModelSimulationTransport({ model }: { model: ModelClipEditor }) {
  return <div className="flex items-center gap-2 border-t border-slate-700 p-2 text-xs" aria-label="Simulation transport">
    <button className={button} onClick={model.playback.handlePlayToggle}>{model.playback.isPlaying ? 'Pause' : 'Play'}</button>
    <input className="min-w-0 flex-1" aria-label="Simulation time" type="range" min={0} max={model.durationMs} step={1}
      value={model.playback.currentTimeMs} onChange={e => { model.playback.handlePause(); model.playback.handleSeek(e.target.valueAsNumber) }} />
    <output>{(model.playback.currentTimeMs / 1000).toFixed(3)} s</output>
  </div>
}
