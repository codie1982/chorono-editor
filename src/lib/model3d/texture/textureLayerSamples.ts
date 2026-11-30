import { decodeMaterialChannel, decodeMaterialColor, encodeMaterialChannel, type MaterialColor } from '../material/materialColor'
import { textureLayerType, type TextureLayerValue } from './textureLayerSource'

export type TextureSampleType = ReturnType<typeof textureLayerType>

/** Decode normalized byte space for color, raw R for scalar, or a signed
 * tangent vector with exactly representable neutral [128,128,255]. */
export function textureImageSample(type: TextureSampleType, r: number, g: number, b: number): MaterialColor {
  if (type === 'texture-scalar') return [r / 255, r / 255, r / 255]
  if (type === 'texture-color') return [decodeMaterialChannel(r / 255), decodeMaterialChannel(g / 255), decodeMaterialChannel(b / 255)]
  const signed = (byte: number) => (byte - 128) / (byte < 128 ? 128 : 127)
  return unitNormal(signed(r), signed(g), signed(b))
}

/** Read an admitted swatch without passing scalar/normal data through sRGB. */
export function textureLayerSample(type: TextureSampleType, value: TextureLayerValue): MaterialColor {
  if (typeof value === 'number') return [value, value, value]
  if (type === 'texture-color') return decodeMaterialColor(value)
  const bytes = Number.parseInt(value.slice(1), 16)
  return textureImageSample(type, bytes >> 16, (bytes >> 8) & 255, bytes & 255)
}

/** Encode a final straight component. The output buffer clamps and rounds. */
export function encodeTextureSample(type: TextureSampleType, value: number): number {
  if (type === 'texture-color') return encodeMaterialChannel(value)
  if (type === 'texture-normal') return 128 + value * (value < 0 ? 128 : 127)
  return 255 * value
}

/** Normalize tangent vectors, using the flat normal for zero-length blends. */
export function unitNormal(x: number, y: number, z: number): MaterialColor {
  const length = Math.hypot(x, y, z)
  return length > 1e-8 ? [x / length, y / length, z / length] : [0, 0, 1]
}

/** Reorient a detail normal onto the current base tangent normal using RNM.
 * The antiparallel case uses a 180-degree rotation about the tangent X axis.
 * https://blog.selfshadow.com/publications/blending-in-detail/ */
export function reorientTextureNormal(base: MaterialColor, detail: MaterialColor): MaterialColor {
  const [tx, ty, bz] = base, [x, y, z] = detail
  const tz = bz + 1
  if (tz < 1e-8) return [x, -y, -z]
  const dot = -tx * x - ty * y + tz * z
  return unitNormal(tx * dot + x * tz, ty * dot + y * tz, tz * (dot - z))
}
