'use client'
import { isProjectModelAsset, projectModelGroupAssets } from '@/lib/model3d/source/projectModelScenes'
import { gameImageAssetIds } from '@/lib/game/sprite/gameSpriteSource'
import { isTextureAsset, startTextureDrag } from './assets/textureAssetDrag'
import { AssetIndex } from '@/lib/asset/AssetIndex'
import { assetToLayer } from '@/lib/asset/assetToLayer'
import { DocumentationHelp } from '@/components/help/DocumentationHelp'
// ── AssetsPanel ───────────────────────────────────────────────────────────────
// Browse all uploaded image / video / audio assets in the scene. Each row
// shows a thumbnail, name, type badge, and quick actions:
//
//   ➕ Add layer  — creates a new image / video / audio layer referencing
//                    this asset (so the same upload can be reused N times)
//   ✕  Delete    — removes the asset; any layers still referencing it are
//                    also removed (single batched undo step)
//
// The asset registry is `scene.assets`. Each upload via LayerPanel populates
// an Asset entry; this panel surfaces them in one place.

import { useEffect, useMemo, useRef, useState } from 'react'
import type { ChronoScene, Asset, AssetType } from '@/lib/types'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { makeAddLayerCmd, makeDeleteLayerCmd } from '@/lib/editor/commands-layer'
import { makeAddAudioClipCmd } from '@/lib/editor/commands-audio'
import { makeBatchCmd } from '@/lib/editor/commands-batch'
import { toast } from '@/lib/toast/toast'
import { COMPOSITION_IMPORT_ACCEPT, IMPORT_ACCEPT } from '@/lib/import/acceptFormats'
import { formatBytes } from '@/lib/format/formatBytes'
import ContextMenu, { useContextMenu } from '@/components/ui/ContextMenu'
import { RowLayout } from '@/lib/editor/virtualization/RowLayout'
import { useRowWindow } from '@/components/virtualization/useRowWindow'
import { WindowedRows } from '@/components/virtualization/WindowedRows'
import AssetThumbnail from './assets/AssetThumbnail'

interface Props {
  scene:  ChronoScene
  editor: EditorStateReturn
  /** Called with the new layer's id after "Add layer" so it can be selected. */
  onSelectLayer?: (id: string) => void
  desktop?: boolean
  onBrowseProject?(): void
  selectedTimelineId?: string | null
  currentTimeMs?: number
  /**
   * Import files through the universal pipeline (BL-04–06). When provided, the
   * panel header shows an "Import" button. Accepts images, video, audio, SVG,
   * fonts, Lottie and Chorono scene files.
   */
  onImportFiles?: (files: FileList | File[]) => void
  onEditTexture?: (asset?: Asset) => void
}

const TYPE_BADGES: Record<AssetType, { bg: string; fg: string; icon: string }> = {
  model3d: { bg: 'bg-sky-900', fg: 'text-sky-200', icon: '3D' },
  image:       { bg: 'bg-sky-900/50',     fg: 'text-sky-300',     icon: '🖼' },
  video:       { bg: 'bg-purple-900/50',  fg: 'text-purple-300',  icon: '▶' },
  audio:       { bg: 'bg-emerald-900/50', fg: 'text-emerald-300', icon: '♪' },
  // BL-04: new asset types
  font:        { bg: 'bg-amber-900/50',   fg: 'text-amber-300',   icon: 'F' },
  svg:         { bg: 'bg-rose-900/50',    fg: 'text-rose-300',    icon: '✦' },
  lottie:      { bg: 'bg-indigo-900/50',  fg: 'text-indigo-300',  icon: '◎' },
  spriteSheet: { bg: 'bg-teal-900/50',    fg: 'text-teal-300',    icon: '⊞' },
  gif:         { bg: 'bg-pink-900/50',    fg: 'text-pink-300',    icon: '⟳' },
  meshDeformation: { bg: 'bg-cyan-900/50', fg: 'text-cyan-300', icon: '⌁' },
  modelRenderSequence: { bg: 'bg-blue-950', fg: 'text-blue-300', icon: 'SEQ' },
  meshSurfaceMask: { bg: 'bg-blue-950', fg: 'text-blue-300', icon: 'UV' },
  particlePlayback: { bg: 'bg-blue-950', fg: 'text-blue-300', icon: '◌' },
  fluidPlayback: { bg: 'bg-cyan-900/50', fg: 'text-cyan-300', icon: '≈' },
  gasPlayback: { bg: 'bg-slate-700', fg: 'text-slate-200', icon: '≋' },
}

