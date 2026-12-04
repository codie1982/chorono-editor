import { describe, expect, it } from 'vitest'
import { ParticleGraphCompiler, PARTICLE_NODE_KINDS, particleNodeDefinition, PARTICLE_GRAPH_LIMITS } from './index'
import type { ParticleGraphNode, ParticleGraphLink, ParticleGraphTopology } from './index'

const compiler = new ParticleGraphCompiler()
/** Own a small draft graph; no kernels, scene layers or source mutation are involved. */
function graph(nodes: ParticleGraphNode[], links: ParticleGraphLink[] = []): ParticleGraphTopology {
  return { version: 1, spatialMode: 'plane2d', nodes, links }
}
/** Connect known sockets; diagnostics retain the authored link index. */
function link(from: string, output: string, to: string, input: string): ParticleGraphLink {
  return { from: { node: from, port: output }, to: { node: to, port: input } }
}
/** Extract structured error codes without weakening the successful-result type. */
function codes(value: unknown): string[] {
  const result = compiler.compile(value)
  expect(result.ok).toBe(false)
  return result.ok ? [] : result.diagnostics.map(diagnostic => diagnostic.code)
}

describe('particle topology compiler front end', () => {
  it('recognizes the base IDs and 2D distance extension without promising executable support', () => {
    expect(PARTICLE_NODE_KINDS).toHaveLength(25)
    expect(new Set(PARTICLE_NODE_KINDS).size).toBe(25)
    for (const kind of PARTICLE_NODE_KINDS) {
      expect(particleNodeDefinition({ id: 'node', kind })).toBeDefined()
      expect(compiler.compile(graph([{ id: 'node', kind }]))).toEqual({ ok: true, nodeOrder: ['node'], executable: false })
    }
    expect(particleNodeDefinition({ id: 'future', kind: 'state.feedback' })).toBeUndefined()
    expect(codes(graph([{ id: 'future', kind: 'state.feedback' }]))).toContain('schema')
  })

  it.each([null, 2, {}, { version: 2 }, { version: 1, spatialMode: 'plane2d', nodes: [], links: [], runtime: {} }])('rejects malformed/unknown source %j', value => {
    expect(codes(value)).toContain('schema')
  })

  it('bounds topology, rejects duplicate IDs and forbids irrelevant type options', () => {
    expect(codes(graph(Array.from({ length: PARTICLE_GRAPH_LIMITS.nodes + 1 }, (_, id) => ({ id: `n${id}`, kind: 'data.scalar' }))))).toContain('schema')
    expect(codes(graph([{ id: 'same', kind: 'data.scalar' }, { id: 'same', kind: 'data.vector' }]))).toContain('duplicate-node')
    expect(codes(graph([{ id: 'node', kind: 'data.scalar', types: { windMode: 'targetVelocity' } }]))).toContain('schema')
    expect(codes(graph([{ id: 'node', kind: 'field.wind', types: { windMode: 'velocity' as never } }]))).toContain('schema')
  })

  it('produces deterministic stage/dependency order under node and link permutations', () => {
    const nodes: ParticleGraphNode[] = [
      { id: 'sink_b', kind: 'output.debug' }, { id: 'sink_a', kind: 'output.particles' },
      { id: 'source', kind: 'source.emitRate' }, { id: 'rate', kind: 'data.scalar', types: { unit: 'particle/s' } },
    ]
    const links = [link('source', 'particles', 'sink_b', 'particles'), link('source', 'particles', 'sink_a', 'particles'), link('rate', 'value', 'source', 'rate')]
    const source = graph(nodes, links), before = JSON.stringify(source)
    expect(compiler.compile(source)).toEqual({ ok: true, executable: false, nodeOrder: ['rate', 'source', 'sink_a', 'sink_b'] })
    expect(compiler.compile(graph([...nodes].reverse(), [...links].reverse()))).toEqual(compiler.compile(source))
    expect(JSON.stringify(source)).toBe(before)
  })

  it('requires exact unit, coordinate space and literal/field kind compatibility', () => {
    const nodes: ParticleGraphNode[] = [
      { id: 'v', kind: 'data.vector', types: { unit: 'm/s2', space: 'world' } },
      { id: 'g', kind: 'field.gravity' }, { id: 'i', kind: 'solve.integrate' },
    ]
    expect(compiler.compile(graph(nodes, [link('v', 'value', 'g', 'acceleration'), link('g', 'acceleration', 'i', 'acceleration')])).ok).toBe(true)
    expect(codes(graph(nodes, [link('v', 'value', 'i', 'acceleration')]))).toContain('type')
    for (const types of [{ unit: 'm/s' as const }, { unit: 'm/s2' as const, space: 'emitter' as const }]) {
      expect(codes(graph([{ ...nodes[0], types }, ...nodes.slice(1)], [link('v', 'value', 'g', 'acceleration')]))).toContain('type')
    }
    expect(codes(graph([{ id: 'rate', kind: 'data.scalar', types: { unit: '1/s' } }, { id: 'emit', kind: 'source.emitRate' }], [link('rate', 'value', 'emit', 'rate')]))).toContain('type')
  })

  it('makes wind acceleration and drag-target velocity explicit', () => {
    const acceleration = particleNodeDefinition({ id: 'wind', kind: 'field.wind' })!
    const target = particleNodeDefinition({ id: 'wind', kind: 'field.wind', types: { windMode: 'targetVelocity' } })!
    expect(acceleration.inputs.map(port => port.type.unit)).toEqual(['m/s2'])
    expect(target.inputs.map(port => port.type.unit)).toEqual(['m/s', '1/s'])
    expect(target.outputs).toEqual(acceleration.outputs)
  })

  it('exposes explicit space transforms with preserved units in both dimensional profiles', () => {
    const source = graph([
      { id: 'local', kind: 'data.vector', types: { unit: 'm/s2', space: 'emitter' } },
      { id: 'world', kind: 'data.transform', types: { unit: 'm/s2', space: 'world' } },
      { id: 'gravity', kind: 'field.gravity' },
    ], [link('local', 'value', 'world', 'value'), link('world', 'value', 'gravity', 'acceleration')])
    expect(compiler.compile(source).ok).toBe(true)
    expect(compiler.compile({ ...source, spatialMode: 'world3d' }).ok).toBe(true)
    expect(codes({ ...source, spatialMode: 'screen3d' })).toContain('schema')
  })

  it('reports missing nodes, sockets, reversed directions and duplicate input writers', () => {
    const nodes = [{ id: 'a', kind: 'data.scalar' }, { id: 'b', kind: 'data.sampleCurve' }]
    for (const edge of [link('missing', 'value', 'b', 'time'), link('a', 'value', 'b', 'missing'), link('a', 'value', 'b', 'value')]) {
      expect(codes(graph(nodes, [edge]))).toContain('port')
    }
    expect(codes(graph(nodes.map(node => ({ ...node, types: { unit: 's' as const } })), [link('a', 'value', 'b', 'time'), link('a', 'value', 'b', 'time')]))).toContain('input-writer')
  })

  it('rejects hidden feedback including event requests wired to same-tick emission', () => {
    const curves = graph([{ id: 'a', kind: 'data.sampleCurve', types: { unit: 's' } }, { id: 'b', kind: 'data.sampleCurve', types: { unit: 's' } }], [link('a', 'value', 'b', 'time'), link('b', 'value', 'a', 'time')])
    expect(codes(curves)).toEqual(['cycle', 'cycle'])
    expect(codes(graph([{ id: 'spawn', kind: 'event.spawn' }, { id: 'burst', kind: 'source.emitBurst' }], [link('spawn', 'nextTickBirths', 'burst', 'events')]))).toContain('stage')
  })

  it('rejects unordered writers but allows an explicit same-stage writer chain', () => {
    const nodes = [{ id: 'init', kind: 'state.initialize' }, { id: 'life', kind: 'state.setLifetime' }]
    expect(codes(graph(nodes))).toContain('attribute-writer')
    expect(compiler.compile(graph(nodes, [link('init', 'particles', 'life', 'particles')])).ok).toBe(true)
    const integrators = [{ id: 'a', kind: 'solve.integrate' }, { id: 'b', kind: 'solve.integrate' }]
    expect(codes(graph(integrators, [link('a', 'particles', 'b', 'particles')]))).toContain('attribute-writer')
  })
})
