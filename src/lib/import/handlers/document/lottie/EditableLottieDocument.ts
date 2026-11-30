import type { Asset } from '../../../../asset/types'
import { readLottieImages, type LottieImageFiles } from '../../../../format/lottie/LottieImages'
import { importEditableLottie } from '../../../../format/lottie/LottieImporter'
import type { LottieRecord } from '../../../../format/lottie/LottieProperties'
import { checkImportExecution, type ImportExecution } from '../../../resources/ImportExecution'
import type { ImportFormat, ImportResult, ImportSource, ImportWarning } from '../../../types'

interface EditableLottieInput {
  source: ImportSource
  format: ImportFormat
  title: string
  sourceApp: string
  name: string
  startMs: number
  warnings: readonly string[]
  images?: { files?: LottieImageFiles; maxBytes?: number; allowWebp?: boolean }
}

/** Convert a composition and resolved bitmap sources into records for one
 * ImportManager transaction. The caller provides the rollback-owned URL
 * creator or omits it for preflight, where source bytes are checked but no
 * asset URLs or commands are published. */
export async function prepareLottieDocument(data: LottieRecord, input: EditableLottieInput,
  execution?: ImportExecution, add?: (blob: Blob) => string): Promise<ImportResult> {
  const assets: Asset[] = []
  const images = await readLottieImages(data, (blob, fileName, { width, height }) => {
    checkImportExecution(execution)
    const url = add?.(blob) ?? '', id = `asset_${crypto.randomUUID()}`
    assets.push({ id, name: fileName, type: 'image', width, height, url,
      runtime: add ? { objectUrl: url } : undefined,
      storage: { mode: 'external', originalFileName: fileName },
      metadata: { filesize: blob.size, importedAt: input.startMs, sourceApp: input.sourceApp } })
    return id
  }, input.images)
  checkImportExecution(execution)
  const { layers, timeline, warnings: conversion } = importEditableLottie(data,
    () => `lottie_${crypto.randomUUID()}`, input.name, images)
  const messages = [...input.warnings, ...conversion]
  const warnings: ImportWarning[] = messages.map(message => ({ code: 'unsupported_feature', severity: 'warning', message }))
  const unsupportedFeatures = messages.map(description => ({ feature: input.title, description, fallback: 'warning' as const }))
  const { format, title, source } = input
  return { id: `import_${crypto.randomUUID()}`, source, format, kind: 'document',
    assets, layers, timelines: [timeline], tracks: [], groups: [], commands: [], warnings, unsupportedFeatures, errors: [],
    report: { title, sourceFileName: source.value, format, warnings, unsupportedFeatures,
      errors: [], suggestions: [], durationMs: Date.now() - input.startMs,
      created: { assets: assets.length, layers: layers.length, groups: layers.filter(layer => layer.type === 'group').length,
        tracks: timeline.tracks.length, compositions: 0 } } }
}
