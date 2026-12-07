import { describe, expect, it } from 'vitest'
import type { ModelInventory, ModelMaterial } from '../content/types'
import { withModelContent } from '../content/modelContent'
import { importedMaterialSurface } from '../material/importedMaterialBindings'
import { DEFAULT_MATERIAL_CHECKER } from '../material/materialGraph'
import { modelDefaults } from '../source/modelDefaults'
import { assignModelUvTexture } from './assignModelUvTexture'
import { importedUvTextureSources } from './importedUvTextureSources'
import { modelTextureSet, type ModelTextureAssignment } from './modelTextureSets'

const base: ModelMaterial = { color: '#ffffff', roughness: .5, metalness: 0, opacity: 1,
  map: 0, normalMap: 1, roughnessMap: -1, metalnessMap: -1 }
const uv0 = { id: 'uv_source0', set: 0, name: 'UV0', points: {} }
const uv1 = { id: 'uv_source1', set: 1, name: 'UV1', points: {} }
const image = { index: 0, name: 'Original base color', width: 96, height: 48 }

/** Two exact assignment addresses read one source material and its two maps. */
function sharedImport() {
  const revision = 'a'.repeat(64), nodeIds = ['n0', 'n1'], vector = { x: 0, y: 0, z: 0 }
  const inventory: ModelInventory = {
    revision, clips: [], materials: { m0: base },
    textures: [image.name, 'Native normal'],
    textureColorSpaces: ['srgb', 'linear'],
    nodes: nodeIds.map(id => ({ id, name: id, parentId: null, kind: 'Mesh', position: vector,
      rotation: vector, visible: true, scale: { x: 1, y: 1, z: 1 }, materialIds: ['m0'] })),
    materialSlots: Object.fromEntries(nodeIds.map(id => [id, [{ id: 'p0', meshId: 'g0', materialId: 'm0' }]])),
    uvMeshes: Object.fromEntries(nodeIds.map(id => [id, [{ id: 'g0', vertexCount: 3, triangleCount: 1, uvSets: [0, 1] }]])),
  }
  const resource = { inventory, textureSource: (index: number) => index === 0
    ? { uvSet: 0, width: image.width, height: image.height } : index === 1
      ? { uvSet: 1, width: 64, height: 64 } : undefined }
  const data = withModelContent(modelDefaults('glb'), inventory)
  const slot = (nodeId: string): ModelTextureAssignment => ({ kind: 'imported', instanceId: 'primary', revision, nodeId, meshId: 'g0', slotId: 'p0' })
  return { resource, data, first: slot(nodeIds[0]), second: slot(nodeIds[1]) }
}

describe('imported UV texture sources', () => {
  it('uses each material input’s live sampler UV channel and exact imported image index', () => {
    const { resource } = sharedImport()
    expect(importedUvTextureSources(resource, base, uv0)).toEqual({ map: image })
    expect(importedUvTextureSources(resource, base, uv1)).toEqual({
      normalMap: { index: 1, name: 'Native normal', width: 64, height: 64 },
    })
    expect(importedUvTextureSources(resource, base, uv0, { map: uv1.id })).toEqual({})
    expect(importedUvTextureSources(resource, base, uv1, { map: uv1.id }).map).toEqual(image)
  })

  it('marks a transformed native image while keeping its pixels available to the atlas', () => {
    const { resource } = sharedImport()
    const transformed = { ...resource, textureSource: () => ({ uvSet: 0, width: image.width, height: image.height, transformed: true }) }
    expect(importedUvTextureSources(transformed, { ...base, normalMap: -1 }, uv0)).toEqual({
      map: { ...image, transformed: true },
    })
  })

  it('uses a direct graph image but does not offer a superseded native image for a procedural output', () => {
    const { resource } = sharedImport()
    const links = [{ from: { node: 'color', port: 'image' }, to: { node: 'output', port: 'map' } }]
    expect(importedUvTextureSources(resource, { ...base, graph: { version: 2, nodes: [
      { id: 'color', kind: 'bitmap', image: 0 },
    ], links } }, uv0).map).toEqual(image)
    expect(importedUvTextureSources(resource, { ...base, graph: { version: 2, nodes: [
      { id: 'color', kind: 'checker', ...DEFAULT_MATERIAL_CHECKER },
    ], links } }, uv0).map).toBeUndefined()
  })

  it('keeps the shared original visible in the sibling slot after assigning an edited copy', () => {
    const { data, resource, first, second } = sharedImport()
    const next = assignModelUvTexture(data, first, 'map', uv0, { id: 'edited_copy', type: 'image' },
      resource.inventory, [image.width, image.height])
    const current = JSON.parse(JSON.stringify(next)) as typeof next
    const surface = importedMaterialSurface(current.content!.instances.primary, resource.inventory, 'm0')!
    const firstSet = modelTextureSet(current, first)
    expect(firstSet).toMatchObject({ uvChannelId: uv0.id, resolution: [image.width, image.height], baseColorAsset: 'edited_copy' })
    expect(importedUvTextureSources(resource, surface, uv0, undefined, firstSet)).toEqual({})
    expect(importedUvTextureSources(resource, surface, uv0, undefined, modelTextureSet(current, second))).toEqual({ map: image })
    expect(modelTextureSet(data, first)).toBeUndefined()
  })
})
