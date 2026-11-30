import type { LottieImageFiles } from '../lottie/LottieImages'
import type { DotLottieContents } from './DotLottieArchive'

/** Supply just the selected archive's version-specific relative image files.
 * The source is borrowed for the same lifetime as the open archive. */
export function dotLottieImageFiles(contents: DotLottieContents): LottieImageFiles {
  return {
    resolve(base, path) {
      if (typeof base !== 'string' || base.length + path.length > 1024
        || !safeRelativePath(path) || base !== '' && !safeRelativePath(base.replace(/\/$/, '')))
        throw new Error('dotLottie image references must be relative package paths.')
      const root = `${contents.manifest.imageDir}/`
      const joined = base + path
      const candidates = [joined.startsWith(root) ? joined : root + joined,
        path.startsWith(root) ? path : root + path, root + path.split('/').at(-1)]
      const entry = candidates.find(candidate => contents.entries.has(candidate))
      if (!entry) throw new Error(`Missing dotLottie image file: ${path}.`)
      return entry
    },
    withBytes(path, work) { return contents.withEntry(contents.entries.get(path)!, work) },
  }
}

/** Keep components as literal ZIP names and reject external/traversing paths. */
function safeRelativePath(value: string): boolean {
  return !/[:\\%?\u0000-\u001f\u007f]/.test(value)
    && value.split('/').every(segment => segment && segment !== '.' && segment !== '..')
}
