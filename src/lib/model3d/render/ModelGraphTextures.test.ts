import { afterEach, describe, expect, it, vi } from 'vitest'
import type { NormalBakeRecord } from '../texture/bake/meshBakeRecords'
import { drawTextureStackAtlas } from '../texture/drawTextureStackAtlas'
import type { ModelTextureStackBinding } from '../texture/modelTextureStackBinding'
import type { TextureLayer } from '../texture/textureLayerSource'
import { ModelGraphTextures } from './ModelGraphTextures'
import { hasSparseTexturePages } from './modelSparseTexturePages'

vi.mock('../texture/drawTextureStackAtlas', () => ({
  drawTextureStackAtlas: vi.fn((_binding, _port, layout) => ({ width: layout.width, height: layout.height })),
}))

const base: TextureLayer = { id: 'tl_base', name: 'Base', kind: 'fill', port: 'map', value: '#44758e', enabled: true, opacity: 1 }
const glaze: TextureLayer = { ...base, id: 'tl_glaze', name: 'Glaze', opacity: .5 }
const roughness: TextureLayer = { ...base, id: 'tl_roughness', name: 'Roughness', port: 'roughnessMap', value: .3 }
const stack: ModelTextureStackBinding = {
  set: { id: 'texture_panel', assignment: { kind: 'primitive', objectId: 'panel', slotId: 'base' },
    uvChannelId: 'uv_0', resolution: [32, 32], images: {}, layers: [base, glaze, roughness] },
  uvSet: 0, tiles: { 1001: [32, 32], 1002: [64, 32] }, image: () => undefined,
}
const color = { layerStack: 'map' } as const
const rough = { layerStack: 'roughnessMap' } as const
const normal = { layerStack: 'normalMap' } as const

describe('pose-owned Texture Set atlas cache', () => {
  const textures = new ModelGraphTextures([])
  afterEach(() => {
    textures.finishSample(false)
    textures.dispose()
    vi.clearAllMocks()
  })

  it('rebuilds only the edited channel and releases its previous atlas on commit', () => {
    const firstColor = textures.resolve(color, 'map', stack)
    const firstRough = textures.resolve(rough, 'roughnessMap', stack)
    const disposeColor = vi.fn(), disposeRough = vi.fn()
    firstColor.addEventListener('dispose', disposeColor)
    firstRough.addEventListener('dispose', disposeRough)
    textures.finishSample(true)

    const edit = { ...stack, set: { ...stack.set, layers: [base, { ...glaze, opacity: .7 }, roughness] } }
    expect(textures.resolve(color, 'map', edit)).not.toBe(firstColor)
    expect(textures.resolve(rough, 'roughnessMap', edit)).toBe(firstRough)
    textures.finishSample(true)
    expect(vi.mocked(drawTextureStackAtlas).mock.calls.map(([, port]) => port)).toEqual(['map', 'roughnessMap', 'map'])
    expect(disposeColor).toHaveBeenCalledOnce()
    expect(disposeRough).not.toHaveBeenCalled()
  })

  it('treats layer order and face coverage as channel dependencies while retaining the last committed atlas on failure', () => {
    const mask = { source: { kind: 'faceIds' as const, topology: 'face-topology', ids: ['f0'] }, effects: [] }
    const masked = { ...glaze, mask }
    const first = { ...stack, set: { ...stack.set, layers: [base, masked, roughness] },
      faces: { topology: 'face-topology', key: 'first-uv', read: () => ({ topology: 'face-topology', triangles: [] }) } }
    const committed = textures.resolve(color, 'map', first)
    textures.finishSample(true)

    const reordered = { ...first, set: { ...first.set, layers: [masked, base, roughness] } }
    const draft = textures.resolve(color, 'map', reordered)
    expect(draft).not.toBe(committed)
    const disposeDraft = vi.fn()
    draft.addEventListener('dispose', disposeDraft)
    textures.finishSample(false)
    expect(disposeDraft).toHaveBeenCalledOnce()
    expect(textures.resolve(color, 'map', first)).toBe(committed)
    textures.finishSample(true)

    const facesMoved = { ...first, faces: { ...first.faces, key: 'second-uv' } }
    expect(textures.resolve(color, 'map', facesMoved)).not.toBe(committed)
    const tileResized = { ...first, tiles: { ...first.tiles, 1002: [128, 32] as const } }
    expect(textures.resolve(color, 'map', tileResized)).not.toBe(committed)
  })

  it('keeps paged and affine sampling independent and releases discarded pages', () => {
    const distant = { ...stack, sampling: 'sparse-pages' as const, tiles: { 1001: [32, 32], 3210: [64, 32] } as const }
    const paged = textures.resolve(color, 'map', distant)
    const affine = textures.resolve(color, 'map', distant, false)
    expect(hasSparseTexturePages(paged)).toBe(true)
    expect(hasSparseTexturePages(affine)).toBe(false)
    expect(paged.repeat.toArray()).toEqual([1, 1])
    expect(affine.repeat.x).toBeCloseTo(.1)
    textures.finishSample(true)

    expect(textures.resolve(color, 'map', distant, false)).toBe(affine)
    textures.finishSample(true)
    expect(hasSparseTexturePages(paged)).toBe(false)
  })

  it('refreshes linked and baked images when their element or revision changes', () => {
    let canvas = {} as OffscreenCanvas
    let revision = 0
    const image = Object.assign(() => canvas, { revision: () => revision })
    const paint = { ...stack, image, set: { ...stack.set, images: { map: 'linked' } } }
    const bake: NormalBakeRecord = { tile: 1001, assetId: 'baked', uvChannelId: 'uv_0', targetKey: 'target',
      profile: 'mikk-gltf-v1', size: [32, 32], inward: 0, outward: 1, sourceName: 'High',
      counts: { hit: 1, miss: 0, multiple: 0, uvOverlap: 0 } }
    const binding = { ...paint, activeBakes: { normalMap: [bake] } }
    const firstColor = textures.resolve(color, 'map', binding)
    const firstNormal = textures.resolve(normal, 'normalMap', binding)
    textures.finishSample(true)

    revision++
    const editedColor = textures.resolve(color, 'map', binding)
    const editedNormal = textures.resolve(normal, 'normalMap', binding)
    expect(editedColor).not.toBe(firstColor)
    expect(editedNormal).not.toBe(firstNormal)
    textures.finishSample(true)

    canvas = {} as OffscreenCanvas
    expect(textures.resolve(color, 'map', binding)).not.toBe(editedColor)
    expect(textures.resolve(normal, 'normalMap', binding)).not.toBe(editedNormal)
  })
})
