// ── LottieDocumentHandler ─────────────────────────────────────────────────────
//
// Handles Lottie JSON + dotLottie package imports.
//
// The editor registers DotLottieDocumentHandler first for editable packages.
// Direct consumers may still use the metadata-only package adapter here.

import { withImportSource } from '../../resources/importSources'
import { BaseImportHandler } from '../BaseHandler'
import { LottieMetadataReader, type LottieMetadataLoader } from './lottie/LottieMetadataReader'
import { checkImportExecution, type ImportExecution } from '../../resources/ImportExecution'
import type {
  ImportFormat,
  ImportOptions,
  ImportResult,
  ImportPreflight,
  ImportProgress,
  ImportWarning,
} from '../../types'
import type { Asset } from '../../../asset/types'
import type { TextInputReader } from '../../../resources/io'
import { importEditableLottie } from '../../../format/lottie/LottieImporter'
import { lottieRecord } from '../../../format/lottie/LottieProperties'

// ── Handler ────────────────────────────────────────────────────────────────────

/** Prepares editable plain JSON through the production text reader; packaged
 * input uses the existing bounded metadata port. Both retain the original
 * source through withImportSource. Decoder scopes settle before publication. */
export class LottieDocumentHandler extends BaseImportHandler {
  readonly kind = 'document' as const
  readonly supportedFormats: ImportFormat[] = [
    'application/lottie+json',
    'application/dotlottie',
  ]

  /** Borrow a metadata port; default owns local limits, app injects its ledger. */
  constructor(private readonly metadata: LottieMetadataLoader = new LottieMetadataReader(),
    private readonly editableReader?:TextInputReader) { super() }

  /** Bounded preflight; resource/container failures reject instead of returning
   * a misleading empty summary. Missing/invalid JSON remains nullable metadata. */
  async preflight(file: File, _options?: ImportOptions, execution?: ImportExecution): Promise<ImportPreflight> {
    checkImportExecution(execution)
    const source = this.makeSource(file)
    const format = this.getFormat(file)

    const editable=format==='application/lottie+json'?await this.readEditable(file,execution):undefined
    const manifest=editable?.manifest??await this.metadata.read(file,format==='application/dotlottie'?'dotlottie':'json',execution)
    checkImportExecution(execution)

    const features: string[] = []
    if (manifest) {
      if (manifest.w && manifest.h) features.push(`${manifest.w}×${manifest.h} px`)
      if (manifest.fr) features.push(`${manifest.fr} fps`)
      const dur = manifest.durationMs
      if (dur > 0) features.push(`${(dur / 1000).toFixed(2)} s`)
      if (manifest.layerCount) features.push(`${manifest.layerCount} layer(s)`)
    }

    return {
      source,
      format,
      kind:    'document',
      summary: {
        estimatedLayers:      editable?.layers.length??0,
        estimatedAssets:      1,
        estimatedGroups:      editable?.layers.filter(layer=>layer.type==='group').length??0,
        estimatedTracks:      editable?.timeline.tracks.length??0,
        estimatedMemoryBytes: file.size * 2,
        detectedFeatures:     features,
        unsupportedFeatures:  editable?.warnings??['Editable layer conversion'],
      },
      availableOptions: { collection: true },
      defaultOptions:   {},
      warnings: editable?.warnings??['This import stores the original asset and its metadata.'],
    }
  }

  /** Prepare the timeline/geometry and store the original asset as one import.
   * Abort/resource failures create no source or successful import result. */
  async handle(
    file: File,
    options?: ImportOptions,
    onProgress?: (p: ImportProgress) => void,
    execution?: ImportExecution,
  ): Promise<ImportResult> {
    checkImportExecution(execution)
    const startMs = Date.now()
    const format  = this.getFormat(file)
    this.reportProgress(onProgress, 'reading', 'Reading Lottie…', 0.1)

    if (format === 'application/dotlottie') this.reportProgress(onProgress, 'parsing', 'Unpacking dotLottie…', 0.4)
    checkImportExecution(execution)
    const editable=format==='application/lottie+json'?await this.readEditable(file,execution):undefined
    const manifest=editable?.manifest??await this.metadata.read(file,format==='application/dotlottie'?'dotlottie':'json',execution)
    checkImportExecution(execution)

    this.reportProgress(onProgress, 'converting', 'Creating asset…', 0.7)
    checkImportExecution(execution)

    return withImportSource(file, async (url) => {
      const assetId    = this.generateAssetId()
      const durationMs = manifest ? manifest.durationMs : 0
      const width      = manifest?.w ?? 0
      const height     = manifest?.h ?? 0

      const asset: Asset = {
        id:         assetId,
        name:       file.name.replace(/\.(json|lottie)$/i, ''),
        type:       'lottie',
        url,
        width:      width  || undefined,
        height:     height || undefined,
        durationMs: durationMs || undefined,
        storage:  { mode: 'external', originalFileName: file.name },
        metadata: {
          filesize:   file.size,
          importedAt: Date.now(),
          sourceApp:  'Lottie',
          tags:       [],
          notes:      manifest?.v ? `Lottie v${manifest.v}` : undefined,
        },
        runtime: { objectUrl: url },
      }

      const messages=editable?.warnings??['Lottie package stored as an asset with metadata.']
      const warnings:ImportWarning[]=messages.map(message=>({code:'unsupported_feature',severity:editable?'warning':'info',message}))
      const unsupportedFeatures=messages.map(description=>({feature:'Lottie conversion',description,fallback:'warning' as const}))
      const layers=editable?.layers??[]

      this.reportProgress(onProgress, 'complete', 'Done', 1)
      checkImportExecution(execution)

      return {
        id:      this.generateId(),
        source:  this.makeSource(file),
        format,
        kind:    'document',
        assets:  [asset],
        layers,
        groups:  [],
        tracks:  [],
        timelines: editable?[editable.timeline]:[],
        commands:  [],
        warnings,
        errors:             [],
        unsupportedFeatures,
        report: {
          title:          'Lottie Import',
          sourceFileName: file.name,
          format,
          created: { assets:1,layers:layers.length,groups:layers.filter(layer=>layer.type==='group').length,
            tracks:editable?.timeline.tracks.length??0,compositions:0 },
          warnings,
          errors:  [],
          unsupportedFeatures,
          suggestions:[],
          durationMs: Date.now() - startMs,
        },
      }
    })
  }

  // ── Private ────────────────────────────────────────────────────────────────

  /** Keep decoded input inside the text lease; return only authoring records and
   * scalar metadata. Abort or malformed JSON propagates before any asset URL. */
  private async readEditable(file:File,execution?:ImportExecution){
    return this.editableReader?.withBlob(file,text=>{
      const source=lottieRecord(JSON.parse(text))
      const editable=importEditableLottie(source,()=>`lottie_${crypto.randomUUID()}`,file.name.replace(/\.json$/i,''))
      const {width,height,frameRate}=editable.timeline.lottieSource!
      return {...editable,manifest:{w:width,h:height,fr:frameRate,durationMs:editable.timeline.durationMs,
        v:typeof source.v==='string'?source.v:undefined,layerCount:Array.isArray(source.layers)?source.layers.length:0}}
    },{...execution,label:'Editable Lottie JSON'})
  }

  private getFormat(file: File): ImportFormat {
    if (file.name.toLowerCase().endsWith('.lottie')) return 'application/dotlottie'
    if (file.type === 'application/json' || file.name.toLowerCase().endsWith('.json')) {
      return 'application/lottie+json'
    }
    return 'application/lottie+json'
  }
}
