import { describe, expect, it } from 'vitest'
import { emptyScene, newRectLayer } from '../../defaults'
import { newStructuredGridMesh2DLayer } from '../../registry/definitions/mesh2d/Mesh2DDefinition'
import { Matrix2D } from '../../geometry/Matrix2D'
import type { Mesh2DGeometry } from '../../types/mesh2d'
import { parseSceneJson } from '../../format/scene/SceneJsonConverter'
import { projectModifierLayer } from '../../modifiers'
import { makeBakeModifierStackCmd, prepareAddModifier } from '../../editor/modifiers/commands'
import { makeCloneForestCmd } from '../../editor/commands-clone-forest'
import { AssetIndex } from '../../asset/AssetIndex'
import { surfaceMaskGeometryKey } from './codec'
import { dynamicMeshSourceKey } from './dynamicBake'
import { makeApplyDynamicMeshCommand } from './dynamicCommands'
import { DYNAMIC_MESH_MODIFIER, dynamicMeshBindings, dynamicMeshPixels, makeDynamicMeshAsset, readDynamicMeshAsset, type DynamicMeshClip } from './dynamicMask'
import { encodeDynamicContactFrame, rasterizeDynamicContact } from './dynamicRaster'
import { dynamicContactSchedule } from './dynamicContactSchedule'
import { heldParticlePlaybackTick } from '../../particles/playback/ParticlePlaybackClip'

const triangle: Mesh2DGeometry = {
  positions: [0, 0, 8, 0, 0, 8], uvs: [0, 0, 1, 0, 0, 1],
  topology: { schemaVersion: 1, topologyHash: 'tri', vertexIds: ['a', 'b', 'c'], triangleIndices: [0, 1, 2] },
}
const recipe = { targets: [{ layerId: 'writer' }, { layerId: 'writer2' }], startMs: 0, endMs: 100, resolution: 128 } as const
const clip: DynamicMeshClip = { version: 2, recipe, geometryKey: '0123456789abcdef', sourceKey: 'fedcba9876543210',
  frames: [{ timeMs: 10, runs: [3, 2, 128] }, { timeMs: 50, runs: [3, 1, 255] }],
}

