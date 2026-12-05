import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '@/lib/defaults'
import { makeCreatePhysicsRopeCmd, makeUpdatePhysicsRopeCmd, makeApplyPhysicsRopeBakeCmd,
  makeClearPhysicsRopeBakeCmd, makeRemovePhysicsRopeCmd } from '@/lib/editor/physics/ropeCommands'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { Mesh2DTopologyValidator } from '@/lib/geometry/mesh2d'
import { MeshDeformationBinaryCodec, resolveMesh2DDeformation } from '@/lib/mesh2d'
import type { Asset, ChronoScene } from '@/lib/types'
import type { PhysicsRopeAuthoring } from '@/lib/types/physics'
import { compilePhysicsRopeBake, isPhysicsRopeBakeCurrent, preparePhysicsRopeBake } from './PhysicsRopeBake'
import { simulatePhysicsRope } from './RopeSimulation'

/** Draw an 80 px rope in an empty explicit Physics Scene. The root anchors
 * and world timings make the expected analytic samples independent of UI. */
function createFixture() {
  const scene: ChronoScene = { ...emptyScene(), layers: [], timelines: [
    { id: 'rope-timeline', durationMs: 1000, loop: false, autoplay: false, layerIds: [], tracks: [] },
  ], physics: { schemaVersion: 1, rigidBakes: [], world: { schemaVersion: 1, id: 'world', bodies: [],
    settings: { timelineId: 'rope-timeline', durationMs: 1000, stepHz: 120, sampleFps: 30, startTimeMs: 0,
      pixelsPerMeter: 100, gravityX: 0, gravityY: 9.81 } } } }
  const command = makeCreatePhysicsRopeCmd({ x: 100, y: 40 }, { x: 180, y: 40 }, { ropeId: 'rope', layerId: 'ribbon' })
  const source = command.execute(scene)
  const rope = source.physics!.world!.ropes![0]
  return { scene, command, source, rope }
}

/** A ribbon has consecutive plus/minus X/Y vertices around each node. */
function center(positions: ArrayLike<number>, offset: number) {
  return { x: (positions[offset] + positions[offset + 2]) / 2, y: (positions[offset + 1] + positions[offset + 3]) / 2 }
}

