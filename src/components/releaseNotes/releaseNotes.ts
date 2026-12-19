import { documentationUrl } from '@/components/help/documentation'

/** Manual preview stays available on both platforms. Release owners set
 * published only after verifying both URLs against the published tag. */
const releaseVersion = '0.6.3'
export const featuredReleaseNotes = {
  version: releaseVersion,
  published: false,
  title: 'Work across 2D, 3D and Texture in one folder project',
  url: documentationUrl(new URL(`https://github.com/codie1982/chorono-editor/releases/tag/v${releaseVersion}`)),
  turkishUrl: documentationUrl(new URL(`https://github.com/codie1982/chorono-editor/blob/v${releaseVersion}/docs/tr/releases/v${releaseVersion}.md`)),
} as const

export const RELEASE_NOTES_SEEN_KEY = 'chorono.releaseNotes.lastShownVersion'

/**
 * Claim one automatic display per release in this browser origin. The marker
 * is written before opening the dialog, so reloads cannot redisplay it. When
 * persistence is unavailable, the automatic dialog is skipped rather than
 * repeatedly interrupting the user. Manual reopening is independent.
 */
export function claimReleaseNotesDisplay(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  appVersion: string,
  notesVersion: string,
  published = true,
): boolean {
  if (!published || appVersion !== notesVersion) return false
  try {
    if (storage.getItem(RELEASE_NOTES_SEEN_KEY) === notesVersion) return false
    storage.setItem(RELEASE_NOTES_SEEN_KEY, notesVersion)
    return true
  } catch {
    return false
  }
}
