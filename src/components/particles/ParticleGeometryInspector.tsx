'use client'

import { useEffect, useMemo, useState } from 'react'
import { SelectControl } from '@/components/inputs/NativeFieldControls'
import { resolveInstanceLayer } from '@/lib/clone/InstanceResolver'
import {
  isParticleGeometryMeasurementLayer, openParticleGeometryMeasurement, particleMeasurementSource,
  type ParticleGeometryMeasurement,
} from '@/lib/particles/adapters/ParticleGeometryMeasurement'
import type { ParticleMeasurement, ParticleMeasurementFrame } from '@/lib/particles/inspection'
import { editorResourceBudget } from '@/lib/resources/budget'
import type { ChronoScene } from '@/lib/types'

type Probe = Awaited<ReturnType<typeof openParticleGeometryMeasurement>>
type ProbeState = { readonly scene: ChronoScene; readonly key: string; readonly probe?: Probe; readonly error?: string }
type Metric = { readonly probe: Probe; readonly particle: ParticleMeasurement; readonly tick: number;
  readonly value?: ParticleGeometryMeasurement; readonly error?: string }

/** Measure a selected 2D frame's live particle against scene geometry. The
 * document/recording/target scope owns one probe. Cancellation, stale results
 * and component unmount all release its borrowed scene resources. */
export function ParticleGeometryInspector({ scene, layerId, frame, particle, recorded }: {
  scene: ChronoScene; layerId: string; frame?: ParticleMeasurementFrame
  particle?: ParticleMeasurement; recorded: boolean
}) {
  const [target, setTarget] = useState('')
  const [state, setState] = useState<ProbeState>()
  const [metric, setMetric] = useState<Metric>()
  const choices = useMemo(() => {
    const source = particleMeasurementSource(scene, layerId)
    const layers = new Map(scene.layers.map(layer => [layer.id, layer]))
    const objects = scene.layers.filter(layer => {
      const resolved = layer.instanceOf ? resolveInstanceLayer(layer, scene.layers, 0, layers) : layer
      return resolved && isParticleGeometryMeasurementLayer(resolved)
    })
    const colliders = source?.colliders.filter(item => item.enabled && !item.profile.endsWith('3d')).map(item => {
      const layer = layers.get(item.objectId), helper = scene.editorGuides?.helpers?.find(guide => guide.id === item.objectId)
      return { id: item.id, name: item.sourceKind === 'helper' ? `${helper?.kind ?? 'helper'} · ${item.objectId}` : layer?.name ?? item.objectId }
    }) ?? []
    return { objects, colliders }
  }, [scene, layerId])
  const identity = frame?.identity
  const system = identity?.systemInstanceId, generation = identity?.generation, hash = identity?.sourceHash
  const origin = identity?.originTimeMs, stepHz = identity?.stepHz, seed = identity?.seed, dimension = identity?.spatialMode
  const key = JSON.stringify([layerId, target, system, generation, hash, origin, stepHz, seed, dimension, recorded])
  const active = particle?.alive === true
  useEffect(() => {
    if (!target || !active || dimension !== 'plane2d' || system === undefined || generation === undefined
      || hash === undefined || stepHz === undefined || seed === undefined) { setState(undefined); return }
    const abort = new AbortController()
    let borrowed: Probe | undefined
    const kind = target.startsWith('collider:') ? 'collider' : 'layer', id = target.slice(target.indexOf(':') + 1)
    void openParticleGeometryMeasurement(scene, layerId, {
      schemaVersion: 1, systemInstanceId: system, generation, sourceHash: hash, originTimeMs: origin, stepHz, seed,
      spatialMode: dimension, kernel: 'basic-particles-v1', backend: 'cpu-reference-v1', units: { length: 'm', time: 's', velocity: 'm/s' },
    }, { kind, id }, recorded, editorResourceBudget, abort.signal).then(probe => {
      if (abort.signal.aborted) { probe.release(); return }
      borrowed = probe
      setState({ scene, key, probe })
    }).catch(error => {
      if (!abort.signal.aborted) setState({ scene, key, error: error instanceof Error ? error.message : String(error) })
    })
    return () => { abort.abort(); borrowed?.release() }
  }, [scene, layerId, target, active, recorded, system, generation, hash, origin, stepHz, seed, dimension, key])

  const current = state?.key === key && state.scene === scene ? state : undefined
  const probe = current?.probe, tick = frame?.tick, timeSeconds = frame?.timeSeconds
  useEffect(() => {
    if (!probe || !particle?.alive || tick === undefined || timeSeconds === undefined) return
    try { setMetric({ probe, particle, tick, value: probe.measure(particle, timeSeconds) }) }
    catch (error) { setMetric({ probe, particle, tick, error: error instanceof Error ? error.message : String(error) }) }
  }, [probe, particle, tick, timeSeconds])
  const measured = metric?.probe === probe && metric?.particle === particle && metric?.tick === tick ? metric : undefined
  const value = active ? measured?.value : undefined
  const error = active ? current?.error ?? measured?.error : undefined
  const known = choices.colliders.some(item => `collider:${item.id}` === target) || choices.objects.some(item => `layer:${item.id}` === target)
  if (dimension && dimension !== 'plane2d') return null
  return <section aria-label="Particle geometry measurement" className="space-y-2 rounded border border-gray-700 p-2">
    <label className="block">Measurement target
      <SelectControl aria-label="Measurement target" className="mt-1 min-h-9 w-full" value={target} onChange={event => setTarget(event.target.value)}>
        <option value="">Choose 2D geometry</option>
        {target && !known && <option value={target}>Unavailable target</option>}
        {choices.colliders.length > 0 && <optgroup label="Collider bindings">
          {choices.colliders.map(item => <option key={item.id} value={`collider:${item.id}`}>{item.name} ({item.id})</option>)}
        </optgroup>}
        {choices.objects.length > 0 && <optgroup label="Scene objects · live frame">
          {choices.objects.map(item => <option key={item.id} value={`layer:${item.id}`}>{item.name || item.id}</option>)}
        </optgroup>}
      </SelectControl>
    </label>
    {target && !active && <p>Select a living particle in the current frame.</p>}
    {target && active && !value && !error && <p role="status">Measuring current tick…</p>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
    {value && <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-1 tabular-nums">
      <dt>Center to boundary (m)</dt><dd>{Number(value.centerDistanceMeters.toFixed(6))}</dd>
      <dt>Surface clearance (m)</dt><dd>{Number(value.clearanceMeters.toFixed(6))}</dd>
      <dt>Intersection</dt><dd>{value.intersects ? 'Yes' : 'No'}</dd>
      <dt>Nearest point (m)</dt><dd>{value.nearestPoint.map(axis => Number(axis.toFixed(6))).join(', ')}</dd>
    </dl>}
  </section>
}
