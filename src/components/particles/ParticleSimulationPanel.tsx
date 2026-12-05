'use client'

import SchemaPanel from '@/components/PropertiesPanel/SchemaPanel'
import { ParticleColliderInspector } from './ParticleColliderInspector'
import { ParticleNumberField } from './ParticleNodeInspector'
import type { ParticleBakeController } from '@/lib/particles/bake/ParticleBakeController'
import { ParticleBakePanel } from './ParticleBakePanel'
import { useState } from 'react'
import type { ChronoScene, Layer } from '@/lib/types'
import { editParticleGraph, withParticleSimulation } from '@/lib/particles/simulation/ParticleGraphEditing'
import type { ParticleGraphEdit } from '@/lib/particles/simulation/ParticleGraphEditing'
import type { ParticleSimulationSession } from '@/lib/particles/simulation/ParticleSimulationSession'
import { ParticleProgramCompiler } from '@/lib/particles/simulation/ParticleProgramCompiler'
import { ParticleGraphEditor } from './ParticleGraphEditor'
import { ParticleNodeInspector } from './ParticleNodeInspector'
import { ParticleSimulationInspector } from './ParticleSimulationInspector'
import { useNumericPropertyInput } from '@/components/inputs/expressions/NumericPropertyContext'
import { makeRemoveParticleGraphNodesCmd } from '@/lib/editor/commands-particle-graph'
import { ParticleTimelineNumberField, renderParticleTimelineNumber } from './ParticleTimelineNumberField'
import { ParticleAppearanceControls } from './ParticleAppearanceControls'

const action = 'min-h-11 rounded border border-gray-600 bg-gray-800 px-2 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'
/** Document-source controls use the host's standard layer command, preserving normal undo and source/runtime separation. */
export function ParticleSimulationPanel({ scene, layer, onLayerChange, session, bake, timeMs = 0, onSeek, onPause }: {
  scene: ChronoScene; layer: Layer; onLayerChange: (layer: Layer) => void; session?: ParticleSimulationSession; bake?: ParticleBakeController
  timeMs?: number; onSeek?: (timeMs: number) => void; onPause?: () => void
}) {
  const source = layer.particleEmitter!.simulation!
  const [selected, select] = useState<readonly string[]>([]), [error, setError] = useState('')
  const run = (operation: () => void) => { try { operation(); setError('') } catch (error) { setError(error instanceof Error ? error.message : String(error)) } }
  const graphHost = useNumericPropertyInput('particleEmitter.simulation', 'Particle graph')
  const edit = (edit: ParticleGraphEdit) => run(() => {
    if (edit.kind === 'remove' && graphHost) graphHost.dispatch(makeRemoveParticleGraphNodesCmd(layer.id, edit))
    else onLayerChange(withParticleSimulation(layer, editParticleGraph(source, edit)))
  })
  const node = source.asset.topology.nodes.find(node => node.id === selected[0])
  return <div className="text-gray-100">
    <div className="space-y-2 p-3"><p className="text-sm">{source.asset.topology.spatialMode === 'plane2d' ? '2D · SI physics' : '3D · primitive physics profile'}</p>
      <button className={action} onClick={() => run(() => { new ParticleProgramCompiler().compile(source) })}>Validate graph</button>
      <button className={`${action} ml-1`} onClick={() => onLayerChange({ ...layer, particleEmitter: { ...layer.particleEmitter!, mode: 'simple' } })}>Use analytical emitter</button>
      {error && <p className="text-xs text-red-300" role="alert">{error}</p>}
      <p className="text-xs text-gray-400">{source.settings.stepHz} Hz · {source.settings.durationSeconds} s · {source.settings.metersPerPixel} m/px · seed {source.instance.seed}</p>
    </div>
    <details className="p-3 text-xs"><summary className="min-h-11 cursor-pointer">Physics settings and seed</summary>
      {Object.entries(source.settings).map(([key, value]) => <label key={key} className="block">{key}<ParticleNumberField key={value} label={key} value={value} schema={key === 'metersPerPixel' ? { exclusiveMinimum: 0, maximum: 1 } : { type: key === 'durationSeconds' ? 'number' : 'integer', minimum: key === 'durationSeconds' ? .001 : 1, maximum: key === 'durationSeconds' ? 600 : key === 'stepHz' ? 240 : key === 'maxParticles' ? 4096 : key === 'maxEventsPerTick' ? 32768 : 36000 }} onChange={value => run(() => onLayerChange(withParticleSimulation(layer, { ...source, settings: { ...source.settings, [key]: value } })))} /></label>)}
      <label>Seed<ParticleNumberField key={source.instance.seed} label="Physics seed" value={source.instance.seed} schema={{ type: 'integer', minimum: 0, maximum: 4294967295 }} onChange={seed => run(() => onLayerChange(withParticleSimulation(layer, { ...source, instance: { ...source.instance, seed } })))} /></label>
    </details>
    <details className="space-y-2 p-3">
      <summary className="min-h-11 cursor-pointer text-xs">Particle appearance</summary>
      <p className="text-xs text-gray-400">Visual size uses pixels. Collision radius is set in metres on the particle node.</p>
      {source.asset.topology.spatialMode === 'plane2d' &&
        <ParticleAppearanceControls scene={scene} layer={layer} change={onLayerChange} session={session} />}
      <div className="space-y-1 text-xs"><span>Opacity</span>
        <ParticleTimelineNumberField path="opacity" label="Opacity" value={layer.opacity} min={0} max={1} step={0.01} resetValue={1}
          onChange={opacity => onLayerChange({ ...layer, opacity })} />
      </div>
      <SchemaPanel layer={layer} onLayerChange={onLayerChange} numericControl={renderParticleTimelineNumber} filterGroup={group => ['Particle', 'Animation', 'Rendering'].includes(group.title)} />
    </details>
    <ParticleGraphEditor source={source} edit={edit} selected={selected} select={select} />
    {node && <ParticleNodeInspector key={node.id} layer={layer} node={node} source={source} scene={scene} edit={edit} />}
    <ParticleColliderInspector source={source} scene={scene} change={next => run(() => onLayerChange(withParticleSimulation(layer, next)))} />
    {bake && <ParticleBakePanel controller={bake} scene={scene} layerId={layer.id} lastTick={source.settings.stepHz * source.settings.durationSeconds} />}
    {session && <ParticleSimulationInspector scene={scene} session={session} layerId={layer.id} stepHz={source.settings.stepHz} totalTicks={source.settings.stepHz * source.settings.durationSeconds} timeMs={timeMs} startMs={layer.startMs ?? 0} onSeek={onSeek} onPause={onPause} />}
  </div>
}
