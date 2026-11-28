import type { ParticleGraphNode, ParticleGraphTopology, ParticleSpatialMode } from '../graph'
import { defaultParticleParameters } from './ParticleParameterSchema'
import type { ParticleSimulationSource } from './ParticleSimulationSource'

/**
 * Create an owned editable SI source with a single emitter/initializer/solver.
 * IDs are caller-owned portable tokens; no scene, clocks, jobs or runtime state
 * are created. The explicit profile preserves all existing analytical presets.
 */
export function createParticleSimulation(id: string, spatialMode: ParticleSpatialMode = 'plane2d'): ParticleSimulationSource {
  const nodes: ParticleGraphNode[] = [
    { id: 'emit', kind: 'source.emitRate' }, { id: 'initialize', kind: 'state.initialize' },
    { id: 'gravity', kind: 'field.gravity' }, { id: 'integrate', kind: 'solve.integrate' },
    { id: 'lifetime', kind: 'state.ageAndKill' }, { id: 'particles', kind: 'output.particles' },
  ]
  const connection = (a: string, port: string, b: string, input = port) => ({ from: { node: a, port }, to: { node: b, port: input } })
  const topology: ParticleGraphTopology = { version: 1, spatialMode, nodes, links: [
    connection('emit', 'particles', 'initialize'), connection('initialize', 'particles', 'integrate'),
    connection('gravity', 'acceleration', 'integrate'), connection('integrate', 'particles', 'lifetime'), connection('lifetime', 'particles', 'particles'),
  ] }
  return { version: 1, profile: 'cpu-reference-v1',
    asset: { version: 1, id, topology,
      parameters: Object.fromEntries(nodes.map(node => [node.id, defaultParticleParameters(node.kind as Parameters<typeof defaultParticleParameters>[0], spatialMode === 'plane2d' ? 2 : 3)])),
      positions: Object.fromEntries(nodes.map((node, index) => [node.id, { x: index * 300, y: node.id === 'gravity' ? 260 : 40 }])),
    }, instance: { id, assetId: id, seed: 1, generation: 0 },
    settings: { stepHz: 60, durationSeconds: 10, metersPerPixel: 0.01, maxParticles: 1024, maxEventsPerTick: 8192 }, colliders: [],
  }
}
