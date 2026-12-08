import { GAME_LEVEL_PROFILES, isGameLevelProfile, resolveGameLevelProfile } from '../levelProfile'
import { describeLevelIssues } from '../project'
import { createGameLevelSession } from '../runtime/createGameLevelSession'
import type { GameProjectSourceV1 } from '../types'

export { GAME_LEVEL_PROFILES, isGameLevelProfile, resolveGameLevelProfile } from '../levelProfile'

/** Stage a Level profile change before the editor creates one Undo entry.
 * The floor coordinates, camera, identities and source references carry over
 * unchanged. Play rejects unsupported geometry and behaviors. Pass current
 * composition IDs to also check linked visuals before accepting the change. */
export function planGameLevelProfile(source: GameProjectSourceV1, levelId: string, requested: unknown,
  compositionIds?: ReadonlySet<string>): GameProjectSourceV1 {
  if (!isGameLevelProfile(requested)) {
    const option = GAME_LEVEL_PROFILES.find(profile => profile.id === requested)
    throw new Error(option?.reason ?? 'Choose a supported Game level profile.')
  }
  const level = source.levels.find(item => item.id === levelId)
  if (!level) throw new Error(`Missing Game level ${levelId}.`)
  if (resolveGameLevelProfile(level) === requested) return source

  const next = { ...level, profile: requested }
  const candidate = { ...source, levels: source.levels.map(item => item === level ? next : item) }
  const issue = describeLevelIssues(candidate, next, compositionIds)[0]
  if (issue) throw new Error(issue)
  createGameLevelSession(candidate, levelId).stop()
  return candidate
}
