import { describe, expect, it } from 'vitest'
import { ParticleProgramCompiler } from './ParticleProgramCompiler'
import { createParticleSimulation } from './createParticleSimulation'

describe('executable particle source contracts', () => {
  const compiler = new ParticleProgramCompiler()
  it.each(['plane2d', 'world3d'] as const)('normalizes a complete %s source without mutation', mode => {
    const source = createParticleSimulation('system', mode), before = JSON.stringify(source)
    const program = compiler.compile(source)
    expect(program.nodeOrder).toEqual(['emit', 'initialize', 'gravity', 'integrate', 'lifetime', 'particles'])
    expect(program.dimensions).toBe(mode === 'plane2d' ? 2 : 3)
    expect(JSON.stringify(source)).toBe(before)
    expect(program.source).not.toBe(source)
    expect(program.sourceHash).toHaveLength(16)
  })

  it('excludes node layout but includes parameter/seed changes in the physics hash', () => {
    const source = createParticleSimulation('system'), baseline = compiler.compile(source).sourceHash
    expect(compiler.compile({ ...source, asset: { ...source.asset, positions: { emit: { x: 900, y: -100 } } } }).sourceHash).toBe(baseline)
    expect(compiler.compile({ ...source, instance: { ...source.instance, seed: 2 } }).sourceHash).not.toBe(baseline)
    expect(compiler.compile({ ...source, asset: { ...source.asset, parameters: { ...source.asset.parameters, emit: { rate: 20 } } } }).sourceHash).not.toBe(baseline)
  })

  it('rejects unbound required sockets, unimplemented profiles, dimensions and stale assets', () => {
    const source = createParticleSimulation('system')
    expect(() => compiler.compile({ ...source, profile: 'gpu' })).toThrow(/schema/)
    expect(() => compiler.compile({ ...source, instance: { ...source.instance, assetId: 'missing' } })).toThrow(/stale/)
    expect(() => compiler.compile({ ...source, asset: { ...source.asset, topology: { ...source.asset.topology, links: [] } } })).toThrow()
    expect(() => compiler.compile({ ...source, asset: { ...source.asset, parameters: { ...source.asset.parameters, initialize: { velocity: [1, 2, 3] } } } })).toThrow(/dimension/)
    expect(() => compiler.compile({ ...source, settings: { ...source.settings, durationSeconds: 0.001 } })).toThrow(/tick/)
    expect(() => compiler.compile({ ...source, asset: { ...source.asset, parameters: { ...source.asset.parameters, emit: { mass: 1 } } } })).toThrow(/parameters/)
  })

  it('supports explicit combined fields and rejects hidden damping under a sum policy', () => {
    const source = createParticleSimulation('system')
    const graph = { ...source.asset.topology, nodes: [...source.asset.topology.nodes, { id: 'drag', kind: 'field.drag' }],
      links: [...source.asset.topology.links, { from: { node: 'drag', port: 'acceleration' }, to: { node: 'integrate', port: 'acceleration' } }] }
    const combined = { ...source, asset: { ...source.asset, topology: graph, parameters: { ...source.asset.parameters, drag: { drag: 1 } } } }
    expect(compiler.compile(combined).nodeOrder).toContain('drag')
    expect(() => compiler.compile({ ...combined, asset: { ...combined.asset, parameters: { ...combined.asset.parameters, integrate: { fieldCombine: 'sum' } } } })).toThrow(/damping/)
  })
})

it('rejects bypassing lifetime/integration through an otherwise connected debug branch', () => {
  const source = createParticleSimulation('owner'), graph = source.asset.topology
  const bypass = { ...source, asset: { ...source.asset, topology: { ...graph, nodes: [...graph.nodes, { id: 'debug', kind: 'output.debug' }],
    links: [...graph.links.filter(link => link.to.node !== 'particles'),
      { from: { node: 'initialize', port: 'particles' }, to: { node: 'particles', port: 'particles' } },
      { from: { node: 'lifetime', port: 'particles' }, to: { node: 'debug', port: 'particles' } }] } } }
  expect(() => new ParticleProgramCompiler().compile(bypass)).toThrow(/owner chain/)
})

it('excludes the bounded debug display limit from physics identity', () => {
  const source = createParticleSimulation('debug'), graph = source.asset.topology
  const debug = { ...source, asset: { ...source.asset, topology: { ...graph, nodes: [...graph.nodes, { id: 'debug', kind: 'output.debug' }],
    links: [...graph.links, { from: { node: 'lifetime', port: 'particles' }, to: { node: 'debug', port: 'particles' } }] }, parameters: { ...source.asset.parameters, debug: { limit: 10 } } } }
  const compiler = new ParticleProgramCompiler(), before = compiler.compile(debug)
  expect(compiler.compile({ ...debug, asset: { ...debug.asset, parameters: { ...debug.asset.parameters, debug: { limit: 200 } } } }).sourceHash).toBe(before.sourceHash)
})
