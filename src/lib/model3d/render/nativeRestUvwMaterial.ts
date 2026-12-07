import type { MeshStandardMaterial } from 'three'

export const NATIVE_REST_UVW_ATTRIBUTE = 'choronoRestUvw'
export const NATIVE_REST_UVW_LIGHT = .63
export const NATIVE_REST_UVW_DARK = .035

/** Consume the separate rest Vec3 coordinate as a WebGL checker. Selection
 * coverage is constant across each triangle. The surface's alpha, lighting
 * and other material channels are still evaluated by the standard shader. */
export function applyNativeRestUvwMaterial(material: MeshStandardMaterial): void {
  if (material.userData.choronoRestUvw) return
  material.userData.choronoRestUvw = true
  const previousCompile = material.onBeforeCompile, previousKey = material.customProgramCacheKey
  material.customProgramCacheKey = () => `${previousKey.call(material)}/native-rest-uvw`
  material.onBeforeCompile = (shader, renderer) => {
    previousCompile.call(material, shader, renderer)
    const varying = 'varying vec4 vChoronoRestUvw;'
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 ${NATIVE_REST_UVW_ATTRIBUTE};\n${varying}`)
      .replace('#include <uv_vertex>', `#include <uv_vertex>\nvChoronoRestUvw = ${NATIVE_REST_UVW_ATTRIBUTE};`)
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${varying}`)
      .replace('#include <color_fragment>', `
if (vChoronoRestUvw.w > 0.5) {
  float dark = mod(dot(floor(vChoronoRestUvw.xyz), vec3(1.0)), 2.0);
  diffuseColor.rgb = mix(vec3(${NATIVE_REST_UVW_LIGHT}), vec3(${NATIVE_REST_UVW_DARK}), dark);
}
#include <color_fragment>`)
  }
  material.needsUpdate = true
}
