'use client'
import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react'
import { importManager, type ImportManager } from '@/lib/import/ImportManager'
import { editorAnalytics } from '@/lib/editor/analytics'
import { initImportPipeline } from '@/lib/import/initImportPipeline'
import { toast } from '@/lib/toast/toast'
import { makeImportProjectModelCmd, makeProjectModelAssetCmd, type ProjectModelFrame } from '@/lib/editor/commands-project-model'
import type { EditorCommand } from '@/lib/editor/commands-keyframe'
import type { ImportResult, ImportProgress, ImportPreflight, SpriteImportOptions, BaseImportOptions, LottieImportOptions } from '@/lib/import/types'
import { releaseImportSources } from '@/lib/import/resources/importSources'
import { ImportActivity, type ImportOperation } from '@/lib/import/lifecycle/ImportActivity'
import { editorSceneDocumentLoader, type SceneDocumentSource } from '@/lib/editor/document'
import { stageExternal2DComposition } from '@/lib/editor/session/External2DComposition'
import { makeImportImagePaintCmd, imagePaintTargetSignature } from '@/lib/editor/commands-image-paint'
import { makeImportAssetsCmd } from '@/lib/editor/commands-import'
import { makeReimportAssetCmd } from '@/lib/editor/commands-reimport-asset'
import { makeApplyImageDocumentCmd } from '@/lib/asset/imageDocument/sceneAdapter'
import { acquireImageDocumentRaster } from '@/lib/asset/imageDocument/output'
import { imageDocumentAssetIds } from '@/lib/asset/imageDocument/validation'
import { assetSourcePool } from '@/lib/asset/sources'
import { modelAssetService } from '@/lib/model3d/resources/ModelAssetService'
import { IMAGE_DOCUMENT_LIMITS } from '@/lib/asset/imageDocument'
import type { Asset, ChronoScene } from '@/lib/types'
import type { ProjectModelAssetGroup } from '@/lib/model3d/source/projectModelScenes'
import { reportImportResult } from './import/reportImportResult'

type ImportPort = Pick<ImportManager, 'importFile' | 'importFileAs' | 'importUrl' | 'importClipboardItem' | 'preflight' | 'canImport'>
interface PaintImageImportTarget { assetId?: string; expected?: string }
type FileImportOptions = Pick<BaseImportOptions, 'viewportDrop' | 'timelineId' | 'startMs'> & Pick<LottieImportOptions, 'dotLottieAnimationId'>
export interface UseImportOptions {
  dispatchCommand: (command: EditorCommand) => void
  getScene?: () => ChronoScene
  canWriteProjectAssets?: () => boolean
  onSelectLayer?: (id: string) => void
  onSelectTimeline?: (id: string) => void
  selectedTimelineId?: string | null
  currentTimeMs?: number
  /** Stable getter for runtime document identity, not scene ID/revision. Omit
   * only in standalone hosts whose document lives exactly as long as this hook. */
  getDocumentSignal?: () => AbortSignal
  /** Injectable routing contract for private hosts/tests; default app singleton. */
  manager?: ImportPort
  /** Desktop 2D workspaces accept media and documents, but no standalone model assets. */
  allowCompositionModels?: boolean
  /** Project-source preparation only; caller controls actual reset/adoption. */
  sceneLoader?: SceneDocumentSource
}
export interface UseImportReturn {
  /** Latest open wins; onOpen is synchronous and may reset the document. */
  openScene: (file: File, onOpen: (scene: ChronoScene) => void, onError?: (error: Error) => void) => Promise<boolean>
  importCompositionFile: (file: File, compositionId: string, onAdopt: (scene: ChronoScene) => void) => Promise<boolean>
  importFile: (file: File, options?: FileImportOptions) => Promise<ImportResult | null>
  importProjectModel: (file: File, sceneName?: string, frame?: ProjectModelFrame) => Promise<ImportResult | null>
  importProjectSceneAsset: (file: File, sceneId: string, group: ProjectModelAssetGroup) => Promise<boolean>
  importProjectImage: (file: File) => Promise<Asset | null>
  reimportProjectAsset: (file: File, target: Asset) => Promise<boolean>
  importPaintImage: (file: File, layerId?: string, target?: PaintImageImportTarget) => Promise<ImportResult | null>
  importFiles: (files: FileList | File[]) => Promise<ImportResult[]>
  importUrl: (url: string) => Promise<ImportResult | null>
  importFromClipboard: () => Promise<ImportResult | null>
  importSpriteSheet: (file: File, options: SpriteImportOptions) => Promise<ImportResult | null>
  preview: (file: File) => Promise<ImportPreflight | null>
  canImport: (file: File) => Promise<boolean>
  importing: boolean
  activeCount: number
  settlingCount: number
  label: string | null
  progress: ImportProgress | null
  cancel: () => void
}

