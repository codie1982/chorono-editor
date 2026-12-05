import { describe, expect, it } from 'vitest'
import { emptyScene, newTimeline } from '../../defaults'
import { makeSetModifierSettingsCmd, makeToggleModifierCmd, prepareAddModifier } from '../../editor/modifiers/commands'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { StructuredGridMesh2DGenerator } from '../../geometry/mesh2d/StructuredGridMesh2DGenerator'
import { setMesh2DTexture, setMesh2DTextureTransform } from '../../mesh2d/Mesh2DAuthoring'
import { mesh2DTextureSourcePoint, resolveMesh2DTexturePlacement } from '../../mesh2d/Mesh2DTextureMapping'
import { newStructuredGridMesh2DLayer } from '../../registry/definitions/mesh2d/Mesh2DDefinition'
import { Mesh2DGPUVertexConverter } from '../../render/gpu/mesh2d/Mesh2DGPUVertexConverter'
import { prepareRenderFrame } from '../../render/prepareRenderFrame'
import { prepareSetKey } from '../../timeline/authoring/setKey'
import { projectModifierLayer } from '..'
import { modifierParameterPath } from '../parameterAnimation'
import { MESH_UV_MAP_TYPE } from '../mesh/MeshUVMapModifier'

/** Adds UV Map through the real stack command to a 240×160 source without an image. */
function setup() {
  const mesh = new StructuredGridMesh2DGenerator().generate({ width: 240, height: 160, columns: 1, rows: 1 })
  const layer = { ...newStructuredGridMesh2DLayer(), id: 'uv-mesh', mesh2d: mesh }
  const scene = { ...emptyScene(), layers: [layer] }
  const plan = prepareAddModifier(scene, layer.id, MESH_UV_MAP_TYPE)
  expect(plan.warning).toBeUndefined()
  return { layer, source: mesh.geometry, withMap: plan.command.execute(scene), id: plan.modifierId }
}

