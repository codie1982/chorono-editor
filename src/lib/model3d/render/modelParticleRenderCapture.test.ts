import { afterEach, expect, it, vi } from 'vitest'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { emptyScene } from '@/lib/defaults'
import { ParticleBakeAdapter } from '@/lib/particles/bake/ParticleBakeAdapter'
import { particlePlaybackAssetService } from '@/lib/particles/playback/ParticlePlaybackAssetService'
import { ParticleSimulationRuntime } from '@/lib/particles/simulation/ParticleSimulationRuntime'
import { editorResourceBudget } from '@/lib/resources/budget'
import { withModelContent } from '../content/modelContent'
import { applyModelParticleBake, createModelParticleBake } from '../simulation/modelParticleBake'
import { addModelParticleDemo } from '../simulation/modelParticleDemo'
import { emptyModelSceneDocument } from '../source/emptyModelScene'
import { modelDefaults } from '../source/modelDefaults'
import { prepareModelSource } from '../resources/modelInventory'
import { ModelComposition } from './ModelComposition'
import { prepareModelParticleRenderCapture } from './modelParticleRenderCapture'

const ownerId = 'render-model'
const systemId = 'demo'
const schedule = { startMs: 0, fps: 20, frameCount: 21 }

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); particlePlaybackAssetService.clearIdle() })

/** Use an independently computed plane impact, with named baked generations
 * and encoded portable bytes from the production particle Bake adapter. */
async function bakedSource(height: number, generationId: string) {
  const gltf = await new GLTFLoader().parseAsync(JSON.stringify(emptyModelSceneDocument()), '')
  const model = prepareModelSource(gltf.scene, gltf.animations, gltf.parser, 'a'.repeat(64))
  const original = addModelParticleDemo(withModelContent(modelDefaults('empty'), model.inventory), model.inventory, systemId)
  const system = original.simulation!.systems[0], source = system.source
  const data = { ...original, simulation: { version: 1 as const, systems: [{ ...system, source: {
    ...source, settings: { ...source.settings, stepHz: 10, durationSeconds: 1 },
    asset: { ...source.asset, topology: { ...source.asset.topology, nodes: source.asset.topology.nodes.map(node =>
      node.id === 'emit' ? { ...node, kind: 'source.emitBurst' } : node) }, parameters: {
        ...source.asset.parameters, emit: { count: 1, position: [0, height, 0] as const },
        initialize: { velocity: [0, -2, 0] as const, radiusMeters: .1, lifetimeSeconds: 2 },
        gravity: { acceleration: [0, 0, 0] as const },
      } },
  } }] } }
  const base = emptyScene(), preparation = createModelParticleBake(base, data, ownerId, systemId)
  const preview = await new ParticleBakeAdapter(preparation.scene, editorResourceBudget, preparation.emission)
    .prepare(preparation.recipe, { signal: new AbortController().signal, reportProgress() {} })
  try {
    const url = preview.withEncodedBytes(bytes => `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`)
    const scene = { ...base, assets: [{ id: generationId, name: generationId, type: 'particlePlayback' as const, url }] }
    return { scene, data: applyModelParticleBake(data, systemId, preparation.recipe, generationId, generationId), model }
  } finally { preview.release() }
}

it('captures random access ticks from the originally pinned generation and exports ordinary GLB meshes', async () => {
  const source = await bakedSource(1, 'generation-a'), next = await bakedSource(1.5, 'generation-b')
  const step = vi.spyOn(ParticleSimulationRuntime.prototype, 'step')
  vi.stubGlobal('FileReader', class {
    result?: ArrayBuffer
    onloadend?: () => void
    readAsArrayBuffer(blob: Blob) { void blob.arrayBuffer().then(bytes => { this.result = bytes; this.onloadend?.() }) }
  })
  const world = new ModelComposition(source.model, () => undefined)
  const a = await prepareModelParticleRenderCapture(source.scene, source.data, ownerId, schedule)
  const b = await prepareModelParticleRenderCapture(next.scene, next.data, ownerId, schedule)
  try {
    expect(a.framesAt(1000)[0].tick).toBe(10)
    expect(a.framesAt(0)[0].tick).toBe(0)
    const [impact] = a.framesAt(550), [live] = b.framesAt(550)
    expect(impact.tick).toBe(5)
    expect(impact.hits[0].timeSeconds).toBeCloseTo(.45, 8)
    // Contact height includes a 1 mm skin before 50 ms of reflected motion at 1.3 m/s.
    const reflectedHeight = .1 + .001 + .05 * 1.3
    expect(impact.particles[0].position[1]).toBeCloseTo(reflectedHeight, 7)
    expect(live.particles[0].position[1]).not.toBeCloseTo(reflectedHeight, 6)
    const [after] = a.framesAt(600)
    const visible = after.particles.filter(particle => particle.alive)
    expect(visible).toHaveLength(4)
    world.configure(source.data, 64, 64, Object.assign(() => undefined, { simulationFrames: [live] }))
    const bytes = await world.exportGlb([after]), view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + view.getUint32(12, true))))
    expect(gltf.extensionsUsed ?? []).not.toContain('EXT_mesh_gpu_instancing')
    const nodes = gltf.nodes as { name?: string; children?: number[]; matrix?: number[] }[]
    const particles = nodes.find(node => node.name === 'Baked 3D particles')?.children?.map(index => nodes[index]) ?? []
    expect(particles).toHaveLength(visible.length)
    particles.forEach((node, index) => {
      expect(node.matrix?.[0]).toBeCloseTo(visible[index].radiusMeters, 6)
      visible[index].position.forEach((value, axis) => expect(node.matrix?.[12 + axis]).toBeCloseTo(value, 6))
    })
    expect(step).not.toHaveBeenCalled()
  } finally { a.release(); a.release(); b.release(); world.dispose() }
  expect(() => a.framesAt(0)).toThrow(/released/)
  expect(particlePlaybackAssetService.getSnapshot().residency.protectedBytes).toBe(0)
})

it('rejects unavailable, short, stale and off-schedule particle output', async () => {
  const source = await bakedSource(1, 'only-generation')
  await expect(prepareModelParticleRenderCapture(source.scene, source.data, ownerId, { ...schedule, frameCount: 23 })).rejects.toThrow(/no sample/)
  await expect(prepareModelParticleRenderCapture(emptyScene(), source.data, ownerId, schedule)).rejects.toThrow(/missing/)
  const corrupt = { ...source.scene, assets: source.scene.assets.map(asset => ({ ...asset, url: 'data:application/octet-stream;base64,AA==' })) }
  await expect(prepareModelParticleRenderCapture(corrupt, source.data, ownerId, schedule)).rejects.toThrow(/particle playback/i)
  await expect(prepareModelParticleRenderCapture(source.scene, source.data, 'different-owner', schedule)).rejects.toThrow(/stale|does not match/)
  expect(particlePlaybackAssetService.getSnapshot().residency.protectedBytes).toBe(0)
  const controller = new AbortController()
  const aborted = await prepareModelParticleRenderCapture(source.scene, source.data, ownerId, schedule, controller.signal)
  controller.abort()
  try { expect(() => aborted.framesAt(0)).toThrow(/abort/i) }
  finally { aborted.release() }
  const capture = await prepareModelParticleRenderCapture(source.scene, source.data, ownerId, schedule)
  try { expect(() => capture.framesAt(525)).toThrow(/outside.*schedule/) }
  finally { capture.release() }
})
