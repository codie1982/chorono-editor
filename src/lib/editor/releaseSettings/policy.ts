import { compareSemanticVersions, createBuildInfo } from '@/lib/version'
import { defaultUpdateSite, normalizeUpdateSite } from '../../../../packages/desktop/updateSite.cjs'

export const releaseFlags = {
  background: 'editor_auto_version_check',
  force: 'editor_force_update',
  minimum: 'editor_force_update_min_version',
  website: 'editor_force_update_url',
} as const

export const defaultReleaseSettings = Object.freeze({
  [releaseFlags.background]: 'true', [releaseFlags.force]: 'false',
  [releaseFlags.minimum]: '', [releaseFlags.website]: defaultUpdateSite,
})
export type DesktopReleaseSettings = Readonly<Record<typeof releaseFlags[keyof typeof releaseFlags], string>>
export interface RequiredUpdate { readonly minimumVersion: string; readonly url: string }

/** Require a newer, valid minimum version and an allowed download page.
 * Invalid or disabled rules leave local projects accessible. */
export function requiredDesktopUpdate(settings: DesktopReleaseSettings, installed: string): RequiredUpdate | null {
  if (settings[releaseFlags.force] !== 'true') return null
  const url = normalizeUpdateSite(settings[releaseFlags.website])
  if (!url) return null
  try {
    const minimumVersion = createBuildInfo(settings[releaseFlags.minimum]).appVersion
    return compareSemanticVersions(installed, minimumVersion) < 0 ? { minimumVersion, url } : null
  } catch { return null }
}