const MEDIA_FILTERS: Record<string, readonly Asset['type'][]> = {
  Images: ['image', 'svg', 'gif', 'spriteSheet'], Videos: ['video'], Audio: ['audio'],
  Models: ['model3d'], Fonts: ['font'], Other: ['lottie', 'meshDeformation', 'meshSurfaceMask', 'particlePlayback', 'fluidPlayback', 'gasPlayback'],
}

/** Browse assets used by the document or jump to the wider folder library. */
export default function AssetsPanel({ scene, editor, onSelectLayer, onImportFiles, selectedTimelineId, currentTimeMs = 0, desktop, onBrowseProject, onEditTexture }: Props) {
  const importInputRef = useRef<HTMLInputElement>(null)
  const ctxMenu = useContextMenu()
  const [ctxAssetId, setCtxAssetId] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  // Fixed two-column rows retain the existing square thumbnail grid. Resize
  // changes the CSS-pixel row layout, never the original media resolution.
  const [gridWidth, setGridWidth] = useState(280)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('All assets')
  const visibleAssets = useMemo(() => {
    if (!desktop) return scene.assets
    const search = query.trim().toLowerCase()
    const media = MEDIA_FILTERS[category]
    return scene.assets.filter(asset => (!media || media.includes(asset.type)) && asset.name.toLowerCase().includes(search))
  }, [scene.assets, category, query, desktop])
  const rowHeight = Math.max(1, (gridWidth - 24) / 2) + 84
  const layout = useMemo(() => RowLayout.fixed(Math.ceil(visibleAssets.length / 2), rowHeight), [visibleAssets.length, rowHeight])
  const rowKeys = useMemo(() => visibleAssets.filter((_, index) => index % 2 === 0).map(asset => asset.id), [visibleAssets])
  const windowed = useRowWindow(layout, rowKeys, scrollRef, contentRef)
  // Width comes from the shared ResizeObserver; it does not follow playback.
  useEffect(() => { setGridWidth(windowed.viewport.width) }, [windowed.viewport.width])

  const assetIndex = useMemo(() => { const index = new AssetIndex(); index.build(scene.layers, scene.composition, scene.assets); return index }, [scene.layers, scene.composition, scene.assets])
  const layersByAsset = useMemo(() => new Map(scene.assets.map(asset => [asset.id, assetIndex.getLayerIds(asset.id)])), [scene.assets, assetIndex])

  const gameSource = editor.committedHistory.gameWorkspace?.present
  const projectAssetIds = useMemo(() => new Set([
    ...(scene.projectModelScenes ?? []).flatMap(model =>
      (['models', 'textures', 'images'] as const).flatMap(group => projectModelGroupAssets(model, group))),
    ...Array.from(gameImageAssetIds(gameSource)),
  ]), [scene.projectModelScenes, gameSource])

  // Inventory summary: total bytes + count of assets no layer references.
  const inventory = useMemo(() => {
    let totalBytes = 0
    let unused = 0
    for (const a of scene.assets) {
      totalBytes += a.metadata?.filesize ?? 0
      if (assetIndex.isOrphan(a.id) && !projectAssetIds.has(a.id)) unused++
    }
    return { totalBytes, unused }
  }, [scene.assets, assetIndex, projectAssetIds])

  // ── Import via the universal pipeline ────────────────────────────────────
  const handleImportClick = () => importInputRef.current?.click()
  const handleImportPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (files && files.length > 0) onImportFiles?.(files)
    e.target.value = '' // allow re-picking the same file
  }

  // ── Add layer from an existing asset ────────────────────────────────────
  const addLayerFromAsset = (a: Asset) => {
    const layer = assetToLayer(a)
    if (!layer) {
      if (a.type === 'spriteSheet') toast.warning('Open the sprite-sheet import to choose its frame grid.')
      else toast.error(`Cannot add layer for asset type: ${a.type}`)
      return
    }
    editor.dispatchCommand(a.type === 'audio'
      ? makeAddAudioClipCmd(a, { layer, timelineId: selectedTimelineId ?? undefined, startMs: currentTimeMs })
      : makeAddLayerCmd(layer))
    onSelectLayer?.(layer.id)
    toast.success(`Added ${a.type} layer from ${a.name}`)
  }

  // ── Delete asset + cascade-delete referencing layers ───────────────────
  const deleteAsset = (a: Asset) => {
    if (assetIndex.getSourceDocumentOwners(a.id).length) {
      toast.warning('This image is used by an editable texture source. Remove its source reference first.')
      return
    }
    if (isProjectModelAsset(editor.getCommittedScene(), a.id)) {
      toast.warning('This asset is used in a project 3D scene.')
      return
    }
    if (gameImageAssetIds(editor.getCommittedHistory().gameWorkspace?.present).has(a.id)) {
      toast.warning('This asset is used by a Game sprite or tile atlas.')
      return
    }
    const refLayerIds = layersByAsset.get(a.id) ?? []
    const refLayers   = scene.layers.filter(l => refLayerIds.includes(l.id))
    const layerCount  = refLayers.length

    if (layerCount > 0 || assetIndex.hasCompositionReference(a.id)) {
      const ok = confirm(
        `Delete asset "${a.name}"?\n\n` +
        `${layerCount} layer${layerCount === 1 ? '' : 's'} referencing it will also be removed.` + (assetIndex.hasCompositionReference(a.id) ? '\nThe composition background also uses this image.' : ''),
      )
      if (!ok) return
    }

    const cmds = [
      ...refLayers.map(l => makeDeleteLayerCmd(l)),
      {
        label: `Delete asset ${a.name}`,
        execute: (s: ChronoScene) => {
          if (isProjectModelAsset(s, a.id)) throw new Error('This asset is used in a project 3D scene.')
          if (gameImageAssetIds(editor.getCommittedHistory().gameWorkspace?.present).has(a.id)) {
            throw new Error('This asset is used by a Game sprite or tile atlas.')
          }
          return { ...s, assets: s.assets.filter(x => x.id !== a.id) }
        },
        undo:    (s: ChronoScene) => ({ ...s, assets: [...s.assets, a] }),
      },
    ]
    editor.dispatchCommand(makeBatchCmd(`Delete asset "${a.name}"`, cmds))
    toast.info(`Deleted asset "${a.name}"`, {
      detail: layerCount > 0 ? `${layerCount} layer(s) also removed` : undefined,
    })
    // Source URLs remain owned by the editor resource lifecycle: undo can still
    // restore this asset. Removing a thumbnail must not revoke shared sources.
  }

  // ── Discovery: remove all unused (orphan) assets in one undo step ────────
  const cleanupUnused = () => {
    const orphans = scene.assets.filter(a => assetIndex.isOrphan(a.id) && !projectAssetIds.has(a.id))
    if (orphans.length === 0) return
    const ok = confirm(
      `Remove ${orphans.length} unused asset${orphans.length === 1 ? '' : 's'}?\n\n` +
      `These assets aren't referenced by any layer. No layers will be affected.`,
    )
    if (!ok) return

    const orphanIds = new Set(orphans.map(a => a.id))
    editor.dispatchCommand(makeBatchCmd(`Clean up ${orphans.length} unused asset${orphans.length === 1 ? '' : 's'}`, [
      {
        label: 'Remove unused assets',
        execute: (s: ChronoScene) => {
          const gameIds = gameImageAssetIds(editor.getCommittedHistory().gameWorkspace?.present)
          if (orphans.some(asset => isProjectModelAsset(s, asset.id) || gameIds.has(asset.id))) {
            throw new Error('An asset is now used by the project. Refresh the asset list and try again.')
          }
          return { ...s, assets: s.assets.filter(x => !orphanIds.has(x.id)) }
        },
        undo:    (s: ChronoScene) => ({ ...s, assets: [...s.assets, ...orphans.filter(o => !s.assets.some(x => x.id === o.id))] }),
      },
    ]))
    toast.info(`Removed ${orphans.length} unused asset${orphans.length === 1 ? '' : 's'}`)
  }

  return (
    <div className="flex flex-col h-full text-xs text-gray-300">
      {/* ── Header ── */}
      <div className="flex items-center justify-between px-3 py-2 border-b border-gray-700 gap-2">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
          Assets
        </span>
        <div className="flex items-center gap-2">
          <DocumentationHelp topic="editor/layers/media" compact />
          <span className="text-[10px] text-gray-500">
            {scene.assets.length} item{scene.assets.length === 1 ? '' : 's'}
            {inventory.totalBytes > 0 && <> · {formatBytes(inventory.totalBytes)}</>}
            {inventory.unused > 0 && (
              <> · <span className="text-amber-500" title="Assets no layer references">{inventory.unused} unused</span></>
            )}
          </span>
          {inventory.unused > 0 && (
            <button
              onClick={cleanupUnused}
              className="text-[10px] px-2 py-0.5 rounded bg-gray-800 hover:bg-amber-700 text-amber-400 hover:text-white transition-colors"
              title={`Remove ${inventory.unused} asset${inventory.unused === 1 ? '' : 's'} no layer references`}
            >
              Clean up ({inventory.unused})
            </button>
          )}
          {onImportFiles && (
            <>
              <button
                onClick={handleImportClick}
                className="text-[10px] px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white font-medium transition-colors"
                title="Import images, video, audio, SVG, fonts, Lottie or Chorono scenes"
              >
                + Import
              </button>
              <input
                ref={importInputRef}
                type="file"
                multiple
                accept={desktop ? COMPOSITION_IMPORT_ACCEPT : IMPORT_ACCEPT}
                className="hidden"
                onChange={handleImportPicked}
              />
            </>
          )}
        </div>
      </div>

      {desktop && <div className="grid gap-1 border-b border-gray-700 p-2">
        <input type="search" aria-label="Search assets" placeholder="Search assets" value={query}
          className="min-w-0 rounded border border-gray-600 bg-gray-950 px-2 py-1" onChange={event => setQuery(event.target.value)} />
        <div className="flex flex-wrap gap-1">
          <select aria-label="Asset category" className="max-w-full rounded border border-gray-600 bg-gray-950 px-1 py-1"
            value={category} onChange={event => setCategory(event.target.value)}>
            {['All assets', ...Object.keys(MEDIA_FILTERS)].map(label => <option key={label}>{label}</option>)}
          </select>
          {onBrowseProject && <button type="button" className="desktop-project-button" onClick={onBrowseProject}>Asset Tree</button>}
        </div>
      </div>}
      {desktop && scene.assets.length > 0 && visibleAssets.length === 0 && <p className="p-2 text-gray-400" role="status">No matching assets.</p>}

      {/* ── Empty state ── */}
      {scene.assets.length === 0 && (
        <div className="flex-1 flex items-center justify-center p-4 text-center text-[11px] text-gray-500 leading-relaxed">
          No assets yet.<br />
          {onImportFiles
            ? <>Click <span className="text-blue-400">+ Import</span> to add images, video, audio, SVG, fonts or Lottie.</>
            : <>Upload media via the Layers panel (<span className="text-gray-400">+ Add → Media</span>).</>}
        </div>
      )}

      {/* ── Asset grid ── */}
      <div ref={scrollRef} className="flex-1 min-h-0 overflow-y-auto p-2" aria-label="Assets">
        <div ref={contentRef}>
        <WindowedRows layout={layout} indices={windowed.indices} rowKey={index => rowKeys[index]}
          renderRow={(index, attributes) => <div {...attributes} className="grid grid-cols-2 gap-2 items-start"
            style={{ height: rowHeight, paddingBottom: 8 }}>
        {visibleAssets.slice(index * 2, index * 2 + 2).map(a => {
          const refCount = assetIndex.getRefCount(a.id)
          const badge    = TYPE_BADGES[a.type]
          const dropHelp = desktop && a.type === 'image'
            ? 'Drag onto an object to assign or onto empty canvas to add'
            : 'Drag onto a 2D mesh to assign'
          return (
            <div
              key={a.id}
              data-asset-id={a.id}
              draggable={isTextureAsset(a)}
              onDragStart={event => startTextureDrag(event, a)}
              onDoubleClick={() => { if (isTextureAsset(a)) onEditTexture?.(a) }}
              title={isTextureAsset(a) ? (onEditTexture ? `Double-click to edit · ${dropHelp}` : dropHelp) : undefined}
              className="border border-gray-700 rounded overflow-hidden bg-gray-900/50 group hover:border-blue-500/60 transition-colors"
              onContextMenu={(e) => {
                e.preventDefault()
                setCtxAssetId(a.id)
                ctxMenu.open(e)
              }}
            >
              {/* Thumbnail */}
              <div className="relative aspect-square bg-gray-950 flex items-center justify-center overflow-hidden">
                <AssetThumbnail asset={a} />
                {a.type === 'audio' && (
                  <div className="flex flex-col items-center text-gray-500">
                    <span className="text-3xl">♪</span>
                    <span className="text-[10px] mt-1">audio</span>
                  </div>
                )}
                {/* Type badge */}
                <span className={`absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider ${badge.bg} ${badge.fg}`}>
                  {badge.icon} {a.type}
                </span>
                {/* Reference count */}
                {refCount > 0 && (
                  <span className="absolute top-1 right-1 px-1.5 py-0.5 rounded-full bg-blue-600/90 text-white text-[9px] font-bold">
                    {refCount}
                  </span>
                )}
              </div>

              {/* Info + actions */}
              <div className="p-1.5 space-y-1" style={{ height: 76 }}>
                <div className="truncate text-[11px] font-medium text-gray-200" title={a.name}>
                  {a.name}
                </div>
                <div className="text-[9px] text-gray-500 flex items-center gap-1">
                  {a.width && a.height && (
                    <span>{a.width}×{a.height}</span>
                  )}
                  {a.durationMs && (
                    <span>{Math.round(a.durationMs / 100) / 10}s</span>
                  )}
                  {refCount === 0 && (
                    <span className="ml-auto text-amber-500" title="No layer uses this asset">unused</span>
                  )}
                </div>
                <div className="flex gap-1 pt-0.5">
                  {onEditTexture && isTextureAsset(a) &&
                    <button title="Edit in Texture Mode" aria-label={`Edit texture ${a.name}`}
                      className="text-[10px] px-1 rounded bg-gray-800 text-sky-200" onClick={() => onEditTexture(a)}>Edit</button>}
                  <button
                    onClick={() => addLayerFromAsset(a)}
                    className="flex-1 text-[10px] px-1.5 py-0.5 rounded bg-gray-800 hover:bg-blue-600 text-gray-300 hover:text-white transition-colors"
                    title="Add a new layer that uses this asset"
                  >
                    + Layer
                  </button>
                  <button
                    onClick={() => deleteAsset(a)}
                    className="text-[10px] px-1.5 py-0.5 rounded bg-gray-800 hover:bg-red-700 text-gray-500 hover:text-white transition-colors"
                    title={refCount > 0
                      ? `Delete asset (and ${refCount} layer${refCount === 1 ? '' : 's'} using it)`
                      : 'Delete asset'}
                  >
                    ✕
                  </button>
                </div>
              </div>
            </div>
          )
        })}
        </div>} />
        </div>
      </div>

      {/* ── Asset right-click context menu ─────────────────────────────────── */}
      {ctxMenu.isOpen && ctxAssetId && (() => {
        const asset = scene.assets.find(a => a.id === ctxAssetId)
        if (!asset) { ctxMenu.close(); return null }
        return (
          <ContextMenu
            x={ctxMenu.state!.x} y={ctxMenu.state!.y}
            items={[
              {
                kind: 'action', label: '+ Add Layer',
                onSelect: () => { addLayerFromAsset(asset); ctxMenu.close(); setCtxAssetId(null) },
              },
              { kind: 'separator' },
              {
                kind: 'action', label: 'Delete Asset',
                onSelect: () => { deleteAsset(asset); ctxMenu.close(); setCtxAssetId(null) },
              },
            ]}
            onClose={() => { ctxMenu.close(); setCtxAssetId(null) }}
          />
        )
      })()}
    </div>
  )
}
