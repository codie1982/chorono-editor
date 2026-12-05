import { describe, expect, it } from 'vitest'
import { assignModelUvTexture } from './assignModelUvTexture'
import { assignModelBaseColor } from './assignModelBaseColor'
import { linkModelBaseColorImage, linkModelTextureInput } from '../material/modelBaseColorGraph'
import { evaluateMaterialTextureGraph } from '../material/evaluateMaterialTextureGraph'
import { DEFAULT_MATERIAL_CHECKER, type MaterialGraph } from '../material/materialGraph'
import type { Asset } from '../../asset/types'
import { withModelContent } from '../content/modelContent'
import { bindActiveMeshBakes, bindModelTextureStack, modelExplicitBaseColorReady, modelTextureStackContext, modelTextureStackHasOutput } from './modelTextureStackBinding'
import { editImportedUv, importedUvChannels } from '../uv/importedUvChannels'
import type { ModelInventory } from '../content/types'
import { addPrimitive } from '../modeling/poly/primitiveSource'
import type { TextureBrushPreset } from './textureBrushPresets'
import { modelDefaults } from '../source/modelDefaults'
import { removeModelSceneObjects } from '../source/modelSceneDeletion'
import { assertModelTextureImages, assertModelTextureSets, assertTextureSetInventory, modelTextureAssetIds,
  modelTextureInputImage, modelTextureSet, remapModelTextureImages, withModelTextureInputImage, writeModelTextureSet, type ModelTextureSet } from './modelTextureSets'

/** Two slots borrow one material but use independent decoded mesh addresses. */
function doors() {
  const revision = 'a'.repeat(64), vector = { x: 0, y: 0, z: 0 }, scale = { x: 1, y: 1, z: 1 }
  const nodes = ['n0', 'n1'].map(id => ({
    id, parentId: null, name: id, kind: 'Mesh', position: vector, rotation: vector, scale, visible: true, materialIds: ['m0'],
  }))
  const inventory: ModelInventory = {
    revision, nodes, clips: [], materials: {},
    textures: [], textureColorSpaces: [],
    materialSlots: Object.fromEntries(nodes.map(({ id }) => [id, [{ id: 'p0', meshId: 'g0', materialId: 'm0' }]])),
    uvMeshes: Object.fromEntries(nodes.map(({ id }) => [id, [{ id: 'g0', vertexCount: 3, triangleCount: 1, uvSets: [0, 1] }]])),
  }
  const data = withModelContent(modelDefaults('doors'), inventory)
  const set = (id: string, nodeId: string, uvChannelId: string, image: string): ModelTextureSet => ({
    id: `texture_${id}`, assignment: { kind: 'imported', instanceId: 'primary', revision, nodeId, meshId: 'g0', slotId: 'p0' },
    uvChannelId, resolution: [2048, 1024], images: { map: image },
  })
  return { data, inventory, a: set('a', 'n0', 'uv_source0', 'copper'), b: set('b', 'n1', 'uv_source1', 'jade') }
}

