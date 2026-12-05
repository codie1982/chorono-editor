import type { GameLevelProfile, Level } from './types'

type GameLevelProfileOption =
  | { readonly id: GameLevelProfile; readonly label: string; readonly available: true; readonly reason?: never }
  | { readonly id: '3d'; readonly label: string; readonly available: false; readonly reason: string }

/** Profiles offered by Game controls. Availability includes a working Play
 * projection, not just the ability to store a value in the project. */
export const GAME_LEVEL_PROFILES: readonly GameLevelProfileOption[] = [
  { id: '2d', label: '2D', available: true },
  { id: '2.5d', label: '2.5D', available: true },
  { id: '3d', label: '3D', available: false, reason: '3D Game rendering and physics are not available yet.' },
]

/** Check submitted or serialized data against the supported Level profiles. */
export function isGameLevelProfile(value: unknown): value is GameLevelProfile {
  return GAME_LEVEL_PROFILES.some(profile => profile.available && profile.id === value)
}

/** Resolve a legacy Level to 2D. Reject invalid inputs at direct Play entry
 * points as well as at the serialized project boundary. */
export function resolveGameLevelProfile(level: Pick<Level, 'profile'>): GameLevelProfile {
  if (level.profile === undefined) return '2d'
  if (!isGameLevelProfile(level.profile)) throw new Error('Unsupported Game level profile.')
  return level.profile
}