describe('Mesh UV Map modifier', () => {
  it('edits evaluated UVs in rest-local pixels with exact Undo/Redo and playback projection', () => {
    const { layer, source, withMap, id } = setup()
    expect(withMap.layers[0].mesh2d?.geometry).toEqual(source)
    const move = makeSetModifierSettingsCmd(withMap, layer.id, id, { offsetX: 24, offsetY: -16, scaleX: 2 })
    const mapped = move.execute(withMap)
    const actual = mapped.layers[0].mesh2d!.geometry
    expect(actual.positions).toEqual(source.positions)
    expect(actual.topology).toEqual(source.topology)
    // U = (u − .5 − 24/240) / 2 + .5, V = v − (−16)/160.
    expect(actual.uvs).toEqual(source.uvs.map((coordinate, index) => expect.closeTo(
      index % 2 === 0 ? .2 + coordinate / 2 : .1 + coordinate, 12,
    )))
    expect(move.undo(mapped)).toBe(withMap)
    expect(move.execute(withMap)).toBe(mapped)
    expect(makeToggleModifierCmd(mapped, layer.id, id, false).execute(mapped).layers[0].mesh2d?.geometry).toEqual(source)
    expect(() => makeSetModifierSettingsCmd(mapped, layer.id, id, { scaleY: 0 })).toThrow(/scaleY/)
    const loaded = parseSceneJson(JSON.stringify(mapped), true)
    expect(projectModifierLayer(loaded.layers[0]).mesh2d?.geometry).toEqual(actual)
  })

  it('persists repeated sampling without changing topology or affine UVs', () => {
    const { layer, withMap, id } = setup()
    const move = makeSetModifierSettingsCmd(withMap, layer.id, id, { offsetX: 120 }).execute(withMap)
    const tile = makeSetModifierSettingsCmd(move, layer.id, id, { tile: true })
    const tiled = tile.execute(move)
    const originalUVs = move.layers[0].mesh2d!.geometry.uvs
    expect(originalUVs[0]).toBe(-.5)
    expect(tiled.layers[0].mesh2d!.geometry).toMatchObject({
      textureWrap: 'repeat', uvs: originalUVs, topology: move.layers[0].mesh2d!.geometry.topology,
    })

    const portable = parseSceneJson(JSON.stringify(tiled), true)
    expect(projectModifierLayer(portable.layers[0]).mesh2d!.geometry.textureWrap).toBe('repeat')
    const noTile = makeSetModifierSettingsCmd(tiled, layer.id, id, { tile: false }).execute(tiled)
    expect(noTile.layers[0].mesh2d!.geometry).toEqual(move.layers[0].mesh2d!.geometry)
    expect(tile.undo(tiled)).toBe(move)
    expect(() => makeSetModifierSettingsCmd(tiled, layer.id, id, { tile: 'yes' })).toThrow(/Tile/)
  })

  it('samples an animated map through the ordinary frame pipeline without changing saved UVs', () => {
    const { layer, source, withMap, id } = setup()
    const timeline = newTimeline()
    let scene = { ...withMap, timelines: [timeline] }
    const offset = `layers.${layer.id}.${modifierParameterPath(id, 'offsetX')}`
    const flip = `layers.${layer.id}.${modifierParameterPath(id, 'flipX')}`
    for (const [timeMs, value] of [[0, 0], [800, 48]] as const) {
      const key = prepareSetKey(scene, { timelineId: timeline.id, timeMs, layerIds: [layer.id],
        keyset: 'selected', selectedTargets: new Set([offset, flip]),
        authoredValues: new Map<string, number | boolean>([[offset, value], [flip, value > 0]]) })
      expect(key.diagnostics).toEqual([])
      scene = key.command!.execute(scene)
    }
    const sample = (timeMs: number) => prepareRenderFrame(scene, timeMs).scene.layers[0].mesh2d!.geometry.uvs[0]
    expect(sample(0)).toBe(0)
    expect(sample(400)).toBeCloseTo(-.1, 12)
    expect(sample(800)).toBeCloseTo(1.2, 12)
    expect(scene.layers[0].mesh2d!.geometry.uvs).toEqual(source.uvs)
  })

  it('uses saved UVs for a subsequent image, composing legacy placement in Canvas and GPU', () => {
    const { layer, withMap, id } = setup()
    const mapped = makeSetModifierSettingsCmd(withMap, layer.id, id, { offsetX: 24 }).execute(withMap)
    const laterImage = setMesh2DTexture(setMesh2DTextureTransform(mapped.layers[0], { offsetY: 16 }), 'later-image')
    const geometry = laterImage.mesh2d!.geometry
    expect(laterImage.mesh2d?.appearance?.textureAssetId).toBe('later-image')
    expect(geometry.uvs).toEqual(mapped.layers[0].mesh2d?.geometry.uvs)
    const placement = resolveMesh2DTexturePlacement(geometry, 480, 320, laterImage.mesh2d?.appearance?.textureTransform)!
    const gpu = Mesh2DGPUVertexConverter.convert(geometry, geometry.positions, placement, 480, 320)!
    expect(gpu.triangleCount).toBe(2)
    geometry.topology.triangleIndices.forEach((vertexIndex, index) => {
      const u = withMap.layers[0].mesh2d!.geometry.uvs[vertexIndex * 2] - .1
      const v = withMap.layers[0].mesh2d!.geometry.uvs[vertexIndex * 2 + 1] - .1
      const canvasPoint = mesh2DTextureSourcePoint(geometry, vertexIndex, placement)
      expect(canvasPoint.x).toBeCloseTo(u * 480, 10)
      expect(canvasPoint.y).toBeCloseTo(v * 320, 10)
      expect(gpu.vertices[index * 4 + 2]).toBeCloseTo(u, 7)
      expect(gpu.vertices[index * 4 + 3]).toBeCloseTo(v, 7)
    })
  })
})
