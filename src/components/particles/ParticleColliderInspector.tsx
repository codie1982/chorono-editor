'use client'

import type { ChronoScene } from '@/lib/types'
import type { ParticleColliderBinding, ParticleSimulationSource } from '@/lib/particles/simulation/ParticleSimulationSource'
import { ParticleNumberField } from './ParticleNodeInspector'
import { helperLabels } from '@/lib/geometry/guides/ViewportMeasurement'

const control = 'min-h-11 rounded border border-gray-600 bg-gray-950 px-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-400'
/** Explicit physics source/proxy editor; render hidden state never substitutes for collider activity. All lengths are metres. */
export function ParticleColliderInspector({ source, scene, change }: { source: ParticleSimulationSource; scene: ChronoScene; change: (source: ParticleSimulationSource) => void }) {
  const profiles = source.asset.topology.spatialMode === 'plane2d' ? ['solid2d', 'outline2d'] as const : ['plane3d', 'sphere3d', 'box3d'] as const
  const helpers = (scene.editorGuides?.helpers ?? []).flatMap((helper, index) => helper.kind === 'ground' || helper.kind === 'collider'
    ? [{ id: helper.id, label: `${helperLabels[helper.kind]} ${index + 1}` }] : [])
  const patch = (id: string, patch: Partial<ParticleColliderBinding>) => change({ ...source, colliders: source.colliders.map(collider => collider.id === id ? { ...collider, ...patch } : collider) })
  return <section className="space-y-3 border-t border-gray-700 p-3 text-xs"><h3>Scene colliders · m</h3>
    {source.colliders.map(collider => <div key={collider.id} className="space-y-2 rounded border border-gray-700 p-2">
      <label className="flex min-h-11 items-center gap-2"><input type="checkbox" checked={collider.enabled} onChange={event => patch(collider.id, { enabled: event.target.checked })} />
        {collider.sourceKind === 'helper' ? helpers.find(helper => helper.id === collider.objectId)?.label ?? `Missing helper (${collider.objectId})`
          : scene.layers.find(layer => layer.id === collider.objectId)?.name ?? collider.objectId}</label>
      <label className="block">Physics profile<select className={`${control} w-full`} value={collider.profile} onChange={event => patch(collider.id, { profile: event.target.value as ParticleColliderBinding['profile'] })}>{profiles.map(profile => <option key={profile}>{profile}</option>)}</select></label>
      <label className="block">Thickness (m)<ParticleNumberField key={collider.thicknessMeters} label="Collider thickness metres" value={collider.thicknessMeters} schema={{ minimum: 0, maximum: 1000 }} onChange={value => patch(collider.id, { thicknessMeters: value })} /></label>
      {collider.primitive && <>{(['center', 'normal', 'halfExtents'] as const).map(key => <div key={key}>{key}<div className="grid grid-cols-3 gap-1">{collider.primitive![key].map((value, axis) => <ParticleNumberField key={`${axis}:${value}`} label={`${key} ${'xyz'[axis]}`} value={value} schema={key === 'halfExtents' ? { exclusiveMinimum: 0 } : {}} onChange={next => {
        const vector = [...collider.primitive![key]] as [number, number, number]; vector[axis] = next
        patch(collider.id, { primitive: { ...collider.primitive!, [key]: vector } })
      }} />)}</div></div>)}<label className="block">Radius (m)<ParticleNumberField key={collider.primitive.radius} label="Proxy radius metres" value={collider.primitive.radius} schema={{ exclusiveMinimum: 0 }} onChange={radius => patch(collider.id, { primitive: { ...collider.primitive!, radius } })} /></label><p className="text-gray-400">Model-root local metres, XYZ rotation, uniform model scale. Plane normal must be unit length. Proxy uses the same isometric physics preview as particles.</p></>}
      <button className={control} onClick={() => change({ ...source, colliders: source.colliders.filter(item => item.id !== collider.id) })}>Remove collider</button>
    </div>)}
    <select aria-label="Add collider" className={`${control} w-full`} value="" onChange={event => {
      if (!event.target.value) return
      change({ ...source, colliders: [...source.colliders, { id: crypto.randomUUID(), objectId: event.target.value, enabled: true, profile: profiles[0], thicknessMeters: 0,
        ...(source.asset.topology.spatialMode === 'world3d' ? { primitive: { center: [0, 0, 0] as const, normal: [0, 1, 0] as const, halfExtents: [0.5, 0.5, 0.5] as const, radius: .5 } } : {}),
      }] })
    }}><option value="">Add object collider…</option>{scene.layers.filter(layer => source.asset.topology.spatialMode === 'world3d' ? layer.type === 'model3d' : ['shape', 'spline', 'path', 'mesh2d', 'text', 'image'].includes(layer.type)).map(layer => <option key={layer.id} value={layer.id}>{layer.name || layer.id}</option>)}</select>
    {source.asset.topology.spatialMode === 'plane2d' && <select aria-label="Add helper collider" className={`${control} w-full`} value="" onChange={event => {
      const id = event.target.value
      if (!id) return
      change({ ...source, colliders: [...source.colliders, { id: crypto.randomUUID(), objectId: id, sourceKind: 'helper', enabled: true, profile: 'solid2d', thicknessMeters: 0 }] })
    }}><option value="">Add Ground or Collider helper…</option>{helpers.map(helper =>
      <option key={helper.id} value={helper.id} disabled={source.colliders.some(binding => binding.sourceKind === 'helper' && binding.objectId === helper.id)}>{helper.label}</option>)}</select>}
  </section>
}
