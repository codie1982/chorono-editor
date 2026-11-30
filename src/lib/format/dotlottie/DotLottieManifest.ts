import { lottieRecord } from '../lottie/LottieProperties'

export const DOT_LOTTIE_ARCHIVE_BYTES = 64 * 1024 ** 2
export const DOT_LOTTIE_JSON_BYTES = 16 * 1024 ** 2

export interface DotLottieAnimation {
  readonly id: string
  readonly name?: string
}

export interface DotLottieManifest {
  readonly version: '1' | '2'
  readonly animations: readonly DotLottieAnimation[]
  readonly defaultId: string
  readonly animationDir: 'animations' | 'a'
  readonly imageDir: 'images' | 'i'
  readonly warnings: readonly string[]
}

/** Read version-specific manifest fields in authored order. Resolve initial
 * selection without opening animation entries or running package behavior.
 * Each ID is a single safe filename segment, case-sensitive and unique. */
export function readDotLottieManifest(value: unknown): DotLottieManifest {
  const record = lottieRecord(value)
  const version = record.version === '1' || record.version === '1.0' ? '1'
    : record.version === '2' || record.version === '2.0' ? '2' : undefined
  if (!version) throw new Error('Unsupported dotLottie manifest version.')
  if (!Array.isArray(record.animations) || !record.animations.length || record.animations.length > 512)
    throw new Error('Invalid dotLottie manifest animation list.')
  const seen = new Set<string>()
  const animations = record.animations.map(value => {
    const item = lottieRecord(value), id = item.id
    if (typeof id !== 'string' || !/^[A-Za-z0-9._ -]{1,256}$/.test(id) || !id.trim() || id === '.' || id === '..')
      throw new Error('Invalid dotLottie animation id.')
    if (seen.has(id)) throw new Error(`Duplicate dotLottie animation id: ${id}.`)
    seen.add(id)
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 128) : undefined
    return { id, name: name || undefined }
  })
  const initial = record.initial === undefined ? undefined : lottieRecord(record.initial)
  const preferred = version === '1' ? record.activeAnimationId : initial?.animation
  const warnings: string[] = []
  const validDefault = typeof preferred === 'string' && seen.has(preferred)
  if (preferred !== undefined && !validDefault) warnings.push('The manifest’s initial animation is unavailable. The first animation is selected.')
  if (initial?.stateMachine || hasEntries(record.stateMachines)) warnings.push('dotLottie state machines are omitted from the editable import.')
  if (initial?.theme || hasEntries(record.themes) || record.animations.some(value => {
    const animation = lottieRecord(value)
    return !!animation.initialTheme || hasEntries(animation.themes)
  })) warnings.push('dotLottie themes are omitted from the editable import.')
  return { version, animations, defaultId: validDefault ? preferred : animations[0].id, warnings,
    animationDir: version === '1' ? 'animations' : 'a', imageDir: version === '1' ? 'images' : 'i' }
}

/** Only nonempty declarations indicate an optional capability. */
function hasEntries(value: unknown): boolean {
  return Array.isArray(value) && value.length > 0
}
