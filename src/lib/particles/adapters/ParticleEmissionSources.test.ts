import { describe, expect, it } from 'vitest'
import { emptyScene, newLineLayer, newParticleEmitterLayer, newSplineLayerFromData } from '@/lib/defaults'
import type { ChronoScene } from '@/lib/types'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d/StructuredGridMesh2DGenerator'
import { Mesh2DTopologyHasher } from '@/lib/geometry/mesh2d/Mesh2DTopologyHasher'
import { meshDeformationAssetService } from '@/lib/asset/meshDeformation'
import { MeshDeformationBinaryCodec, MeshDeformationClip } from '@/lib/mesh2d'
import { setMesh2DDeformation } from '@/lib/mesh2d/Mesh2DAuthoring'
import { newStructuredGridMesh2DLayer } from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { pathDefinitionToSpline } from '@/lib/geometry/conversion/ShapeToSplineConverter'
import { translateSplineData } from '@/lib/spline/geometry/translateSplineData'
import { remapSplineData } from '@/lib/spline/topology/remap'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { flattenPathContours } from '@/lib/geometry/flattenPathContours'
import { splineToPathDefinition } from '@/lib/spline/splineToPath'
import { ResourceBudget } from '@/lib/resources/budget'
import { makeApplyParticleBakeCmd } from '@/lib/editor/commands-particle-bake'
import { ParticleBakeAdapter, createParticleBakeRecipe } from '../bake/ParticleBakeAdapter'
import { particle2DFixture } from '../__tests__/particle2DFixture'
import { particlePlaybackAssetService } from '../playback/ParticlePlaybackAssetService'
import { ParticleProgramCompiler } from '../simulation/ParticleProgramCompiler'
import { ParticleSimulationRuntime } from '../simulation/ParticleSimulationRuntime'
import { defaultParticleParameters } from '../simulation/ParticleParameterSchema'
import { createParticleSimulation } from '../simulation/createParticleSimulation'
import type { ParticleNodeParameters, ParticleSimulationSource } from '../simulation/ParticleSimulationSource'
import { ParticleLayerGeometry } from './ParticleLayerGeometry'
import { ParticleSceneEnvironment } from './ParticleSceneEnvironment'
import { particleSceneDependencyHash } from './ParticleSceneDependencies'
import { ParticleSplineOutline } from './ParticleSplineOutline'

const transform = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotationDeg: 0, anchorX: 0, anchorY: 0 }
const emitter = { ...newParticleEmitterLayer(), id: 'child', transform }

function burst(parameters: ParticleNodeParameters): ParticleSimulationSource {
  const source = createParticleSimulation('emission-fixture')
  return { ...source, settings: { ...source.settings, stepHz: 10, durationSeconds: 1 },
    asset: { ...source.asset, topology: { ...source.asset.topology, nodes: source.asset.topology.nodes.map(node =>
      node.id === 'emit' ? { ...node, kind: 'source.emitBurst' } : node) }, parameters: {
        ...source.asset.parameters, emit: { ...defaultParticleParameters('source.emitBurst', 2), count: 1, ...parameters },
        initialize: { velocity: [0.25, 0] }, gravity: { acceleration: [0, 0] },
      } } }
}

async function run(scene: ChronoScene, source: ParticleSimulationSource, tick: number) {
  const budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 })
  const env = new ParticleSceneEnvironment(scene, emitter.id, source, budget)
  try {
    await env.prepare()
    const runtime = new ParticleSimulationRuntime(new ParticleProgramCompiler().compile(source), env, budget)
    try { return { birth: runtime.getFrame(), frame: runtime.advanceToTick(tick) } }
    finally { runtime.dispose() }
  } finally { env.dispose(); expect(budget.getSnapshot().chargedBytes).toBe(0) }
}

