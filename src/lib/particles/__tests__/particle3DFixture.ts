import { emptyScene, newParticleEmitterLayer } from '@/lib/defaults'
import { newModelLayer } from '@/lib/model3d/source/modelDefaults'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import { defaultParticleParameters } from '../simulation/ParticleParameterSchema'
import type { ParticleSimulationSource, ParticleColliderBinding } from '../simulation/ParticleSimulationSource'
import { withParticleSimulation } from '../simulation/ParticleGraphEditing'

/** Axis-aligned world fixture has independently expected TOI: sphere/box x=-.6 at .7s; plane x=-.1 at .95s. */
export function particle3DFixture(profile: ParticleColliderBinding['profile'] = 'sphere3d') {
  const base = createParticleSimulation('three-fixture', 'world3d'), topology = base.asset.topology
  const source: ParticleSimulationSource = { ...base, settings: { ...base.settings, stepHz: 10, durationSeconds: 1, maxParticles: 64, maxEventsPerTick: 128 },
    asset: { ...base.asset, topology: { ...topology, nodes: [...topology.nodes.map(node => node.id === 'emit' ? { ...node, kind: 'source.emitBurst' } : node), { id: 'query', kind: 'solve.queryCollision' }, { id: 'resolve', kind: 'solve.resolveCollision' }],
      links: [...topology.links.filter(link => link.to.node !== 'lifetime'),
        { from: { node: 'integrate', port: 'particles' }, to: { node: 'query', port: 'particles' } },
        { from: { node: 'integrate', port: 'particles' }, to: { node: 'resolve', port: 'particles' } },
        { from: { node: 'query', port: 'events' }, to: { node: 'resolve', port: 'events' } },
        { from: { node: 'resolve', port: 'particles' }, to: { node: 'lifetime', port: 'particles' } }] },
      parameters: { ...base.asset.parameters, emit: { ...defaultParticleParameters('source.emitBurst', 3), count: 1, position: [-2, 0, 0] },
        initialize: { velocity: [2, 0, 0], lifetimeSeconds: 2, radiusMeters: .1 }, gravity: { acceleration: [0, 0, 0] }, query: {}, resolve: { restitution: .5 } } },
    colliders: [{ id: 'proxy', objectId: 'model', profile, enabled: true, thicknessMeters: 0,
      primitive: { center: [0, 0, 0], normal: [-1, 0, 0], halfExtents: [.5, .5, .5], radius: .5 } }] }
  const emitter = withParticleSimulation({ ...newParticleEmitterLayer(), id: 'emitter' }, source)
  const model = newModelLayer('model', 'unused-model-source', 'Explicit primitive proxy')
  return { ...emptyScene(), layers: [emitter, model] }
}
