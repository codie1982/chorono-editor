import { MeshBasicMaterial, MeshStandardMaterial, Vector2, type BufferGeometry, type Material, type Texture } from 'three'
import type { ModelUvFaceTarget, ModelUvTexturePreview } from '../inspection/types'
import { MODEL_UV_ATTRIBUTES, type ModelUvChannel } from '../uv/modelUvChannels'
import { uvTileOrigin, validUvTile } from '../uv/uvTiles'

interface PreviewUniforms {
  choronoUvPreviewMap: { value: Texture | null }
  choronoUvPreviewOrigin: { value: Vector2 }
  choronoUvPreviewChecker: { value: boolean }
}
interface MaterialState {
  attribute: typeof MODEL_UV_ATTRIBUTES[number] | undefined
  uniforms: PreviewUniforms
}
const states = new WeakMap<Material, MaterialState>()

/** Resolve a preview only for the exact render mesh and channel it was opened
 * for. Deleted targets, channels and uninitialized canvases have no preview. */
export function modelUvTexturePreviewSet(preview: ModelUvTexturePreview | undefined, target: ModelUvFaceTarget,
  channels: readonly Pick<ModelUvChannel, 'id' | 'set'>[], geometry: BufferGeometry): number | undefined {
  if (!preview || preview.target.instanceId !== target.instanceId || preview.target.nodeId !== target.nodeId ||
      preview.target.meshId !== target.meshId || (preview.tile !== 'checker' && !validUvTile(preview.tile)) ||
      !preview.image.width || !preview.image.height) return undefined
  const set = channels.find(channel => channel.id === preview.uvChannelId)?.set
  return set !== undefined && geometry.hasAttribute(MODEL_UV_ATTRIBUTES[set]) ? set : undefined
}

/** Keep the ordinary map and vertex-color/alpha evaluation intact outside the
 * addressed tile. The canvas uses sRGB and top-down image rows, while the
 * shader input uses glTF V-down coordinates. The separate uniform neither
 * replaces the saved map nor enters any Three exporter. */
export function applyModelUvTexturePreview(material: Material, texture?: Texture, tile?: ModelUvTexturePreview['tile']): void {
  if (!(material instanceof MeshStandardMaterial || material instanceof MeshBasicMaterial)) return
  const attribute = texture && tile !== undefined ? MODEL_UV_ATTRIBUTES[texture.channel] : undefined
  let state = states.get(material)
  if (!state && !attribute) return
  if (!state) {
    state = { attribute: undefined, uniforms: {
      choronoUvPreviewMap: { value: null }, choronoUvPreviewOrigin: { value: new Vector2() },
      choronoUvPreviewChecker: { value: false },
    } }
    states.set(material, state)
    const binding = state
    const previousCompile = material.onBeforeCompile
    const previousKey = material.customProgramCacheKey
    material.customProgramCacheKey = () => `${previousKey.call(material)}/uv-preview:${binding.attribute ?? ''}`
    material.onBeforeCompile = (shader, renderer) => {
      previousCompile.call(material, shader, renderer)
      const uv = binding.attribute
      if (!uv) return
      Object.assign(shader.uniforms, binding.uniforms)
      const uvDeclaration = uv === 'uv' ? '' : `#ifndef USE_${uv.toUpperCase()}\nattribute vec2 ${uv};\n#endif\n`
      const varying = 'varying vec2 vChoronoUvTexturePreview;'
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${uvDeclaration}${varying}`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>\nvChoronoUvTexturePreview = ${uv};`)
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${varying}
uniform sampler2D choronoUvPreviewMap;
uniform vec2 choronoUvPreviewOrigin;
uniform bool choronoUvPreviewChecker;`)
        .replace('#include <logdepthbuf_fragment>', `#include <logdepthbuf_fragment>
vec4 choronoBaseDiffuseColor = diffuseColor;`)
        .replace('#include <color_fragment>', `
vec2 choronoPaintUv = vec2(vChoronoUvTexturePreview.x, 1.0 - vChoronoUvTexturePreview.y) - choronoUvPreviewOrigin;
if (choronoUvPreviewChecker) {
  vec2 checkerUv = fract(choronoPaintUv);
  vec3 checkerColor = texture2D(choronoUvPreviewMap, vec2(checkerUv.x, 1.0 - checkerUv.y)).rgb;
  diffuseColor.rgb = mix(diffuseColor.rgb, checkerColor, 0.8);
} else if (all(greaterThanEqual(choronoPaintUv, vec2(0.0))) && all(lessThan(choronoPaintUv, vec2(1.0)))) {
  vec4 paint = texture2D(choronoUvPreviewMap, vec2(choronoPaintUv.x, 1.0 - choronoPaintUv.y));
  diffuseColor.rgb = mix(diffuseColor.rgb, choronoBaseDiffuseColor.rgb * paint.rgb, paint.a);
}
#include <color_fragment>`)
    }
  }
  state.uniforms.choronoUvPreviewMap.value = texture ?? null
  state.uniforms.choronoUvPreviewChecker.value = tile === 'checker'
  if (attribute && typeof tile === 'number') state.uniforms.choronoUvPreviewOrigin.value.set(...uvTileOrigin(tile))
  else if (attribute) state.uniforms.choronoUvPreviewOrigin.value.set(0, 0)
  if (state.attribute !== attribute) {
    state.attribute = attribute
    material.needsUpdate = true
  }
}
