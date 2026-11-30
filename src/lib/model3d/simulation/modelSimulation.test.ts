import { describe, expect, it } from 'vitest'
import { Matrix4 } from 'three'
import { emptyScene } from '@/lib/defaults'
import { modelDefaults, validateModel } from '../source/modelDefaults'
import type { ModelInventory } from '../content/types'
import { ResourceBudget, editorResourceBudget } from '@/lib/resources/budget'
import { ParticleSimulationSession } from '@/lib/particles/simulation/ParticleSimulationSession'
import { modelSimulationScene } from './modelSimulation'
import { addModelParticleDemo } from './modelParticleDemo'
import { ModelParticleView } from './ModelParticleView'

const inventory: ModelInventory = { revision: '0'.repeat(64), nodes: [], clips: [], materials: {}, textures: [], textureColorSpaces: [] }

describe('native 3D simulation bridge', () => {
  it('preserves portable 3D source without adding saved 2D particle layers', () => {
    const base = emptyScene(), data = addModelParticleDemo(modelDefaults('asset'), inventory, 'demo')
    validateModel(JSON.parse(JSON.stringify(data)))
    expect(base.layers).toEqual([])
    expect(data.modeling?.objects[0].geometry).toEqual({ kind: 'box', width: 6, depth: 6, height: .2 })
    expect(data.simulation?.systems[0].source.asset.topology.spatialMode).toBe('world3d')
    const first = modelSimulationScene(base, data), second = modelSimulationScene(base, data)
    expect(first.layers[0].transform).toEqual(second.layers[0].transform)
    expect(data.simulation?.systems[0].source.colliders[0].primitive).toBeUndefined()
    expect(first.layers[0].particleEmitter?.simulation?.colliders[0].primitive?.halfExtents).toEqual([3, .1, 3])
  })

  it('measures analytical 3D TOI, reflected velocity and next-tick bounded births', async () => {
    const original = addModelParticleDemo(modelDefaults('asset'), inventory, 'demo')
    const system = original.simulation!.systems[0], source = system.source
    const data = { ...original, simulation: { version: 1 as const, systems: [{ ...system, source: { ...source,
      settings: { ...source.settings, stepHz: 10, durationSeconds: 1 },
      asset: { ...source.asset, topology: { ...source.asset.topology, nodes: source.asset.topology.nodes.map(n =>
        n.id === 'emit' ? { ...n, kind: 'source.emitBurst' } : n) },
      parameters: { ...source.asset.parameters, emit: { count: 1, position: [0, 1, 0] as const },
        initialize: { velocity: [0, -2, 0] as const, radiusMeters: .1, lifetimeSeconds: 2 },
        gravity: { acceleration: [0, 0, 0] as const } } } } }] } }
    const scene = modelSimulationScene(emptyScene(), data), emitter = scene.layers[0]
    const budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 }), session = new ParticleSimulationSession(budget)
    try {
      const impact = await session.prepareFrame(scene, emitter, 500)
      expect(impact.hits[0].timeSeconds).toBeCloseTo(.45, 8)
      expect(impact.hits[0].normal).toEqual([0, 1, 0])
      expect(impact.hits[0].targetObjectId).toBe('floor_demo')
      expect(impact.particles[0].velocity[1]).toBeCloseTo(1.3, 8)
      expect(impact.particles).toHaveLength(1)
      const next = await session.prepareFrame(scene, emitter, 600)
      const children = next.particles.filter(p => p.parentParticleId)
      expect(children).toHaveLength(3)
      expect(children.every(p => p.birthTimeSeconds === .5 && p.spawnDepth === 1)).toBe(true)
      const rewound = await session.prepareFrame(scene, emitter, 500)
      expect(rewound.particles).toEqual(impact.particles)
    } finally { session.dispose() }
    expect(budget.getSnapshot().chargedBytes).toBe(0)
  })

  it('uses XYZ instance matrices under the shared depth-tested 3D group and releases its budget', async () => {
    const data = addModelParticleDemo(modelDefaults('asset'), inventory, 'demo')
    const scene = modelSimulationScene(emptyScene(), data), session = new ParticleSimulationSession(editorResourceBudget)
    const initial = editorResourceBudget.getSnapshot().chargedBytes, view = new ModelParticleView()
    try {
      const frame = await session.prepareFrame(scene, scene.layers[0], 200)
      view.configure([frame])
      const mesh = view.root.children[0] as import('three').InstancedMesh
      const matrix = new Matrix4(); mesh.getMatrixAt(0, matrix)
      expect(matrix.elements[12]).toBeCloseTo(frame.particles[0].position[0], 6)
      expect(matrix.elements[13]).toBeCloseTo(frame.particles[0].position[1], 6)
      expect(matrix.elements[14]).toBeCloseTo(frame.particles[0].position[2]!, 6)
      expect((mesh.material as import('three').Material).depthTest).toBe(true)
    } finally { view.dispose(); session.dispose() }
    expect(editorResourceBudget.getSnapshot().chargedBytes).toBe(initial)
  })
})
