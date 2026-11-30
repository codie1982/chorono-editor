import type { Model3DData } from '../types'
import type { ModelInventory } from '../content/types'
import { addPrimitive, updatePrimitive } from '../modeling/poly/primitiveSource'
import { createParticleSimulation } from '@/lib/particles/simulation/createParticleSimulation'

/** Add a non-destructive native 3D demonstration: metre-sized floor, falling
 * particles, restitution .65 and bounded next-tick yellow hit children.
 * Caller supplies unique portable IDs; unrelated objects/systems are retained. */
export function addModelParticleDemo(data: Model3DData, inventory: ModelInventory, id: string): Model3DData {
  const floorId = `floor_${id.replace(/-/g, '_')}`
  let next = addPrimitive(data, inventory, 'box', floorId)
  next = updatePrimitive(next, floorId, o => ({ ...o, name: 'Collision floor',
    geometry: { kind: 'box', width: 6, depth: 6, height: .2 },
    position: { x: 0, y: -.1, z: 0 }, color: '#334155' }))
  const source = createParticleSimulation(id, 'world3d'), topology = source.asset.topology
  return { ...next, simulation: { version: 1, systems: [...(data.simulation?.systems ?? []), {
    id, name: 'Bounce and hit sparks',
    source: { ...source, settings: { ...source.settings, maxParticles: 512, maxEventsPerTick: 4096 },
      colliders: [{ id: floorId, objectId: floorId, profile: 'box3d', enabled: true, thicknessMeters: 0 }],
      asset: { ...source.asset, topology: { ...topology,
        nodes: [...topology.nodes, { id: 'query', kind: 'solve.queryCollision' }, { id: 'resolve', kind: 'solve.resolveCollision' },
          { id: 'hits', kind: 'event.filter' }, { id: 'sparks', kind: 'event.spawn' }],
        links: [...topology.links.filter(l => l.to.node !== 'lifetime'),
          { from: { node: 'integrate', port: 'particles' }, to: { node: 'query', port: 'particles' } },
          { from: { node: 'integrate', port: 'particles' }, to: { node: 'resolve', port: 'particles' } },
          { from: { node: 'query', port: 'events' }, to: { node: 'resolve', port: 'events' } },
          { from: { node: 'resolve', port: 'particles' }, to: { node: 'lifetime', port: 'particles' } },
          { from: { node: 'query', port: 'events' }, to: { node: 'hits', port: 'events' } },
          { from: { node: 'hits', port: 'events' }, to: { node: 'sparks', port: 'events' } }] },
        positions: { ...source.asset.positions, query: { x: 1200, y: 350 }, resolve: { x: 1500, y: 350 },
          hits: { x: 1500, y: 650 }, sparks: { x: 1800, y: 650 } },
        parameters: { ...source.asset.parameters, emit: { rate: 12, shape: 'box', position: [0, 2.5, 0], extent: [2, .1, 2] },
          initialize: { velocity: [.3, 0, .2], velocityJitter: [.5, .1, .5], radiusMeters: .07, lifetimeSeconds: 5 },
          query: {}, resolve: { restitution: .65, friction: .1 }, hits: { eventTypes: ['hit'] },
          sparks: { count: 3, maxDepth: 1, cooldownTicks: 3, velocity: [0, 2, 0], lifetimeSeconds: .6, radiusMeters: .035 } },
      },
    },
  }] } }
}