/** Document-scoped UI integration for every import entry point. Each action
 * captures placement and document once; multi-file actions cannot spill into a
 * replacement document. Cancellation stops publication/UI immediately while
 * native jobs keep their actual settlement/byte owners. Sync dispatch adopts
 * source leases before creator release. Late success/failure/progress is quiet.
 * Injected managers remain externally owned; this hook never cancels a global
 * queue. Mutable request controllers never enter undo or serialized scene data. */
export function useImport(options: UseImportOptions): UseImportReturn {
  const optionsRef = useRef(options)
  optionsRef.current = options
  const fallback = useRef<AbortController | null>(null)
  if (!fallback.current) fallback.current = new AbortController()
  const getDocumentSignal = useCallback(() => optionsRef.current.getDocumentSignal?.() ?? fallback.current!.signal, [])
  const activityRef = useRef<ImportActivity | null>(null)
  if (!activityRef.current) activityRef.current = new ImportActivity()
  const activity = activityRef.current
  const latestOpen = useRef<ImportOperation | null>(null)
  const status = useSyncExternalStore(activity.subscribe, activity.getSnapshot, activity.getSnapshot)
  useLayoutEffect(() => { activity.start(); return () => activity.stop() }, [activity])
  useEffect(() => { if (!options.manager) initImportPipeline() }, [options.manager])

  /** Transfer only to the captured live document; always release creator leases
   * after synchronous adoption or stale/fatal/throwing-command discard. */
  const commit = useCallback((result: ImportResult, label: string, operation: ImportOperation,
    destination: 'composition' | 'project-model' = 'composition', sceneName?: string, frame?: ProjectModelFrame): ImportResult | null => {
    try {
      if (!operation.isCurrent()) return null
      const fatal = result.errors.find(error => error.fatal)
      if (fatal) { toast.error(`Import failed: ${label}`, { detail: fatal.message }); return null }
      const projectModel = destination !== 'composition'
      if (!projectModel && optionsRef.current.allowCompositionModels === false &&
          result.kind === 'asset' && result.layers.some(layer => layer.type === 'model3d')) {
        toast.info('Open 3D Modeling to import this model.')
        return null
      }
      const command = projectModel ? makeImportProjectModelCmd(result.layers[0], result.assets, sceneName, frame) : result.commands[0]
      if (command) optionsRef.current.dispatchCommand(command)
      if (!operation.isCurrent()) return null
      if (!projectModel && result.layers[0]) optionsRef.current.onSelectLayer?.(result.layers[0].id)
      if (!projectModel && (result.format === 'application/lottie+json' || result.format === 'application/dotlottie'
        || result.format === 'application/ae-package') && result.timelines[0])
        optionsRef.current.onSelectTimeline?.(result.timelines[0].id)
      if (operation.isCurrent() && sceneName === undefined) reportImportResult(result, label, projectModel)
      editorAnalytics.imported(result.format, projectModel ? '3d' : '2d')
      return result
    } finally { releaseImportSources(result) }
  }, [])

  /** One action scope spans all awaits, including native clipboard permission.
   * The matching operation alone may finish/update its status. */
  const run = useCallback(async <T,>(label: string, fallbackValue: T,
    work: (operation: ImportOperation, port: ImportPort, placement: { timelineId?: string; startMs: number }) => Promise<T>): Promise<T> => {
    let operation: ImportOperation | undefined
    try {
      operation = activity.begin(label, getDocumentSignal)
      const current = optionsRef.current
      return await work(operation, current.manager ?? importManager,
        { timelineId: current.selectedTimelineId ?? undefined, startMs: current.currentTimeMs ?? 0 })
    } catch (error) {
      if ((!operation || operation.isCurrent()) && (error as Error).name !== 'AbortError') {
        toast.error(`Import failed: ${label}`, { detail: (error as Error).message })
        console.error('[import] failed:', label, error)
      }
      return fallbackValue
    } finally { operation?.finish() }
  }, [activity, getDocumentSignal])

  /** Project opening has latest-request ownership independent of merge imports.
   * A replacement open cancels only the previous open; adopting a prepared scene
   * synchronously resets/aborts the old document, including ordinary imports. */
  const openScene = useCallback((file: File, onOpen: (scene: ChronoScene) => void, onError?: (error: Error) => void) => {
    latestOpen.current?.cancel()
    return run(file.name, false, async operation => {
      latestOpen.current = operation
      operation.report({ stage: 'reading', label: 'Preparing scene document…', progress: 0.05 })
      try {
        const scene = await (optionsRef.current.sceneLoader ?? editorSceneDocumentLoader).load(file, { signal: operation.signal })
        if (!operation.isCurrent()) return false
        onOpen(scene)
        return true
      } catch (error) {
        if (operation.isCurrent() && (error as Error).name !== 'AbortError') onError?.(error as Error)
        throw error
      } finally { if (latestOpen.current === operation) latestOpen.current = null }
    })
  }, [run])

  /** Stage a standalone composition through the scene-file reader. Publication
   * stays synchronous and happens only while the original document is current. */
  const importCompositionFile = useCallback((file: File, compositionId: string, onAdopt: (scene: ChronoScene) => void) =>
    run(file.name, false, async operation => {
      operation.report({ stage: 'reading', label: 'Preparing 2D Composition…', progress: 0.05 })
      const raw = await (optionsRef.current.sceneLoader ?? editorSceneDocumentLoader).load(file, { signal: operation.signal })
      const scene = await stageExternal2DComposition(raw, compositionId, operation.signal)
      if (!operation.isCurrent()) return false
      onAdopt(scene)
      return true
    }), [run])

  const importFile = useCallback((file: File, options?: FileImportOptions) => run<ImportResult | null>(file.name, null, async (op, port, placement) =>
    commit(await port.importFile(file, { ...placement, ...options }, op.report, { signal: op.signal }), file.name, op)), [run, commit])

  /** Import a standalone 3D scene using the same bounded loader and asset leases. */
  const importProjectModel = useCallback((file: File, sceneName?: string, frame?: ProjectModelFrame) =>
    run<ImportResult | null>(file.name, null, async (op, port) => commit(
      await port.importFile(file, {}, op.report, { signal: op.signal }), file.name, op, 'project-model', sceneName, frame)), [run, commit])

  /** Publish the prepared asset and folder link as one command in the captured
   * project. The ordinary importer still owns admission and source leases. */
  const importProjectSceneAsset = useCallback((file: File, sceneId: string, group: ProjectModelAssetGroup) =>
    run(file.name, false, async (op, port) => {
      const result = await port.importFile(file, {}, op.report, { signal: op.signal })
      try {
        if (!op.isCurrent()) return false
        if (optionsRef.current.canWriteProjectAssets?.() === false) throw new Error('Close the current draft or gesture before adding a file.')
        const fatal = result.errors.find(error => error.fatal)
        if (fatal) throw new Error(fatal.message)
        const asset = result.assets.length === 1 ? result.assets[0] : undefined
        if (!asset) throw new Error('Choose a single image or model asset.')
        optionsRef.current.dispatchCommand(makeProjectModelAssetCmd(sceneId, group, asset.id, true, asset))
        if (op.isCurrent()) toast.success(`Added ${file.name} to the 3D scene`)
        if (op.isCurrent()) editorAnalytics.imported(result.format, '3d')
        return true
      } finally { releaseImportSources(result) }
    }), [run])

  /** Register one editable static image without inserting a composition layer.
   * The current document adopts the source before the import releases its lease. */
  const importProjectImage = useCallback((file: File) => run<Asset | null>(file.name, null, async (op, port) => {
    const result = await port.importFile(file, {}, op.report, { signal: op.signal })
    try {
      if (!op.isCurrent()) return null
      const fatal = result.errors.find(error => error.fatal)
      if (fatal) throw new Error(fatal.message)
      const asset = result.assets.length === 1 ? result.assets[0] : undefined
      if (asset?.type !== 'image') throw new Error('Choose a static PNG, JPEG, WebP or AVIF image.')
      const limit = IMAGE_DOCUMENT_LIMITS.dimension
      if (!asset.width || !asset.height || asset.width > limit || asset.height > limit) {
        throw new Error(`Choose an image up to ${limit} × ${limit} pixels for Texture Edit.`)
      }
      if (optionsRef.current.canWriteProjectAssets?.() === false) throw new Error('Finish the current edit before adding an image.')
      optionsRef.current.dispatchCommand(makeImportAssetsCmd([asset], []))
      return op.isCurrent() ? asset : null
    } finally { releaseImportSources(result) }
  }), [run])

  /** Stage a compatible file using the ordinary bounded import pipeline. The
   * shared revision is published only after decode, scope and stale checks. */
  const reimportProjectAsset = useCallback((file: File, target: Asset) => run(file.name, false, async (op, port) => {
    const scene = optionsRef.current.getScene?.()
    if (!scene?.assets.includes(target)) throw new Error('The selected asset changed. Reopen Reimport.')
    const result = await port.importFile(file, {}, op.report, { signal: op.signal })
    try {
      if (!op.isCurrent()) return false
      const fatal = result.errors.find(error => error.fatal)
      if (fatal) throw new Error(fatal.message)
      const asset = result.assets.length === 1 ? result.assets[0] : undefined
      if (!asset || asset.type !== target.type || (asset.type !== 'image' && asset.type !== 'model3d'))
        throw new Error('Choose a file of the same asset type.')
      if (asset.type === 'image' && (!asset.width || !asset.height || Math.max(asset.width, asset.height) > IMAGE_DOCUMENT_LIMITS.dimension))
        throw new Error('Choose a static image up to 4096 × 4096 pixels.')
      const publish = (command: EditorCommand) => {
        if (!op.isCurrent()) return false
        if (optionsRef.current.canWriteProjectAssets?.() === false) throw new Error('Finish the active edit before publishing Reimport.')
        optionsRef.current.dispatchCommand(command)
        toast.success(`Reimported ${target.name}`)
        return true
      }
      if (asset.type === 'model3d') {
        const before = await modelAssetService.acquire(target, { signal: op.signal })
        try {
          const after = await modelAssetService.acquire(asset, { signal: op.signal })
          try {
            const oldInventory = before.value.inventory, newInventory = after.value.inventory
            if (!oldInventory || !newInventory || after.value.isExplicitEmptyScene) throw new Error('Choose a GLB or glTF model with geometry.')
            return publish(makeReimportAssetCmd(scene, target, asset, { before: oldInventory, after: newInventory }))
          } finally { after.release() }
        } finally { before.release() }
      }
      if (target.editableImage) {
        const document = target.editableImage
        const ids = imageDocumentAssetIds(document)
        const [id] = ids
        if (ids.length !== 1 || document.frames.length !== 1 || scene.assets.find(source => source.id === id)?.type !== 'image')
          throw new Error('This texture needs a single bitmap source for Reimport. Update its layers in Texture Edit.')
        const dependency = { ...asset, id }
        const raster = await acquireImageDocumentRaster(document, [dependency], { signal: op.signal })
        try {
          if (!op.isCurrent()) return false
          const { blob } = raster.value
          const output = assetSourcePool.create(blob)
          try {
            const apply = makeApplyImageDocumentCmd(scene, document, [dependency], output.url, blob.size, { replaceId: target.id })
            return publish({ ...apply.command, label: 'Reimport texture source', execute(current) {
              const next = apply.command.execute(current)
              return { ...next, assets: next.assets.map(item => item.id === target.id ? { ...item,
                metadata: { ...target.metadata, ...item.metadata, reimported: true } } : item) }
            } })
          } finally { output.release() }
        } finally { raster.release() }
      }
      return publish(makeReimportAssetCmd(scene, target, asset))
    } finally { releaseImportSources(result) }
  }), [run])

  /** Reuse bounded static-image probing, URL leases and document cancellation;
   * only the final transaction differs from ordinary image-layer insertion. */
  const importPaintImage = useCallback((file: File, layerId?: string, target?: PaintImageImportTarget) => run<ImportResult | null>(file.name, null, async (op, port) => {
    const source = optionsRef.current.getScene?.()
    if (!source) throw new Error('Image paint import requires the current scene host.')
    const expected = target?.expected ?? imagePaintTargetSignature(source, layerId)
    const result = await port.importFile(file, {}, op.report, { signal: op.signal })
    try {
      if (!op.isCurrent()) return null
      const error = result.errors.find(item => item.fatal)
      if (error) throw new Error(error.message)
      const asset = result.assets.length === 1 ? result.assets[0] : undefined
      if (!asset || asset.type !== 'image') throw new Error('Choose a static PNG, JPEG, WebP or AVIF image.')
      if (optionsRef.current.canWriteProjectAssets?.() === false) throw new Error('Finish the active draft or gesture before assigning the image.')
      const known = target?.assetId ? optionsRef.current.getScene?.().assets.find(item => item.id === target.assetId) : undefined
      const adopted = known ?? (target?.assetId ? { ...asset, id: target.assetId } : asset)
      optionsRef.current.dispatchCommand(makeImportImagePaintCmd(adopted, expected, layerId))
      if (op.isCurrent()) toast.success(`Image assigned: ${file.name}`)
      return result
    } finally { releaseImportSources(result) }
  }), [run])

  const importFiles = useCallback((files: FileList | File[]) => run<ImportResult[]>('Files', [], async (op, port, placement) => {
    const results: ImportResult[] = []
    for (const file of Array.from(files)) {
      if (!op.isCurrent()) break
      try {
        const result = commit(await port.importFile(file, placement, op.report, { signal: op.signal }), file.name, op)
        if (result) results.push(result)
      } catch (error) {
        if (!op.isCurrent() || (error as Error).name === 'AbortError') break
        toast.error(`Import failed: ${file.name}`, { detail: (error as Error).message })
      }
    }
    return results
  }), [run, commit])

  const importUrl = useCallback((url: string) => {
    const trimmed = url.trim()
    if (!trimmed) return Promise.resolve(null)
    const label = trimmed.split('/').pop() || trimmed
    return run<ImportResult | null>(label, null, async (op, port, placement) =>
      commit(await port.importUrl(trimmed, placement, op.report, { signal: op.signal }), label, op))
  }, [run, commit])

  const importFromClipboard = useCallback(() => run<ImportResult | null>('Clipboard', null, async (op, port, placement) => {
    if (typeof navigator === 'undefined' || !navigator.clipboard?.read) throw new Error('Clipboard import is not supported in this browser.')
    const items = await navigator.clipboard.read()
    for (const item of items) {
      if (!op.isCurrent()) return null
      const result = await port.importClipboardItem(item, placement, op.report, { signal: op.signal })
      if (result) return commit(result, 'clipboard', op)
    }
    if (op.isCurrent()) toast.info('No importable image found on the clipboard')
    return null
  }), [run, commit])

  const importSpriteSheet = useCallback((file: File, opts: SpriteImportOptions) =>
    run<ImportResult | null>(file.name, null, async (op, port, placement) =>
      commit(await port.importFileAs(file, 'image/spritesheet', { ...placement, ...opts }, op.report, { signal: op.signal }), file.name, op)), [run, commit])

  const preview = useCallback((file: File) => run<ImportPreflight | null>(file.name, null, async (op, port) => {
    const result = await port.preflight(file, undefined, { signal: op.signal })
    if (!op.isCurrent()) return null
    if (optionsRef.current.allowCompositionModels === false && result.format.startsWith('model/')) {
      toast.info('Open 3D Modeling to import this model.')
      return null
    }
    return result
  }), [run])
  const canImport = useCallback((file: File) => run('Format check', false, async (op, port) => {
    const result = await port.canImport(file, { signal: op.signal })
    return op.isCurrent() && result.supported
  }), [run])

  return { openScene, importCompositionFile, importFile, importProjectModel, importProjectSceneAsset, importProjectImage, reimportProjectAsset, importPaintImage, importFiles, importUrl, importFromClipboard, importSpriteSheet, preview, canImport,
    importing: status.active > 0, activeCount: status.active, settlingCount: status.settling,
    label: status.label, progress: status.progress, cancel: activity.cancel }
}
