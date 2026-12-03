import { measureJson, utf8ByteLength } from '../../format/json'
import type { GameProjectSourceV1 } from '../types'

type ProgressValue = string | number | boolean

/** Detached source-independent progress captured at a committed simulation tick.
 * Coordinates are restored from the named spawn. Consumed IDs prevent a one-time
 * effect from firing again after a resume; they represent an unordered set. */
export interface GameCheckpointSnapshot {
  readonly version: 1
  readonly gameId: string
  readonly levelId: string
  readonly spawnId: string
  readonly tick: number
  readonly progress: Readonly<Record<string, ProgressValue>>
  readonly consumed: readonly string[]
}

/** Isolate runtime saves by persistent project/game ID and keep preview separate. */
export interface GameCheckpointScope {
  readonly namespace: 'player' | 'preview'
  readonly projectId: string
  readonly gameId: string
}

/** Contents of one verified generation. The checksum binds the payload bytes,
 * slot key and generation so another slot or rank cannot reuse this envelope. */
export interface GameCheckpointRecord {
  readonly version: 1
  readonly generation: number
  readonly bytes: number
  readonly checksum: string
  readonly payload: string
}

export type CheckpointIssue = 'corrupt' | 'unsupported' | 'incompatible'
export type CheckpointHash = (bytes: Uint8Array<ArrayBuffer>) => Promise<string>
export type DecodedCheckpoint = { status: 'valid'; record: GameCheckpointRecord; snapshot: GameCheckpointSnapshot }
  | { status: CheckpointIssue }

const MAX_PAYLOAD_BYTES = 256 * 1024
const MAX_PROGRESS_FIELDS = 256
const MAX_CONSUMED_IDS = 2048
const encoder = new TextEncoder()

/** IDs are stable, case-sensitive token values without a path separator. */
export function isCheckpointId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value)
}

/** Use the host SHA-256 implementation already used by browser playback codecs. */
export async function checkpointSha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Secure checkpoint hashing is unavailable in this host.')
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
}

/** Validate and canonicalize bounded V1 data without borrowing mutable input.
 * Finite numeric progress is unitless here. Time is a nonnegative integer tick. */
export function normalizeCheckpoint(input: unknown): GameCheckpointSnapshot {
  measureJson(input, { maxBytes: MAX_PAYLOAD_BYTES, maxChars: MAX_PAYLOAD_BYTES, maxDepth: 4, maxNodes: 4096 })
  const value = input as GameCheckpointSnapshot
  if (!value || value.version !== 1 || !isCheckpointId(value.gameId) || !isCheckpointId(value.levelId)
    || !isCheckpointId(value.spawnId) || !Number.isSafeInteger(value.tick) || value.tick < 0
    || !value.progress || typeof value.progress !== 'object' || Array.isArray(value.progress)
    || !Array.isArray(value.consumed) || value.consumed.length > MAX_CONSUMED_IDS) throw new Error('Invalid checkpoint snapshot.')

  const progress = Object.keys(value.progress).sort()
  if (progress.length > MAX_PROGRESS_FIELDS || progress.some(key => !isCheckpointId(key) || !isProgressValue(value.progress[key]))) {
    throw new Error('Invalid checkpoint progress.')
  }
  const consumed = Array.from(value.consumed)
  if (consumed.some(id => !isCheckpointId(id)) || new Set(consumed).size !== consumed.length) throw new Error('Invalid checkpoint consumed IDs.')
  return {
    version: 1, gameId: value.gameId, levelId: value.levelId, spawnId: value.spawnId, tick: value.tick,
    progress: Object.fromEntries(progress.map(key => [key, value.progress[key]])), consumed: consumed.sort(),
  }
}

/** Check the representation of one stored progress value. */
function isProgressValue(value: unknown): value is ProgressValue {
  return typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value) || typeof value === 'string' && value.length <= 1024
}

/** Resolve the game, its level membership and the spawn against the selected
 * runtime project. This leaves an incompatible snapshot untouched on disk. */
export function isCheckpointCompatible(snapshot: GameCheckpointSnapshot, gameId: string, project: GameProjectSourceV1): boolean {
  const game = project.games.find(candidate => candidate.id === gameId)
  const level = project.levels.find(candidate => candidate.id === snapshot.levelId)
  return snapshot.gameId === gameId && !!game?.levelIds.includes(snapshot.levelId) && !!level?.spawns.some(spawn => spawn.id === snapshot.spawnId)
}

/** Bind the exact serialized payload to this slot and generation. JSON array
 * framing makes the hash input unambiguous even when progress contains text. */
function checksumInput(key: string, generation: number, payload: string): Uint8Array<ArrayBuffer> {
  return encoder.encode(JSON.stringify([key, generation, payload]))
}

/** Prepare one immutable generation outside the storage transaction. */
export async function encodeCheckpoint(key: string, generation: number, payload: string, hash: CheckpointHash): Promise<GameCheckpointRecord> {
  const bytes = utf8ByteLength(payload, MAX_PAYLOAD_BYTES)
  const checksum = await hash(checksumInput(key, generation, payload))
  if (!/^[a-f0-9]{64}$/.test(checksum)) throw new Error('The checkpoint hash provider returned an invalid SHA-256 digest.')
  return { version: 1, generation, bytes, checksum, payload }
}

/** Verify length and digest before decoding data. A newer envelope is preserved
 * for its owning runtime, while damaged bytes can trigger backup recovery. */
export async function decodeCheckpoint(value: unknown, key: string, generation: number, hash: CheckpointHash): Promise<DecodedCheckpoint> {
  const record = value as GameCheckpointRecord
  if (!record || record.generation !== generation || !Number.isSafeInteger(generation) || generation < 1) return { status: 'corrupt' }
  if (Number.isSafeInteger(record.version) && record.version > 1) return { status: 'unsupported' }
  if (record.version !== 1 || typeof record.payload !== 'string' || record.payload.length > MAX_PAYLOAD_BYTES
    || !Number.isSafeInteger(record.bytes) || record.bytes < 1 || record.bytes > MAX_PAYLOAD_BYTES
    || typeof record.checksum !== 'string' || !/^[a-f0-9]{64}$/.test(record.checksum)) return { status: 'corrupt' }
  try { if (utf8ByteLength(record.payload, MAX_PAYLOAD_BYTES) !== record.bytes) return { status: 'corrupt' } }
  catch { return { status: 'corrupt' } }
  if (await hash(checksumInput(key, generation, record.payload)) !== record.checksum) return { status: 'corrupt' }
  try {
    const parsed = JSON.parse(record.payload) as GameCheckpointSnapshot
    if (Number.isSafeInteger(parsed?.version) && parsed.version > 1) return { status: 'unsupported' }
    return { status: 'valid', record, snapshot: normalizeCheckpoint(parsed) }
  } catch { return { status: 'corrupt' } }
}