describe('Dynamic Mesh contact map', () => {
  it('samples actual translated triangle interiors, clipping outside the geometry', () => {
    const coverage = new Uint8Array(16), previous = new Uint8Array(16)
    const contact = (x: number, y: number) => x < 14 && y < 25 ? 128 : 0
    rasterizeDynamicContact(4, coverage, triangle, triangle.positions, Matrix2D.translation(10, 20), contact, () => {})
    // Atlas centers map to X=11,13,15,17 and Y=21,23,25,27. Only the first two of each hit.
    expect(Array.from(coverage)).toEqual([128, 128, 0, 0, 128, 128, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    rasterizeDynamicContact(4, coverage, triangle, triangle.positions, Matrix2D.identity(), () => 80, () => {})
    expect(coverage[0]).toBe(128)
    expect(coverage[15]).toBe(0)
    expect(encodeDynamicContactFrame(previous, coverage).slice(0, 3)).toEqual([0, 2, 128])
    expect(encodeDynamicContactFrame(previous, coverage)).toEqual([])
  })

  it('includes contacts between object samples at recorded 120 Hz and 240 Hz ticks', () => {
    const cadences = [{ origin: 0, stepHz: 120, first: 0, last: 2 }, undefined, { origin: 0, stepHz: 240, first: 0, last: 4 }]
    const samples = Array.from(dynamicContactSchedule(0, 1000 / 60, cadences))
    expect(samples.map(sample => sample.regular)).toEqual([true, false, false, false, true])
    expect(samples.map(sample => sample.targets)).toEqual([[0, 2], [2], [0, 2], [2], [0, 2]])
    expect(samples.map(sample => heldParticlePlaybackTick(sample.timeMs, 0, 240))).toEqual([0, 1, 2, 3, 4])
    expect(heldParticlePlaybackTick(samples[1].timeMs - 1e-6, 0, 240)).toBe(0)

    // At the evaluated pose texel centers (2,2) and (6,2) project to
    // composition (39,24) and (39,32). Each recording hits only at tick 1.
    const world = Matrix2D.translation(40, 20).rotate(90).scale(2, .5)
    const evaluated = [0, 0, 16, 0, 0, 16]
    const coverage = new Uint8Array(16)
    for (const { timeMs, targets } of samples) {
      const first = targets.includes(2) && heldParticlePlaybackTick(timeMs, 0, 240) === 1
      const second = targets.includes(0) && heldParticlePlaybackTick(timeMs, 0, 120) === 1
      rasterizeDynamicContact(4, coverage, triangle, evaluated, world,
        (x, y) => Math.abs(x - 39) < .1 && (first && Math.abs(y - 24) < .1 || second && Math.abs(y - 32) < .1) ? 255 : 0, () => {})
    }
    expect(Array.from(coverage)).toEqual([255, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    const shifted = Array.from(dynamicContactSchedule(12, 19, [{ origin: 3, stepHz: 120, first: 1, last: 2 }]))
    expect(shifted.map(sample => sample.timeMs)).toEqual([12, 19])
  })

  it('stores progressive alpha and resets accurately on backward seek', () => {
    const decoded = readDynamicMeshAsset(makeDynamicMeshAsset('mask', 'Contact', clip))
    const grayscale = (index: number, time: number) => dynamicMeshPixels(decoded, time, true)[index * 4]
    expect(grayscale(3, 0)).toBe(255)
    expect(grayscale(3, 50)).toBe(0)
    expect(grayscale(4, 50)).toBe(127)
    expect(grayscale(3, 10)).toBe(127)
    expect(grayscale(3, 0)).toBe(255)
    expect(() => makeDynamicMeshAsset('invalid', 'Contact', { ...clip,
      frames: [...clip.frames, { timeMs: 60, runs: [3, 1, 40] }],
    })).toThrow(/increase/)
  })

  it('attaches per-stage, reopens, replaces its own prior map and undoes in one edit', () => {
    const receiver = { ...newStructuredGridMesh2DLayer(), id: 'receiver' }
    const scene = { ...emptyScene(), layers: [receiver, { ...newRectLayer(), id: 'writer' }, { ...newRectLayer(), id: 'writer2' }] }
    const add = prepareAddModifier(scene, receiver.id, DYNAMIC_MESH_MODIFIER, undefined, recipe)
    const configured = add.command.execute(scene)
    const request = { layerId: receiver.id, modifierId: add.modifierId }
    const baked = { ...clip, geometryKey: surfaceMaskGeometryKey(receiver.mesh2d!.geometry), sourceKey: dynamicMeshSourceKey(configured, request) }
    const cmd = makeApplyDynamicMeshCommand(configured, request, 'contact', baked)
    const applied = cmd.execute(configured)
    expect(cmd.undo(applied)).toBe(configured)
    expect(dynamicMeshSourceKey(applied, request)).toBe(baked.sourceKey)
    const reopened = parseSceneJson(JSON.stringify(applied), true)
    expect(projectModifierLayer(reopened.layers[0]).mesh2d!.dynamicMasks?.[0].assetId).toBe('contact')
    expect(readDynamicMeshAsset(reopened.assets[0])).toEqual(baked)
    const replace = makeApplyDynamicMeshCommand(reopened, request, 'another', baked)
    expect(replace.execute(reopened).assets.map(asset => asset.id)).toEqual(['another'])
    const moved = { ...configured, layers: configured.layers.map(layer => layer.id !== 'writer' ? layer : { ...layer, transform: { ...layer.transform, x: 80 } }) }
    expect(() => makeApplyDynamicMeshCommand(moved, request, 'stale', baked)).toThrow(/changed/)
  })
  it('remaps copied targets and keeps the shared baked map and textures after collapsing the stack', () => {
    const receiver = { ...newStructuredGridMesh2DLayer(), id: 'receiver' }
    const scene = {
      ...emptyScene(),
      layers: [receiver, { ...newRectLayer(), id: 'writer' }, { ...newRectLayer(), id: 'writer2' }],
      assets: ['pattern', 'texture-a', 'texture-b'].map(id => ({ id, type: 'image' as const, name: id, url: 'data:image/png;base64,AA==' })),
    }
    const settings = { ...recipe, targets: [{ layerId: 'writer', maskAssetId: 'pattern' }, { layerId: 'writer2' }],
      textureAId: 'texture-a', textureBId: 'texture-b' }
    const add = prepareAddModifier(scene, receiver.id, DYNAMIC_MESH_MODIFIER, undefined, settings)
    const configured = add.command.execute(scene)
    const request = { layerId: receiver.id, modifierId: add.modifierId }
    const baked = { ...clip, geometryKey: surfaceMaskGeometryKey(receiver.mesh2d!.geometry), sourceKey: dynamicMeshSourceKey(configured, request) }
    const applied = makeApplyDynamicMeshCommand(configured, request, 'contact', baked).execute(configured)
    const collapsed = makeBakeModifierStackCmd(applied, receiver.id).execute(applied)
    for (const source of [applied, collapsed]) {
      const copy = makeCloneForestCmd(source, { sourceIds: [receiver.id, 'writer'] })
      const cloned = copy.execute(source)
      const copyId = copy.idMaps[0].receiver
      const reopened = parseSceneJson(JSON.stringify(cloned), true)
      const included = reopened.layers.find(layer => layer.id === copyId)!
      expect(dynamicMeshBindings(included)[0]).toMatchObject({
        assetId: 'contact', recipe: { targets: [{ layerId: copy.idMaps[0].writer, maskAssetId: 'pattern' }, { layerId: 'writer2' }] },
      })
      const index = new AssetIndex()
      index.build(reopened.layers)
      for (const asset of ['contact', 'pattern', 'texture-a', 'texture-b']) {
        expect(index.getLayerIds(asset).sort()).toEqual([receiver.id, copyId].sort())
      }
    }
  })

})
