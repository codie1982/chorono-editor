'use client'

import { useState, useRef, useEffect, useCallback, useMemo, useSyncExternalStore } from 'react'
import type { ReactNode } from 'react'
import type { Asset } from '@/lib/types'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import {
  ImageDocumentRenderer, ImageDocumentStore, newImageDocument, editImageDocument, imageDocumentAssetIds, imageId,
  type ImageEdit, type LayeredImageDocument, type ImageDocumentSnapshot,
} from '@/lib/asset/imageDocument'
import { imageDocumentFromAsset, makeApplyImageDocumentCmd } from '@/lib/asset/imageDocument/sceneAdapter'
import { acquireImageDocumentSources, acquireImageDocumentRaster, acquireImageDocumentPackage, readImageDocumentPackage } from '@/lib/asset/imageDocument/output'
import { ImageHandler } from '@/lib/import/handlers/asset/ImageHandler'
import { releaseImportSources } from '@/lib/import/resources/importSources'
import { assetSourcePool } from '@/lib/asset/sources'
import { downloadOutput } from '@/lib/export/resources'
import { frameAtTime } from '@/lib/frameSequence/frameMath'
import { useSnapSettings } from '@/app/hooks/useSnapSettings'
import { ImageSnapControls } from './ImageSnapControls'
import { ImageCanvas, type ImageTool, type ImageBrushSettings, type ImageClipboardShortcut, type ImageSelectionControls, type ImageViewportSample } from './ImageCanvas'
import { ImageLayerPanel, type ImageCommand } from './ImageLayerPanel'
import { ImageFrames } from './ImageFrames'
import { ImageToolRail, ImageToolSettings, imageToolShortcuts } from './ImageWorkspaceTools'
import { ImageRepeatPreview } from './ImageRepeatPreview'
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

