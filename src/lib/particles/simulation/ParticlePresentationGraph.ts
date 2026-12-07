import type { ParticleGraphTopology } from '../graph'
import type { ParticleSimulationSource } from './ParticleSimulationSource'

/**
 * Validate the once-per-emitter 2D draw rule and bypass it for physical hashing.
 * The rule must sit directly between lifetime and the single draw output so it
 * cannot alter physics or feed an event branch. An older simulation has the
 * identical physics graph and can reuse its recorded frames.
 */
export function particlePhysicsTopology(source: ParticleSimulationSource): ParticleGraphTopology {
  const graph = source.asset.topology
  const rules = graph.nodes.filter(node => node.kind === 'output.distanceToPoint')
  if (!rules.length) return graph
  if (graph.spatialMode !== 'plane2d' || rules.length !== 1)
    throw new Error('Particle graph supports one Distance to Point node in 2D.')
  const [{ id }] = rules
  const parameters = source.asset.parameters[id]
  if (Boolean(parameters.pointHelperId) === Boolean(parameters.targetLayerId))
    throw new Error(`Particle node ${id}: choose one Point Helper or 2D Target.`)
  if (parameters.minVisualScale! > parameters.maxVisualScale!)
    throw new Error(`Particle node ${id}: minimum visual scale exceeds maximum.`)
  const incoming = graph.links.find(link => link.to.node === id)
  const outgoing = graph.links.filter(link => link.from.node === id)
  const lifetime = graph.nodes.find(node => node.kind === 'state.ageAndKill')!
  const output = graph.nodes.find(node => node.kind === 'output.particles')!
  if (!incoming || incoming.from.node !== lifetime.id || outgoing.length !== 1 || outgoing[0].to.node !== output.id)
    throw new Error(`Particle node ${id}: connect Age and Kill → Distance to Point → Output Particles.`)
  return { ...graph,
    nodes: graph.nodes.filter(node => node.id !== id),
    links: [...graph.links.filter(link => link !== incoming && link !== outgoing[0]), { from: incoming.from, to: outgoing[0].to }],
  }
}
