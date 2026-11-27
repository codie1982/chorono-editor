import type { PbrSurface } from './pbrSurface'

type PresetValues = Required<Pick<PbrSurface, 'color' | 'roughness' | 'metalness' | 'opacity' | 'specular'
  | 'alphaMode' | 'alphaCutoff' | 'emissiveColor' | 'emissiveIntensity'>>

/** Editable starting values for the shared metallic/roughness base surface.
 * A preset changes only these factors. Texture slots, graph links, legacy
 * layers, sidedness and material identity belong to the target material. */
export const PBR_MATERIAL_PRESETS = [
  { id: 'matte-paint', label: 'Matte Paint', values: { color: '#b05238', roughness: .86, metalness: 0, specular: .48 } },
  { id: 'painted-metal', label: 'Painted Metal', values: { color: '#285980', roughness: .36, metalness: .22, specular: .8 } },
  { id: 'polished-metal', label: 'Polished Metal', values: { color: '#d7dce4', roughness: .12, metalness: 1, specular: 1 } },
  { id: 'glossy-plastic', label: 'Glossy Plastic', values: { color: '#cb3549', roughness: .16, metalness: 0, specular: .9 } },
  { id: 'emissive', label: 'Emissive', values: { color: '#424754', roughness: .42, metalness: 0, specular: .5,
    emissiveColor: '#37aefa', emissiveIntensity: 3 } },
  { id: 'alpha-cutout', label: 'Alpha Cutout', values: { color: '#ffffff', roughness: .65, metalness: 0, specular: .5,
    alphaMode: 'mask', alphaCutoff: .55 } },
] as const satisfies readonly { id: string; label: string; values: Partial<PresetValues> }[]

export type PbrMaterialPreset = (typeof PBR_MATERIAL_PRESETS)[number]

/** Build one source patch for Undo. Reset alpha and emission so switching out
 * of Cutout or Emissive restores ordinary opaque, non-emitting behavior. */
export function pbrPresetValues(preset: PbrMaterialPreset): PresetValues {
  return { opacity: 1, alphaMode: 'opaque', alphaCutoff: .5, emissiveColor: '#000000', emissiveIntensity: 1, ...preset.values }
}