describe('portable model Texture Sets', () => {
  it('retains multiple UV images per imported channel and remaps them on document import', () => {
    const { data, inventory } = doors()
    const content = data.content!
    const links = [{ tile: 1001, assetId: 'day' }, { tile: 1001, assetId: 'night' }, { tile: 1021, assetId: 'day' }]
    const edit = { kind: 'textures' as const, channelId: 'uv_source0', value: links }
    const result = editImportedUv(content.instances.primary, inventory, 'n0', 'g0', edit)
    const authored = { ...data, content: { ...content, instances: { primary: result.instance } } }
    expect(modelTextureAssetIds(authored)).toEqual(['day', 'night'])
    expect(modelTextureAssetIds(authored, false)).toEqual([])
    expect(() => assertModelTextureImages(authored, [{ id: 'day', type: 'image' } as Asset])).toThrow('missing project image')
    expect(() => editImportedUv(result.instance, inventory, 'n0', 'g0', { ...edit, value: [...links, links[0]] })).toThrow('UV texture links')
    const reopened = JSON.parse(JSON.stringify(authored)) as typeof authored
    const mapped = remapModelTextureImages(reopened, new Map([['day', 'new-day']]))
    const mesh = mapped.content!.instances.primary.meshUvs!.n0.g0
    expect(mesh.channels[0].textures).toEqual([{ tile: 1001, assetId: 'new-day' }, links[1], { tile: 1021, assetId: 'new-day' }])
    expect(mesh.channels[1].textures).toBeUndefined()
  })

  it('links and relinks independent assignments without editing UVs or their shared material', () => {
    const { data, inventory, a, b } = doors()
    const one = writeModelTextureSet(data, a.assignment, a)
    const two = writeModelTextureSet(one, b.assignment, b)
    const edit = writeModelTextureSet(two, a.assignment, { ...a, images: { ...a.images, map: 'scarlet' } })
    expect(edit.content).toBe(data.content)
    expect(modelTextureSet(edit, a.assignment)).toMatchObject({ id: a.id, images: { map: 'scarlet' } })
    expect(modelTextureSet(edit, b.assignment)).toBe(b)
    expect(modelTextureSet(two, a.assignment)).toBe(a)
    assertTextureSetInventory(two, a, inventory)
    assertTextureSetInventory(two, b, inventory)
    expect(modelTextureAssetIds(edit)).toEqual(['scarlet', 'jade'])
    expect(writeModelTextureSet(writeModelTextureSet(edit, a.assignment), b.assignment).textureSets).toBeUndefined()
    const remap = remapModelTextureImages(edit, new Map([['scarlet', 'red']]))
    expect(modelTextureSet(remap, a.assignment)).toEqual({ ...a, images: { map: 'red' } })
    expect(modelTextureAssetIds(remap)).toEqual(['red', 'jade'])
  })

  it('publishes/remaps a static Base Color override on one material assignment', () => {
    const { data, inventory, a, b } = doors()
    const source = writeModelTextureSet(data, b.assignment, b)
    const image: Asset = { id: 'photo', type: 'image', name: 'Photo', url: 'blob:photo', width: 32, height: 16 }
    const result = assignModelBaseColor(source, a.assignment, image, inventory, 'uv_source1')
    const linked = modelTextureSet(result, a.assignment)!
    expect(result.content).toBe(source.content)
    expect(modelTextureSet(result, b.assignment)).toBe(b)
    expect(linked).toMatchObject({ uvChannelId: 'uv_source1', resolution: [32, 16], baseColorAsset: image.id })
    expect(linked.baseColorDocument).toBeUndefined()
    expect(modelTextureInputImage(linked, 'map')).toBe(image.id)
    const sampler = bindModelTextureStack(linked, importedUvChannels(inventory.uvMeshes!.n0[0]),
      () => ({ naturalWidth: 32, naturalHeight: 16 } as HTMLImageElement))
    expect(modelExplicitBaseColorReady(sampler)).toBe(true)
    const reopened = JSON.parse(JSON.stringify(result)) as typeof result
    assertModelTextureImages(reopened, [image, { ...image, id: 'jade' }])
    const remapped = remapModelTextureImages(reopened, new Map([['photo', 'photo-copy']]))
    expect(modelTextureSet(remapped, a.assignment)?.baseColorAsset).toBe('photo-copy')
    const removed = assignModelBaseColor(result, a.assignment, undefined, inventory)
    expect(modelTextureAssetIds(removed)).toEqual(['jade'])
  })

  it('links project images through a typed shared graph without replacing other slots’ maps', () => {
    const { data, inventory, a, b } = doors()
    const graph: MaterialGraph = { version: 2, nodes: [{ id: 'checker', kind: 'checker', ...DEFAULT_MATERIAL_CHECKER }],
      links: [{ from: { node: 'checker', port: 'image' }, to: { node: 'output', port: 'map' } }] }
    const surface = { color: '#ffffff', roughness: .5, metalness: 0, opacity: 1, map: -1,
      normalMap: -1, roughnessMap: -1, metalnessMap: -1, graph }
    const instance = data.content!.instances.primary
    const source = { ...data, content: { ...data.content!, instances: {
      primary: { ...instance, materials: { m0: surface } },
    } } }
    const image: Asset = { id: 'linked', type: 'image', name: 'Linked', url: 'blob:linked', width: 32, height: 16 }
    const assigned = assignModelBaseColor(source, a.assignment, image, inventory, 'uv_source1')
    const linked = linkModelBaseColorImage(assigned, a.assignment, inventory)
    expect(linkModelBaseColorImage(linked, a.assignment, inventory)).toBe(linked)
    const saved = JSON.parse(JSON.stringify(linked)) as typeof linked
    const set = modelTextureSet(saved, a.assignment)!
    const savedGraph = saved.content!.instances.primary.materials.m0.graph!
    const graphInput = savedGraph.links.find(link => link.to.node === 'output' && link.to.port === 'map')!
    expect(savedGraph.nodes.find(node => node.id === graphInput.from.node)?.kind).toBe('projectImage')
    expect(savedGraph.links).toContainEqual({ from: { node: 'checker', port: 'image' }, to: { node: graphInput.from.node, port: 'fallback' } })
    expect(set).toMatchObject({ baseColorAsset: image.id, baseColorFromGraph: true, uvChannelId: 'uv_source1' })
    const bind = bindModelTextureStack(set, importedUvChannels(inventory.uvMeshes!.n0[0]),
      () => ({ naturalWidth: 32, naturalHeight: 16 } as HTMLImageElement))
    expect(modelExplicitBaseColorReady(bind)).toBe(false)
    expect(evaluateMaterialTextureGraph(savedGraph, undefined, undefined, () => modelExplicitBaseColorReady(bind, true)).output.map)
      .toEqual({ layerStack: 'map' })
    expect(evaluateMaterialTextureGraph(savedGraph).output.map).toEqual(evaluateMaterialTextureGraph(graph).output.map)
    expect(modelTextureSet(saved, b.assignment)).toBeUndefined()
    expect(assertModelTextureImages(saved, [image])).toBeUndefined()
  })

  it('uses each typed image only on its material assignment and restores the previous map elsewhere', () => {
    const { data, inventory, a, b } = doors()
    const graph: MaterialGraph = {
      version: 2,
      nodes: [{ kind: 'bitmap', id: 'bitmap', image: 0 },
        { kind: 'channelExtract', id: 'channel', channel: 'g' }],
      links: [
        { from: { node: 'bitmap', port: 'data' }, to: { node: 'channel', port: 'data' } },
        { from: { node: 'channel', port: 'scalar' }, to: { node: 'output', port: 'roughnessMap' } },
      ],
    }
    const surface = { color: '#fffaff', roughness: .5, metalness: 0, opacity: 1, map: -1,
      normalMap: -1, roughnessMap: -1, metalnessMap: -1, graph }
    const instance = data.content!.instances.primary
    const source = { ...data, content: { ...data.content!, instances: { primary: { ...instance, materials: { m0: surface } } } } }
    const image = { id: 'surface-data', type: 'image' as const }
    const channel = importedUvChannels(inventory.uvMeshes!.n0[0])[0]
    const linked = assignModelUvTexture(writeModelTextureSet(source, a.assignment, a), a.assignment, 'roughnessMap', channel, image, inventory)
    const updated = modelTextureSet(linked, a.assignment)!
    expect(() => assignModelUvTexture(linked, a.assignment, 'roughnessMap', { ...channel, id: 'uv_source1' }, image, inventory))
      .toThrow('uses another UV channel')
    expect(linkModelTextureInput(linked, a.assignment, 'roughnessMap', inventory)).toBe(linked)
    const reopened = JSON.parse(JSON.stringify(linked)) as typeof linked
    const saved = reopened.content!.instances.primary.materials.m0.graph!
    expect(modelTextureInputImage(modelTextureSet(reopened, a.assignment)!, 'roughnessMap')).toBe(image.id)
    expect(modelTextureSet(reopened, b.assignment)).toBeUndefined()
    expect(evaluateMaterialTextureGraph(saved, undefined, port => port === 'roughnessMap').output.roughnessMap)
      .toEqual({ layerStack: 'roughnessMap' })
    expect(evaluateMaterialTextureGraph(saved, undefined, () => false).output.roughnessMap).toEqual({ image: 0, channel: 'g' })
    expect(modelTextureInputImage(withModelTextureInputImage(updated, 'roughnessMap'), 'map')).toBe('copper')
  })

  it('rejects duplicate ownership, a missing UV set and non-image references', () => {
    const { data, inventory, a } = doors()
    const linked = writeModelTextureSet(data, a.assignment, a)
    expect(() => assertModelTextureSets({ ...linked, textureSets: { version: 1, sets: [a, { ...a, id: 'texture_duplicate' }] } }))
      .toThrow('already has a Texture Set')
    expect(() => assertTextureSetInventory(linked, { ...a, uvChannelId: 'uv_missing' }, inventory)).toThrow('UV channel is unavailable')
    expect(() => assertModelTextureImages(linked, [])).toThrow('missing project image')
    expect(() => assertModelTextureImages(linked, [{ id: 'copper', type: 'video' } as Asset])).toThrow('missing project image')
    expect(() => assertModelTextureImages(linked, [{ id: 'copper', type: 'image' } as Asset])).not.toThrow()
  })

  it('resolves shared material stack inputs against each UV and blocks missing required output images', () => {
    const { inventory, a, b } = doors()
    const ready = { naturalWidth: 32, naturalHeight: 16 } as HTMLImageElement
    const lookup = (id: string) => id === 'jade' ? ready : undefined
    const context = modelTextureStackContext([a, b], lookup, true)!
    const channels = importedUvChannels(inventory.uvMeshes!.n0[0])
    const copper = bindModelTextureStack(context.setFor(a.assignment)!, channels, context.image, context.requireImage)
    const jade = bindModelTextureStack(context.setFor(b.assignment)!, channels, context.image, context.requireImage)
    expect([copper.uvSet, jade.uvSet]).toEqual([0, 1])
    expect(() => modelTextureStackHasOutput(copper, 'map')).toThrow('copper')
    expect(modelTextureStackHasOutput({ ...copper, requireImage: false }, 'map')).toBe(false)
    expect(modelTextureStackHasOutput(jade, 'map')).toBe(true)
    expect(modelTextureStackHasOutput(jade, 'roughnessMap')).toBe(false)
  })

  it('round-trips AO and normal maps on the same assignment and suppresses stale UV signatures', () => {
    const { data, b, inventory } = doors()
    const common = { tile: 1001, uvChannelId: b.uvChannelId, targetKey: '1'.repeat(16), size: [32, 32] as const,
      sourceName: 'Relief', outward: .1, inward: .1, counts: { hit: 1024, miss: 0, multiple: 0, uvOverlap: 0 } }
    const set: ModelTextureSet = { ...b, normalBakes: [{ ...common, assetId: 'normal', profile: 'mikk-gltf-v1' }],
      aoBakes: [{ ...common, assetId: 'occlusion', profile: 'hemisphere-ao-v1', radius: .2 }] }
    const source = writeModelTextureSet(data, b.assignment, set)
    const remapped = remapModelTextureImages(source, new Map([['occlusion', 'new-occlusion']]))
    expect(modelTextureAssetIds(remapped)).toEqual(['jade', 'normal', 'new-occlusion'])
    expect(() => assertModelTextureSets(JSON.parse(JSON.stringify(remapped)))).not.toThrow()
    expect(() => writeModelTextureSet(data, b.assignment, { ...set, aoBakes: [{ ...set.aoBakes![0], radius: 0 }] })).toThrow('bake metadata')
    const image = { naturalWidth: 32, naturalHeight: 32 } as HTMLImageElement
    const binding = bindModelTextureStack(set, importedUvChannels(inventory.uvMeshes!.n1[0]), () => image)
    const valid = bindActiveMeshBakes(binding, common.targetKey)
    expect(valid.activeBakes).toEqual({ aoMap: set.aoBakes, normalMap: set.normalBakes })
    expect(modelTextureStackHasOutput(valid, 'aoMap')).toBe(true)
    expect(modelTextureStackHasOutput(bindActiveMeshBakes(binding, '2'.repeat(16)), 'aoMap')).toBe(false)
  })

  it('validates portable brush snapshots and enforces their paint target and channel', () => {
    const { data, a } = doors()
    const preset: TextureBrushPreset = {
      id: 'tb_pencil1', name: 'Pencil', port: 'map', target: 'layer',
      brush: { operation: 'paint', value: '#aabbcc', diameter: 32, flow: .5,
        spacing: .25, hardness: .8, opacity: .75, pressureGamma: 1.5 },
      viewport: { enabled: true, diameter: 40 },
    }
    const reopen = (...brushPresets: TextureBrushPreset[]) => assertModelTextureSets(JSON.parse(JSON.stringify({
      ...data, textureSets: { version: 1, sets: [{ ...a, brushPresets }] },
    })))
    expect(() => reopen(preset)).not.toThrow()
    expect(() => reopen({ ...preset, target: 'mask', brush: { ...preset.brush, value: .33 } })).not.toThrow()
    expect(() => reopen({ ...preset, target: 'mask' })).toThrow('brush preset')
    expect(() => reopen({ ...preset, port: 'roughnessMap' })).toThrow('brush preset')
    expect(() => reopen({ ...preset, brush: { ...preset.brush, pressureGamma: 8 } })).toThrow('brush preset')
    expect(() => reopen(preset, preset)).toThrow('brush preset')
  })

  it('removes texture ownership with the deleted instance or primitive only', () => {
    const { data, inventory, a, b } = doors()
    const extra = { ...a, assignment: { ...a.assignment, instanceId: 'extra' } } as ModelTextureSet
    const primary = data.content!.instances.primary
    const twoInstances = { ...data, content: { ...data.content!, instances: { primary, extra: primary } } }
    const box = { ...a, id: 'texture_box', assignment: { kind: 'primitive', objectId: 'box', slotId: 'base' },
      uvChannelId: 'uv_default' } satisfies ModelTextureSet
    const oneSet = writeModelTextureSet(addPrimitive(twoInstances, inventory, 'box', 'box'), b.assignment, b)
    const twoSets = writeModelTextureSet(oneSet, extra.assignment, extra)
    const threeSets = writeModelTextureSet(twoSets, box.assignment, box)
    const result = removeModelSceneObjects(threeSets, { instanceIds: ['extra'], primitiveIds: ['box'] })
    expect(result.textureSets?.sets).toEqual([b])
    expect(modelTextureAssetIds(result)).toEqual(['jade'])
    expect(threeSets.textureSets?.sets).toHaveLength(3)
  })
})
