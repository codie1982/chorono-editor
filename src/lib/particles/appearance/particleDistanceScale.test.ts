import { describe, expect, it } from 'vitest'
import type { ChronoScene, Layer } from '@/lib/types'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import { ParticleProgramCompiler } from '../simulation/ParticleProgramCompiler'
import type { ParticleNodeParameters, ParticleSimulationSource } from '../simulation/ParticleSimulationSource'
import { prepareParticleDistanceScale } from './particleDistanceScale'

/** Insert the complete visual path without changing either physical endpoint. */
function withDistance(source: ParticleSimulationSource, distance: ParticleNodeParameters): ParticleSimulationSource {
  const { asset } = source
  return {
    ...source,
    asset: {
      ...asset, parameters: { ...asset.parameters, distance },
      topology: {
        ...asset.topology,
        nodes: [...asset.topology.nodes, { id: 'distance', kind: 'output.distanceToPoint' }],
        links: [
          ...asset.topology.links.filter(link => link.to.node !== 'particles'),
          { from: { node: 'lifetime', port: 'particles' }, to: { node: 'distance', port: 'particles' } },
          { from: { node: 'distance', port: 'particles' }, to: { node: 'particles', port: 'particles' } },
        ],
      },
    },
  }
}

const target: Layer = {
  id: 'target', name: 'Target', type: 'group', opacity: 1,
  transform: { x: 100, y: 200, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 },
  size: { width: 0, height: 0 }, bone2d: { schemaVersion: 1, kind: 'target' },
}
const scene: ChronoScene = {
  formatVersion: '1.0.0',
  composition: { id: 'distance', width: 660, height: 660, frameRate: 30, durationMs: 4000, backgroundColor: '#fff' },
  layers: [target], assets: [], timelines: [], parameters: [], bindings: [], triggers: [], initialState: {},
}

describe('Distance to Point draw rule', () => {
  const source = createParticleSimulation('particles')
  const compiler = new ParticleProgramCompiler()

  it('scales the image linearly in SI and uses the current target pose', () => {
    const rule = withDistance(source, { targetLayerId: target.id, distanceMeters: 2, minVisualScale: .18, maxVisualScale: 1 })
    const scale = prepareParticleDistanceScale(rule, scene, 0, new Map())!
    expect(scale([1, 2])).toBe(.18)
    expect(scale([1.3, 2.4])).toBeCloseTo(.385, 12)
    expect(scale([3, 2])).toBe(1)
    expect(scale([10, 10])).toBe(1)
    const dragged = prepareParticleDistanceScale(rule, scene, 0, new Map([['layers.target.transform.x', 300]]))!
    expect(dragged([1, 2])).toBe(1)
    expect(dragged([3, 2])).toBe(.18)
  })

  it('preserves existing physical playback identity and reports invalid profiles and targets', () => {
    const rule = withDistance(source, { targetLayerId: target.id })
    expect(compiler.compile(rule).sourceHash).toBe(compiler.compile(source).sourceHash)
    expect(() => compiler.compile(withDistance(createParticleSimulation('particles', 'world3d'), { targetLayerId: target.id }))).toThrow(/in 2D/)
    expect(() => compiler.compile(withDistance(source, { targetLayerId: target.id, pointHelperId: 'both' }))).toThrow(/choose one/)
    expect(() => compiler.compile(withDistance(source, { targetLayerId: target.id, minVisualScale: 1, maxVisualScale: .18 }))).toThrow(/minimum visual scale/)
    expect(() => prepareParticleDistanceScale(rule, { ...scene, layers: [] }, 0, new Map())).toThrow(/unavailable/)
  })
})
