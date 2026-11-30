import { DotLottieArchive } from '../../../format/dotlottie/DotLottieArchive'
import { dotLottieImageFiles } from '../../../format/dotlottie/DotLottieImageFiles'
import { checkImportExecution, type ImportExecution } from '../../resources/ImportExecution'
import { withImportSourceSet } from '../../resources/importSources'
import type { ImportFormat, ImportOptions, ImportPreflight, ImportProgress, ImportResult } from '../../types'
import { BaseImportHandler } from '../BaseHandler'
import { prepareLottieDocument } from './lottie/EditableLottieDocument'

const format: ImportFormat = 'application/dotlottie'

/** Prepare one selected dotLottie animation as editable native records. The
 * manager builds one undo transaction, including any linked source URLs. State
 * is scoped to the invocation and released on preparation failure or abort. */
export class DotLottieDocumentHandler extends BaseImportHandler {
  readonly kind = 'document' as const
  readonly supportedFormats = [format]

  /** Borrow the bounded archive adapter, which retains no per-file state. */
  constructor(private readonly archive = new DotLottieArchive()) { super() }

  /** List manifest choices without decompressing the animations or their media. */
  preflight(file: File, _options?: ImportOptions, execution?: ImportExecution): Promise<ImportPreflight> {
    return this.archive.withContents(file, ({ manifest, entries }) => {
      const warnings = [...manifest.warnings]
      if (hasPackagedFonts(entries))
        warnings.push('Packaged fonts are omitted from the editable import.')
      return { source: this.makeSource(file), format, kind: this.kind,
        summary: { estimatedLayers: 0, estimatedAssets: 0, estimatedGroups: 0, estimatedTracks: 0,
          estimatedMemoryBytes: file.size * 2,
          detectedFeatures: [`dotLottie v${manifest.version}`], unsupportedFeatures: warnings },
        animationSelection: { animations: manifest.animations, defaultId: manifest.defaultId },
        availableOptions: { dotLottieAnimationId: true }, defaultOptions: { dotLottieAnimationId: manifest.defaultId },
        warnings: [] }
    }, execution)
  }

  /** Resolve exact manifest selection or its default. Each source is provisioned
   * inside a rollback owner. Only the selected animation and referenced media
   * enter the result. Missing data refuses the whole import. */
  handle(file: File, options?: ImportOptions, onProgress?: (p: ImportProgress) => void,
    execution?: ImportExecution): Promise<ImportResult> {
    const startMs = Date.now()
    this.reportProgress(onProgress, 'reading', 'Reading dotLottie package…', 0.15)
    return withImportSourceSet(add => this.archive.withContents(file, contents => {
      const { manifest, entries } = contents
      const selected = options && 'dotLottieAnimationId' in options ? options.dotLottieAnimationId : undefined
      const animation = manifest.animations.find(item => item.id === (selected ?? manifest.defaultId))
      if (!animation) throw new Error(`Unknown dotLottie animation: ${selected}.`)
      this.reportProgress(onProgress, 'parsing', 'Opening selected animation…', 0.4)
      return contents.withAnimation(animation, data => {
        this.reportProgress(onProgress, 'converting', 'Creating editable layers…', 0.75)
        checkImportExecution(execution)
        const warnings = [...manifest.warnings]
        if (data.fonts || hasPackagedFonts(entries))
          warnings.push('Packaged or declared fonts are omitted from the editable import.')
        return prepareLottieDocument(data, { format, source: this.makeSource(file), title: 'dotLottie Import',
          name: animation.name ?? animation.id, sourceApp: 'dotLottie', warnings, startMs,
          images: { files: dotLottieImageFiles(contents) } }, execution, add)
      })
    }, execution))
  }
}

/** Folder records alone do not declare a packaged font. */
function hasPackagedFonts(entries: ReadonlyMap<string, unknown>): boolean {
  return Array.from(entries.keys()).some(name => name.startsWith('f/') && !name.endsWith('/'))
}
