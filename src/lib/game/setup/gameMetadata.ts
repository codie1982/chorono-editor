export const GAME_BUILD_NUMBER_MAX = 2_147_483_647
export const GAME_METADATA_TEXT_FIELDS = [
  { key: 'company', label: 'Company', limit: 160 },
  { key: 'description', label: 'Description', limit: 4096 },
  { key: 'homepage', label: 'Homepage', limit: 2048, url: true },
  { key: 'support', label: 'Support URL', limit: 2048, url: true },
  { key: 'copyright', label: 'Copyright', limit: 240 },
  { key: 'license', label: 'License', limit: 240 },
  { key: 'privacy', label: 'Privacy policy URL', limit: 2048, url: true },
  { key: 'locale', label: 'Default locale', limit: 64 },
] as const

export type GameMetadataTextField = typeof GAME_METADATA_TEXT_FIELDS[number]['key']
export type GameMetadata = Readonly<Partial<Record<GameMetadataTextField, string>> & { buildNumber?: number }>

/** Validate optional project metadata at both source and form boundaries.
 * Web fields are absolute HTTP(S) URLs without user credentials. */
export function gameMetadataIssue(metadata?: GameMetadata): { field: keyof GameMetadata; message: string } | undefined {
  if (metadata === undefined) return
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata))
    return { field: 'company', message: 'Invalid Game metadata.' }
  if (metadata.buildNumber !== undefined && (!Number.isSafeInteger(metadata.buildNumber)
    || metadata.buildNumber < 1 || metadata.buildNumber > GAME_BUILD_NUMBER_MAX)) {
    return { field: 'buildNumber', message: 'Enter a positive build number within the supported range.' }
  }
  for (const field of GAME_METADATA_TEXT_FIELDS) {
    const value = metadata[field.key]
    if (value === undefined || value === '') continue
    if (typeof value !== 'string' || value.length > field.limit || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value)) {
      return { field: field.key, message: `${field.label} accepts up to ${field.limit} characters.` }
    }
    if ('url' in field) {
      try {
        const url = new URL(value)
        if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error()
      } catch { return { field: field.key, message: `Enter an HTTP or HTTPS address for ${field.label}.` } }
    }
    if (field.key === 'locale') {
      try { Intl.getCanonicalLocales(value) }
      catch { return { field: field.key, message: 'Enter a locale such as en or tr-TR.' } }
    }
  }
}

/** Compare the owned metadata fields, treating cleared form strings as absent. */
export function sameGameMetadata(left?: GameMetadata, right?: GameMetadata): boolean {
  return left?.buildNumber === right?.buildNumber
    && GAME_METADATA_TEXT_FIELDS.every(({ key }) => (left?.[key] || '') === (right?.[key] || ''))
}
