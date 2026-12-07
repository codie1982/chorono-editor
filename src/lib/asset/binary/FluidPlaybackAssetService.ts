import { FluidPlaybackClip } from '@/lib/simulation/fluid/FluidPlaybackClip'
import { MAX_FLUID_BYTES } from '@/lib/simulation/fluid/FluidLimits'
import { editorResourceBudget } from '@/lib/resources/budget'
import { editorMediaPreparation } from '@/lib/resources/jobs'
import type { ResourceLease } from '@/lib/resources/residency'
import { BinaryClipAssetService } from './BinaryClipAssetService'

export type FluidPlaybackLease = ResourceLease<FluidPlaybackClip>

/** Decode matched packed clips through the shared binary asset owner.
 * There is no solver or field evaluation in this service. */
export const fluidPlaybackAssetService = new BinaryClipAssetService({
  type: 'fluidPlayback', label: 'Liquid playback clip', maxBytes: MAX_FLUID_BYTES, peakMultiplier: 2,
  decode: buffer => FluidPlaybackClip.decode(buffer), bytes: clip => clip.byteLength,
}, { budget: editorResourceBudget, executor: editorMediaPreparation })
