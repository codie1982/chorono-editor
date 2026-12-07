import {
  particleNodeDefinition, sameParticlePortType, type ParticleGraphLink, type ParticleGraphNode,
  type ParticleNodeKind, type ParticlePort, type ParticlePortType,
} from '@/lib/particles/graph'
import type { ParticleSimulationSource } from '@/lib/particles/simulation/ParticleSimulationSource'

export const particleNodeGroups = [
  'Emission', 'Particle State', 'Forces', 'Selection', 'Motion & Collision', 'Events', 'Data', 'Output',
] as const
type NodeGroup = typeof particleNodeGroups[number]

/** Editor copy only. Stable kinds, ports, and parameters remain owned by the graph catalogue. */
export const particleNodePresentation = {
  'source.emitRate': ['Continuous Emission', 'Emission', 'Generate particles at a steady rate from a point or shape.'],
  'source.emitBurst': ['Burst Emission', 'Emission', 'Generate a batch of particles at a time or when an event arrives.'],
  'source.emitMesh': ['Emit from Mesh', 'Emission', 'Sample a supported 2D layer to place new particles.'],
  'state.initialize': ['Initialize Particles', 'Particle State', 'Set initial velocity, lifetime, collision radius, and group.'],
  'state.readAttribute': ['Read Attribute', 'Particle State', 'Read an attribute from each particle as a field.'],
  'state.writeAttribute': ['Write Attribute', 'Particle State', 'Update an attribute for a particle set or mask.'],
  'state.setLifetime': ['Set Lifetime', 'Particle State', 'Set how long particles remain alive.'],
  'state.ageAndKill': ['Age & Remove', 'Particle State', 'Advance particle ages, remove expired particles, and publish events.'],
  'field.gravity': ['Gravity', 'Forces', 'Apply a constant acceleration in world space.'],
  'field.wind': ['Wind', 'Forces', 'Apply wind as acceleration or pull particles toward a target velocity.'],
  'field.drag': ['Drag', 'Forces', 'Dampen particle velocity over time.'],
  'select.group': ['Select by Group', 'Selection', 'Build a mask from a named particle group.'],
  'select.attribute': ['Select by Attribute', 'Selection', 'Build a mask by comparing an attribute against a threshold.'],
  'solve.integrate': ['Integrate Motion', 'Motion & Collision', 'Advance particle velocity and position one simulation tick.'],
  'solve.queryCollision': ['Query Collision', 'Motion & Collision', 'Find contacts with enabled colliders and publish hit events.'],
  'solve.resolveCollision': ['Resolve Collision', 'Motion & Collision', 'Use contact events to bounce, slide, or remove particles.'],
  'event.filter': ['Filter Events', 'Events', 'Keep selected event types or collider contacts.'],
  'event.spawn': ['Spawn on Event', 'Events', 'Schedule secondary particles for the next simulation tick.'],
  'data.scalar': ['Scalar Value', 'Data', 'Provide a numeric constant with the selected unit.'],
  'data.vector': ['Vector Value', 'Data', 'Build a vector from components in the selected coordinate space.'],
  'data.sampleCurve': ['Sample Curve', 'Data', 'Evaluate a numeric curve at a time.'],
  'data.transform': ['Transform Space', 'Data', 'Convert a vector between emitter and world coordinates.'],
  'output.distanceToPoint': ['Distance to Point', 'Output', 'Scale particle appearance in a 2D composition.'],
  'output.particles': ['Particle Output', 'Output', 'Publish the final particle set to supported views.'],
  'output.debug': ['Debug Output', 'Output', 'Make particles and events available for inspection.'],
} as const satisfies Record<ParticleNodeKind, readonly [string, NodeGroup, string]>

/** Readable port labels are independent of the serialized socket identifier. */
export function particlePortLabel(id: string): string {
  if (id.length === 1) return id.toUpperCase()
  return id.replace(/[A-Z]/g, letter => ` ${letter.toLowerCase()}`).replace(/^./, letter => letter.toUpperCase())
}

const typeLabels: Record<ParticlePortType['kind'], string> = {
  particles: 'Particle set', events: 'Events', colliders: 'Collider set', mask: 'Mask',
  mesh: 'Mesh', scalar: 'Scalar', int: 'Integer', vector: 'Vector', fieldScalar: 'Scalar field', fieldVector: 'Vector field',
}

/** Format the catalogue signature without interpreting values or changing units. */
export function particlePortDetails({ kind, unit, space }: ParticlePortType): string {
  const formattedUnit = unit === 'm/s2' ? 'm/s²' : unit === '1' ? undefined : unit
  return [typeLabels[kind], formattedUnit, space === 'world' ? 'World' : space === 'emitter' ? 'Emitter' : undefined]
    .filter(Boolean).join(' · ')
}

/** Report the changed endpoints already in use so a settings edit can preserve all saved links. */
export function changedConnectedParticlePorts(
  source: ParticleSimulationSource, node: ParticleGraphNode, next: ParticleGraphNode,
): string[] {
  const before = particleNodeDefinition(node)
  const after = particleNodeDefinition(next)
  const changes = (side: 'from' | 'to', previous: readonly ParticlePort[], proposed: readonly ParticlePort[]) => {
    const linked = new Set(source.asset.topology.links.map((link: ParticleGraphLink) => link[side])
      .filter(endpoint => endpoint.node === node.id).map(endpoint => endpoint.port))
    return previous.filter(port => {
      const replacement = proposed.find(item => item.id === port.id)
      return linked.has(port.id) && (!replacement || !sameParticlePortType(port.type, replacement.type))
    }).map(port => `${side === 'from' ? 'output' : 'input'} ${particlePortLabel(port.id)}`)
  }
  if (!before || !after) return []
  return [...changes('to', before.inputs, after.inputs), ...changes('from', before.outputs, after.outputs)]
}
