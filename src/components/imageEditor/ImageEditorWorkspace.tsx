'use client'

import { DesktopMenuSlot, editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import type { ImageProjectSave } from './ImageProjectSave'
import { useState, useRef, useEffect, useLayoutEffect, useCallback, useMemo, useSyncExternalStore, useId } from 'react'
import type { ReactNode } from 'react'
import type { Asset } from '@/lib/types'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { resolveDocumentName } from '@/lib/editor/documentName'
import {
  ImageDocumentRenderer, ImageDocumentStore, newImageDocument, editImageDocument, imageDocumentAssetIds, imageId, IMAGE_DOCUMENT_LIMITS,
  type ImageEdit, type LayeredImageDocument, type ImageDocumentSnapshot,
} from '@/lib/asset/imageDocument'
import { imageDocumentFromAsset, makeApplyImageDocumentCmd } from '@/lib/asset/imageDocument/sceneAdapter'
import { acquireImageDocumentSources, acquireImageDocumentRaster, acquireImageDocumentPackage, readImageDocumentPackage } from '@/lib/asset/imageDocument/output'
import { ImageHandler } from '@/lib/import/handlers/asset/ImageHandler'
import { releaseImportSources } from '@/lib/import/resources/importSources'
import { assetSourcePool } from '@/lib/asset/sources'
import { downloadOutput } from '@/lib/export/resources'
import ScrubInput from '@/components/inputs/ScrubInput'
import { imageFrameTicks, imagePlaybackFrames } from '@/lib/asset/imageDocument/timing'
import { frameAtTime } from '@/lib/frameSequence/frameMath'
import { assignedLayerImageId } from '@/lib/paint/layerImage'
import { STATIC_IMAGE_ACCEPT } from '@/lib/import/acceptFormats'
import { useOpenDesktopSettings } from '@/components/desktop/settings/DesktopSettingsScope'
import { ImageSnapControls } from './ImageSnapControls'
import { useTextureViewSettings, type TextureViewSettings } from './useTextureViewSettings'
import { ImageCanvas, type ImageTool, type ImageBrushSettings, type ImageClipboardShortcut, type ImageSelectionControls, type ImageViewportSample } from './ImageCanvas'
import { ImageLayerPanel, type ImageCommand, type ImageInspectorPanel } from './ImageLayerPanel'
import { ImageFrames } from './ImageFrames'
import { ImageToolRail, ImageToolSettings, imageToolShortcuts } from './ImageWorkspaceTools'
import { ImageWorkspaceMenu, type ImageMenuItem } from './ImageWorkspaceMenu'
import { ImageColorDock, type ImageColorTab } from './ImageColorDock'
import { ImageChannelPreview, type ImageViewChannel } from './ImageChannelPreview'
import { TextureEditPanelDock } from './TextureEditPanelDock'
import styles from './imageEditor.module.css'

/** A single-frame consumer borrows composited draft pixels and adopts the
 * raster lease synchronously on Apply. The draft continues to own its sources. */
export interface ImageTextureBinding {
  name: string
  uvGuide: string
  partialGuide?: boolean
  statusLabel?: string
  preview?: ReactNode
  onComposite?(canvas: HTMLCanvasElement): void
  assertCurrent?(): void
  onApply(document: LayeredImageDocument, dependencies: Asset[], url: string, bytes: number): void
}

/** Identifies the static 2D source slot that receives the published draft. */
export interface LayerTextureTarget { id: string; name: string; width: number; height: number }

interface ImageEditorWorkspaceProps {
  projectSave?: ImageProjectSave
  asset?: Asset
  assets?: Asset[]
  editor?: EditorStateReturn
  onClose(): void
  onApplied?(layerId?: string): void
  initial?: ImageDocumentSnapshot
  binding?: ImageTextureBinding
  assetWorkspace?: boolean
  /** Host a linked draft inside the current Texture Edit workspace. */
  boundWorkspace?: boolean
  viewSettings?: TextureViewSettings
  preferSharedAsset?: boolean
  layerTarget?: LayerTextureTarget
  meshTexture?: { layerId: string; expectedAssetId: string }
}

type WorkspaceView = 'image' | 'sprite' | 'texture'
type ApplyScope = 'new' | 'shared' | 'mesh'
type DraftAction = 'close' | 'new' | 'open'
const viewLabels = { image: 'Image', sprite: 'Sprite', texture: 'Texture' } as const
const noImages: ReadonlyMap<string, CanvasImageSource> = new Map()

function initialLayer(document: LayeredImageDocument) {
  return document.layers.findLast(layer => layer.kind === 'raster' && layer.visible && !layer.locked)?.id ?? document.layers.at(-1)?.id ?? ''
}

/** Resolves draft dependencies only when their IDs or immutable URIs change.
 * The loaded snapshot holds decoding leases until replacement or unmount. */
function useImageWorkspaceSources(snapshot: ImageDocumentSnapshot, onError: (error: string) => void) {
  const key = useMemo(() => JSON.stringify(imageDocumentAssetIds(snapshot.document).sort().map(id =>
    [id, snapshot.assets.find(asset => asset.id === id)?.url])), [snapshot])
  const [loaded, setLoaded] = useState<{ key: string; images: ReadonlyMap<string, CanvasImageSource>; failed?:boolean }>()
  useEffect(() => {
    const controller = new AbortController()
    let prepared: Awaited<ReturnType<typeof acquireImageDocumentSources>> | undefined
    acquireImageDocumentSources(snapshot.document, snapshot.assets, controller.signal).then(result => {
      if (controller.signal.aborted) { result.release(); return }
      prepared = result
      setLoaded({ key, images: result.images })
    }).catch((error: unknown) => {
      if (controller.signal.aborted) return
      setLoaded({ key, images: noImages, failed:true })
      onError(error instanceof Error ? error.message : String(error))
    })
    return () => { controller.abort(); prepared?.release() }
  // The dependency key describes the actual input images for this lease.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, onError])
  return { loading: loaded?.key !== key, ready:loaded?.key===key&&!loaded.failed, images: loaded?.key === key ? loaded.images : noImages }
}

/** Coordinates one raster document across Image, Sprite, and Texture views.
 * Source history belongs to the draft. The surrounding editor receives an
 * atomic result only after a frozen output job and target validation succeed. */
export function ImageEditorWorkspace({ projectSave, asset, assets = [], editor, onClose, onApplied, initial, binding, assetWorkspace = false, boundWorkspace = false, viewSettings, preferSharedAsset, meshTexture, layerTarget }: ImageEditorWorkspaceProps) {
  const clipboardShortcut = useRef<ImageClipboardShortcut>(null)
  const [store] = useState(() => {
    const draft = initial ?? imageDocumentFromAsset(asset, assets)
    return new ImageDocumentStore(draft.document, draft.assets)
  })
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const doc = snapshot.document
  const [targetId, setTargetId] = useState(asset?.id)
  const [copyName, setCopyName] = useState<string>()
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'failed'>('idle')
  const [baseline] = useState(() => editor ? { revision: editor.getRevision(), document: editor.getDocumentSignal() } : null)
  const abort = useRef(new AbortController())
  const activeJob = useRef<AbortController | null>(null)
  const root = useRef<HTMLElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const openInput = useRef<HTMLInputElement>(null)
  const imageInput = useRef<HTMLInputElement>(null)
  const inspectorToggle = useRef<HTMLButtonElement>(null)
  const dock = useRef<HTMLDivElement>(null)
  const [selected, setSelected] = useState(() => initialLayer(doc))
  const [frame, setFrame] = useState(doc.frames[0])
  const [target, setTarget] = useState<'paint' | 'mask'>('paint')
  const [view, setView] = useState<WorkspaceView>(binding || meshTexture ? 'texture' : doc.frames.length > 1 ? 'sprite' : 'image')
  const [tool, setTool] = useState<ImageTool>('brush')
  const [brush, setBrush] = useState<ImageBrushSettings>({
    size: binding ? 24 : 12, opacity: 1, flow: 1, hardness: binding ? 1 : .8, color: '#d97347',
  })
  const localView = useTextureViewSettings({ persist: !viewSettings, model: Boolean(binding) })
  const { snap, overlay } = viewSettings ?? localView
  const { rulers, guides } = overlay.values
  const openDesktopSettings = useOpenDesktopSettings()
  const rasterSnap = useMemo(() => ({ ...snap.settings, grid: { ...snap.settings.grid, sizePx: Math.round(snap.settings.grid.sizePx) } }), [snap.settings])
  const [tolerance, setTolerance] = useState(24)
  const [wandSoftness, setWandSoftness] = useState(0)
  const [wandConnectivity, setWandConnectivity] = useState<4 | 8>(4)
  const [zoom, setZoom] = useState(1)
  const [onion, setOnion] = useState(false)
  const [maskView, setMaskView] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [inspector, setInspector] = useState(false)
  const [inspectorRequest, showBoundInspector] = useState(0)
  const [inspectorPanel, setInspectorPanel] = useState<ImageInspectorPanel>('properties')
  const [repeat, setRepeat] = useState(false)
  const [cleanFrame, setCleanFrame] = useState<{ canvas: HTMLCanvasElement } | null>(null)
  const [colorTab, setColorTab] = useState<ImageColorTab>(doc.frames.length > 1 ? 'palette' : binding || meshTexture ? 'navigator' : 'color')
  const [channel, setChannel] = useState<ImageViewChannel>('rgba')
  const fitCanvas = useRef<(() => void) | null>(null)
  const channelFilterId = useId().replaceAll(':', '') + '-texture-channel'
  const [showGuide, setShowGuide] = useState(true)
  const [pending, setPending] = useState(false)
  const [gesture, setGesture] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<DraftAction | null>(null)
  const [newDialog, setNewDialog] = useState(Boolean(layerTarget && !asset))
  const [newName, setNewName] = useState('')
  const [width, setWidth] = useState(layerTarget?.width ?? 512)
  const [height, setHeight] = useState(layerTarget?.height ?? 512)
  const [scope, setScope] = useState<ApplyScope>(meshTexture ? 'mesh' : preferSharedAsset && asset ? 'shared' : 'new')
  const [addLayer, setAddLayer] = useState(!asset && !assetWorkspace && !meshTexture && !layerTarget)
  const [selection, setSelection] = useState<ImageSelectionControls | null>(null)
  const [viewDraft, setViewDraft] = useState<{ base: LayeredImageDocument; preview: LayeredImageDocument }>()
  const [sample, setSample] = useState<ImageViewportSample>()
  const report = useCallback((message: string) => setError(message), [])
  const { images, loading, ready } = useImageWorkspaceSources(snapshot, report)
  const busy = pending || gesture || loading || playing
  const staticTarget = Boolean(binding || layerTarget)
  const sharedUses = layerTarget && asset ? editor?.committedScene.layers.filter(layer => assignedLayerImageId(layer) === asset.id).length ?? 0 : 0
  const cancelNew = () => { if (layerTarget) onClose(); else setNewDialog(false) }
  const currentLayer = doc.layers.find(layer => layer.id === selected)
  const frameIndex = Math.max(0, doc.frames.indexOf(frame))
  const dialogKey = copyName !== undefined ? 'copy' : confirm ? `confirm:${confirm}` : newDialog ? 'new' : null
  const activeDialog = dialogKey !== null
  const isF1 = doc.schemaVersion === 5
  const previewDocument = viewDraft?.base === doc ? viewDraft.preview : undefined
  const showRepeat = view === 'texture' && repeat
  const wantsCleanFrame = showRepeat || colorTab === 'navigator'
  const upgradePreview = !isF1 && previewDocument?.schemaVersion === 5

  useEffect(() => {
    const controller = new AbortController()
    abort.current = controller
    store.start()
    const previous = window.document.activeElement as HTMLElement | null
    root.current?.focus()
    return () => { controller.abort(); activeJob.current?.abort(); store.stop(); previous?.focus() }
  }, [store])
  useEffect(() => {
    const wrapper = content.current
    if (!activeDialog || !wrapper) return
    const previous = window.document.activeElement as HTMLElement | null
    wrapper.inert = true
    root.current?.querySelector<HTMLElement>(`[data-draft-dialog] [data-dialog-focus]`)?.focus()
    return () => {
      wrapper.inert = false
      if (previous?.isConnected && wrapper.contains(previous)) previous.focus()
    }
  }, [activeDialog, dialogKey])
  useEffect(() => {
    if (inspector) dock.current?.querySelector<HTMLElement>('button:not(:disabled)')?.focus()
  }, [inspector])
  useEffect(() => {
    if (!doc.frames.includes(frame)) setFrame(doc.frames.at(-1)!)
    if (!currentLayer) { setSelected(initialLayer(doc)); setTarget('paint') }
    if (target === 'mask' && !currentLayer?.mask) { setTarget('paint'); setMaskView(false) }
  }, [doc, frame, currentLayer, target])
  useEffect(() => {
    if (!playing) return
    const start = performance.now()
    const frames = imagePlaybackFrames(doc)
    const index = Math.max(0, frames.indexOf(frame))
    let raf = 0
    function tick() {
      const current = (index + frameAtTime(performance.now() - start, 0, { assetId: doc.id, columns: frames.length,
        rows: 1, frameCount: frames.length, frameWidth: doc.width, frameHeight: doc.height, fps: doc.fps, loop: true })) % frames.length
      setFrame(frames[current])
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  // Playback advances the frame from a captured clock rather than restarting each frame.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, doc.fps, doc.frames, doc.frameHolds])

  const onComposite = useCallback((canvas: HTMLCanvasElement) => {
    binding?.onComposite?.(canvas)
    if (wantsCleanFrame) setCleanFrame({ canvas })
  }, [binding?.onComposite, wantsCleanFrame])
  const setColor = useCallback((color: string) => setBrush(current => ({ ...current, color })), [])
  const readEffectInput = useCallback(<T,>(layerId: string, effectId: string, signal: AbortSignal, consume: (pixels: Uint8ClampedArray) => T) => {
    return new ImageDocumentRenderer().readEffectInput(doc, frame, images, layerId, effectId, consume, signal)
  }, [doc, frame, images])
  const requestSample = useCallback((request?: ImageViewportSample) => {
    if (request) {
      setViewDraft(undefined)
      if (inspectorToggle.current?.getClientRects().length) setInspector(false)
    }
    setSample(request)
  }, [])

  const run: ImageCommand = edit => {
    setViewDraft(undefined)
    try {
      setError('')
      store.edit(edit)
      const current = store.getSnapshot().document
      if (edit.kind === 'addFrame') setFrame(current.frames.at(-1)!)
      return current
    } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)) }
  }

  function preview(edit?: ImageEdit) {
    if (!edit) { setViewDraft(undefined); return }
    try { setViewDraft({ base: doc, preview: editImageDocument(doc, edit) }) }
    catch { setViewDraft(undefined) } // Invalid field drafts are never published to the evaluator.
  }

  async function job(work: (signal: AbortSignal) => Promise<void>) {
    if (activeJob.current || gesture || playing || abort.current.signal.aborted) return
    const controller = new AbortController()
    activeJob.current = controller
    setPending(true)
    setViewDraft(undefined)
    setError('')
    try { await work(controller.signal) }
    catch (cause) { if (!controller.signal.aborted) report(cause instanceof Error ? cause.message : String(cause)) }
    finally {
      if (activeJob.current === controller) activeJob.current = null
      if (!abort.current.signal.aborted) setPending(false)
    }
  }

  function save(afterSave?: () => void) {
    void job(async signal => {
      const output = await acquireImageDocumentPackage(doc, snapshot.assets, signal)
      try {
        if (signal.aborted) return
        downloadOutput(output, blob => blob, doc.name + '.choronoimage.json')
        if (!projectSave) store.markSaved(snapshot)
        afterSave?.()
      } finally { output.release() }
    })
  }

  function raster(sheet = false, format: 'png' | 'webp' = 'png') {
    void job(async signal => {
      const output = await acquireImageDocumentRaster(doc, snapshot.assets, { sheet, frame, format, signal })
      try { if (!signal.aborted) downloadOutput(output, result => result.blob, doc.name + (sheet ? '_sheet' : '_frame') + '.' + format) }
      finally { output.release() }
    })
  }

  function assertSceneTarget() {
    binding?.assertCurrent?.()
    if (editor && baseline && (editor.getDocumentSignal() !== baseline.document || baseline.document.aborted ||
      editor.getRevision() !== baseline.revision || editor.isTransactionActive())) {
      throw new Error('The scene changed while this draft was open. Save the source and reopen it against the current scene.')
    }
  }

  /** One publication path for keyboard, menus and autosave. The draft and
   * preview remain leased until the native folder write has settled. */
  async function saveProjectImage(asName?: string): Promise<boolean> {
    if (!projectSave || !editor || !baseline || busy || !ready || previewDocument || sample || activeJob.current) return false
    let saved = false
    await job(async signal => {
      setSaveState('saving')
      const current = () => !signal.aborted && !abort.current.signal.aborted && !baseline.document.aborted &&
        editor.getDocumentSignal() === baseline.document && !editor.isTransactionActive() &&
        editor.getRevision() === baseline.revision && store.getSnapshot() === snapshot
      assertSceneTarget()
      const sourceDoc = asName ? { ...doc, name: asName, id: imageId() } : doc
      const output = await acquireImageDocumentRaster(sourceDoc, snapshot.assets, {
        sheet: sourceDoc.frames.length > 1, frame: sourceDoc.frames[0], signal,
      })
      try {
        if (!current()) return
        const preview = assetSourcePool.create(output.value.blob)
        try {
          const result = makeApplyImageDocumentCmd(editor.getScene(), sourceDoc, snapshot.assets, preview.url,
            output.value.blob.size, { replaceId: asName ? undefined : targetId })
          if (!await projectSave.persist(result.command, result.assetId, sourceDoc.name, current))
            throw new Error('Image not saved. Check the project folder, then retry or save a separate source file.')
          if (baseline.document.aborted || editor.getDocumentSignal() !== baseline.document) return
          baseline.revision = editor.getRevision()
          setTargetId(result.assetId)
          if (snapshot !== store.getSnapshot()) return
          if (asName) store.replace(sourceDoc, snapshot.assets)
          else store.markSaved(snapshot)
          setCopyName(undefined)
          setSaveState('saved')
          saved = true
        } finally { preview.release() }
      } finally { output.release() }
    })
    if (!saved && !abort.current.signal.aborted) setSaveState('failed')
    return saved
  }

  useLayoutEffect(() => {
    if (!projectSave) return
    // The native save can resolve before React paints pending=false. Use the
    // live job handle for that part of the guard so Save and Close can proceed.
    const blocked = () => activeJob.current || gesture || playing || loading || activeDialog || sample || previewDocument
    projectSave.closeState.current = () => blocked() || !ready ? 'busy' : store.dirty ? 'dirty' : 'clean'
    projectSave.leave.current = async () => {
      if (blocked()) return false
      return !store.dirty || saveProjectImage()
    }
    return () => { projectSave.closeState.current = null; projectSave.leave.current = null }
  })

  function apply() {
    void job(async signal => {
      if (!binding && (!editor || !baseline)) return
      if ((staticTarget || scope === 'mesh') && doc.frames.length !== 1) throw new Error('This texture binding requires a single image frame.')
      assertSceneTarget()
      const output = await acquireImageDocumentRaster(doc, snapshot.assets, { sheet: doc.frames.length > 1, frame: doc.frames[0], signal })
      let source: ReturnType<typeof assetSourcePool.create> | undefined
      try {
        if (signal.aborted || store.getSnapshot() !== snapshot) return
        assertSceneTarget()
        source = assetSourcePool.create(output.value.blob)
        if (binding) binding.onApply(doc, snapshot.assets, source.url, output.value.blob.size)
        else if (editor) {
          const result = makeApplyImageDocumentCmd(editor.getScene(), doc, snapshot.assets, source.url, output.value.blob.size, {
            replaceId: layerTarget || scope === 'shared' ? asset?.id : undefined,
            targetLayerId: layerTarget?.id,
            meshTexture: scope === 'mesh' ? meshTexture : undefined,
            addLayer: !layerTarget && scope === 'new' && !assetWorkspace && addLayer,
          })
          editor.dispatchCommand(result.command)
          onApplied?.(result.layerId)
        }
        onClose()
      } finally { source?.release(); output.release() }
    })
  }

  function performAction(action: DraftAction) {
    if (action === 'close') onClose()
    else if (action === 'new') { setNewName(''); setNewDialog(true) }
    else openInput.current?.click()
  }

  function requestAction(action: DraftAction) {
    if (busy) { report('Finish playback or the current operation first. Escape cancels an active gesture.'); return }
    if (store.dirty) setConfirm(action)
    else performAction(action)
  }

  function replaceDraft(document: LayeredImageDocument, sources: Asset[]) {
    store.replace(document, sources)
    setTargetId(undefined)
    setSaveState('idle')
    setFrame(document.frames[0])
    setSelected(initialLayer(document))
    setTarget('paint')
    setMaskView(false)
    setViewDraft(undefined)
    setView(document.frames.length > 1 ? 'sprite' : 'image')
    setScope('new')
  }

  function pickLayer(id: string, nextTarget: 'paint' | 'mask' = 'paint') {
    setViewDraft(undefined)
    setSelected(id)
    setTarget(nextTarget)
    setMaskView(nextTarget === 'mask')
    if (nextTarget === 'mask' && target !== 'mask') setTool('erase')
  }

  function switchView(next: WorkspaceView) {
    setView(next)
    setViewDraft(undefined)
    if (next !== 'sprite') setPlaying(false)
    setColorTab(next === 'image' ? 'color' : next === 'sprite' ? 'palette' : 'navigator')
    if (next !== view) requestAnimationFrame(() => fitCanvas.current?.())
  }

  function addWorkspaceLayer(group: boolean) {
    const next = run({ kind: 'addLayer', name: group ? 'Group' : 'Paint layer', group })
    if (next) pickLayer(next.layers.at(-1)!.id)
  }

  function openPanel(next: ImageInspectorPanel) {
    setViewDraft(undefined)
    setInspectorPanel(next)
    if (inspectorToggle.current?.getClientRects().length) setInspector(true)
  }

  const frameLabel = `Frame ${String(frameIndex + 1).padStart(2, '0')}`
  const targetLabel = selection?.quickMask ? 'Quick Mask' : target === 'mask'
    ? `${currentLayer?.name ?? 'Layer'} › Mask › ${currentLayer?.mask?.scope === 'all' ? 'All frames' : frameLabel}`
    : `${currentLayer?.name ?? 'Image'} › Image › ${frameLabel}`
  const embedded = assetWorkspace || boundWorkspace
  const applyLabel = boundWorkspace ? 'Save & return' : binding || scope === 'mesh' ? 'Apply texture copy' : preferSharedAsset && scope === 'shared' ? 'Update linked texture'
    : assetWorkspace && !layerTarget ? 'Save as Asset' : 'Apply & return'

  const fileCommands: ImageMenuItem[] = [
    ...(!staticTarget ? [
      { label: 'New document', disabled: busy, invoke: () => requestAction('new') },
      { label: 'Open source', disabled: busy, invoke: () => requestAction('open') },
    ] : []),
    { label: 'Import image', disabled: busy, invoke: () => imageInput.current?.click() },
    { label: boundWorkspace ? 'Save & return' : 'Save source', disabled: busy, invoke: () => boundWorkspace ? apply() : save() },
  ]
  const historyCommands: ImageMenuItem[] = [
    { label: 'Undo', shortcut: '⌘Z', disabled: !store.canUndo || busy, invoke: () => { setViewDraft(undefined); store.undo() } },
    { label: 'Redo', shortcut: '⇧⌘Z', disabled: !store.canRedo || busy, invoke: () => { setViewDraft(undefined); store.redo() } },
  ]
  const saveBlocked = busy || !ready || !!previewDocument || !!sample
  const exportCommands: ImageMenuItem[] = [
    { label: 'Export PNG', disabled: busy, invoke: () => raster() },
    { label: 'Export WebP', disabled: busy, invoke: () => raster(false, 'webp') },
    ...(!staticTarget ? [{ label: 'Export sprite atlas', disabled: busy, invoke: () => raster(true) }] : []),
  ]
  const askCopy = () => { setError(''); setCopyName(doc.name + ' copy') }
  const saveCommands: ImageMenuItem[] = [
    { label: 'Save', shortcut: '⌘S', disabled: saveBlocked, invoke: () => void saveProjectImage() },
    { label: 'Save As…', shortcut: '⇧⌘S', disabled: saveBlocked, invoke: askCopy },
    { label: 'Download source (.choronoimage.json)', disabled: busy, invoke: () => save() },
    ...exportCommands,
    { label: 'Exit without saving', disabled: busy, invoke: () => requestAction('close') },
  ]
  const viewControls = <div className={styles.editorActions}>
    <fieldset className={styles.viewGroup} aria-label="Image editor views" disabled={pending || gesture || loading}>
      {(Object.keys(viewLabels) as WorkspaceView[]).filter(item => binding ? item === 'texture' : !layerTarget || item !== 'sprite').map(item =>
        <button key={item} type="button" aria-pressed={view === item} onClick={() => switchView(item)}>
          <span aria-hidden="true">{view === item ? '✓' : ''}</span>{viewLabels[item]}</button>)}
    </fieldset>
    {projectSave ? <div className={styles.splitSave}>
      <button type="button" className={styles.primary} disabled={saveBlocked} onClick={() => void saveProjectImage()}>Save</button>
      <ImageWorkspaceMenu label="Save options" className={styles.topExport} items={saveCommands} />
    </div> : <>
    <ImageWorkspaceMenu label="Export" className={styles.topExport} items={[
      { label: 'PNG', disabled: busy, invoke: () => raster() },
      { label: 'WebP', disabled: busy, invoke: () => raster(false, 'webp') },
      ...(!staticTarget ? [{ label: 'Sprite atlas', disabled: busy, invoke: () => raster(true) }] : []),
    ]} />
    {(editor || binding) && <button type="button" className={styles.primary} disabled={busy} onClick={apply}>{applyLabel}</button>}
    </>}
  </div>
  const workspaceCommands = <nav className={styles.menuBar} aria-label="Image Editor menu">
    <button type="button" className={styles.backCommand} onClick={() => requestAction('close')}>
      {boundWorkspace ? 'Cancel texture edit' : layerTarget ? 'Back to scene' : assetWorkspace ? 'Back to library' : 'Back'}
    </button>
    {projectSave && <DesktopMenuSlot name="File" slot="ImageFile" sections={[{ label: 'Image document',
      items: [...fileCommands.slice(0, -1), ...saveCommands].map(item => editorMenuAction(item.label, item.invoke, activeDialog || item.disabled)) }]} />}
    <ImageWorkspaceMenu label={assetWorkspace ? 'Document' : 'File'}
      items={projectSave ? [...fileCommands.slice(0, -1), ...saveCommands, ...historyCommands] : assetWorkspace ? [...fileCommands, ...historyCommands] : fileCommands} />
    {!assetWorkspace && <ImageWorkspaceMenu label="Edit" items={historyCommands} />}
    <ImageWorkspaceMenu label="Image" items={[
      ...(!isF1 ? [
        { label: 'Preview F1', pressed: upgradePreview, disabled: busy, invoke: () => preview(upgradePreview ? undefined : { kind: 'upgrade' }) },
        { label: 'Upgrade to F1', disabled: !upgradePreview || busy, invoke: () => run({ kind: 'upgrade' }) },
      ] : [
        { label: 'Display sRGB', pressed: (doc.blendSpace ?? 'display-srgb-v1') === 'display-srgb-v1', disabled: busy,
          invoke: () => run({ kind: 'metadata', blendSpace: 'display-srgb-v1' }) },
        { label: 'Linear sRGB', pressed: doc.blendSpace === 'linear-srgb-v1', disabled: busy,
          invoke: () => run({ kind: 'metadata', blendSpace: 'linear-srgb-v1' }) },
      ]),
    ]} />
    <ImageWorkspaceMenu label="Layer" items={[
      { label: 'New layer', disabled: busy, invoke: () => addWorkspaceLayer(false) },
      { label: 'New group', disabled: busy, invoke: () => addWorkspaceLayer(true) },
      { label: 'Mask panel', disabled: !currentLayer, invoke: () => openPanel('mask') },
    ]} />
    <ImageWorkspaceMenu label="Select" items={[
      { label: 'Select all', disabled: busy || !selection, invoke: () => selection?.selectAll() },
      { label: 'Deselect', disabled: busy || !selection?.hasSelection, invoke: () => selection?.deselect() },
      { label: 'Invert selection', disabled: busy || !isF1, invoke: () => selection?.invert() },
    ]} />
    <ImageWorkspaceMenu label="Filter" items={[
      { label: 'Effects panel', disabled: !isF1 || !currentLayer, invoke: () => openPanel('effects') },
    ]} />
    {!staticTarget && <ImageWorkspaceMenu label="Animation" items={[
      { label: 'Sprite timeline', pressed: view === 'sprite', disabled: busy, invoke: () => switchView('sprite') },
      { label: 'New frame', disabled: busy, invoke: () => { switchView('sprite'); run({ kind: 'addFrame' }) } },
    ]} />}
    <ImageWorkspaceMenu label="View" items={[
      { label: 'Fit canvas', invoke: () => fitCanvas.current?.() },
      { label: 'Rulers', pressed: rulers, invoke: () => overlay.set('rulers', !rulers) },
      { label: 'Guides', pressed: guides, invoke: () => overlay.set('guides', !guides) },
      { label: 'Grid', pressed: snap.settings.grid.visible, invoke: () => snap.setGridVisible(!snap.settings.grid.visible) },
      { label: 'Snap to guides', pressed: snap.settings.targets.guides, disabled: busy || !snap.settings.enabled,
        invoke: () => snap.setTarget('guides', !snap.settings.targets.guides) },
      { label: 'Snap to grid', pressed: snap.settings.targets.grid, disabled: busy || !snap.settings.enabled || !snap.settings.grid.visible,
        invoke: () => snap.setTarget('grid', !snap.settings.targets.grid) },
    ]} />
    <span className={styles.grow} />
    <button type="button" className={styles.inspectorToggle} ref={inspectorToggle} aria-expanded={binding?.preview ? undefined : inspector}
      onClick={() => {
        setViewDraft(undefined)
        if (binding?.preview) showBoundInspector(value => value + 1)
        else setInspector(!inspector)
      }}>Inspector</button>
  </nav>

  const paintPanel = <section className={styles.paintArea} aria-label="Image viewport">
    <div className={styles.documentBar}>
      <label className={styles.documentTab}>
        <span aria-hidden="true">▧</span><input aria-label="Image document name" type="text" key={doc.id + doc.name} defaultValue={doc.name} maxLength={200}
          disabled={busy} onBlur={event => { if (event.target.value !== doc.name) run({ kind: 'metadata', name: event.target.value }) }}
          onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur() }} />
        {store.dirty && <span className={styles.draftMark} aria-label="Unsaved draft">•</span>}
      </label>
      <span className={styles.grow} /><span className={styles.documentProfile}>RGBA / 8 · sRGB</span>
    </div>
    {channel !== 'rgba' && <ImageChannelPreview id={channelFilterId} channel={channel} />}
    <ImageCanvas store={store} frame={frame} selected={selected} target={target} tool={tool} brush={brush}
      tolerance={tolerance} wandSoftness={wandSoftness} wandConnectivity={wandConnectivity} pixelExact={view === 'sprite'} snap={rasterSnap} images={images} zoom={zoom} onZoom={setZoom} onion={view === 'sprite' && onion}
      maskView={maskView} onBusy={setGesture} onError={report} uvGuide={showGuide ? binding?.uvGuide : undefined}
      onComposite={!loading && (binding?.onComposite || wantsCleanFrame || maskView || view === 'sprite' && onion) ? onComposite : undefined} clipboardShortcut={clipboardShortcut}
      onSelectionControls={setSelection} previewDocument={previewDocument} sourcesReady={ready} sample={sample}
      repeat={showRepeat} repeatFrame={cleanFrame} rulers={rulers} guides={guides} fitRef={fitCanvas} onPickColor={setColor} onTool={setTool}
      canvasFilter={channel === 'rgba' || target === 'mask' && maskView ? undefined : `url("#${channelFilterId}")`}
      canvasTitle={`${viewLabels[view]} · ${doc.width} × ${doc.height} px`}
      disabled={pending || !ready || playing || activeDialog || !!previewDocument} />
    <div className={styles.viewportBar}>
      <label><input type="checkbox" checked={rulers} onChange={event => overlay.set('rulers', event.target.checked)} />Rulers</label>
      <label><input type="checkbox" checked={guides} onChange={event => overlay.set('guides', event.target.checked)} />Guides</label>
      <ImageSnapControls snap={snap} disabled={busy} onOpenSettings={viewSettings && openDesktopSettings ? () => openDesktopSettings('snap') : undefined} />
      {view === 'texture' && <button type="button" aria-pressed={repeat} onClick={() => setRepeat(!repeat)}>Repeat</button>}
      {binding && <label><input type="checkbox" checked={showGuide} onChange={event => setShowGuide(event.target.checked)} />
        {binding.partialGuide ? 'Partial UV guide' : 'UV guide'}</label>}
      {target === 'mask' && <label><input aria-label="Show mask only" type="checkbox" checked={maskView}
        onChange={event => setMaskView(event.target.checked)} />Grayscale mask</label>}
      <span className={styles.grow} />
      <span className={styles.viewStatus}>{viewLabels[view]} · Frame {frameIndex + 1} / {doc.frames.length}</span>
    </div>
  </section>
  const inspectorDock = <div className={`${styles.dock} ${binding?.preview ? styles.boundInspector : inspector ? styles.dockOpen : ''}`} ref={dock}>
    <ImageColorDock color={brush.color} onColor={setColor} tab={colorTab} onTab={setColorTab}
      frame={cleanFrame} width={doc.width} height={doc.height} onFit={() => fitCanvas.current?.()} disabled={busy} />
    <ImageLayerPanel document={doc} selected={selected} frame={frame} images={images} onSelect={pickLayer} target={target}
      disabled={busy} run={run} onPreview={preview} selection={selection} readEffectInput={readEffectInput} requestSample={requestSample}
      panel={inspectorPanel} onPanel={setInspectorPanel} onAddLayer={addWorkspaceLayer} channel={channel} onChannel={setChannel} />
    {!projectSave && !layerTarget && editor && (asset || !assetWorkspace) && <fieldset className={styles.applyOptions} disabled={busy}>
      {asset && <label>Apply scope<select aria-label="Apply scope" value={scope} onChange={event => setScope(event.target.value as ApplyScope)}>
        <option value="new">New asset</option>{meshTexture && <option value="mesh">Copy for this mesh</option>}
        <option value="shared">Update shared asset</option>
      </select></label>}
      {scope === 'shared' && <p className={styles.note}>{asset?.type === 'spriteSheet' && preferSharedAsset
              ? 'Updates the shared source. Refresh linked Game atlases from Content Library.'
              : `Updates every reference to ${asset?.name}.`}</p>}
      {scope === 'new' && !assetWorkspace && <label><input type="checkbox" aria-label="Add image to scene" checked={addLayer}
        onChange={event => setAddLayer(event.target.checked)} />Add to scene</label>}
    </fieldset>}
  </div>

  return <section className={`${styles.workspace} ${embedded ? styles.embedded : ''}`} ref={root}
    role={embedded ? 'region' : 'dialog'} aria-modal={embedded ? undefined : true} aria-label="Texture Mode editor" tabIndex={-1}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.defaultPrevented) return
      const field = (event.target as HTMLElement).closest('input,select,textarea,[contenteditable="true"]')
      if (activeDialog && event.key === 'Tab') {
        const items = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-draft-dialog] button:not(:disabled), [data-draft-dialog] input:not(:disabled)') ?? [])
        const active = items.indexOf(event.target as HTMLElement)
        if (items.length && (active === -1 || (event.shiftKey ? active === 0 : active === items.length - 1))) {
          event.preventDefault()
          items[event.shiftKey ? items.length - 1 : 0].focus()
        }
        return
      }
      if (event.key === 'Escape') {
        if ((event.target as HTMLElement).ownerDocument !== event.currentTarget.ownerDocument) return
        event.preventDefault()
        if (pending) { if (saveState !== 'saving') activeJob.current?.abort() }
        else if (copyName !== undefined) setCopyName(undefined)
        else if (sample) sample.cancel()
        else if (confirm) setConfirm(null)
        else if (newDialog) cancelNew()
        else if (previewDocument) setViewDraft(undefined)
        else if (playing) setPlaying(false)
        else if (inspector) { setInspector(false); inspectorToggle.current?.focus() }
        else requestAction('close')
      } else if (!activeDialog && !field && !busy && clipboardShortcut.current?.(event)) event.preventDefault()
      else if (!activeDialog && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!busy && !event.repeat) {
          if (projectSave) { if (!saveBlocked) event.shiftKey ? askCopy() : void saveProjectImage() }
          else if (boundWorkspace) apply()
          else save()
        }
      } else if (!activeDialog && !field && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault(); if (!busy) { setViewDraft(undefined); event.shiftKey ? store.redo() : store.undo() }
      } else if (!activeDialog && !field && !busy && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const next = imageToolShortcuts[event.key.toLowerCase()]
        if (next && !(target === 'mask' && ['pixels', 'transform', 'wand', 'flood'].includes(next))) setTool(next)
      }
    }}>
    <div className={styles.editorContent} ref={content}>
      {embedded ? <header className={`${styles.editorHeader} ${styles.embeddedEditorHeader}`} aria-label="Texture toolbar">
        {workspaceCommands}
        <span className={styles.grow} />
        {viewControls}
      </header> : <>
        <header className={styles.editorHeader}>
          <div className={styles.brand}><span aria-hidden="true">C</span>Chorono</div>
          <strong className={styles.editorTitle}>Image Editor</strong>
          <span className={styles.grow} />
          {viewControls}
        </header>
        {workspaceCommands}
      </>}
      <fieldset className={`${styles.tools} ${styles.optionsBar}`} disabled={busy}>
        <ImageToolSettings tool={tool} brush={brush} onBrush={setBrush} tolerance={tolerance} onTolerance={setTolerance}
          wandSoftness={wandSoftness} onWandSoftness={setWandSoftness} wandConnectivity={wandConnectivity}
          onWandConnectivity={setWandConnectivity} onToggleQuickMask={() => {
            if (!selection) return
            if (!selection.quickMask) setTool('brush')
            selection.toggleQuickMask()
          }} mask={target === 'mask' || !!selection?.quickMask} advanced={isF1} selection={selection} />
        <span className={styles.targetLabel} title={targetLabel}>{targetLabel}</span>
      </fieldset>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={`${styles.body} ${binding?.preview ? styles.panelBody : ''}`}>
        <ImageToolRail tool={tool} onTool={setTool} disabled={busy} mask={target === 'mask'} advanced={isF1} color={brush.color} onColor={setColor} />
        {binding?.preview ? <TextureEditPanelDock paint={paintPanel} inspector={inspectorDock} preview={binding.preview}
          blocked={busy || activeDialog} inspectorRequest={inspectorRequest} /> : <>{paintPanel}{inspectorDock}</>}
      </div>
      {!staticTarget && view === 'sprite' && <section className={styles.timeline} aria-label="Sprite timeline">
        <div className={styles.timelineBar}>
          <strong>Sprite</strong>
          <button type="button" aria-label="First frame" disabled={busy || frameIndex === 0} onClick={() => setFrame(doc.frames[0])}>|◀</button>
          <button type="button" disabled={pending || gesture || loading} aria-pressed={playing} onClick={() => setPlaying(!playing)}>{playing ? 'Stop' : 'Play sprite'}</button>
          <button type="button" aria-label="Next frame" disabled={busy || frameIndex === doc.frames.length - 1}
            onClick={() => setFrame(doc.frames[frameIndex + 1])}>▶|</button>
          <label>FPS<input aria-label="Sprite FPS" type="number" min={1} max={60} disabled={busy} value={doc.fps}
            onChange={event => { const fps = Number(event.target.value); if (fps >= 1 && fps <= 60) run({ kind: 'metadata', fps }) }} /></label>
          <div className={styles.hold}>Hold
            <ScrubInput value={imageFrameTicks(doc,frame)} fieldLabel="Frame duration (ticks)" min={1} max={60}
              integer resetValue={1} disabled={busy} onChange={ticks=>run({kind:'setFrameDuration',frame,ticks})} />
          </div>
          <span>{frameIndex + 1} / {doc.frames.length}</span>
          <button type="button" disabled={busy} onClick={() => run({ kind: 'addFrame' })}>＋ Frame</button>
          <button type="button" disabled={busy} onClick={() => run({ kind: 'addFrame', from: frame })}>Duplicate</button>
          <button type="button" disabled={busy || doc.frames.length === 1} onClick={() => run({ kind: 'removeFrame', id: frame })}>Delete frame</button>
          <span className={styles.grow} />
          <label><input aria-label="Onion skin" type="checkbox" checked={onion} onChange={event => setOnion(event.target.checked)} />Onion skin</label>
          <button type="button" disabled={busy} onClick={() => raster(true)}>Atlas</button>
        </div>
        <ImageFrames document={doc} frame={frame} onFrame={setFrame} disabled={busy} run={run}
          selected={selected} onLayer={pickLayer} />
      </section>}
      <footer className={styles.status}>
        <span>{doc.width} × {doc.height} px</span><span>{targetLabel}</span>
        <span role="status">{projectSave && saveState === 'saving' ? 'Saving locally…' : projectSave && saveState === 'failed' ? 'Save failed' : projectSave && store.dirty ? 'Modified' : projectSave && saveState === 'saved' ? 'Saved locally' : pending ? 'Working…' : loading ? 'Loading sources…' : gesture ? 'Gesture preview' : sample ? 'Pick an input pixel. Arrow keys move, Enter samples.' : previewDocument ? 'Preview' : store.dirty ? 'Unsaved draft' : 'Source ready'}</span>
        {binding && <span>{binding.statusLabel ?? 'Base Color · UV tile 1001'}</span>}
        {layerTarget && <span title={layerTarget.name}>From {layerTarget.name}{sharedUses > 1 ? ` · ${sharedUses} layers use this image` : ''}</span>}
        {pending && <button type="button" onClick={() => activeJob.current?.abort()}>Cancel operation</button>}
      </footer>
      <input ref={openInput} hidden type="file" accept=".json,.choronoimage" onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void job(async signal => {
          const source = await readImageDocumentPackage(file, signal)
          if (!signal.aborted) replaceDraft(source.document, source.assets)
        })
      }} />
      <input ref={imageInput} hidden type="file" accept={STATIC_IMAGE_ACCEPT} onChange={event => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) void job(async signal => {
          const imported = await new ImageHandler().handle(file)
          try {
            if (signal.aborted || store.getSnapshot() !== snapshot) return
            const image = imported.assets[0]
            const scale = Math.min(doc.width / (image.width ?? 512), doc.height / (image.height ?? 512))
            let next = editImageDocument(doc, { kind: 'addLayer', name: image.name })
            const id = next.layers.at(-1)!.id
            next = editImageDocument(next, { kind: 'operation', id, frame, mask: false, operation: { kind: 'image', id: imageId(),
              assetId: image.id, width: (image.width ?? 512) * scale, height: (image.height ?? 512) * scale } })
            store.commit(next, [...snapshot.assets, image])
            pickLayer(id)
          } finally { releaseImportSources(imported) }
        })
      }} />
    </div>
    {copyName !== undefined && <div className={styles.overlay}>
      <form data-draft-dialog className={styles.dialog} role="dialog" aria-modal="true" aria-label="Save image as" onSubmit={event => {
        event.preventDefault()
        const name = copyName.trim()
        if (!name || assets.some(item => item.name.toLowerCase() === name.toLowerCase())) { setError('Choose a unique image name.'); return }
        void saveProjectImage(name)
      }}>
        <label>Image name<input data-dialog-focus value={copyName} maxLength={80} disabled={pending}
          onChange={event => setCopyName(event.target.value)} /></label>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.row}>
          <button type="button" disabled={pending} onClick={() => setCopyName(undefined)}>Cancel</button>
          <button type="submit" disabled={saveBlocked}>Save As</button>
        </div>
      </form>
    </div>}
    {confirm && <div className={styles.overlay}>
      <div className={styles.dialog} data-draft-dialog role="alertdialog" aria-modal="true" aria-label="Unsaved image draft">
        <h2>Keep this draft?</h2><p>Save the editable source before leaving this document.</p>
        <div className={styles.row}>
          <button type="button" data-dialog-focus disabled={pending} onClick={() => setConfirm(null)}>Keep editing</button>
          {projectSave ? <button type="button" disabled={saveBlocked} onClick={async () => {
            if (await saveProjectImage()) { setConfirm(null); performAction(confirm) }
          }}>Save and continue</button> : <button type="button" disabled={pending} onClick={() => save(() => { setConfirm(null); performAction(confirm) })}>Save source and continue</button>}
          <button type="button" disabled={pending} onClick={() => { setConfirm(null); performAction(confirm) }}>Discard draft</button>
          {pending && <button type="button" onClick={() => activeJob.current?.abort()}>Cancel save</button>}
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
      </div>
    </div>}
    {newDialog && <div className={styles.overlay}>
      <form className={styles.dialog} data-draft-dialog aria-label="New image document" onSubmit={event => {
        event.preventDefault()
        try {
          const name = layerTarget ? layerTarget.name + ' image' : resolveDocumentName(newName, [doc.name, ...assets.map(asset => asset.name)])
          replaceDraft(newImageDocument(width, height, name), [])
          setNewDialog(false)
          setError('')
        }
        catch (cause) { report(String(cause)) }
      }}>
        <h2>{layerTarget ? 'New image canvas' : 'New image / sprite canvas'}</h2>
        {!layerTarget && <label>Document name<input data-dialog-focus maxLength={200} value={newName}
          placeholder="Leave blank for an automatic name" onChange={event => setNewName(event.target.value)} /></label>}
        <label>Width<input data-dialog-focus={layerTarget ? true : undefined} aria-label="New image width" type="number" min={1} max={IMAGE_DOCUMENT_LIMITS.dimension} value={width} onChange={event => setWidth(Number(event.target.value))} /></label>
        <label>Height<input aria-label="New image height" type="number" min={1} max={IMAGE_DOCUMENT_LIMITS.dimension} value={height} onChange={event => setHeight(Number(event.target.value))} /></label>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.row}>
          <button type="button" onClick={cancelNew}>Cancel</button>
          <button type="submit" className={styles.primary}>Create canvas</button>
        </div>
      </form>
    </div>}
  </section>
}
