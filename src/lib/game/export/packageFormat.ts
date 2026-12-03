import type { Asset, ChronoScene } from '../../types'
import type { GameProjectSourceV1 } from '../types'

export const GAME_PLAYER_VERSION = 1
export const GAME_PACKAGE_BYTES = 48 * 1024 ** 2

/** Runtime-readable source closure. 2D visuals are portable composition snapshots. */
export interface GamePackageContent {
  version: 1
  id: string
  entryLevelId: string
  project: GameProjectSourceV1
  visuals: readonly { id: string; scene: ChronoScene }[]
  audio: readonly Asset[]
}

/** A pinned runtime and content snapshot. Integrity values use SHA-256 SRI. */
export interface GamePackageManifest {
  version: 1
  runtimeVersion: typeof GAME_PLAYER_VERSION
  contentIntegrity: string
  runtimeIntegrity: string
}
