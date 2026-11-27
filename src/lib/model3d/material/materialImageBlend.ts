import { decodeMaterialChannel, encodeMaterialChannel } from './materialColor'

export type MaterialImageOperation = 'mix' | 'composite'
export type LinearMaterialRgba = readonly [number, number, number, number]
export type MaterialImagePixels = Uint8ClampedArray | LinearMaterialRgba
const decodeByte = Array.from({ length: 256 }, (_, byte) => decodeMaterialChannel(byte / 255))

/** Blend straight 8-bit sRGB images or linear uniform colors into caller-owned
 * straight RGBA8 pixels. Images have the destination dimensions. RGB is mixed
 * in premultiplied linear light, then encoded once. Configured opacity affects
 * the foreground in source-over; mix instead interpolates the two weights. */
export function blendMaterialImagePixels(out: Uint8ClampedArray, first: MaterialImagePixels, second: MaterialImagePixels,
  amount: number, operation: MaterialImageOperation): void {
  const firstImage = first instanceof Uint8ClampedArray, secondImage = second instanceof Uint8ClampedArray
  for (let i = 0; i < out.length; i += 4) {
    const alphaA = firstImage ? first[i + 3] / 255 : first[3]
    const alphaB = (secondImage ? second[i + 3] / 255 : second[3]) * amount
    const weightA = alphaA * (operation === 'mix' ? 1 - amount : 1 - alphaB)
    const alpha = weightA + alphaB
    if (alpha === 0) { out.fill(0, i, i + 4); continue }
    for (let c = 0; c < 3; c++) {
      const a = firstImage ? decodeByte[first[i + c]] : first[c]
      const b = secondImage ? decodeByte[second[i + c]] : second[c]
      out[i + c] = encodeMaterialChannel((a * weightA + b * alphaB) / alpha)
    }
    out[i + 3] = Math.round(alpha * 255)
  }
}