interface ImageEditorWorkspaceProps {
  asset?: Asset
  assets?: Asset[]
  editor?: EditorStateReturn
  onClose(): void
  onApplied?(layerId?: string): void
  initial?: ImageDocumentSnapshot
  binding?: ImageTextureBinding
  assetWorkspace?: boolean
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
export function ImageEditorWorkspace({ asset, assets = [], editor, onClose, onApplied, initial, binding, assetWorkspace = false, meshTexture }: ImageEditorWorkspaceProps) {
  const clipboardShortcut = useRef<ImageClipboardShortcut>(null)
  const [store] = useState(() => {
    const draft = initial ?? imageDocumentFromAsset(asset, assets)
    return new ImageDocumentStore(draft.document, draft.assets)
  })
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const doc = snapshot.document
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
  const [brush, setBrush] = useState<ImageBrushSettings>({ size: 24, opacity: 1, flow: 1, hardness: 1, color: '#2288ee' })
  const snap = useSnapSettings({ storageKey: 'chorono.texture-viewport-grid.v1' })
  const rasterSnap = useMemo(() => ({ ...snap.settings, grid: { ...snap.settings.grid, sizePx: Math.round(snap.settings.grid.sizePx) } }), [snap.settings])
  const [tolerance, setTolerance] = useState(24)
  const [wandSoftness, setWandSoftness] = useState(0)
  const [wandConnectivity, setWandConnectivity] = useState<4 | 8>(4)
  const [zoom, setZoom] = useState(1)
  const [onion, setOnion] = useState(false)
  const [maskView, setMaskView] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [inspector, setInspector] = useState(false)
  const [repeat, setRepeat] = useState(false)
  const [repeatFrame, setRepeatFrame] = useState<{ canvas: HTMLCanvasElement } | null>(null)
  const [showGuide, setShowGuide] = useState(true)
  const [pending, setPending] = useState(false)
  const [gesture, setGesture] = useState(false)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState<DraftAction | null>(null)
  const [newDialog, setNewDialog] = useState(false)
  const [width, setWidth] = useState(512)
  const [height, setHeight] = useState(512)
  const [scope, setScope] = useState<ApplyScope>(meshTexture ? 'mesh' : 'new')
  const [addLayer, setAddLayer] = useState(!asset && !assetWorkspace && !meshTexture)
  const [selection, setSelection] = useState<ImageSelectionControls | null>(null)
  const [viewDraft, setViewDraft] = useState<{ base: LayeredImageDocument; preview: LayeredImageDocument }>()
  const [sample, setSample] = useState<ImageViewportSample>()
  const report = useCallback((message: string) => setError(message), [])
  const { images, loading, ready } = useImageWorkspaceSources(snapshot, report)
  const busy = pending || gesture || loading || playing
  const currentLayer = doc.layers.find(layer => layer.id === selected)
  const frameIndex = Math.max(0, doc.frames.indexOf(frame))
  const dialogKey = confirm ? `confirm:${confirm}` : newDialog ? 'new' : null
  const activeDialog = dialogKey !== null
  const isF1 = doc.schemaVersion === 5
  const previewDocument = viewDraft?.base === doc ? viewDraft.preview : undefined
  const showRepeat = view === 'texture' && repeat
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
    if (target === 'mask' && !currentLayer?.mask) setTarget('paint')
  }, [doc, frame, currentLayer, target])
  useEffect(() => {
    if (!playing) return
    const start = performance.now()
    const index = doc.frames.indexOf(frame)
    let raf = 0
    function tick() {
      const current = (index + frameAtTime(performance.now() - start, 0, { assetId: doc.id, columns: doc.frames.length,
        rows: 1, frameCount: doc.frames.length, frameWidth: doc.width, frameHeight: doc.height, fps: doc.fps, loop: true })) % doc.frames.length
      setFrame(doc.frames[current])
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  // Playback advances the frame from a captured clock rather than restarting each frame.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, doc.fps, doc.frames])

  const onComposite = useCallback((canvas: HTMLCanvasElement) => {
    binding?.onComposite?.(canvas)
    if (showRepeat) setRepeatFrame({ canvas })
  }, [binding?.onComposite, showRepeat])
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
        store.markSaved(snapshot)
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

  function apply() {
    void job(async signal => {
      if (!binding && (!editor || !baseline)) return
      if ((binding || scope === 'mesh') && doc.frames.length !== 1) throw new Error('This texture binding requires a single image frame.')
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
            replaceId: scope === 'shared' ? asset?.id : undefined,
            meshTexture: scope === 'mesh' ? meshTexture : undefined,
            addLayer: scope === 'new' && !assetWorkspace && addLayer,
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
    else if (action === 'new') setNewDialog(true)
    else openInput.current?.click()
  }

  function requestAction(action: DraftAction) {
    if (busy) { report('Finish playback or the current operation first. Escape cancels an active gesture.'); return }
    if (store.dirty) setConfirm(action)
    else performAction(action)
  }

  function replaceDraft(document: LayeredImageDocument, sources: Asset[]) {
    store.replace(document, sources)
    setFrame(document.frames[0])
    setSelected(initialLayer(document))
    setTarget('paint')
    setViewDraft(undefined)
    setView(document.frames.length > 1 ? 'sprite' : 'image')
    setScope('new')
  }

  function pickLayer(id: string, nextTarget: 'paint' | 'mask' = 'paint') {
    setViewDraft(undefined)
    setSelected(id)
    setTarget(nextTarget)
    if (nextTarget === 'mask') setTool('erase')
  }

  const targetLabel = selection?.quickMask ? 'Quick Mask' : target === 'mask'
    ? `${currentLayer?.name ?? 'Layer'} › Mask › ${currentLayer?.mask?.scope === 'all' ? 'All frames' : `Frame ${frameIndex + 1}`}`
    : `${currentLayer?.name ?? 'Image'} › Frame ${frameIndex + 1}`
  const applyLabel = binding || scope === 'mesh' ? 'Apply texture copy' : assetWorkspace ? 'Save as Asset' : 'Apply & return'

  return <section className={`${styles.workspace} ${assetWorkspace ? styles.embedded : ''}`} ref={root}
    role={assetWorkspace ? 'region' : 'dialog'} aria-modal={assetWorkspace ? undefined : true} aria-label="Texture Mode editor" tabIndex={-1}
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
        event.preventDefault()
        if (pending) activeJob.current?.abort()
        else if (sample) sample.cancel()
        else if (confirm) setConfirm(null)
        else if (newDialog) setNewDialog(false)
        else if (previewDocument) setViewDraft(undefined)
        else if (playing) setPlaying(false)
        else if (inspector) { setInspector(false); inspectorToggle.current?.focus() }
        else requestAction('close')
      } else if (!activeDialog && !field && !busy && clipboardShortcut.current?.(event)) event.preventDefault()
      else if (!activeDialog && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        event.preventDefault(); if (!busy) save()
      } else if (!activeDialog && !field && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault(); if (!busy) { setViewDraft(undefined); event.shiftKey ? store.redo() : store.undo() }
      } else if (!activeDialog && !field && !busy && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const next = imageToolShortcuts[event.key.toLowerCase()]
        if (next && !(target === 'mask' && ['pixels', 'wand', 'flood'].includes(next))) setTool(next)
      }
    }}>
    <div className={styles.editorContent} ref={content}>
      <header className={styles.header}>
        <button type="button" onClick={() => requestAction('close')}>{assetWorkspace ? 'Texture Edit' : 'Back'}</button>
        <strong className={styles.name} title={binding?.name}>{binding ? binding.name : 'Texture Mode'}</strong>
        <input aria-label="Image document name" type="text" key={doc.id + doc.name} defaultValue={doc.name} maxLength={200}
          disabled={busy} onBlur={event => { if (event.target.value !== doc.name) run({ kind: 'metadata', name: event.target.value }) }} />
        <span className={styles.grow} />
        {!binding && <><button type="button" disabled={busy} onClick={() => requestAction('new')}>New</button>
          <button type="button" disabled={busy} onClick={() => requestAction('open')}>Open source</button></>}
        <button type="button" disabled={busy} onClick={() => save()}>Save source</button>
        <button type="button" disabled={busy} onClick={() => imageInput.current?.click()}>Import image</button>
        <details className={styles.exportMenu} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
        }} onKeyDown={event => {
          if (event.key !== 'Escape' || !event.currentTarget.open) return
          event.preventDefault(); event.stopPropagation()
          event.currentTarget.open = false
          event.currentTarget.querySelector('summary')?.focus()
        }} onClick={event => {
          if (busy && (event.target as HTMLElement).closest('summary')) event.preventDefault()
          if ((event.target as HTMLElement).closest('button')) {
            event.currentTarget.open = false
            event.currentTarget.querySelector('summary')?.focus()
          }
        }}><summary aria-disabled={busy}>Export</summary><div>
          <button type="button" disabled={busy} onClick={() => raster()}>PNG</button>
          <button type="button" disabled={busy} onClick={() => raster(false, 'webp')}>WebP</button>
          {!binding && <button type="button" disabled={busy} onClick={() => raster(true)}>Sprite sheet</button>}
        </div></details>
        {(editor || binding) && <button type="button" className={styles.primary} disabled={busy} onClick={apply}>{applyLabel}</button>}
      </header>
      <div className={styles.viewbar}>
        <fieldset className={styles.viewGroup} aria-label="Image editor views" disabled={pending || gesture || loading}>
          {(Object.keys(viewLabels) as WorkspaceView[]).filter(item => !binding || item === 'texture').map(item =>
            <button key={item} type="button" aria-pressed={view === item} onClick={() => {
              setView(item); setViewDraft(undefined); if (item !== 'sprite') setPlaying(false)
            }}>{viewLabels[item]}</button>)}
        </fieldset>
        <div className={styles.viewGroup} aria-label="Image history">
          <button type="button" disabled={!store.canUndo || busy} onClick={() => { setViewDraft(undefined); store.undo() }}>Undo</button>
          <button type="button" disabled={!store.canRedo || busy} onClick={() => { setViewDraft(undefined); store.redo() }}>Redo</button>
        </div>
        <span className={styles.grow} />
        {view === 'texture' && <button type="button" aria-pressed={repeat} onClick={() => setRepeat(!repeat)}>Repeat</button>}
        {binding && <label><input type="checkbox" checked={showGuide} onChange={event => setShowGuide(event.target.checked)} />
          {binding.partialGuide ? 'Partial UV guide' : 'UV guide'}</label>}
        {target === 'mask' && <label><input aria-label="Show mask only" type="checkbox" checked={maskView}
          onChange={event => setMaskView(event.target.checked)} />Mask view</label>}
        <button type="button" className={styles.inspectorToggle} ref={inspectorToggle} aria-expanded={inspector} onClick={() => { setViewDraft(undefined); setInspector(!inspector) }}>Inspector</button>
      </div>
      <fieldset className={styles.tools} disabled={busy}>
        <ImageToolSettings tool={tool} brush={brush} onBrush={setBrush} tolerance={tolerance} onTolerance={setTolerance}
          wandSoftness={wandSoftness} onWandSoftness={setWandSoftness} wandConnectivity={wandConnectivity}
          onWandConnectivity={setWandConnectivity} onToggleQuickMask={() => {
            if (!selection) return
            if (!selection.quickMask) setTool('brush')
            selection.toggleQuickMask()
          }} mask={target === 'mask' || !!selection?.quickMask} advanced={isF1} selection={selection} />
        <ImageSnapControls snap={snap} disabled={busy} />
      </fieldset>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={`${styles.body} ${binding?.preview ? styles.boundBody : ''}`}>
        {binding?.preview}
        <section className={styles.paintArea} aria-label="Image viewport">
          <ImageCanvas store={store} frame={frame} selected={selected} target={target} tool={tool} brush={brush}
            tolerance={tolerance} wandSoftness={wandSoftness} wandConnectivity={wandConnectivity} pixelExact={view === 'sprite'} snap={rasterSnap} images={images} zoom={zoom} onZoom={setZoom} onion={view === 'sprite' && onion}
            maskView={maskView} onBusy={setGesture} onError={report} uvGuide={showGuide ? binding?.uvGuide : undefined}
            onComposite={!loading && (binding?.onComposite || showRepeat) ? onComposite : undefined} clipboardShortcut={clipboardShortcut}
            onSelectionControls={setSelection} previewDocument={previewDocument} sourcesReady={ready} sample={sample}
            disabled={pending || !ready || playing || activeDialog || !!previewDocument} />
          {showRepeat && <div className={styles.repeatPreview}><ImageRepeatPreview frame={repeatFrame} /></div>}
        </section>
        <div className={`${styles.dock} ${inspector ? styles.dockOpen : ''}`} ref={dock}>
          <ImageLayerPanel document={doc} selected={selected} frame={frame} images={images} onSelect={pickLayer} target={target}
            disabled={busy} run={run} onPreview={preview} selection={selection} readEffectInput={readEffectInput} requestSample={requestSample} />
          <fieldset className={styles.profileControls} disabled={busy}>
            {isF1 ? <label>Blend space<select aria-label="Document blend space" value={doc.blendSpace ?? 'display-srgb-v1'}
              onChange={event => run({ kind: 'metadata', blendSpace: event.target.value as LayeredImageDocument['blendSpace'] })}>
              <option value="display-srgb-v1">Display sRGB</option><option value="linear-srgb-v1">Linear sRGB</option>
            </select></label>
              : <div className={styles.row}>
                <button type="button" aria-pressed={upgradePreview} onClick={() => preview(upgradePreview ? undefined : { kind: 'upgrade' })}>Preview F1 rendering</button>
                <button type="button" disabled={!upgradePreview} onClick={() => run({ kind: 'upgrade' })}>Switch to F1</button>
              </div>}
          </fieldset>
          {editor && (asset || !assetWorkspace) && <fieldset className={styles.applyOptions} disabled={busy}>
            {asset && <label>Apply scope<select aria-label="Apply scope" value={scope} onChange={event => setScope(event.target.value as ApplyScope)}>
              <option value="new">New asset</option>{meshTexture && <option value="mesh">Copy for this mesh</option>}
              <option value="shared">Update shared asset</option>
            </select></label>}
            {scope === 'shared' && <p className={styles.note}>Updates every reference to {asset?.name}.</p>}
            {scope === 'new' && !assetWorkspace && <label><input type="checkbox" aria-label="Add image to scene" checked={addLayer}
              onChange={event => setAddLayer(event.target.checked)} />Add to scene</label>}
          </fieldset>}
        </div>
        <ImageToolRail tool={tool} onTool={setTool} disabled={busy} mask={target === 'mask'} advanced={isF1} />
      </div>
      {!binding && view === 'sprite' && <>
        <div className={styles.tools}>
          <button type="button" disabled={pending || gesture || loading} aria-pressed={playing} onClick={() => setPlaying(!playing)}>{playing ? 'Stop' : 'Play sprite'}</button>
          <label>FPS<input aria-label="Sprite FPS" type="number" min={1} max={60} disabled={busy} value={doc.fps}
            onChange={event => { const fps = Number(event.target.value); if (fps >= 1 && fps <= 60) run({ kind: 'metadata', fps }) }} /></label>
          <label><input aria-label="Onion skin" type="checkbox" checked={onion} onChange={event => setOnion(event.target.checked)} />Onion skin</label>
          <span>Frame {frameIndex + 1} / {doc.frames.length}</span>
        </div>
        <ImageFrames document={doc} frame={frame} onFrame={setFrame} images={images} disabled={busy} run={run} />
      </>}
      <footer className={styles.status}>
        <span>{doc.width} × {doc.height} px</span><span>{targetLabel}</span>
        <span role="status">{pending ? 'Working…' : loading ? 'Loading sources…' : gesture ? 'Gesture preview' : sample ? 'Pick an input pixel. Arrow keys move, Enter samples.' : previewDocument ? 'Preview' : store.dirty ? 'Unsaved draft' : 'Source ready'}</span>
        {binding && <span>{binding.statusLabel ?? 'Base Color · UV tile 1001'}</span>}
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
      <input ref={imageInput} hidden type="file" accept="image/png,image/jpeg,image/webp,image/avif" onChange={event => {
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
    {confirm && <div className={styles.overlay}>
      <div className={styles.dialog} data-draft-dialog role="alertdialog" aria-modal="true" aria-label="Unsaved image draft">
        <h2>Keep this draft?</h2><p>Save the editable source before leaving this document.</p>
        <div className={styles.row}>
          <button type="button" data-dialog-focus disabled={pending} onClick={() => setConfirm(null)}>Keep editing</button>
          <button type="button" disabled={pending} onClick={() => save(() => { setConfirm(null); performAction(confirm) })}>Save source and continue</button>
          <button type="button" disabled={pending} onClick={() => { setConfirm(null); performAction(confirm) }}>Discard draft</button>
          {pending && <button type="button" onClick={() => activeJob.current?.abort()}>Cancel save</button>}
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
      </div>
    </div>}
    {newDialog && <div className={styles.overlay}>
      <form className={styles.dialog} data-draft-dialog aria-label="New image document" onSubmit={event => {
        event.preventDefault()
        try { replaceDraft(newImageDocument(width, height), []); setNewDialog(false); setError('') }
        catch (cause) { report(String(cause)) }
      }}>
        <h2>New image / sprite canvas</h2>
        <label>Width<input data-dialog-focus aria-label="New image width" type="number" min={1} max={2048} value={width} onChange={event => setWidth(Number(event.target.value))} /></label>
        <label>Height<input aria-label="New image height" type="number" min={1} max={2048} value={height} onChange={event => setHeight(Number(event.target.value))} /></label>
        {error && <p role="alert" className={styles.error}>{error}</p>}
        <div className={styles.row}>
          <button type="button" onClick={() => setNewDialog(false)}>Cancel</button>
          <button type="submit" className={styles.primary}>Create canvas</button>
        </div>
      </form>
    </div>}
  </section>
}
