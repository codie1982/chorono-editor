import { MATERIAL_TEXTURE_PORTS, type MaterialTexturePortId } from '../material/materialGraph'
import { validTextureBrush, validTextureLayerValue, type TextureBrush, type TextureLayerValue } from './textureLayerSource'

export const MAX_TEXTURE_BRUSH_PRESETS = 32

/** A project-local snapshot of an image brush and its viewport variant.
 * A mask preset uses raw scalar coverage and a layer preset follows its
 * declared PBR port. Existing strokes retain the settings at press time. */
export interface TextureBrushPreset {
  readonly id: string
  readonly name: string
  readonly port: MaterialTexturePortId
  readonly target: 'layer' | 'mask'
  readonly brush: TextureBrush
  readonly viewport: { readonly enabled: boolean; readonly diameter: number }
}

/** Validate portable presets without publishing active UI settings. */
export function assertTextureBrushPresets(value?: readonly TextureBrushPreset[]): void {
  if (value === undefined) return
  if (!Array.isArray(value) || value.length > MAX_TEXTURE_BRUSH_PRESETS) throw new Error('Invalid Texture Set brush preset count.')
  const ids = new Set<string>()
  for (const preset of value as readonly TextureBrushPreset[]) {
    if (!preset || typeof preset.id !== 'string' || !/^tb_[a-z0-9]{1,48}$/.test(preset.id) || ids.has(preset.id)
      || typeof preset.name !== 'string' || !preset.name.trim() || preset.name.length > 80
      || !MATERIAL_TEXTURE_PORTS.some(port => port.id === preset.port)
      || preset.target !== 'layer' && preset.target !== 'mask'
      || !preset.viewport || typeof preset.viewport.enabled !== 'boolean' || !Number.isFinite(preset.viewport.diameter)
      || preset.viewport.diameter < 1 || preset.viewport.diameter > 1024
      || !validTextureBrush(preset.brush, brushValue => validPresetValue(preset, brushValue)))
      throw new Error('Invalid Texture Set brush preset.')
    ids.add(preset.id)
  }
}

/** Keep grayscale mask values distinct from color and normal swatches. */
function validPresetValue(preset: TextureBrushPreset, value: TextureLayerValue): boolean {
  if (preset.target === 'layer') return validTextureLayerValue(preset.port, value)
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
}