describe('particle emission authoring sources', () => {
  it('keeps the birth barycentric coordinate on moving geometry or integrates independently in Free mode', async () => {
    const mesh = { ...newStructuredGridMesh2DLayer(), id: 'surface', transform }
    const scene: ChronoScene = { ...emptyScene(), layers: [mesh, emitter], timelines: [{
      id: 'move', durationMs: 1000, autoplay: true, loop: false, tracks: [{ target: 'layers.surface.transform.x',
        keyframes: [{ id: 'start', timeMs: 0, value: 0, easing: { type: 'linear' } },
          { id: 'end', timeMs: 1000, value: 100, easing: { type: 'linear' } }] }],
    }] }
    for (const boundary of ['fill', 'outline'] as const) {
      const parameters = { shape: 'path' as const, sourceLayerId: mesh.id, boundary }
      const follow = await run(scene, burst({ ...parameters, followSurface: true, position: [10, 0] }), 5)
      const free = await run(scene, burst(parameters), 5)
      expect(follow.birth.particles[0].position).toEqual(free.birth.particles[0].position)
      expect(follow.frame.particles[0].position[0] - follow.birth.particles[0].position[0]).toBeCloseTo(0.5)
      expect(free.frame.particles[0].position[0] - free.birth.particles[0].position[0]).toBeCloseTo(0.125)
      expect(follow.frame.particles[0].velocity[0]).toBeCloseTo(1)
    }
  })

  it('follows an applied Mesh2D clip through the complete runtime at its interpolated pose', async () => {
    const base = { ...newStructuredGridMesh2DLayer(), id: 'baked-surface', transform,
      mesh2d: new StructuredGridMesh2DGenerator().generate({ width: 100, height: 100, columns: 1, rows: 1 }) }
    const geometry = base.mesh2d.geometry
    const clip = new MeshDeformationClip({
      topologyHash: geometry.topology.topologyHash,
      vertexCount: geometry.topology.vertexIds.length,
      componentCount: 2,
      sampleTimesMs: Float64Array.from([0, 1000]),
      positions: Float32Array.from([
        ...geometry.positions,
        ...geometry.positions.map((value, index) => index % 2 ? value + 20 : 2 * value),
      ]),
    })
    const bytes = new MeshDeformationBinaryCodec().encode(clip)
    const mesh = setMesh2DDeformation(base, 'deformed-clip')
    const scene: ChronoScene = { ...emptyScene(), layers: [mesh, emitter], assets: [{
      id: 'deformed-clip', name: 'Interpolated surface', type: 'meshDeformation',
      url: `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`,
    }] }
    try {
      const state = await run(scene, burst({ shape: 'path', sourceLayerId: mesh.id, boundary: 'fill', followSurface: true }), 5)
      const birth = state.birth.particles[0], follow = state.frame.particles[0]
      // At 500 ms each vertex is at (1.5x, y + 10 px). The same
      // barycentric weights commute with that affine map in world metres.
      expect(follow.particleId).toBe(birth.particleId)
      expect(follow.position[0]).toBeCloseTo(1.5 * birth.position[0], 12)
      expect(follow.position[1]).toBeCloseTo(birth.position[1] + 0.1, 12)
    } finally { meshDeformationAssetService.clearIdle() }
  })

  it('evaluates the same triangle after vertex movement and rejects changed connectivity', () => {
    const layer = { ...newStructuredGridMesh2DLayer(), mesh2d: new StructuredGridMesh2DGenerator().generate({ width: 100, height: 100, columns: 1, rows: 1 }) }
    const budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 }), adapter = new ParticleLayerGeometry(budget)
    try {
      const at = adapter.bindFill(layer, 0.125, 0.5), geometry = layer.mesh2d.geometry
      expect(at(layer)).toEqual({ x: 50, y: 25 })
      const positions = [...geometry.positions]; positions[6] += 40; positions[7] += 20
      expect(at({ ...layer, mesh2d: { ...layer.mesh2d, geometry: { ...geometry, positions } } })).toEqual({ x: 60, y: 30 })
      const topology = { ...geometry.topology, vertexIds: ['a', 'b', 'c', 'd'] }
      expect(() => at({ ...layer, mesh2d: { ...layer.mesh2d, geometry: { ...geometry,
        topology: { ...topology, topologyHash: new Mesh2DTopologyHasher().hash(topology) } } } })).toThrow(/topology changed/)
    } finally { adapter.dispose() }
  })

  it('uses an editor Point Helper in composition metres and fails an explicitly lost helper', async () => {
    const source = burst({ shape: 'pointHelper', pointHelperId: 'point-a' })
    const scene: ChronoScene = { ...emptyScene(), layers: [emitter], editorGuides: {
      version: 1, guides: [], helpers: [{ id: 'point-a', kind: 'point', points: [{ x: 130, y: 60 }] }],
    } }
    expect((await run(scene, source, 0)).frame.particles[0].position).toEqual([1.3, 0.6])
    const moved = { ...scene, editorGuides: { ...scene.editorGuides!, helpers: [{ id: 'point-a', kind: 'point' as const, points: [{ x: 150, y: 60 }] }] } }
    expect(particleSceneDependencyHash(moved, source, emitter.id)).not.toBe(particleSceneDependencyHash(scene, source, emitter.id))
    expect(() => particleSceneDependencyHash({ ...scene, editorGuides: undefined }, source, emitter.id)).toThrow(/Point Helper is missing/)
  })

  it('emits from a real open edge and rejects its interior or a deleted geometry source', async () => {
    const line = { ...newLineLayer(), id: 'open-path', transform }
    const scene = { ...emptyScene(), layers: [line, emitter] }
    const geometry = { shape: 'path' as const, sourceLayerId: line.id }
    const emitted = await run(scene, burst({ ...geometry, boundary: 'outline' }), 0)
    const [x, y] = emitted.frame.particles[0].position
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x).toBeLessThanOrEqual(1.6)
    expect(y).toBe(0)
    await expect(run(scene, burst({ ...geometry, boundary: 'fill' }), 0)).rejects.toThrow(/closed material contours/)
    expect(() => particleSceneDependencyHash({ ...scene, layers: [emitter] }, burst(geometry), emitter.id)).toThrow(/source object is missing/)
  })

  it('holds a native editable Spline edge and rejects replacement edge identities with the same shape', () => {
    const source = pathDefinitionToSpline({ closed: false, commands: [
      { type: 'M', x: 0, y: 0 }, { type: 'L', x: 100, y: 0 },
    ] }, 'nonzero')
    const layer = newSplineLayerFromData(source)
    const replacement = remapSplineData(source, undefined, true).data
    const budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 }), outline = new ParticleSplineOutline(budget)
    try {
      const at = outline.bind(layer, Matrix2D.identity(), 0.25)
      expect(at(layer)).toEqual({ x: 25, y: 0 })
      expect(at({ ...layer, spline: translateSplineData(source, 30, 20) })).toEqual({ x: 55, y: 20 })
      expect(() => at({ ...layer, spline: replacement })).toThrow(/topology changed/)
    } finally { outline.dispose(); expect(budget.getSnapshot().chargedBytes).toBe(0) }
  })

  it('weights spline birth segments by affine world length before attaching', () => {
    const source = pathDefinitionToSpline({ closed: false, commands: [
      { type: 'M', x: 0, y: 0 }, { type: 'L', x: 100, y: 0 }, { type: 'L', x: 100, y: 100 },
    ] }, 'nonzero')
    const layer = newSplineLayerFromData(source), budget = new ResourceBudget({ maxBytes: 64 * 1024 ** 2 })
    const outline = new ParticleSplineOutline(budget)
    try {
      // A 2× x scale changes the segment lengths to 200 px and 100 px.
      // Half the total world length is 150 px, at x = 75 on the first local segment.
      const at = outline.bind(layer, Matrix2D.scale(2, 1), 0.5)
      expect(at(layer)).toEqual({ x: 75, y: 0 })
    } finally { outline.dispose(); expect(budget.getSnapshot().chargedBytes).toBe(0) }
  })

  it('follows the same Bézier parameter through a Timeline handle edit that changes tessellation', async () => {
    const spline = pathDefinitionToSpline({ closed: false, commands: [{ type: 'M', x: 0, y: 0 },
      { type: 'C', x1: 100 / 3, y1: 0, x2: 200 / 3, y2: 0, x: 100, y: 0 }] }, 'nonzero')
    const layer = { ...newSplineLayerFromData(spline), id: 'animated-curve', transform }
    const handle = Object.values(spline.handles).find(handle => handle.kind === 'out')!
    const halfPose = { ...spline, handles: { ...spline.handles, [handle.id]: { ...handle, y: 40 } } }
    const sampleCount = (pose: typeof spline) => flattenPathContours(splineToPathDefinition(pose), 0.25, 2048, 64)[0].points.length
    expect(sampleCount(spline)).toBe(2)
    expect(sampleCount(halfPose)).toBeGreaterThan(2)
    const scene: ChronoScene = { ...emptyScene(), layers: [layer, emitter], timelines: [{
      id: 'curvature', durationMs: 1000, autoplay: true, loop: false, tracks: [{ target: `layers.${layer.id}.spline.handles.${handle.id}.y`,
        keyframes: [{ id: 'start', timeMs: 0, value: 0, easing: { type: 'linear' } },
          { id: 'end', timeMs: 1000, value: 80, easing: { type: 'linear' } }] }],
    }] }
    const settings = { shape: 'path' as const, sourceLayerId: layer.id, boundary: 'outline' as const }
    const follow = await run(scene, burst({ ...settings, followSurface: true }), 5)
    const free = await run(scene, burst(settings), 5)
    const [t, y] = follow.birth.particles[0].position
    // x(t) = 100t px. The animated outgoing handle gives y(t) = 3(1−t)²t·40 px at 0.5 s.
    expect(t).toBeGreaterThan(0)
    expect(t).toBeLessThan(1)
    expect(y).toBe(0)
    expect(free.birth.particles[0].position[0]).toBeCloseTo(t, 12)
    expect(follow.frame.particles[0].position[0]).toBeCloseTo(t, 12)
    expect(follow.frame.particles[0].position[1]).toBeCloseTo(1.2 * (1 - t) ** 2 * t, 12)
    expect(free.frame.particles[0].position[1]).toBe(0)
  })

  it('uses an applied stable source ID and spawns from the original impact after an exact delay', async () => {
    const scene = particle2DFixture(1), parent = scene.layers[1]
    const budget = new ResourceBudget({ maxBytes: 128 * 1024 ** 2 }), recipe = createParticleBakeRecipe(scene, parent, 0, 10, 1024 * 1024)
    const preview = await new ParticleBakeAdapter(scene, budget).prepare(recipe, { signal: new AbortController().signal, reportProgress: () => {} })
    try {
      const url = preview.withEncodedBytes(bytes => `data:application/octet-stream;base64,${Buffer.from(bytes).toString('base64')}`)
      const applied = makeApplyParticleBakeCmd(recipe, { id: 'recording', name: 'Applied', type: 'particlePlayback', url }, 'accepted').execute(scene)
      const child: ChronoScene = { ...applied, layers: [...applied.layers, emitter] }
      const impact = preview.clip.frame(5)!.hits[0]
      const params: ParticleNodeParameters = { shape: 'recordedParticle', recordingLayerId: parent.id, recordingParticleId: impact.particleId }
      const delayed = await run(child, burst({ ...params, recordingEventId: impact.eventId, timeSeconds: 0.05 }), 5)
      const birth = delayed.frame.events.find(event => event.type === 'birth')!
      expect(birth.timeSeconds).toBeCloseTo(0.5)
      expect(birth.sourceEventId).toBe(impact.eventId)
      expect(birth.position).toEqual(impact.point)
      const held = await run(child, burst({ ...params, timeSeconds: 0.59 }), 6)
      expect(held.frame.events[0].position).toEqual(preview.clip.frame(5)!.particles[0].position)
      const dead = await run(child, burst({ ...params, timeSeconds: 1 }), 10)
      expect(dead.frame.particles).toEqual([])
    } finally { preview.release(); particlePlaybackAssetService.clearIdle() }
  })
})
