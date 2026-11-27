/** Linear sRGB components in [0, 1]. The portable display format is #RRGGBB. */
export type MaterialColor = readonly [number, number, number]

/** Convert one normalized sRGB sample to linear light. */
export function decodeMaterialChannel(srgb: number): number {
  return srgb <= .04045 ? srgb / 12.92 : ((srgb + .055) / 1.055) ** 2.4
}

/** Quantize one linear sample to an 8-bit sRGB component. */
export function encodeMaterialChannel(linear: number): number {
  const srgb = linear <= .0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - .055
  return Math.max(0, Math.min(255, Math.round(255 * srgb)))
}

/** Decode a validated six-digit sRGB color without quantizing the linear result. */
export function decodeMaterialColor(hex: string): MaterialColor {
  const channel = (offset: number) => decodeMaterialChannel(Number.parseInt(hex.slice(offset, offset + 2), 16) / 255)
  return [channel(1), channel(3), channel(5)]
}

/** Encode linear channels once for the preview and portable PBR color contract. */
export function encodeMaterialColor(color: MaterialColor): string {
  return `#${color.map(linear => encodeMaterialChannel(linear).toString(16).padStart(2, '0')).join('')}`
}

/** Interpolate between validated linear-sRGB colors with a unitless factor in [0, 1]. */
export function mixMaterialColor(a: MaterialColor, b: MaterialColor, factor: number): MaterialColor {
  return [a[0] + (b[0] - a[0]) * factor, a[1] + (b[1] - a[1]) * factor, a[2] + (b[2] - a[2]) * factor]
}
