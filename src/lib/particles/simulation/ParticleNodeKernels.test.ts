import { describe, expect, it } from 'vitest'
import { ResourceBudget } from '@/lib/resources/budget'
import { createParticleSimulation } from './createParticleSimulation'
import { defaultParticleParameters } from './ParticleParameterSchema'
import { ParticleProgramCompiler } from './ParticleProgramCompiler'
import { ParticleSimulationRuntime } from './ParticleSimulationRuntime'
import type { ParticleSimulationSource } from './ParticleSimulationSource'
import type { ParticleGraphLink, ParticleGraphNode } from '../graph'
import { identityParticleEnvironment } from '../__tests__/identityParticleEnvironment'

/** A single explicit owner with optional pre-integration mutators, one burst and no hidden force. */
function fixture(mutators: readonly ParticleGraphNode[] = []): ParticleSimulationSource {
  const source = createParticleSimulation('kernel-fixture'), graph = source.asset.topology
  const chain = ['initialize', ...mutators.map(node => node.id), 'integrate']
  return { ...source, settings: { ...source.settings, stepHz: 10, durationSeconds: 1, maxParticles: 64, maxEventsPerTick: 512 },
    asset: { ...source.asset, topology: { ...graph, nodes: [...graph.nodes.map(node => node.id === 'emit' ? { ...node, kind: 'source.emitBurst' } : node), ...mutators],
      links: [...graph.links.filter(link => !(link.from.node === 'initialize' && link.to.node === 'integrate')), ...chain.slice(1).map((id, index) => link(chain[index], 'particles', id, 'particles'))] },
      parameters: { ...source.asset.parameters, emit: { ...defaultParticleParameters('source.emitBurst', 2), count: 1 }, initialize: { velocity: [1, 0] }, gravity: { acceleration: [0, 0] } } } }
}
/** Typed fixture wire; declaration order never specifies execution order. */
function link(from: string, output: string, to: string, input: string): ParticleGraphLink { return { from: { node: from, port: output }, to: { node: to, port: input } } }
/** Own and release all numerical runtime state around one independent expected-value check. */
function check(source: ParticleSimulationSource, verify: (runtime: ParticleSimulationRuntime) => void): void {
  const budget = new ResourceBudget({ maxBytes: 32 * 1024 ** 2 }), runtime = new ParticleSimulationRuntime(new ParticleProgramCompiler().compile(source), identityParticleEnvironment(), budget)
  try { verify(runtime) } finally { runtime.dispose() }
  expect(budget.getSnapshot().chargedBytes).toBe(0)
}

