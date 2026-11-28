import { preflightJsonText } from '@/lib/format/json/preflightJsonText'
import { ParticlePlaybackClip } from './ParticlePlaybackClip'
import type { ParticlePlaybackData } from './ParticlePlaybackClip'

const magic = new TextEncoder().encode('CHPTCL01')
const headerBytes = 44
export const MAX_PARTICLE_PLAYBACK_BYTES = 64 * 1024 ** 2

/**
 * CHPTCL01: 8-byte magic, little-endian uint32 UTF-8 payload length, 32-byte
 * SHA-256, then bounded UTF-8 JSON channels. Preserves Float64 JSON values and
 * decimal IDs; compression/SoA streaming are intentionally not this codec.
 * Caller owns encoded/decoded peak budget; rejects incomplete/corrupt payloads.
 */
export class ParticlePlaybackCodec {
  /** Return a new owned complete binary buffer; no source/clip mutation. */
  async encode(clip: ParticlePlaybackClip): Promise<ArrayBuffer> {
    const payload = new TextEncoder().encode(clip.json())
    if (payload.byteLength + headerBytes > MAX_PARTICLE_PLAYBACK_BYTES) throw new Error('Particle playback exceeds encoded capacity')
    const buffer = new ArrayBuffer(headerBytes + payload.byteLength), bytes = new Uint8Array(buffer)
    bytes.set(magic); new DataView(buffer).setUint32(8, payload.byteLength, true)
    bytes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', payload)), 12); bytes.set(payload, headerBytes)
    return buffer
  }

  /** Validate length and SHA-256 before parsing/allocating channels; mixed identities/gaps fail clip validation. */
  async decode(buffer: ArrayBuffer): Promise<ParticlePlaybackClip> {
    if (buffer.byteLength < headerBytes || buffer.byteLength > MAX_PARTICLE_PLAYBACK_BYTES) throw new Error('Invalid particle playback byte length')
    const bytes = new Uint8Array(buffer)
    if (!magic.every((byte, index) => bytes[index] === byte) || new DataView(buffer).getUint32(8, true) !== buffer.byteLength - headerBytes) throw new Error('Invalid particle playback header')
    const payload = bytes.subarray(headerBytes), digest = new Uint8Array(await crypto.subtle.digest('SHA-256', payload))
    if (!digest.every((byte, index) => bytes[index + 12] === byte)) throw new Error('Particle playback integrity mismatch')
    const json = new TextDecoder('utf-8', { fatal: true }).decode(payload)
    preflightJsonText(json, Math.max(1024, Math.floor(payload.byteLength * 12 / 64)))
    return new ParticlePlaybackClip(JSON.parse(json) as ParticlePlaybackData)
  }
}
