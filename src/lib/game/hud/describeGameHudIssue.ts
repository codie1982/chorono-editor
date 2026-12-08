import type { GameHudSourceV1 } from './gameHud'

/** Locate a missing screen artwork source in Game Settings. An unlinked HUD
 * uses its built-in plate and requires no composition. */
export function describeGameHudIssue(
  hud: GameHudSourceV1 | undefined,
  compositions: Pick<ReadonlySet<string>, 'has'>,
): string | undefined {
  const id = hud?.compositionId
  return id && !compositions.has(id) ? `Game Settings · Gameplay · HUD composition: Missing 2D composition ${id}.` : undefined
}