describe('24-node reference kernel contracts', () => {
  for (const kind of ['field.drag', 'field.wind'] as const) it(`${kind} matches the independently expected exponential step`, () => {
    const source = fixture()
    const node = { id: 'damping', kind, ...(kind === 'field.wind' ? { types: { windMode: 'targetVelocity' as const } } : {}) }
    const next = { ...source, asset: { ...source.asset, topology: { ...source.asset.topology, nodes: [...source.asset.topology.nodes, node], links: [...source.asset.topology.links, link('damping', 'acceleration', 'integrate', 'acceleration')] },
      parameters: { ...source.asset.parameters, damping: { drag: 2, ...(kind === 'field.wind' ? { velocity: [3, 0] as const } : {}) } } } }
    check(next, runtime => { const p = runtime.step().particles[0], velocity = kind === 'field.drag' ? Math.exp(-.2) : 3 - 2 * Math.exp(-.2)
      expect(p.velocity[0]).toBeCloseTo(velocity, 12); expect(p.position[0]).toBeCloseTo(.1 * velocity, 12) })
  })

  it('rejects negative damping arriving through a correctly typed dynamic scalar socket', () => {
    const source = fixture(), topology = source.asset.topology
    const next = { ...source, asset: { ...source.asset, topology: { ...topology, nodes: [...topology.nodes, { id: 'drag', kind: 'field.drag' }, { id: 'rate', kind: 'data.scalar', types: { unit: '1/s' as const } }],
      links: [...topology.links, link('rate', 'value', 'drag', 'drag'), link('drag', 'acceleration', 'integrate', 'acceleration')] }, parameters: { ...source.asset.parameters, rate: { value: -1 } } } }
    check(next, runtime => { expect(() => runtime.step()).toThrow(/nonnegative/); expect(runtime.getFrame().tick).toBe(0) })
  })

  it('samples a scalar lifetime and preserves its exact .2s death boundary', () => {
    const source = fixture([{ id: 'life', kind: 'state.setLifetime' }]), graph = source.asset.topology
    const next = { ...source, asset: { ...source.asset, topology: { ...graph, nodes: [...graph.nodes, { id: 'seconds', kind: 'data.scalar', types: { unit: 's' as const } }],
      links: [...graph.links, link('seconds', 'value', 'life', 'lifetime')] }, parameters: { ...source.asset.parameters, seconds: { value: .2 } } } }
    check(next, runtime => { const frame = runtime.advanceToTick(2); expect(frame.particles[0].position[0]).toBe(.2); expect(frame.particles[0].alive).toBe(false); expect(frame.events[0].timeSeconds).toBe(.2) })
  })

  it('snapshots velocity, explicitly converts its field through both bases and applies a group mask', () => {
    const source = fixture([{ id: 'write', kind: 'state.writeAttribute', types: { attribute: 'velocity' } }]), graph = source.asset.topology
    const next = { ...source, asset: { ...source.asset, topology: { ...graph, nodes: [...graph.nodes,
      { id: 'read', kind: 'state.readAttribute', types: { attribute: 'velocity' as const } }, { id: 'local', kind: 'data.transform', types: { unit: 'm/s' as const, space: 'emitter' as const, sampling: 'particle' as const } },
      { id: 'world', kind: 'data.transform', types: { unit: 'm/s' as const, space: 'world' as const, sampling: 'particle' as const } }, { id: 'group', kind: 'select.group' }],
      links: [...graph.links, link('initialize', 'particles', 'read', 'particles'), link('read', 'value', 'local', 'value'), link('local', 'value', 'world', 'value'),
        link('world', 'value', 'write', 'value'), link('initialize', 'particles', 'group', 'particles'), link('group', 'mask', 'write', 'mask')] }, parameters: { ...source.asset.parameters, write: { operation: 'add' as const } } } }
    check(next, runtime => { expect(runtime.getFrame().particles[0].velocity[0]).toBe(2); const p = runtime.step().particles[0]; expect(p.velocity[0]).toBe(4); expect(p.position[0]).toBe(.4) })
  })

  it('selects by stage-snapshot age and applies an explicit uniform broadcast', () => {
    const source = fixture([{ id: 'write', kind: 'state.writeAttribute', types: { attribute: 'velocity' } }]), graph = source.asset.topology
    const next = { ...source, asset: { ...source.asset, topology: { ...graph, nodes: [...graph.nodes, { id: 'older', kind: 'select.attribute', types: { attribute: 'age' as const } }],
      links: [...graph.links, link('initialize', 'particles', 'older', 'particles'), link('older', 'mask', 'write', 'mask')] }, parameters: { ...source.asset.parameters, older: { operator: 'gt' as const, threshold: .05 }, write: { broadcast: true, value: [0, 2] as const } } } }
    check(next, runtime => { const p = runtime.advanceToTick(2).particles[0]; expect(p.position).toEqual([.1, .2]); expect(p.velocity).toEqual([0, 2]) })
  })

  it('samples an age curve into a per-particle vector without implicit literal broadcasting', () => {
    const source = fixture([{ id: 'write', kind: 'state.writeAttribute', types: { attribute: 'velocity' } }]), graph = source.asset.topology
    const next = { ...source, asset: { ...source.asset, topology: { ...graph, nodes: [...graph.nodes,
      { id: 'age', kind: 'state.readAttribute', types: { attribute: 'age' as const } }, { id: 'curve', kind: 'data.sampleCurve', types: { unit: 'm/s' as const, sampling: 'particle' as const } },
      { id: 'vector', kind: 'data.vector', types: { unit: 'm/s' as const, sampling: 'particle' as const } }],
      links: [...graph.links, link('initialize', 'particles', 'age', 'particles'), link('age', 'value', 'curve', 'time'), link('curve', 'value', 'vector', 'x'), link('vector', 'value', 'write', 'value')] },
      parameters: { ...source.asset.parameters, curve: { stops: [{ t: 0, value: 0 }, { t: 1, value: 10 }] } } } }
    check(next, runtime => { const p = runtime.advanceToTick(2).particles[0]; expect(p.position[0]).toBeCloseTo(.1, 12); expect(p.velocity).toEqual([1, 0]) })
  })
})

it.each(['circle', 'sphere', 'box'] as const)('samples %s volume in its declared dimensional profile and deterministic birth channels', shape => {
  const dimensions = shape === 'circle' ? 2 : 3, base = createParticleSimulation('distribution', dimensions === 2 ? 'plane2d' : 'world3d')
  const source: ParticleSimulationSource = { ...base, settings: { ...base.settings, maxParticles: 2048 }, asset: { ...base.asset,
    topology: { ...base.asset.topology, nodes: base.asset.topology.nodes.map(node => node.id === 'emit' ? { ...node, kind: 'source.emitBurst' } : node) },
    parameters: { ...base.asset.parameters, emit: { ...defaultParticleParameters('source.emitBurst', dimensions), count: 2000, shape, radius: 2,
      extent: dimensions === 2 ? [2, 4] : [2, 4, 6] } } } }
  check(source, runtime => {
    const frame = runtime.getFrame(), samples = frame.particles.map(particle => particle.position)
    expect(samples).toHaveLength(2000)
    if (shape === 'box') for (const point of samples) { expect(Math.abs(point[0])).toBeLessThanOrEqual(1); expect(Math.abs(point[1])).toBeLessThanOrEqual(2); expect(Math.abs(point[2]!)).toBeLessThanOrEqual(3) }
    else {
      const squaredRadii = samples.map(point => point.reduce((sum, value) => sum + value * value, 0))
      expect(Math.max(...squaredRadii)).toBeLessThanOrEqual(4)
      const mean = squaredRadii.reduce((sum, value) => sum + value, 0) / samples.length
      expect(Math.abs(mean - (dimensions === 2 ? 2 : 12 / 5))).toBeLessThan(.08)
    }
  })
})
