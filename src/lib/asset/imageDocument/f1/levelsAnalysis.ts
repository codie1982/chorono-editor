import type { ImageCorrectionChannel } from './effects'

/** Build 256 display-sRGB bins from straight SDR bytes. Each occupied pixel
 * contributes its alpha; the master splits that weight across RGB. */
export function imageLevelsHistogram(pixels: Uint8ClampedArray, channel: ImageCorrectionChannel): Float64Array {
  const bins = new Float64Array(256)
  for (let offset = 0; offset < pixels.length; offset += 4) {
    const weight = pixels[offset + 3] / 255
    if (channel) bins[pixels[offset + channel - 1]] += weight
    else for (let component = 0; component < 3; component++) bins[pixels[offset + component]] += weight / 3
  }
  return bins
}

/** Return the first byte bucket reaching each alpha-weighted percentile,
 * normalized to [0,1]. Empty and flat measurements leave settings intact. */
export function imageLevelsAuto(bins: Float64Array): { inBlack: number; inWhite: number } | undefined {
  const count = bins.reduce((sum, weight) => sum + weight, 0)
  if (!count) return
  const low = count * 0.01, high = count * 0.99
  let cumulative = 0, black: number | undefined
  for (let index = 0; index < bins.length; index++) {
    cumulative += bins[index]
    if (black === undefined && cumulative >= low) black = index
    if (black !== undefined && cumulative >= high) {
      if (index === black) return
      return { inBlack: black / 255, inWhite: index / 255 }
    }
  }
}

/** Sample one visible pixel in native document coordinates. Master uses
 * the arithmetic mean of straight display RGB, while R/G/B use their byte. */
export function imageLevelsSample(pixels: Uint8ClampedArray, width: number, x: number, y: number,
  channel: ImageCorrectionChannel): number | undefined {
  if (x < 0 || y < 0 || x >= width) return
  const offset = (Math.floor(y) * width + Math.floor(x)) * 4
  if (!pixels[offset + 3]) return
  return channel ? pixels[offset + channel - 1] / 255
    : (pixels[offset] + pixels[offset + 1] + pixels[offset + 2]) / (3 * 255)
}

export type ImageLevelsDropper = 'black' | 'gray' | 'white'

/** Convert a visible sample into one valid Levels input edit. Gray selects
 * x^(1/gamma)=.5 with the registry's positive SDR gamma range. */
export function imageLevelsDropper(kind: ImageLevelsDropper, value: number,
  params: Readonly<Record<string, number>>): Record<string, number> | undefined {
  if (kind === 'black') return value < params.inWhite ? { inBlack: value } : undefined
  if (kind === 'white') return value > params.inBlack ? { inWhite: value } : undefined
  const x = (value - params.inBlack) / (params.inWhite - params.inBlack)
  if (x <= 0 || x >= 1) return
  const gamma = Math.log(x) / Math.log(0.5)
  if (gamma >= 0.1 && gamma <= 10) return { gamma }
}
