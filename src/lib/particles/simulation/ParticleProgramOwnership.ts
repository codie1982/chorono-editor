import { particleGraphReaches } from '../graph'
import type { ParticleSimulationSource } from './ParticleSimulationSource'

/**
 * Certify the sole mutable particle owner chain. All sources join initialization;
 * integration, optional response, lifetime and draw output share that set.
 * Read-only debug/selection/event branches cannot hide an uninitialized source
 * or a second side-branch mutator. Topology/type/DAG checks run first.
 */
export function assertParticleProgramOwnership(source: ParticleSimulationSource): void {
  const { nodes, links } = source.asset.topology
  const id = (kind: string) => nodes.find(node => node.kind === kind)!.id
  const outgoing = new Map<string, string[]>()
  for (const link of links.filter(link => link.from.port === 'particles' && link.to.port === 'particles')) outgoing.set(link.from.node, [...(outgoing.get(link.from.node) ?? []), link.to.node])
  const reaches = (from: string, to: string) => particleGraphReaches(from, to, outgoing)
  const initialize = id('state.initialize'), integrate = id('solve.integrate'), lifetime = id('state.ageAndKill'), output = id('output.particles')
  if (!reaches(initialize, integrate) || !reaches(integrate, lifetime) || !reaches(lifetime, output)) throw new Error('Particle owner chain must initialize → integrate → lifetime → output the same set')
  for (const node of nodes) {
    if (node.kind.startsWith('source.') && !reaches(node.id, initialize)) throw new Error(`Particle source ${node.id} must join the single initialized owner set`)
    if (['state.writeAttribute', 'state.setLifetime', 'solve.resolveCollision'].includes(node.kind)
      && (!reaches(initialize, node.id) || !reaches(node.id, output))) throw new Error(`Particle mutator ${node.id} must belong to the main owner chain`)
    if (node.kind === 'solve.queryCollision' && !reaches(integrate, links.find(link => link.to.node === node.id && link.to.port === 'particles')!.from.node)) throw new Error(`Particle query ${node.id} requires the integrated owner set`)
  }
  if (nodes.filter(node => node.kind === 'output.debug').length > 1) throw new Error('Particle reference profile has one bounded Inspector debug output')
  const groups = new Set(nodes.filter(node => ['state.initialize', 'event.spawn'].includes(node.kind)).map(node => source.asset.parameters[node.id].group))
  for (const node of nodes) if (node.kind === 'select.group' && !groups.has(source.asset.parameters[node.id].group)) throw new Error(`Particle selection ${node.id}: group is not declared by an initializer/spawn template`)
}
