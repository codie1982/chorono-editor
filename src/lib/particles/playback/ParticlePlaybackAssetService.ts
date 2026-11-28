import { ParticlePlaybackCodec, MAX_PARTICLE_PLAYBACK_BYTES } from './ParticlePlaybackCodec'
import type { ParticlePlaybackClip } from './ParticlePlaybackClip'
import { editorResourceBudget } from '@/lib/resources/budget'
import { editorMediaPreparation } from '@/lib/resources/jobs'
import { BinaryClipAssetService, type BinaryClipAssetOptions } from '@/lib/asset/binary/BinaryClipAssetService'
import type { ResourceLease } from '@/lib/resources/residency'

export type ParticlePlaybackLease = ResourceLease<ParticlePlaybackClip>
export type ParticlePlaybackAssetOptions = BinaryClipAssetOptions

/** CHPTCL01 codec bound to the existing shared binary loading/preparation lifecycle. Returned leases own immutable solver-free playback. */
export class ParticlePlaybackAssetService extends BinaryClipAssetService<ParticlePlaybackClip> {
  constructor(options: ParticlePlaybackAssetOptions = {}) {
    const codec = new ParticlePlaybackCodec()
    super({ type: 'particlePlayback', label: 'particle playback clip', maxBytes: MAX_PARTICLE_PLAYBACK_BYTES, peakMultiplier: 24,
      decode: buffer => codec.decode(buffer), bytes: clip => clip.byteLength }, { ...options, maxBytes: options.maxBytes ?? 448 * 1024 ** 2 })
  }
}

/** Existing shared media queue; no particle-specific worker queue is created. */
export const particlePlaybackAssetService = new ParticlePlaybackAssetService({ budget: editorResourceBudget, executor: editorMediaPreparation })
