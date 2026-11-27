import { requireFrameBytes } from '../../asset/metadata/frameBytes'
import type { RenderBacking } from '../../render/RenderBacking'

export type FinalRenderProfile = 'final-native' | 'final-high'
type Dimensions = { width: number; height: number }

/** Resolve output and working sizes before allocating a surface. A legacy
 * capture uses logical pixels and resizes afterward. Final Native draws at
 * delivery resolution, Final High draws at 2× per axis before downsampling. */
export function resolveRasterTarget(logical: Dimensions, output: Dimensions, profile?: FinalRenderProfile) {
  requireFrameBytes(logical.width, logical.height)
  const outputBytes = requireFrameBytes(output.width, output.height)
  if (profile !== undefined && profile !== 'final-native' && profile !== 'final-high') throw new TypeError('Unknown render profile.')
  const oversample = profile === 'final-high' ? 2 : 1
  const working = profile ? { width: output.width * oversample, height: output.height * oversample } : logical
  const bytes = requireFrameBytes(working.width, working.height)
  const resize = working.width !== output.width || working.height !== output.height
  const backing: RenderBacking | undefined = working.width === logical.width && working.height === logical.height ? undefined : {
    ...working, scaleX: working.width / logical.width, scaleY: working.height / logical.height,
  }
  return { working, output, backing, resize, canvasBytes: bytes + (resize ? outputBytes : 0) }
}
