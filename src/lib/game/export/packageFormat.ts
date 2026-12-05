import type { Asset, ChronoScene } from '../../types'
import type { GAME_BEHAVIOR_PROGRAM_VERSION, GAME_BEHAVIOR_REGISTRY_VERSION, GameBehaviorProgram } from '../behavior/program'
import type { GAME_BEHAVIOR_WASM_ABI } from '../behavior/wasm/engine'
import type { GameProjectSourceV1 } from '../types'

/** Player 23 adds authored Loading and Result routes, entry spawn and checkpoint slots. */
export const GAME_PLAYER_VERSION = 23
export const GAME_PACKAGE_BYTES = 48 * 1024 ** 2
export const GAME_PACKAGE_VISUAL_LIMIT = 128

/** Runtime-readable source closure. 2D visuals are portable composition snapshots. */
export interface GamePackageContent {
  version: 1
  id: string
  entryLevelId: string
  project: GameProjectSourceV1
  behaviorPrograms: readonly GameBehaviorProgram[]
  visuals: readonly { id: string; scene: ChronoScene }[]
  audio: readonly Asset[]
}

/** A pinned runtime and content snapshot. Integrity values use SHA-256 SRI. */
export interface GamePackageManifest {
  version: 1
  runtimeVersion: typeof GAME_PLAYER_VERSION
  contentIntegrity: string
  runtimeIntegrity: string
  behavior: {
    programVersion: typeof GAME_BEHAVIOR_PROGRAM_VERSION
    registryVersion: typeof GAME_BEHAVIOR_REGISTRY_VERSION
    abiVersion: typeof GAME_BEHAVIOR_WASM_ABI
    wasmIntegrity: string
  }
}
