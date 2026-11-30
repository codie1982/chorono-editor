import { requireFrameBytes } from '../../asset/metadata'
import { lottieRecord, type LottieRecord } from '../lottie/LottieProperties'

export const AE_PACKAGE_FORMAT = 'chorono-after-effects'
export const AE_PACKAGE_BYTES = 32 * 1024 ** 2
export const AE_PACKAGE_IMAGE_BYTES = 16 * 1024 ** 2

/** Read a single composition envelope. A v1 payload contains Lottie-shaped
 * authored properties, inline stills and producer diagnostics. The adapter
 * accepts only square-pixel dimensions/fps that both hosts can construct. */
export function readAePackage(value: unknown) {
  const message = lottieRecord(value)
  if (message.format !== AE_PACKAGE_FORMAT || message.version !== 1)
    throw new Error('Unsupported Chorono After Effects package version.')
  const composition = lottieRecord(message.composition)
  validateAeComposition(composition)
  const warnings = message.warnings ?? []
  if (!Array.isArray(warnings) || warnings.length > 100
    || warnings.some(warning => typeof warning !== 'string' || warning.length > 512))
    throw new Error('Invalid After Effects package diagnostics.')
  return { composition, warnings: warnings as string[] }
}

/** Apply the intersection of native host limits before allocating layers.
 * Time is expressed in frames in the package and seconds in After Effects. */
export function validateAeComposition(composition: LottieRecord): void {
  const { w, h, fr, ip, op, layers } = composition
  if (typeof w !== 'number' || typeof h !== 'number' || w < 4 || h < 4)
    throw new Error('After Effects composition dimensions must be at least 4×4 pixels.')
  requireFrameBytes(w, h, undefined, 'After Effects composition')
  if (typeof fr !== 'number' || !Number.isFinite(fr) || fr < 1 || fr > 99)
    throw new Error('After Effects composition frame rate must be between 1 and 99 fps.')
  if (typeof ip !== 'number' || typeof op !== 'number' || !Number.isFinite(ip) || !Number.isFinite(op)
    || op <= ip || op - ip > fr * 3600 || !Array.isArray(layers) || layers.length > 1024)
    throw new Error('Invalid After Effects composition range or layer count.')
}
