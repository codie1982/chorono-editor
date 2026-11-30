import { requireFrameBytes } from '../../../asset/metadata/frameBytes'
import type { BakeHitCounts, MeshBakeMode, TextureBakePreviewRequest } from './textureBakeSource'

export interface TextureBakeOutputRequest extends TextureBakePreviewRequest { readonly mode: MeshBakeMode }

export interface TextureBakeOutput {
  readonly url: string
  readonly counts: BakeHitCounts
}

/** Use the same admission limits as the project image decoder. A baked PNG
 * must remain drawable after the worker releases it and the project reopens. */
export function requireBakeOutputBytes(width: number, height: number): number {
  return requireFrameBytes(width, height, undefined, 'Bake output')
}

/** Validate dimensions in portable metadata without allocating an image. */
export function validBakeOutputSize(width: unknown, height: unknown): boolean {
  if (typeof width !== 'number' || typeof height !== 'number') return false
  try { requireBakeOutputBytes(width, height); return true }
  catch { return false }
}
