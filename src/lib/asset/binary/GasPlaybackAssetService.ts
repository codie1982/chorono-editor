import { MAX_GAS_BYTES } from '@/lib/simulation/gas/GasLimits'
import { GasPlaybackClip } from '@/lib/simulation/gas/GasPlaybackClip'
import { editorResourceBudget } from '@/lib/resources/budget'
import { editorMediaPreparation } from '@/lib/resources/jobs'
import type { ResourceLease } from '@/lib/resources/residency'
import { BinaryClipAssetService } from './BinaryClipAssetService'

export type GasPlaybackLease = ResourceLease<GasPlaybackClip>

/** Admit a complete packed Smoke cache through the existing media owner. */
export const gasPlaybackAssetService = new BinaryClipAssetService({
  type: 'gasPlayback', label: 'Smoke playback clip', maxBytes: MAX_GAS_BYTES, peakMultiplier: 2,
  decode: buffer => GasPlaybackClip.decode(buffer), bytes: clip => clip.byteLength,
}, { budget: editorResourceBudget, executor: editorMediaPreparation })
