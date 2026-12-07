import { describe, expect, it } from 'vitest'
import { DEFAULT_TRANSFORM, emptyScene, newRectLayer } from '@/lib/defaults'
import { makeAddPhysicsClothCmd, makeApplyPhysicsClothBakeCmd, makeClearPhysicsClothBakeCmd,
  makeSetPhysicsClothPinsCmd, makeUpdatePhysicsClothCmd } from '@/lib/editor/physics/clothCommands'
import { parseSceneJson } from '@/lib/format/scene/SceneJsonConverter'
import { StructuredGridMesh2DGenerator } from '@/lib/geometry/mesh2d'
import { MeshDeformationBinaryCodec, resolveMesh2DDeformation, setMesh2DTexture } from '@/lib/mesh2d'
import type { Asset, ChronoScene, Layer } from '@/lib/types'
import { compilePhysicsClothBake, isPhysicsClothBakeCurrent, preparePhysicsClothBake } from './PhysicsClothBake'
import { simulatePhysicsCloth } from './ClothSimulation'

/** The 2×2 cloth's local vertices have x=0,50,100 and y=0,40,80. */
function fixture() {
  const mesh: Layer = setMesh2DTexture({ id: 'fabric', name: 'Fabric', type: 'mesh2d', mode: '2danimation',
    transform: { ...DEFAULT_TRANSFORM, x: 0, y: 0 }, opacity: 1,
    mesh2d: new StructuredGridMesh2DGenerator().generate({ width: 100, height: 80, columns: 2, rows: 2 }),
  }, 'fibers')
  const scene: ChronoScene = { ...emptyScene(), layers: [mesh], assets: [
    { id: 'fibers', name: 'Fabric UV', type: 'image', width: 64, height: 64, url: 'data:image/png;base64,AA==' },
  ], timelines: [
    { id: 'cloth-timeline', durationMs: 1000, loop: false, autoplay: false, tracks: [], layerIds: [] },
  ], physics: { schemaVersion: 1, rigidBakes: [], world: { schemaVersion: 1, id: 'cloth-world', bodies: [],
    settings: { timelineId: 'cloth-timeline', durationMs: 1000, startTimeMs: 0, stepHz: 120, sampleFps: 30,
      pixelsPerMeter: 100, gravityX: 0, gravityY: 9.81 } } } }
  const command = makeAddPhysicsClothCmd(mesh.id, 'cloth')
  const source = command.execute(scene)
  return { mesh, scene, source, command }
}

describe('Physics Scene Cloth authoring', () => {
  it('preserves mesh, UVs and stable pins. Unpinned fabric falls by the independent fixed-step distance', async () => {
    const { mesh, scene, source, command } = fixture()
    expect(command.undo(source)).toBe(scene)
    expect(source.layers[0].mesh2d?.geometry).toBe(mesh.mesh2d?.geometry)
    expect(source.layers[0].mesh2d?.appearance).toBe(mesh.mesh2d?.appearance)
    expect(source.timelines[0].layerIds).toEqual(['fabric'])
    expect(source.layers[0].mesh2d?.pins?.vertexIds).toEqual(['grid:0:0', 'grid:0:2'])
    const pins = makeSetPhysicsClothPinsCmd('cloth', 'none')
    const free = pins.execute(source)
    expect(pins.undo(free)).toBe(source)
    const cloth = free.physics!.world!.cloths![0]
    const start = makeUpdatePhysicsClothCmd({ ...cloth, dampingPerSecond: 0 }).execute(free)
    const recipe = compilePhysicsClothBake(start, 'cloth')
    const output = await simulatePhysicsCloth(recipe)
    const length = recipe.geometry.positions.length
    const fall = 9.81 * 121 * 100 / 240
    for (let i = 0; i < length; i += 2) {
      expect(output.positions[30 * length + i]).toBeCloseTo(recipe.geometry.positions[i], 5)
      expect(output.positions[30 * length + i + 1]).toBeCloseTo(recipe.geometry.positions[i + 1] + fall, 4)
    }
    expect(output.maxStretchErrorMeters).toBeLessThan(1e-9)
    expect(output.peakInvertedTriangleCount).toBe(0)
  })

  it('moves each pin by the same target anchor displacement, refreshes on edits and reopens its binary', async () => {
    const { source } = fixture()
    const anchor = { ...newRectLayer(), id: 'anchor', transform: { ...DEFAULT_TRANSFORM, x: 300, y: 30, anchorX: 0, anchorY: 0 } }
    const timeline = { ...source.timelines[0], tracks: [{ target: 'layers.anchor.transform.x', label: 'Anchor',
      keyframes: [{ id: 'start', timeMs: 0, value: 300, easing: { type: 'linear' as const } },
        { id: 'end', timeMs: 1000, value: 315, easing: { type: 'linear' as const } }] }] }
    const cloth = source.physics!.world!.cloths![0]
    const input = makeUpdatePhysicsClothCmd({ ...cloth, pinTargetLayerId: anchor.id }).execute({
      ...source, layers: [...source.layers, anchor], timelines: [timeline],
    })
    const recipe = compilePhysicsClothBake(input, cloth.id)
    const preview = await preparePhysicsClothBake(recipe, { signal: new AbortController().signal, reportProgress() {} })
    try {
      const data = preview.withEncodedBytes(bytes => bytes.slice(0))
      const clip = new MeshDeformationBinaryCodec().decode(data)
      const pose = clip.samplePositions(1000)
      expect(pose[0]).toBeCloseTo(15, 5)
      expect(pose[4]).toBeCloseTo(115, 5)
      expect(pose[1]).toBe(0)
      expect(pose[5]).toBe(0)
      const asset: Asset = { id: 'cloth-deform', name: 'Cloth.chmd2d', type: 'meshDeformation',
        url: 'data:application/x-chorono-mesh-deformation;base64,' + Buffer.from(data).toString('base64') }
      const command = makeApplyPhysicsClothBakeCmd(recipe, asset)
      const revisedPins = makeSetPhysicsClothPinsCmd(cloth.id, 'topEdge').execute(input)
      expect(isPhysicsClothBakeCurrent(revisedPins, recipe)).toBe(false)
      expect(() => command.execute(revisedPins)).toThrow(/source changed/)
      const baked = command.execute(input)
      const reopened = parseSceneJson(JSON.stringify(baked), true)
      expect(reopened.layers[0].mesh2d?.geometry).toEqual(source.layers[0].mesh2d?.geometry)
      expect(reopened.layers[0].mesh2d?.appearance).toEqual(source.layers[0].mesh2d?.appearance)
      expect(reopened.physics?.world?.cloths).toEqual(input.physics?.world?.cloths)
      expect(resolveMesh2DDeformation(reopened.layers[0], clip, 500).status).toBe('playing')
      const clear = makeClearPhysicsClothBakeCmd(cloth.id)
      const cleared = clear.execute(baked)
      expect(cleared.layers[0].mesh2d?.deformation).toBeUndefined()
      expect(clear.undo(cleared)).toBe(baked)
      expect(command.undo(baked)).toBe(input)
    } finally { preview.release() }
  })
})