describe('Physics Scene Rope bake', () => {
  it('creates stable ordinary artwork and agrees with free-flight semi-implicit gravity', async () => {
    const { scene, command, source, rope } = createFixture()
    expect(command.undo(source)).toBe(scene)
    expect(source.timelines[0].layerIds).toEqual(['ribbon'])
    const geometry = source.layers[0].mesh2d!.geometry
    expect(new Mesh2DTopologyValidator().validate(geometry).valid).toBe(true)
    expect(center(geometry.positions, 0)).toEqual({ x: 100, y: 40 })
    const free: PhysicsRopeAuthoring = { ...rope, dampingPerSecond: 0, startPin: { kind: 'free' } }
    const updated = makeUpdatePhysicsRopeCmd(free).execute(source)
    const recipe = compilePhysicsRopeBake(updated, rope.id)
    const result = await simulatePhysicsRope(recipe)
    const start = center(result.positions, 0)
    const verticesPerFrame = 4 * (rope.segments + 1)
    const end = center(result.positions, 30 * verticesPerFrame)
    expect(start).toEqual({ x: 100, y: 40 })
    expect(end.x).toBeCloseTo(100, 5)
    // x(n) = x(0) + g h² n(n+1)/2, with h=1/120 s, n=120 and 100 px/m.
    expect(end.y).toBeCloseTo(40 + 9.81 * 121 * 100 / 240, 4)
    expect(result.maxStretchErrorMeters).toBeLessThan(1e-9)
    expect(parseSceneJson(JSON.stringify(updated), true).physics?.world?.ropes).toEqual([free])
  })

  it('preserves a fixed endpoint, follows a linked layer from native keys, and respects linked Ground', async () => {
    const { source, rope } = createFixture()
    const pin = { ...newRectLayer(), id: 'pin', transform: { ...source.layers[0].transform, x: 180, y: 40 } }
    const timeline = { ...source.timelines[0], tracks: [{ target: 'layers.pin.transform.x', label: 'Anchor X',
      keyframes: [{ id: 'a', timeMs: 0, value: 180, easing: { type: 'linear' as const } },
        { id: 'b', timeMs: 1000, value: 160, easing: { type: 'linear' as const } }] }] }
    const next = makeUpdatePhysicsRopeCmd({ ...rope, endPin: { kind: 'layer', layerId: pin.id } }).execute({
      ...source, layers: [...source.layers, pin], timelines: [timeline],
    })
    const scene: ChronoScene = { ...next, editorGuides: { version: 1, guides: [], helpers: [
      { id: 'ground', kind: 'ground', points: [{ x: 80, y: 65 }, { x: 220, y: 92 }] },
    ] }, physics: { ...next.physics!, world: { ...next.physics!.world!, helperIds: ['ground'] } } }
    const recipe = compilePhysicsRopeBake(scene, rope.id)
    const result = await simulatePhysicsRope(recipe)
    const stride = 4 * (rope.segments + 1)
    for (let i = 0; i <= 30; i++) {
      expect(center(result.positions, i * stride)).toEqual({ x: 100, y: 40 })
      expect(center(result.positions, i * stride + stride - 4).x).toBeCloseTo(180 - 20 * i / 30, 4)
    }
    expect(result.maxPenetrationMeters).toBeLessThan(1e-8)
    expect(result.maxStretchErrorMeters).toBeLessThan(.025)
    const centerNode = center(result.positions, 30 * stride + 4 * 8)
    expect(centerNode.y).toBeGreaterThan(55)
    expect(centerNode.y).toBeLessThanOrEqual(62.00001)
  })

  it('bakes one atomic binary binding with stale-source checks and real playback after reopening', async () => {
    const { source, rope } = createFixture()
    const recipe = compilePhysicsRopeBake(source, rope.id)
    const preview = await preparePhysicsRopeBake(recipe, { signal: new AbortController().signal, reportProgress() {} })
    try {
      expect(preview.report.sampleCount).toBe(31)
      expect(preview.report.sourceRecipeHash).toBe(recipe.source.revision)
      const bytes = preview.withEncodedBytes(encoded => encoded.slice(0))
      const clip = new MeshDeformationBinaryCodec().decode(bytes)
      const asset: Asset = { id: 'ropemotion', name: 'rope.chmd2d', type: 'meshDeformation',
        url: 'data:application/x-chorono-mesh-deformation;base64,' + Buffer.from(bytes).toString('base64'),
        storage: { mode: 'embedded' } }
      const command = makeApplyPhysicsRopeBakeCmd(recipe, asset)
      const edited = makeUpdatePhysicsRopeCmd({ ...rope, iterations: rope.iterations + 1 }).execute(source)
      expect(isPhysicsRopeBakeCurrent(edited, recipe)).toBe(false)
      expect(() => command.execute(edited)).toThrow(/source changed/)
      const baked = command.execute(source)
      expect(baked.layers[0].mesh2d?.deformation?.sourceRecipeHash).toBe(clip.sourceRecipeHash)
      expect(isPhysicsRopeBakeCurrent(baked, recipe)).toBe(true)
      const reopened = parseSceneJson(JSON.stringify(baked), true)
      expect(reopened.physics?.world?.ropes).toEqual(source.physics?.world?.ropes)
      expect(reopened.assets[0].type).toBe('meshDeformation')
      expect(resolveMesh2DDeformation(reopened.layers[0], clip, 900).status).toBe('playing')
      expect(resolveMesh2DDeformation(reopened.layers[0], clip, 100).positions).toEqual(clip.samplePositions(100))
      const clear = makeClearPhysicsRopeBakeCmd(rope.id)
      const cleared = clear.execute(baked)
      expect(cleared.layers[0].mesh2d?.deformation).toBeUndefined()
      expect(clear.undo(cleared)).toBe(baked)
      const remove = makeRemovePhysicsRopeCmd(rope.id).execute(baked)
      expect(remove.layers).toBe(baked.layers)
      expect(remove.physics?.world?.ropes).toEqual([])
      expect(command.undo(baked)).toBe(source)
    } finally { preview.release() }
  })
})
