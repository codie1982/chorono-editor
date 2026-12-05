import { DataTexture, RedFormat, ShaderChunk, Vector4, type MeshStandardMaterial, type Texture } from 'three'
import type { MaterialTexturePortId } from '../material/materialGraph'
import type { TextureStackAtlasLayout } from '../texture/textureStackAtlas'
import { BASE_UV_TILE, UDIM_COLUMNS } from '../uv/uvTiles'

const slots = {
  map: ['map_fragment', 'vMapUv'],
  roughnessMap: ['roughnessmap_fragment', 'vRoughnessMapUv'],
  metalnessMap: ['metalnessmap_fragment', 'vMetalnessMapUv'],
  normalMap: ['normal_fragment_maps', 'vNormalMapUv'],
  aoMap: ['aomap_fragment', 'vAoMapUv'],
  emissiveMap: ['emissivemap_fragment', 'vEmissiveMapUv'],
} as const satisfies Record<MaterialTexturePortId, readonly [keyof typeof ShaderChunk, string]>
const ports = Object.keys(slots) as MaterialTexturePortId[]
interface PageBinding { table: DataTexture; grid: Vector4 }
const bindings = new WeakMap<Texture, PageBinding>()
const materials = new WeakMap<MeshStandardMaterial, {
  key: string
  uniforms: Record<string, { value: Texture | Vector4 | null }>
}>()

// Mesh UVs use glTF's V-down convention. Integer authored V increases up,
// and the physical image rows increase down. Clamp filtering to the chosen
// tile's texel centers so adjacent physical pages cannot bleed across seams.
const samplePage = `
vec4 choronoSampleUdim(sampler2D image, sampler2D table, vec4 grid, vec2 uv) {
  vec2 authored = vec2(uv.x, 1.0 - uv.y);
  ivec2 tile = ivec2(floor(authored));
  int index = ${BASE_UV_TILE} + tile.x + ${UDIM_COLUMNS} * tile.y - int(grid.x);
  ivec2 tableSize = textureSize(table, 0);
  vec2 atlasSize = vec2(textureSize(image, 0));
  vec2 pixel = vec2(0.5, atlasSize.y - 0.5);
  if (tile.x >= 0 && tile.x < ${UDIM_COLUMNS} && index >= 0 && index < tableSize.x * tableSize.y) {
    ivec2 address = ivec2(index % tableSize.x, index / tableSize.x);
    int page = int(round(texelFetch(table, address, 0).r * 255.0)) - 1;
    if (page >= 0) {
      int columns = int(grid.y);
      vec2 origin = vec2(page % columns, page / columns) * grid.zw;
      vec2 local = vec2(fract(authored.x), 1.0 - fract(authored.y));
      pixel = origin + clamp(local * grid.zw, vec2(0.5), grid.zw - vec2(0.5));
    }
  }
  return texture2D(image, pixel / atlasSize);
}
`

/** Attach a renderer-local page table to a generated texture. The table shares
 * that texture's lifetime. Both remain outside scene JSON and texture clones. */
export function attachSparseTexturePages(texture: Texture, layout: TextureStackAtlasLayout): void {
  const { pages } = layout
  if (!pages) return
  const table = new DataTexture(pages.indices, pages.width, pages.height, RedFormat)
  table.needsUpdate = true
  bindings.set(texture, { table, grid: new Vector4(pages.firstTile, pages.columns, layout.cellWidth, layout.cellHeight) })
  texture.addEventListener('dispose', () => {
    bindings.delete(texture)
    table.dispose()
  })
}

/** Check for sampling that requires the WebGL2 page-table shader. */
export function hasSparseTexturePages(texture: Texture): boolean {
  return bindings.has(texture)
}

/** Keep the native Three PBR calculations and replace only texture fetches
 * for paged ports. Each material resolves its direct stack ports from one
 * assignment, so their page layouts match and can share one shader sampler. */
export function applySparseTexturePages(material: MeshStandardMaterial): void {
  const active = ports.filter(port => {
    const texture = material[port]
    return texture && bindings.has(texture)
  })
  let state = materials.get(material)
  if (!state && !active.length) return
  if (!state) {
    state = { key: '', uniforms: { choronoPageTable: { value: null }, choronoPageGrid: { value: null } } }
    materials.set(material, state)
    const shaderState = state
    const previousCompile = material.onBeforeCompile
    const previousKey = material.customProgramCacheKey
    material.customProgramCacheKey = () => `${previousKey.call(material)}/udim:${shaderState.key}`
    material.onBeforeCompile = (shader, renderer) => {
      previousCompile.call(material, shader, renderer)
      // Three can reuse the previous variant's uniform dictionary.
      Object.assign(shader.uniforms, shaderState.uniforms)
      if (!shaderState.key) return
      let source = shader.fragmentShader
      for (const port of shaderState.key.split(',') as MaterialTexturePortId[]) {
        const [chunk, uv] = slots[port]
        const replacement = `choronoSampleUdim( ${port}, choronoPageTable, choronoPageGrid, ${uv} )`
        source = source.replace(`#include <${chunk}>`, ShaderChunk[chunk].replaceAll(`texture2D( ${port}, ${uv} )`, replacement))
      }
      const declarations = 'uniform sampler2D choronoPageTable; uniform vec4 choronoPageGrid;'
      shader.fragmentShader = source.replace('#include <common>', `#include <common>\n${declarations}\n${samplePage}`)
    }
  }
  const primary = material[active[0]]
  const binding = primary ? bindings.get(primary) : undefined
  state.uniforms.choronoPageTable.value = binding?.table ?? null
  state.uniforms.choronoPageGrid.value = binding?.grid ?? null
  const key = active.join(',')
  if (state.key !== key) {
    state.key = key
    material.needsUpdate = true
  }
}
