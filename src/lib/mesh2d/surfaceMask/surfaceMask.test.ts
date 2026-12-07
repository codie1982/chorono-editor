import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer, newParticleEmitterLayer } from '../../defaults'
import { newStructuredGridMesh2DLayer } from '../../registry/definitions/mesh2d/Mesh2DDefinition'
import { createParticleSimulation } from '../../particles/simulation/createParticleSimulation'
import { withParticleSimulation } from '../../particles/simulation/ParticleGraphEditing'
import { ParticleBakeAdapter, createParticleBakeRecipe } from '../../particles/bake/ParticleBakeAdapter'
import { makeApplyParticleBakeCmd } from '../../editor/commands-particle-bake'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { SurfaceMaskBakeAdapter } from './bake'
import { readSurfaceMaskAsset } from './codec'
import { makeApplySurfaceMaskCommand } from './commands'
import { projectMeshSurface } from './projection'
import { SurfaceMaskRaster } from './raster'
import type { SurfaceMaskClip, SurfaceMaskRecipe, SurfaceStamp } from './types'

const context = () => ({ signal: new AbortController().signal, reportProgress: () => {} })
const recipe: SurfaceMaskRecipe = {
  sourceId: 'writer', rule: 'distance', startMs: 0, endMs: 200, sizePx: 20, spacingPx: 12,
  strength: .5, dryHalfLifeMs: 0, resolution: 128,
}
const first: SurfaceStamp = { timeMs: 10, u: .25, v: .5, ux: .08, uy: 0, vx: 0, vy: .08, strength: .4 }

function fixture() {
  const receiver = newStructuredGridMesh2DLayer(), source = newRectLayer()
  receiver.id = 'receiver'
  receiver.transform = { ...receiver.transform, x: 0, y: 0, anchorX: 0, anchorY: 0 }
  source.id = 'writer'
  source.transform = { ...source.transform, x: 20, y: 80, anchorX: 0, anchorY: 0 }
  const scene = emptyScene()
  scene.layers = [receiver, source]
  scene.timelines = [{ id: 'move', autoplay: true, loop: false, durationMs: 1000, tracks: [
    { target: 'layers.writer.transform.x', keyframes: [
      { id: 'a', timeMs: 0, value: 20, easing: { type: 'linear' } },
      { id: 'b', timeMs: 200, value: 140, easing: { type: 'linear' } },
    ] },
  ] }]
  return scene
}

describe('Mesh2D surface mask', () => {
  it('projects into exact triangle UVs and preserves the coordinate through a bend', () => {
    const geometry = { positions: [0, 0, 100, 0, 0, 100], uvs: [0, 0, 1, 0, 0, 1],
      topology: { schemaVersion: 1, topologyHash: 'tri', vertexIds: ['a', 'b', 'c'], triangleIndices: [0, 1, 2], boundaryEdges: [0, 1, 1, 2, 2, 0] } } as const
    const axes = [{ x: 5, y: 0 }, { x: 0, y: 5 }] as const
    expect(projectMeshSurface(geometry, geometry.positions, { x: 30, y: 20 }, ...axes)).toMatchObject({ u: .3, v: .2 })
    // Barycentric combination on the moved triangle is (.3*160+.2*10, .3*20+.2*80).
    expect(projectMeshSurface(geometry, [0, 0, 160, 20, 10, 80], { x: 50, y: 22 }, ...axes)).toMatchObject({ u: .3, v: .2 })
    expect(projectMeshSurface(geometry, geometry.positions, { x: 95, y: 95 }, ...axes)).toBeNull()
  })

  it('round-trips sparse events, accumulates and dries without leaking future stamps backwards', () => {
    const clip: SurfaceMaskClip = { version: 1, geometryKey: '0123456789abcdef', sourceKey: 'fedcba9876543210',
      recipe: { ...recipe, dryHalfLifeMs: 100 },
      stamps: [first, { ...first, strength: .5 }, { ...first, timeMs: 120, u: .75 }],
    }
    const raster = new SurfaceMaskRaster(clip)
    const at = (x: number, time: number) => raster.sample(time)[(64 * 128 + x) * 4 + 3]
    expect(at(32, 10)).toBe(178) // .4 + .6*.5 = .7
    expect(at(32, 110)).toBe(89) // one half-life later
    expect(at(96, 120)).toBe(102)
    expect(at(96, 119)).toBe(0)
    expect(at(32, 10)).toBe(178)
  })

  it('bakes tracked travel at fixed spacing and applies/undoes one portable asset', async () => {
    const scene = fixture()
    const adapter = new SurfaceMaskBakeAdapter(scene)
    const clip = await adapter.prepare({ layerId: 'receiver', recipe }, context())
    expect(clip.stamps.length).toBeGreaterThanOrEqual(10)
    expect(clip.stamps[0].u).toBeCloseTo(20 / 240, 9)
    expect(clip.stamps[1].u).toBeCloseTo(32 / 240, 9)
    const command = makeApplySurfaceMaskCommand(scene, 'receiver', 'mask', clip, { color: '#ff5500' })
    const applied = command.execute(scene)
    const reopened = parseSceneJson(JSON.stringify(applied), true)
    expect(readSurfaceMaskAsset(reopened.assets[0])).toEqual(clip)
    expect(reopened.layers[0].surfaceMask2d?.assetId).toBe('mask')
    expect(reopened.layers[1].surfaceMask2d).toBeUndefined()
    expect(command.undo(applied)).toEqual(scene)
    const stale = { ...scene, layers: scene.layers.map(l => l.id === 'writer' ? { ...l, transform: { ...l.transform, x: 90 } } : l) }
    expect(() => makeApplySurfaceMaskCommand(stale, 'receiver', 'another', clip, { color: '#ff5500' })).toThrow(/stale/)
  })

  it('projects an actual applied particle play clip onto the interior of a flat mesh', async () => {
    const scene = fixture(), base = createParticleSimulation('paint-fixture')
    const source = { ...base, settings: { ...base.settings, durationSeconds: 1, maxParticles: 64, maxEventsPerTick: 128 },
      asset: { ...base.asset, parameters: { ...base.asset.parameters, gravity: { acceleration: [0, 0] as const } } } }
    const emitter = withParticleSimulation(newParticleEmitterLayer(), source)
    emitter.id = 'paint'
    emitter.transform = { ...emitter.transform, x: 100, y: 60, anchorX: 0, anchorY: 0 }
    scene.layers = [scene.layers[0], emitter]
    scene.timelines = []
    const particleRecipe = createParticleBakeRecipe(scene, emitter, 0, 12, 64 * 1024)
    const preview = await new ParticleBakeAdapter(scene).prepare(particleRecipe, context())
    const url = preview.withEncodedBytes(bytes => 'data:application/x-chorono-particle-playback;base64,' + Buffer.from(bytes).toString('base64'))
    preview.release()
    const applied = makeApplyParticleBakeCmd(particleRecipe, { id: 'particles-clip', type: 'particlePlayback', name: 'Paint', url }, 'particles-generation').execute(scene)
    const result = await new SurfaceMaskBakeAdapter(applied).prepare({
      layerId: 'receiver', recipe: { ...recipe, sourceId: emitter.id, rule: 'particleProjection' },
    }, context())
    expect(result.stamps.length).toBeGreaterThan(0)
    expect(result.stamps[0].timeMs).toBeGreaterThanOrEqual(100 - 1e-7)
    expect(result.stamps[0].u).toBeGreaterThan(.3)
    expect(result.stamps[0].u).toBeLessThan(.55)
  })
})
