import type { ModelMaterial } from '../content/types'

/** PBR texture channels shared by the graph, texture editor and model renderer. */
export const MODEL_TEXTURE_INPUTS = [
  ['map', 'Base color', 'srgb'], ['normalMap', 'Normal', 'linear'],
  ['roughnessMap', 'Roughness', 'linear'], ['metalnessMap', 'Metallic', 'linear'],
  ['aoMap', 'Occlusion', 'linear'], ['emissiveMap', 'Emission', 'srgb'],
] as const satisfies readonly (readonly [keyof ModelMaterial, string, string])[]
