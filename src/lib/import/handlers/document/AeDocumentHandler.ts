import { readAePackage, AE_PACKAGE_IMAGE_BYTES } from '../../../format/afterEffects/AePackage'
import type { TextInputReader } from '../../../resources/io'
import type { ImportExecution } from '../../resources/ImportExecution'
import { withImportSourceSet } from '../../resources/importSources'
import type { ImportFormat, ImportOptions, ImportPreflight, ImportProgress, ImportResult } from '../../types'
import { BaseImportHandler } from '../BaseHandler'
import { prepareLottieDocument } from './lottie/EditableLottieDocument'

const format: ImportFormat = 'application/ae-package'

/** Open one After Effects bridge composition via the document import pipeline.
 * The existing transaction manager owns Undo and source URL handoff. */
export class AeDocumentHandler extends BaseImportHandler {
  readonly kind = 'document' as const
  readonly supportedFormats = [format]

  /** Borrow the editor's bounded UTF-8 and cancellation owner. */
  constructor(private readonly reader: TextInputReader) { super() }

  /** Prepare a dry result so missing media and conversion warnings appear at
   * preflight. Native layers and Blob URLs are published only on confirmation. */
  async preflight(file: File, _options?: ImportOptions, execution?: ImportExecution): Promise<ImportPreflight> {
    const result = await this.read(file, execution)
    const { assets, layers, groups, tracks } = result.report.created
    const dimensions = result.timelines[0].lottieSource!
    return { source: result.source, format, kind: this.kind,
      summary: { estimatedAssets: assets, estimatedLayers: layers, estimatedGroups: groups, estimatedTracks: tracks,
        estimatedMemoryBytes: file.size * 2, detectedFeatures: [result.layers[0].name,
          `${dimensions.width}×${dimensions.height} px`, `${dimensions.frameRate} fps`],
        unsupportedFeatures: result.warnings.map(warning => warning.message) },
      availableOptions: {}, defaultOptions: {}, warnings: [] }
  }

  /** Read and resolve the composition in a single rollback scope. */
  handle(file: File, _options?: ImportOptions, progress?: (p: ImportProgress) => void,
    execution?: ImportExecution): Promise<ImportResult> {
    this.reportProgress(progress, 'reading', 'Reading After Effects package…', 0.2)
    return withImportSourceSet(add => this.read(file, execution, add))
  }

  /** Keep parsing and bitmap decoding inside the admitted input borrow. */
  private read(file: File, execution?: ImportExecution, add?: (blob: Blob) => string): Promise<ImportResult> {
    const startMs = Date.now()
    return this.reader.withBlob(file, text => {
      const { composition, warnings } = readAePackage(JSON.parse(text))
      const name = typeof composition.nm === 'string' && composition.nm.trim()
        ? composition.nm.trim().slice(0, 128) : file.name.replace(/(?:\.chorono-ae)?\.json$/i, '').slice(0, 128)
      return prepareLottieDocument(composition, {
        name, format, startMs, sourceApp: 'After Effects', source: this.makeSource(file),
        title: 'After Effects Import', warnings, images: { allowWebp: false, maxBytes: AE_PACKAGE_IMAGE_BYTES },
      }, execution, add)
    }, { ...execution, label: 'After Effects package' })
  }
}
