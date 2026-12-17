'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import type { Asset, ChronoScene } from '@/lib/types'
import { newImageDocument, type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import { readImageDocumentPackage } from '@/lib/asset/imageDocument/output'
import { imageDocumentFromAsset } from '@/lib/asset/imageDocument/sceneAdapter'
import { makeDeleteGalleryImageCmd, makeDuplicateGalleryImageCmd, makeRenameGalleryImageCmd } from '@/lib/asset/imageDocument/galleryCommands'
import { resolveDocumentName } from '@/lib/editor/documentName'
import { ProjectSceneNameDialog } from '@/components/desktop/ProjectSceneNameDialog'
import AssetThumbnail from '../panels/assets/AssetThumbnail'
import { isTextureAsset } from '../panels/assets/textureAssetDrag'
import { SurfaceMaskTextureView } from '../PropertiesPanel/SurfaceMaskTextureView'
import { ImageEditorWorkspace, type LayerTextureTarget } from './ImageEditorWorkspace'
import { TextureCreationPage } from './TextureCreationPage'
import { TextureProjectGallery } from './TextureProjectGallery'
import type { TextureViewSettings } from './useTextureViewSettings'
import styles from './imageEditor.module.css'

interface TextureWorkspaceProps {
  editor?: EditorStateReturn
  initialAsset?: Asset
  sharedImageIds?: ReadonlySet<string>
  meshTexture?: {layerId:string;expectedAssetId:string}
  layerTarget?: LayerTextureTarget
  surfaceMask?: { id: string; timeMs: number }
  embedded?: boolean
  projectSave?: import('./ImageProjectSave').ImageProjectSave
  requestProject?(): void
  galleryTools?: import('@/components/desktop/DesktopDocumentGallery').GalleryTools
  /** A captured model binding and its painter, owned by the originating draft. */
  linkedEditor?: ReactElement
  viewSettings?: TextureViewSettings
  onClose(): void
  onDocumentClose?(): void
  onEditingChange?(open: boolean): void
  onApplied?(layerId?: string): void
}

interface TextureEntry {
  asset?: Asset
  draft: ImageDocumentSnapshot
}

/** Browse scene-owned image sources and open a single editable draft. A host
 * opening a specific asset remounts this workspace with that initial asset.
 * The workspace owns file reads until close and publishes only through Apply. */
export function TextureWorkspace({
  editor, galleryTools, projectSave, requestProject, initialAsset, sharedImageIds, layerTarget, surfaceMask, meshTexture, embedded = false, viewSettings, linkedEditor, onClose, onDocumentClose, onEditingChange, onApplied,
}: TextureWorkspaceProps) {
  const assets = editor?.committedScene.assets ?? []
  const [initial] = useState(() => {
    if (!initialAsset && !layerTarget) return { entry: null, error: '' }
    try {
      const draft = !initialAsset && layerTarget ? {
        document: newImageDocument(layerTarget.width, layerTarget.height, layerTarget.name + ' image'), assets: [],
      } : imageDocumentFromAsset(initialAsset, assets)
      return { entry: { asset: initialAsset, draft }, error: '' }
    } catch (cause) { return { entry: null, error: String(cause) } }
  })
  const [entry, setEntry] = useState<TextureEntry | null>(initial.entry)
  const [error, setError] = useState(initial.error)
  const [loading, setLoading] = useState(false)
  const [saved, setSaved] = useState(false)
  const [creating, setCreating] = useState(false)
  const [rename, setRename] = useState<{ asset: Asset; signal: AbortSignal }>()
  const [recentDelete, setRecentDelete] = useState<{ name: string; result: ChronoScene }>()
  const restoreNewFocus = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const load = useRef<AbortController | null>(null)
  const editing = entry !== null || !!linkedEditor

  useEffect(() => () => load.current?.abort(), [])
  useLayoutEffect(() => {
    onEditingChange?.(editing)
    return () => onEditingChange?.(false)
  }, [editing, onEditingChange])
  useEffect(() => { if (!editing) heading.current?.focus() }, [editing])

  /** Gallery operations use the live editor snapshot and keep drafts private. */
  const getActions = editor ? (asset: Asset) => ({
    rename: () => setRename({ asset, signal: editor.getDocumentSignal() }),
    duplicate: () => {
      if (editor.isTransactionActive()) return
      try { editor.dispatchCommand(makeDuplicateGalleryImageCmd(editor.getScene(), asset.id)); setError('') }
      catch (cause) { setError((cause as Error).message) }
    },
    remove: () => {
      if (editor.isTransactionActive()) return
      try {
        const history = editor.getCommittedHistory()
        const otherScenes = history.workspace2D?.scenes.flatMap(scene => scene.history ? [scene.history.present] : [])
        const command = makeDeleteGalleryImageCmd(history.present, asset.id, otherScenes)
        if (!confirm(`Delete “${asset.name}” from the image collection?`)) return
        editor.dispatchCommand(command)
        setRecentDelete({ name: asset.name, result: editor.getScene() })
        setError('')
      } catch (cause) { setError((cause as Error).message) }
    },
  }) : undefined

  /** Open the current scene asset by reference, or create a blank draft. */
  function open(asset?: Asset) {
    try {
      setSaved(false)
      const draft = asset ? imageDocumentFromAsset(asset, assets) : {
        document: newImageDocument(undefined, undefined, resolveDocumentName('', assets.map(source => source.name))), assets: [],
      }
      setEntry({ asset, draft })
      setError('')
    } catch (cause) { setError(String(cause)) }
  }

  /** The picked package stays local. Ignore results after leaving this Home. */
  async function openSource(file: File) {
    load.current?.abort()
    const controller = new AbortController()
    load.current = controller
    setSaved(false)
    setLoading(true)
    setError('')
    try {
      const draft = await readImageDocumentPackage(file, controller.signal)
      if (!controller.signal.aborted) setEntry({ draft })
    } catch (cause) {
      if (!controller.signal.aborted) setError(String(cause))
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  if (linkedEditor) return linkedEditor
  if (surfaceMask && editor) return <SurfaceMaskTextureView editor={editor} id={surfaceMask.id} initialTime={surfaceMask.timeMs} close={onClose} />

  if (entry) return <ImageEditorWorkspace key={entry.draft.document.id} initial={entry.draft}
    projectSave={layerTarget || meshTexture ? undefined : projectSave} asset={entry.asset} assets={assets} editor={editor} assetWorkspace={embedded} layerTarget={layerTarget} viewSettings={viewSettings}
    preferSharedAsset={!!entry.asset && sharedImageIds?.has(entry.asset.id)}
    meshTexture={entry.asset?.id === meshTexture?.expectedAssetId ? meshTexture : undefined}
    onApplied={id => { setSaved(true); onApplied?.(id) }}
    onClose={() => { setEntry(null); onDocumentClose?.() }} />

  const textures = assets.filter(isTextureAsset)
  const projects = textures.filter(asset => !!asset.editableImage)
  const sources = textures.filter(asset => !asset.editableImage)
  const openPackage = <button type="button" disabled={loading} onClick={() => input.current?.click()}>Open source document</button>
  const packageInput = <input hidden ref={input} type="file" accept=".json,.choronoimage" onChange={event => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (file) void openSource(file)
  }} />
  const messages = <>
    {saved && <p role="status" className={styles.status}>Saved to project assets.</p>}
    {loading && <p role="status" className={styles.note}>Opening source…</p>}
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {recentDelete && editor?.committedScene === recentDelete.result && <p role="status" className={styles.status}>
      Deleted {recentDelete.name}. <button type="button" className="desktop-menu-trigger underline" onClick={() => {
        if (!editor.isTransactionActive() && editor.getScene() === recentDelete.result) editor.undo()
        setRecentDelete(undefined)
      }}>Undo</button>
    </p>}
  </>
  if (embedded && galleryTools) return <div className={styles.startPage} onKeyDown={event => {
    event.stopPropagation()
    if (!editor || creating || rename || event.defaultPrevented || editor.isTransactionActive() || event.altKey
      || !(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'z') return
    event.preventDefault()
    if (event.shiftKey) editor.redo()
    else editor.undo()
  }}>
    {packageInput}
    {creating ? <TextureCreationPage occupiedNames={assets.map(asset => asset.name)}
      onCancel={() => { restoreNewFocus.current = true; setCreating(false) }}
      onCreate={draft => {
        setCreating(false)
        setSaved(false)
        setError('')
        setEntry({ draft })
      }} /> : <TextureProjectGallery tools={galleryTools} projects={projects} sources={sources} loading={loading} messages={messages} getActions={getActions}
        focusNew={restoreNewFocus.current} onOpenPackage={() => input.current?.click()} onOpen={asset => {
          restoreNewFocus.current = false
          open(asset)
        }} onNew={() => { if (requestProject) return requestProject(); restoreNewFocus.current = false; setCreating(true) }} />}
    {rename && !rename.signal.aborted && editor && <ProjectSceneNameDialog initialName={rename.asset.name} kind="image" rename
      onClose={() => setRename(undefined)} onSubmit={value => {
        if (rename.signal.aborted || editor.isTransactionActive()) return 'Finish the current project operation before renaming the image.'
        try { editor.dispatchCommand(makeRenameGalleryImageCmd(editor.getScene(), rename.asset.id, value)); setError('') }
        catch (cause) { return (cause as Error).message }
      }} />}
  </div>

  return <section className={styles.workspace}
    role="dialog" aria-modal="true" aria-label="Texture View"
    onKeyDown={event => { if (event.key === 'Escape') onClose(); event.stopPropagation() }}>
    <header className={styles.header}>
      <button onClick={onClose}>Back to scene</button>
      <h1 ref={heading} tabIndex={-1} className={styles.name}>Texture View</h1>
      <span className={styles.grow} />
      <button className={styles.primary} disabled={loading} onClick={() => open()}>New texture / sprite</button>
      {openPackage}
    </header>
    {packageInput}
    {messages}
    <main className={styles.homeContent}>
      <TextureCollection title="Texture projects" assets={projects} open={open} disabled={loading} />
      {!projects.length && <p className={styles.note}>Saved textures appear here.</p>}
      {sources.length > 0 && <TextureCollection title="Image sources" assets={sources} open={open} disabled={loading} />}
    </main>
  </section>
}

/** One native button per source provides the same activation to pointer and
 * keyboard. Unloaded thumbnails borrow their URL from the current project. */
function TextureCollection({ title, assets, open, disabled }: {
  title: string; assets: Asset[]; open(asset: Asset): void; disabled: boolean
}) {
  return <section aria-label={title}>
    <h2>{title}</h2>
    <div className={styles.homeGrid}>
      {assets.map(asset => <button key={asset.id} type="button" className={styles.textureCard}
        aria-label={`Open texture ${asset.name}`} title={asset.name} disabled={disabled} onClick={() => open(asset)}>
        <span aria-hidden="true" className={styles.textureThumb}>
          {asset.type === 'spriteSheet'
            ? <img src={asset.url} alt="" loading="lazy" decoding="async" className="max-w-full max-h-full object-contain" />
            : <AssetThumbnail asset={asset} />}
        </span>
        <span className={styles.textureMeta}>
          <strong>{asset.name}</strong>
          <small>{[
            asset.width && asset.height ? `${asset.width} × ${asset.height}` : undefined,
            asset.editableImage ? `${asset.editableImage.frames.length} frames` : asset.type === 'spriteSheet' ? 'Sprite sheet' : 'Image',
          ].filter(Boolean).join(' · ')}</small>
        </span>
      </button>)}
    </div>
  </section>
}
