import { describeDocument, type DocumentKind, type DocumentRef } from '../../../packages/desktop/project/document.cjs'
import { createWelcomeProject, type WelcomeProjectSettings } from '@/lib/editor/welcomeProject'
import { emptyModelSceneDocument } from '@/lib/model3d/source/emptyModelScene'
import { makeImportProjectModelCmd } from '@/lib/editor/commands-project-model'
import { importManager } from '@/lib/import/ImportManager'
import { releaseImportSources } from '@/lib/import/resources/importSources'
import { newImageDocument, type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { acquireImageDocumentRaster, readImageDocumentPackage } from '@/lib/asset/imageDocument/output'
import { makeApplyImageDocumentCmd } from '@/lib/asset/imageDocument/sceneAdapter'
import { assetSourcePool } from '@/lib/asset/sources'
import { acquireSceneText } from '@/lib/export/text'
import { initHistory } from '@/lib/editor/history'
import type { ChronoScene } from '@/lib/types'
import type { ProjectOpenTarget } from './desktopProjects'

export type { DocumentKind, DocumentRef }

/** A selected document wins over saved navigation. Multiple documents
 * without a live target open a gallery instead of guessing a scene. */
export function projectTarget(value: unknown, requested?: ProjectOpenTarget): ProjectOpenTarget {
  const { documents, start, kind } = describeDocument(value)
  if (requested?.sceneId) {
    if (!documents.some(item => item.id === requested.sceneId && item.kind === requested.kind))
      throw new Error('The selected document no longer exists.')
    return requested
  }
  if (requested) return requested
  if (start) return { kind: start.kind, sceneId: start.id }
  return { kind: kind === '2d' ? '2d' : documents[0]?.kind ?? 'image' }
}

/** Publish a validated image package on an isolated canvas, not the live
 * scene. Embed its preview before releasing temporary source and output pins. */
async function imageScene(base: ChronoScene, draft: ImageDocumentSnapshot, signal: AbortSignal) {
  const doc = draft.document
  const raster = await acquireImageDocumentRaster(doc, draft.assets, { frame: doc.frames[0], sheet: doc.frames.length > 1, signal })
  try {
    const preview = assetSourcePool.create(raster.value.blob)
    try {
      const result = makeApplyImageDocumentCmd(base, doc, draft.assets, preview.url, raster.value.blob.size)
      return await serializeFirst(result.command.execute(base), { kind: 'image', id: result.assetId }, signal)
    } finally { preview.release() }
  } finally { raster.release() }
}

/** Materialize the complete first document before reserving any folder. */
async function serializeFirst(scene: ChronoScene, first: DocumentRef, signal: AbortSignal) {
  const text = await acquireSceneText(scene, 'editor-json', { session: { sessionId: crypto.randomUUID(), history: initHistory(scene), start: first } }, { signal })
  try { return { json: text.value.text, target: { kind: first.kind, sceneId: first.id } } }
  finally { text.release() }
}

/** Prepare portable media via the normal importer. No live commands are
 * dispatched on cancellation or when folder creation subsequently fails. */
export async function prepareProject(settings: WelcomeProjectSettings, mode: DocumentKind, signal: AbortSignal) {
  const scene = createWelcomeProject(settings)
  if (mode === '2d') return serializeFirst(scene, { kind: mode, id: 'main' }, signal)
  scene.implicitCanvas = true
  const { width, height } = scene.composition
  if (mode === 'image') return imageScene(scene, { document: newImageDocument(width, height, settings.name), assets: [] }, signal)
  const file = new File([JSON.stringify(emptyModelSceneDocument())], 'Scene.gltf', { type: 'model/gltf+json' })
  const imported = await importManager.importFile(file, {}, undefined, { signal })
  try {
    const model = imported.layers[0]
    const next = makeImportProjectModelCmd(model, imported.assets, settings.name, { width, height }).execute(scene)
    return await serializeFirst(next, { kind: '3d', id: model.id }, signal)
  } finally { releaseImportSources(imported) }
}

/** Accept legacy source files and standalone packages. Keep the original
 * bytes intact. Folder-relative media must be opened through its owning folder. */
export async function prepareDocument(file: File, signal: AbortSignal, expected?: DocumentKind) {
  if (file.size > 64 * 1024 ** 2) throw new Error('Document exceeds the source size limit.')
  const value = JSON.parse(await file.text())
  signal.throwIfAborted()
  const description = describeDocument(value)
  const target = projectTarget(value)
  if (expected && target.kind !== expected) throw new Error('Open this document in its matching editor.')
  if (value.format === 'chorono-image') {
    const draft = await readImageDocumentPackage(file, signal)
    const base = createWelcomeProject({ name: draft.document.name || 'Image', presetId: 'square', frameRate: 30 })
    base.implicitCanvas = true
    return imageScene(base, draft, signal)
  }
  if (value.kind === '3d' && value.model3d) {
    if (value.files?.length && !value.assets?.length) throw new Error('Open the project folder to resolve the model assets.')
    const base = createWelcomeProject({ name: value.name, presetId: 'youtube', frameRate: 30 })
    base.implicitCanvas = true
    base.assets = value.assets ?? []
    base.projectModelScenes = [{ id: value.id, name: value.name, model3d: value.model3d, assetGroups: value.assetGroups }]
    return serializeFirst(base, { kind: '3d', id: value.id }, signal)
  }
  if (value.kind === '2d' && value.source) {
    if (value.source.assets.some((asset: {storage?: {mode?: string}}) => asset.storage?.mode === 'projectPackage'))
      throw new Error('Open the project folder to resolve its media.')
    return { json: JSON.stringify(value.source), target: { kind: '2d' as const, sceneId: 'main' } }
  }
  if (description.kind === '3d' && !value.choronoSource) value.implicitCanvas = true
  return { json: JSON.stringify(value), target }
}
