'use client'

import { createGameSetupFlow, GAME_SETUP_FLOW_FOLDER } from '@/lib/game/parameters/setupFlowAuthoring'
import { GameSetupFlowEditor } from './GameSetupFlowEditor'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type MutableRefObject, type RefObject } from 'react'
import ContextMenu, { useContextMenu, type MenuItem } from '@/components/ui/ContextMenu'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { isTextureAsset } from '@/components/panels/assets/textureAssetDrag'
import { appendGameBehaviorGraph, createGameBehaviorGraph, createGameCodeComponent } from '@/lib/game/behavior/authoring'
import { isGameLibraryFolder, withGameLibraryFolder } from '@/lib/game/libraryFolders'
import { prepareGameLayerArtwork } from '@/lib/game/render/gameLayerVisual'
import { gameVisualLink, gameVisualLinkKey, gameVisualLinkOptions, gameVisualLinkUses, relinkGameVisuals, type GameVisualLinkUse } from '@/lib/game/gameVisualLinks'
import type { GameModelLink, GameProjectSourceV1 } from '@/lib/game/types'
import { GAME_MODEL_DRAG_TYPE, gameModelKey } from '@/lib/game/model/gameModelLink'
import type { Asset, ChronoScene } from '@/lib/types'
import type { ProjectFile } from '../desktopProjects'
import { ProjectAssetFolderDialog } from '../ProjectAssetFolderDialog'
import { ProjectSceneNameDialog } from '../ProjectSceneNameDialog'
import type { DesktopProjectController } from '../useDesktopProjects'
import { GAME_COMPOSITION_DRAG_TYPE, GAME_SPRITE_DRAG_TYPE, validGameName, type GameCompositionOption, type GameSourceEdit } from './gameAuthoring'
import { canPlaceGameSprite } from '@/lib/game/sprite/gameSpriteSource'
import { putGameTileAtlas, reimportGameTileAtlas } from '@/lib/game/tilemap/authoring'
import { acquireGameTextureAtlas, textureAtlasIssue } from '@/lib/game/tilemap/textureAtlas'
import type { GameTileAtlasKind, GameTileAtlasV1 } from '@/lib/game/tilemap/types'
import type { OpenGameBehaviorDocument } from './GameBehaviorDocument'
import { GameRelinkSourceDialog } from './GameRelinkSourceDialog'
import { GameTileAtlasDialog, type GameTileAtlasRequest } from './GameTileAtlasDialog'
import {
  filterGameLibrary, GAME_BEHAVIOR_DEFAULT_FOLDER, GAME_DEFINITION_DRAG_TYPE, GAME_PREFAB_DRAG_TYPE, GAME_LIBRARY_ASSET_TYPES, GAME_LIBRARY_KIND,
  gameLibraryBreadcrumbs, makeGameLibraryCatalog, type GameLibraryFilterType, type GameLibraryItem,
} from './gameLibraryCatalog'
import { GameLibraryCards, GameLibrarySettings, GameLibrarySources, libraryIcon, libraryViewDefaults } from './GameLibraryViews'
import type { LibraryViewSettings } from './GameLibraryViews'
import styles from './gameContentLibrary.module.css'

/** Native and production workspaces remain the owners of source operations. */
export interface GameLibraryHost {
  scene: Pick<ChronoScene, 'assets' | 'projectModelScenes'>
  project: Pick<DesktopProjectController, 'project' | 'tree' | 'busy' | 'error' | 'changeAssetFolder' | 'importAssetFiles' | 'reveal'>
  previews?: ReadonlyMap<string, string>
  onOpenComposition(id: string): void
  onOpenMotionLayer?(compositionId: string, layerId: string): void
  onOpenModel(id: string): void
  onEditGameModel?(model: GameModelLink): void
  onOpenImage?(asset: Asset): void
  onOpenFile?(file: ProjectFile): void
  onNewComposition?(folder?: string): void
  onNewModel?(folder?: string): void
  onImportImage?(onAdded: (id: string) => void): void
  onImportComposition?(folder: string, onAdded: (id: string) => void): void
  onReimportComposition?(id: string): void
  onReimport?(asset: Asset): void
  reimportBusy?: boolean
  onSave(): void
  onInspect?(item: GameLibraryItem | undefined): void
}

interface GameContentLibraryProps {
  documentId: string
  viewMemory: MutableRefObject<GameLibraryViewMemory | undefined>
  panelRef: RefObject<HTMLElement>
  source?: GameProjectSourceV1
  compositions: readonly GameCompositionOption[]
  animationSources?: ReadonlyMap<string, ChronoScene>
  host?: GameLibraryHost
  locked: boolean
  onCreateLevel(name: string, folder?: string): string | undefined
  onCreateDefinition?(name: string, folder?: string): { id: string } | { error: string }
  onCreatePrefab?(folder?: string): void
  onCreateTileMap?(atlasId?: string, folder?: string): void
  onOpenTileMap?(levelId: string, id: string): void
  onEdit?: GameSourceEdit
  onOpenBehavior: OpenGameBehaviorDocument
  openedBehaviorId?: string
  onOpenAnimationController?(compositionId: string, machineId: string, opener: HTMLButtonElement): void
  onOpenAnimationSource?(compositionId: string, machineId: string): void
  onCreateAnimationController?(opener: HTMLButtonElement, compositionId?: string): void
  revealedSourceId?: string
  onSourceRevealed?(id: string): void
  onCreateUiScreen?(opener: HTMLButtonElement, folder?: string): void
  onOpenUiScreen?(id: string, opener: HTMLButtonElement): void
  onOpenLevel(id: string): void
  onOpenDefinition?(id: string, opener?: HTMLButtonElement): void
  onOpenPrefabSource?(id: string): boolean
  onPlaceComposition(composition: GameCompositionOption): void
  onPlaceSprite?(id: string): void
  onPlaceModel?(link: GameModelLink): void
  onPlaceDefinition?(id: string): void
  onPlacePrefab?(id: string): void
}

type Navigation = { entries: string[]; index: number }

/** Session-local library view across dock reparenting and 2D/3D visits. It
 * carries navigation and stable card keys without retaining document assets. */
export interface GameLibraryViewMemory {
  readonly documentId: string
  readonly navigation: Navigation
  readonly expanded: ReadonlySet<string>
  readonly active?: Pick<GameLibraryItem, 'id' | 'folder'>
  readonly settings: LibraryViewSettings
  readonly query: string
  readonly type: GameLibraryFilterType
  readonly sourceReveal?: string
}
const emptyScene: GameLibraryHost['scene'] = { assets: [] }
const emptyTree: ProjectFile[] = []

/** Read project-local shortcuts. Bad or unavailable storage does not prevent
 * browsing the project or pinning shortcuts for the current session. */
function storedFavorites(key: string): string[] {
  try {
    const values: unknown = JSON.parse(window.localStorage.getItem(key) ?? '[]')
    return Array.isArray(values) ? values.filter((value): value is string => typeof value === 'string') : []
  } catch { return [] }
}

/** Browse Game and shared project records without importing source state into
 * the navigator. Native commands target the currently selected folder path. */
export function GameContentLibrary({ documentId, viewMemory, panelRef: libraryRoot, source, host, locked, compositions, animationSources,
  onCreateLevel, onCreateDefinition, onCreatePrefab, onCreateTileMap, onOpenTileMap, onEdit, onOpenBehavior, openedBehaviorId, onOpenAnimationController, onOpenAnimationSource,
  onCreateAnimationController, revealedSourceId, onSourceRevealed, onCreateUiScreen, onOpenUiScreen,
  onOpenLevel, onOpenDefinition, onOpenPrefabSource, onPlaceComposition, onPlaceSprite, onPlaceModel, onPlaceDefinition, onPlacePrefab }: GameContentLibraryProps) {
  const scene = host?.scene ?? emptyScene
  const project = host?.project
  const tree = project?.tree ?? emptyTree
  const previews = host?.previews
  const scope = project?.project?.id ?? source?.games[0]?.id ?? 'portable'
  const sourceCompositions = useMemo(() => animationSources ?? new Map(compositions.flatMap(item =>
    item.source ? [[item.id, item.source] as const] : [])), [animationSources, compositions])
  const linkOptions = useMemo(() => gameVisualLinkOptions(scene, sourceCompositions), [scene, sourceCompositions])
  const sourceUses = useMemo(() => gameVisualLinkUses(source), [source])
  const missingSources = useMemo(() => {
    const valid = new Set(linkOptions.map(option => gameVisualLinkKey(option.link)))
    return sourceUses.filter(item => !valid.has(gameVisualLinkKey(item.link)))
  }, [sourceUses, linkOptions])
  const catalog = useMemo(() => makeGameLibraryCatalog({ source, scene, tree, compositions, previews, animationSources, missingSources }),
    [source, scene, tree, compositions, previews, animationSources, missingSources])
  const [relink, setRelink] = useState<GameVisualLinkUse>()
  const [repairMessage, setRepairMessage] = useState<string>()
  const byId = useMemo(() => {
    const results = new Map<string, GameLibraryItem>()
    catalog.contents.forEach(cards => {
      for (const item of cards) if (!results.has(item.id)) results.set(item.id, item)
    })
    return results
  }, [catalog])
  const remembered = viewMemory.current?.documentId === documentId ? viewMemory.current : undefined
  const [navigation, setNavigation] = useState<Navigation>(() => remembered?.navigation ?? { entries: ['game'], index: 0 })
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => remembered?.expanded ?? new Set(['game']))
  const [active, setActive] = useState<GameLibraryItem | undefined>(() => {
    const key = remembered?.active
    return key && (catalog.contents.get(key.folder)?.find(item => item.id === key.id) ?? byId.get(key.id))
  })
  const announceRestoredCard = useRef(!!active)
  const sourceReveal = useRef(remembered?.sourceReveal)
  const [favorites, setFavorites] = useState(() => storedFavorites('chorono.game.library.favorites.' + scope))
  const [settings, setSettings] = useState(() => remembered?.settings ?? libraryViewDefaults)
  const [query, setQuery] = useState(() => remembered?.query ?? '')
  const [type, setType] = useState<GameLibraryFilterType>(() => remembered?.type ?? 'all')
  const [folderRequest, setFolderRequest] = useState<string>()
  const [sourceRequest, setSourceRequest] = useState<{ kind: 'game-level' | 'game-definition' | 'game-behavior' | 'game-code' | 'game-setup-flow'; folder?: string }>()
  const [pendingAtlas, setAtlasRequest] = useState<{ documentId: string; request: GameTileAtlasRequest }>()
  const atlasRequest = pendingAtlas?.documentId === documentId ? pendingAtlas.request : undefined
  const textureAtlasRead = useRef<AbortController>()
  const latestTextureAssets = useRef(scene.assets)
  const [readingTextureAtlas, setReadingTextureAtlas] = useState(false)
  useLayoutEffect(() => { latestTextureAssets.current = scene.assets }, [scene.assets])
  useLayoutEffect(() => {
    if (locked) textureAtlasRead.current?.abort()
    return () => textureAtlasRead.current?.abort()
  }, [documentId, locked])
  const [setupFlowId, setSetupFlowId] = useState<string>()
  const createdSetupFlow = useRef<string>()
  const openSetupFlow = source?.setupFlows?.find(item => item.id === setupFlowId)
  const createdBehavior = useRef<string>()
  const [createdId, setCreatedId] = useState<string>()
  const [motionIssue, setMotionIssue] = useState<string>()
  const fileInput = useRef<HTMLInputElement>(null)
  const addTrigger = useRef<HTMLButtonElement>(null)
  const menu = useContextMenu()

  const folder = catalog.folders.get(navigation.entries[navigation.index]) ?? catalog.folders.get('game')!
  const crumbs = gameLibraryBreadcrumbs(catalog, folder.id)
  const items = useMemo(() => filterGameLibrary(catalog, folder.id, { ...settings, query, type }),
    [catalog, folder.id, settings, query, type])
  const byFolder = active && catalog.contents.get(active.folder)?.find(item => item.id === active.id)
  const selected = active ? byFolder ?? byId.get(active.id) : undefined
  const selectedAtlas = selected?.kind === 'sprite-sheet' || selected?.kind === 'tileset'
    ? source?.tileAtlases?.find(atlas => atlas.id === selected.sourceId) : undefined
  const atlasTexture = selectedAtlas?.texture && scene.assets.find(asset => asset.id === selectedAtlas.texture?.assetId)
  const atlasIssue = textureAtlasIssue(selected?.asset)
  const selectedTextureAtlas = atlasIssue ? undefined : selected?.asset
  const selectedModelScene = selected?.model && scene.projectModelScenes?.find(model => model.id === selected.model?.sceneId)
  const modelPart = selected?.model?.part
  const fileAsset = selectedModelScene && (modelPart
    ? modelPart.kind === 'instance' && (selectedModelScene.model3d.content?.instances[modelPart.id]?.assetId
      ?? (modelPart.id === 'primary' ? selectedModelScene.model3d.assetId : undefined))
    : selectedModelScene.model3d.assetId)
  const reimportAsset = selected?.asset ?? (fileAsset ? scene.assets.find(asset => asset.id === fileAsset) : undefined)
  const canReimport = host?.onReimport && reimportAsset && (reimportAsset.type === 'image'
    || reimportAsset.type === 'model3d' && (reimportAsset.storage?.originalFileName ?? reimportAsset.name) !== 'Empty 3D Scene.gltf')
  const selectedDefinition = selected?.kind === 'definition' ? source?.definitions.find(item => item.id === selected.sourceId) : undefined
  const definitionVisual = selectedDefinition?.components.find(component => component.type === 'visual2d')
  const selectedLink = selected?.missingSource?.link ?? (selected?.model ? { kind: 'model' as const, model: selected.model }
    : selected?.asset?.type === 'image' ? { kind: 'sprite' as const, assetId: selected.asset.id }
      : selected?.kind === 'composition' && selected.sourceId ? { kind: 'composition' as const, compositionId: selected.sourceId }
        : selected?.kind === 'motion-layer' && selected.compositionId && selected.sourceId
          ? { kind: 'layer' as const, compositionId: selected.compositionId, layerId: selected.sourceId }
          : definitionVisual ? gameVisualLink(definitionVisual) : undefined)
  const selectedUse = selectedLink && sourceUses.find(item => gameVisualLinkKey(item.link) === gameVisualLinkKey(selectedLink))
  const selectedAnimation = selected?.kind === 'animation' ? selected : undefined
  const selectedImage = !!(host?.onOpenImage && selected?.asset && isTextureAsset(selected.asset))
  const folderPath = !folder.sourceOnly && folder.file?.assetLocation ? folder.file.path : undefined
  const canUseFiles = !locked && !!folderPath && !!project?.project && !project.busy
  const gameDestination = !folder.sourceOnly && isGameLibraryFolder(folder.id) && folder.id !== 'game' ? folder.id : undefined
  const canCreateSource = !locked && (!folder.id.startsWith('game/') || !!gameDestination)
  const placement = selected?.kind === 'composition' ? compositions.find(option => option.id === selected.sourceId) : undefined
  const compositionGameFolder = placement ? source?.libraryFolders?.[`composition/${placement.id}`] : undefined
  const selectedMotionLayer = selected?.kind === 'motion-layer' ? selected : undefined
  const placeAsset = selected?.kind === 'prefab' ? onPlacePrefab : selected?.kind === 'definition' ? onPlaceDefinition : undefined
  const inspect = host?.onInspect
  const createdFolder = createdId ? source?.libraryFolders?.[createdId] : undefined
  const created = createdId && ((createdFolder && catalog.contents.get(createdFolder)?.find(item => item.id === createdId))
    || byId.get(createdId))

  useLayoutEffect(() => {
    viewMemory.current = { documentId, navigation, expanded, settings, query, type,
      active: selected && { id: selected.id, folder: selected.folder }, sourceReveal: sourceReveal.current }
  }, [viewMemory, documentId, navigation, expanded, selected, settings, query, type])

  // Keep Asset Details aligned with owner edits and undo while a card is selected.
  useEffect(() => {
    if (announceRestoredCard.current) {
      announceRestoredCard.current = false
      inspect?.(selected)
    }
    if (!active || (selected && active.name === selected.name && active.folder === selected.folder
      && active.sourceLabel === selected.sourceLabel
      && active.path === selected.path && active.preview === selected.preview && active.previewPath === selected.previewPath
      && active.previewMime === selected.previewMime)) return
    setActive(selected)
    inspect?.(selected)
  }, [active, selected, inspect])

  /** Keep navigation selection distinct from active objects in the level. */
  const select = useCallback((item?: GameLibraryItem) => { setMotionIssue(undefined); setActive(item); inspect?.(item) }, [inspect])

  /** Choose a folder, revealing its source ancestors and recording one visit. */
  const showFolder = useCallback((id: string, index?: number, item?: GameLibraryItem) => {
    if (!catalog.folders.has(id)) return
    if (id !== folder.id) {
      setNavigation(previous => index === undefined
        ? { entries: [...previous.entries.slice(0, previous.index + 1), id], index: previous.index + 1 }
        : { ...previous, index })
      setExpanded(previous => new Set([...Array.from(previous), ...gameLibraryBreadcrumbs(catalog, id).map(node => node.id)]))
      select(item)
    } else if (item) select(item)
  }, [catalog, folder.id, select])

  /** Reveal file-backed cards in their owning folders and focus them once shown. */
  useEffect(() => {
    if (!created || sourceRequest || atlasRequest) return
    const card = items.find(item => item.id === created.id)
    if (!card) {
      if (created.kind === 'asset' || created.kind === 'composition' || created.kind === 'prefab'
        || created.kind === 'sprite-sheet' || created.kind === 'tileset' || created.kind === 'tile-map') {
        setQuery('')
        setType('all')
        showFolder(created.folder)
      }
      return
    }
    const button = Array.from(libraryRoot.current?.querySelectorAll<HTMLButtonElement>('[data-library-item]') ?? [])
      .find(item => item.dataset.libraryItem === created.id)
    setCreatedId(undefined)
    select(card)
    if (!openedBehaviorId) button?.focus()
  }, [created, sourceRequest, atlasRequest, items, libraryRoot, openedBehaviorId, select, showFolder])

  /** Reveal a successful source creation after its card reaches this catalog.
   * Leave keyboard focus in the open workbench until it returns to the card. */
  useLayoutEffect(() => {
    if (!revealedSourceId || sourceReveal.current === revealedSourceId) return
    const item = byId.get(revealedSourceId)
    if (!item) return
    sourceReveal.current = revealedSourceId
    const revealedType = type === 'all' ? type : item.kind
    if (type !== revealedType) setType(revealedType)
    if (query && !filterGameLibrary(catalog, item.folder, { ...settings, query, type: revealedType }).some(card => card.id === item.id)) setQuery('')
    showFolder(item.folder, undefined, item)
    if (item.kind === 'prefab' || item.kind === 'tile-map') setCreatedId(item.id)
    onSourceRevealed?.(item.id)
  }, [byId, catalog, onSourceRevealed, query, revealedSourceId, settings, showFolder, type])

  /** Move through the valid part of the browser history after a folder change. */
  const priorLocation = (offset: -1 | 1) => {
    for (let index = navigation.index + offset; index >= 0 && index < navigation.entries.length; index += offset) {
      if (navigation.entries[index] !== folder.id && catalog.folders.has(navigation.entries[index])) return index
    }
    return undefined
  }
  const back = priorLocation(-1), forward = priorLocation(1)

  /** Send activation to the original editor or navigate a folder card. */
  const open = (item: GameLibraryItem, opener: HTMLButtonElement) => {
    if (item.kind === 'folder') { if (item.sourceId) showFolder(item.sourceId); return }
    select(item)
    if (item.kind === 'behavior' && item.sourceId) { onOpenBehavior({ graphId: item.sourceId, opener }); return }
    if (item.kind === 'animation' && item.compositionId && item.sourceId) {
      onOpenAnimationController?.(item.compositionId, item.sourceId, opener)
      return
    }
    if (locked) return
    if (item.kind === 'setup-flow' && item.sourceId) { setSetupFlowId(item.sourceId); return }
    if (item.kind === 'level' && item.sourceId) onOpenLevel(item.sourceId)
    if (item.kind === 'tile-map' && item.tileMapLevelId && item.sourceId) onOpenTileMap?.(item.tileMapLevelId, item.sourceId)
    if (item.kind === 'sprite-sheet' || item.kind === 'tileset') {
      const atlas = source?.tileAtlases?.find(atlas => atlas.id === item.sourceId)
      if (atlas) setAtlasRequest({ documentId, request: { kind: 'preview', atlas } })
    }
    if (item.kind === 'ui-screen' && item.sourceId) onOpenUiScreen?.(item.sourceId, opener)
    if (item.kind === 'definition' && item.sourceId) onOpenDefinition?.(item.sourceId, opener)
    if (item.kind === 'prefab' && item.sourceId && onOpenPrefabSource?.(item.sourceId) === false) {
      setMotionIssue('Place this prefab in a level to edit its source.')
    }
    if (item.kind === 'composition' && item.sourceId) host?.onOpenComposition(item.sourceId)
    if (item.kind === 'motion-layer' && item.compositionId && item.sourceId) host?.onOpenMotionLayer?.(item.compositionId, item.sourceId)
    if (item.kind === 'model-part' && item.model) host?.onEditGameModel?.(item.model)
    if (item.kind === 'model' && item.sourceId) host?.onOpenModel(item.sourceId)
    if (item.asset && isTextureAsset(item.asset) && host?.onOpenImage) { host.onOpenImage(item.asset); return }
    if (item.file && (item.kind === 'file' || item.kind === 'asset')) host?.onOpenFile?.(item.file)
  }
  const canOpen = selected && (selected.kind === 'level' || !!(selected.kind === 'definition' && onOpenDefinition) || selected.kind === 'behavior'
    || !!(selected.kind === 'prefab' && onOpenPrefabSource)
    || !!(selected.kind === 'tile-map' && onOpenTileMap) || !!selectedAtlas
    || selected.kind === 'setup-flow'
    || !!(selectedAnimation && onOpenAnimationController)
    || !!(selected.kind === 'ui-screen' && onOpenUiScreen)
    || selectedImage || !!(host && (selected.kind === 'model' || selected.kind === 'model-part' || selected.kind === 'composition'
      || (selectedMotionLayer && host.onOpenMotionLayer) || (selected.file && host.onOpenFile))))

  /** The dialog keeps decoded pixels local until the Game command validates
   * and adopts the complete atlas revision. A stale document cannot commit. */
  const commitAtlas = (atlas: GameTileAtlasV1): string | undefined => {
    if (locked || !onEdit || !atlasRequest || atlasRequest.kind === 'preview') return 'The Game project is busy.'
    const reimport = atlasRequest.kind === 'reimport'
    let issue: string | undefined
    const accepted = onEdit(reimport ? 'Reimport atlas' : atlas.kind === 'tileset' ? 'Import Tileset' : 'Import Sprite Sheet', current => {
      try {
        if (!current) throw new Error('The Game project is missing.')
        return atlasRequest.kind === 'reimport'
          ? reimportGameTileAtlas(current, atlas.id, atlasRequest.atlas.revision, atlas.asset)
          : putGameTileAtlas(current, atlas, undefined, atlasRequest.folder)
      } catch (failure) {
        issue = failure instanceof Error ? failure.message : String(failure)
        throw failure
      }
    })
    if (accepted === false) return issue ?? 'The atlas could not be saved.'
    if (!reimport) {
      setQuery('')
      setType('all')
      setCreatedId(`tile-atlas/${atlas.id}`)
    }
  }

  /** Adopt the current Texture output as a portable Game revision. Selection
   * changes do not retarget it, and document exit cancels its pending read. */
  const useTextureAtlas = async (asset: Asset, kind: GameTileAtlasKind, previous?: GameTileAtlasV1) => {
    if (locked || !source || !onEdit || textureAtlasRead.current) return
    const existing = source.tileAtlases?.find(atlas => atlas.kind === kind && atlas.texture?.assetId === asset.id)
    if (existing && !previous) { setCreatedId(`tile-atlas/${existing.id}`); return }
    setMotionIssue(undefined)
    setRepairMessage(undefined)
    const read = new AbortController()
    textureAtlasRead.current = read
    setReadingTextureAtlas(true)
    try {
      const atlas = await acquireGameTextureAtlas(asset, kind, previous, read.signal)
      if (read.signal.aborted) return
      if (latestTextureAssets.current.find(item => item.id === asset.id) !== asset) {
        throw new Error('The Texture source changed. Select its current revision.')
      }
      if (atlas === previous) { setRepairMessage('The atlas already uses the current Texture output.'); return }
      let atlasId = atlas.id
      const accepted = onEdit(previous ? 'Refresh atlas from Texture' : `Use Texture as ${kind === 'tileset' ? 'Tileset' : 'Sprite Sheet'}`, current => {
        if (!current) throw new Error('The Game project is missing.')
        const currentAtlas = current.tileAtlases?.find(item => item.kind === kind && item.texture?.assetId === asset.id)
        if (currentAtlas && !previous) { atlasId = currentAtlas.id; return current }
        if (previous && currentAtlas !== previous) throw new Error('The Game atlas changed. Select its current revision.')
        return putGameTileAtlas(current, atlas, previous?.revision)
      })
      if (accepted === false) throw new Error('The atlas could not be saved.')
      if (previous) setRepairMessage('The Game atlas was refreshed from Texture Edit.')
      else {
        setQuery('')
        setType('all')
        setCreatedId(`tile-atlas/${atlasId}`)
      }
    } catch (error) {
      if (!read.signal.aborted) setMotionIssue(error instanceof Error ? error.message : String(error))
    } finally {
      if (textureAtlasRead.current === read) {
        textureAtlasRead.current = undefined
        setReadingTextureAtlas(false)
      }
    }
  }

  /** Import an individually addressed source as a reusable Object Definition.
   * Validate before committing and focus the same definition on repeated import. */
  const importMotionLayer = () => {
    if (locked || !selectedMotionLayer || !source || !onEdit) return
    const { compositionId, sourceId, name } = selectedMotionLayer
    const composition = compositions.find(item => item.id === compositionId)?.source
    if (!composition || !compositionId || !sourceId) { setMotionIssue('The 2D Motion source is missing.'); return }
    try { prepareGameLayerArtwork(composition, sourceId) }
    catch (error) { setMotionIssue((error as Error).message); return }
    const previous = source.definitions.find(definition => definition.components.some(component =>
      component.type === 'visual2d' && component.compositionId === compositionId && component.sourceLayerId === sourceId))
    const id = previous?.id ?? crypto.randomUUID()
    const destination = source.libraryFolders?.[`definition/${id}`] ?? 'game/game-objects'
    if (!previous && onEdit('Import 2D Motion layer', current => {
      if (!current) throw new Error('The Game project is missing.')
      return { ...current, definitions: [...current.definitions, { id, name: validGameName(name.trim().slice(0, 80)), revision: 1,
        components: [{ id: crypto.randomUUID(), type: 'visual2d', compositionId, sourceLayerId: sourceId }] }] }
    }) === false) return
    setQuery('')
    setType('all')
    showFolder(destination)
    setCreatedId(`definition/${id}`)
  }

  /** Link an existing Project composition into GameObjects without copying the
   * 2D source. The one Game command owns the link and its Undo/Redo step. */
  const importComposition = () => {
    if (locked || !placement || !source || !onEdit) return
    const key = `composition/${placement.id}`
    const destination = compositionGameFolder ?? 'game/game-objects'
    if (!compositionGameFolder && onEdit('Import composition to Game', current => {
      if (!current) throw new Error('The Game project is missing.')
      return withGameLibraryFolder(current, 'composition', placement.id, destination)
    }) === false) return
    setQuery('')
    setType('all')
    showFolder(destination)
    setCreatedId(key)
  }

  /** Create a reusable blank graph in the current Game folder without adding an Actor. */
  const createGraph = (value: string, folder?: string, code = false) => {
    if (!onEdit) return 'Behavior graph creation is unavailable.'
    try {
      const create = code ? createGameCodeComponent : createGameBehaviorGraph
      const draft = create(crypto.randomUUID(), validGameName(value))
      if (onEdit(code ? 'Create Code Component' : 'Create behavior graph', current => {
        if (!current) throw new Error('The Game project is missing.')
        return appendGameBehaviorGraph(current, draft, folder)
      }) === false) return 'The behavior graph could not be created.'
      showFolder(folder ?? GAME_BEHAVIOR_DEFAULT_FOLDER)
      setCreatedId(`behavior/${draft.id}`)
      createdBehavior.current = draft.id
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }

  /** Save explicit shortcuts by stable source ID, including renamed sources. */
  const toggleFavorite = (item: GameLibraryItem) => {
    const next = favorites.includes(item.id) ? favorites.filter(id => id !== item.id) : [...favorites, item.id]
    setFavorites(next)
    try { window.localStorage.setItem('chorono.game.library.favorites.' + scope, JSON.stringify(next)) } catch { /* Session-only. */ }
  }
  const favoriteItems = favorites.flatMap(id => { const item = byId.get(id); return item ? [item] : [] })

  /** Keep the menu anchor in the control's owner document. */
  const showAddMenu = (event: MouseEvent<HTMLButtonElement>) => {
    if (menu.isOpen) { menu.close(); return }
    const { left, bottom } = event.currentTarget.getBoundingClientRect()
    menu.open({ clientX: left, clientY: bottom })
  }

  const addItems: MenuItem[] = [
    { kind: 'submenu', label: 'Get content', items: [
      { kind: 'action', label: 'Import files', disabled: !canUseFiles, onSelect: () => fileInput.current?.click(),
        disabledReason: 'Select a folder in a saved project.' },
      ...(host?.onImportComposition ? [{ kind: 'action' as const, label: 'Import 2D Composition…',
        icon: <WelcomeIcon name="download" size={15} />,
        disabled: locked || !source || host.reimportBusy,
        onSelect: () => host.onImportComposition?.(gameDestination ?? 'game/game-objects', id => setCreatedId(`composition/${id}`)),
      }] : []),
      ...(onEdit ? ([['Import Sprite Sheet…', 'sprite-sheet'], ['Import Tileset…', 'tileset']] as const).map(([label, atlasKind]) => ({
        kind: 'action' as const, label, icon: <WelcomeIcon name={atlasKind === 'tileset' ? 'grid' : 'film'} size={15} />,
        disabled: !source || !canCreateSource,
        onSelect: () => setAtlasRequest({ documentId, request: { kind: 'import', atlasKind, folder: gameDestination } }),
      })) : []),
    ] },
    { kind: 'action', label: 'New folder', disabled: !canUseFiles, icon: <WelcomeIcon name="folder" size={15} />,
      onSelect: () => { if (folderPath) setFolderRequest(folderPath) }, disabledReason: 'Select a folder in a saved project.' },
    { kind: 'separator' },
    { kind: 'action', label: 'Level', disabled: !canCreateSource, icon: <WelcomeIcon name="grid" size={15} />,
      onSelect: () => setSourceRequest({ kind: 'game-level', folder: gameDestination }) },
    ...(onCreateDefinition ? [{ kind: 'action' as const, label: 'Object definition', disabled: !canCreateSource,
      icon: <WelcomeIcon name="box" size={15} />,
      onSelect: () => setSourceRequest({ kind: 'game-definition', folder: gameDestination }) }] : []),
    { kind: 'action', label: 'Prefab…', disabled: !canCreateSource || !onCreatePrefab,
      disabledReason: 'Select an Actor that does not belong to a prefab.', icon: <WelcomeIcon name="layers" size={15} />,
      onSelect: () => onCreatePrefab?.(gameDestination) },
    ...(onCreateTileMap ? [{ kind: 'action' as const, label: 'TileMap…', icon: <WelcomeIcon name="grid" size={15} />,
      disabled: !canCreateSource || !source?.tileAtlases?.some(atlas => atlas.kind === 'tileset'),
      disabledReason: 'Import a Tileset before creating a TileMap.',
      onSelect: () => onCreateTileMap(selectedAtlas?.kind === 'tileset' ? selectedAtlas.id : undefined, gameDestination),
    }] : []),
    ...(onEdit ? [{ kind: 'action' as const, label: 'Behavior Graph', disabled: !canCreateSource,
      icon: <WelcomeIcon name="code" size={15} />,
      onSelect: () => setSourceRequest({ kind: 'game-behavior', folder: gameDestination }) },
    { kind: 'action' as const, label: 'Code Component', disabled: !canCreateSource,
      icon: <WelcomeIcon name="code" size={15} />,
      onSelect: () => setSourceRequest({ kind: 'game-code', folder: gameDestination }) },
    { kind: 'action' as const, label: 'Setup Flow', disabled: !canCreateSource,
      icon: <WelcomeIcon name="layers" size={15} />,
      onSelect: () => setSourceRequest({ kind: 'game-setup-flow', folder: gameDestination }) }] : []),
    ...(onCreateUiScreen ? [{ kind: 'action' as const, label: 'UI Screen', disabled: !canCreateSource,
      icon: <WelcomeIcon name="layers" size={15} />,
      onSelect: () => { if (addTrigger.current) onCreateUiScreen(addTrigger.current, gameDestination) } }] : []),
    ...(onCreateAnimationController ? [{ kind: 'submenu' as const, label: 'Logic & Animation', items: [
      { kind: 'action' as const, label: 'Animation Controller', icon: <WelcomeIcon name="film" size={15} />,
        disabled: locked || !compositions.length, disabledReason: 'Create a 2D composition before adding a Controller.',
        onSelect: () => {
          const opener = addTrigger.current
          const compositionId = selectedAnimation?.compositionId ?? (selected?.kind === 'composition' ? selected.sourceId : undefined)
          if (opener) onCreateAnimationController(opener, compositionId)
        } },
    ] }] : []),
    ...(canCreateSource && (host?.onNewComposition || host?.onNewModel || host?.onImportImage) ? [{ kind: 'submenu' as const, label: 'Production assets', items: [
      ...(host?.onNewComposition ? [{ kind: 'action' as const, label: '2D Scene', onSelect: () => host.onNewComposition?.(gameDestination) }] : []),
      ...(host?.onNewModel ? [{ kind: 'action' as const, label: '3D Scene', onSelect: () => host.onNewModel?.(gameDestination) }] : []),
      ...(host?.onImportImage ? [{ kind: 'action' as const, label: 'Image…', icon: <WelcomeIcon name="image" size={15} />,
        onSelect: () => host.onImportImage?.(id => setCreatedId(`asset/${id}`)) }] : []),
    ] }] : []),
  ]

  return <section ref={libraryRoot} className={styles.library} aria-label="Content Library">
    <div className={styles.libraryBar}>
      <div className={styles.toolbar} role="group" aria-label="Content Library actions">
        <button ref={addTrigger} type="button" className="desktop-project-button" disabled={locked}
          aria-expanded={menu.isOpen} aria-haspopup="menu" onClick={showAddMenu}><WelcomeIcon name="plus" size={14} />Add</button>
        <button type="button" className="desktop-project-button" disabled={!canUseFiles} onClick={() => fileInput.current?.click()}>
          <WelcomeIcon name="download" size={14} />Import</button>
        <button type="button" className="desktop-project-button" disabled={locked || !host || project?.busy} onClick={host?.onSave}>
          <WelcomeIcon name="save" size={14} />Save All</button>
        <input ref={fileInput} hidden type="file" multiple onChange={event => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          if (canUseFiles && folderPath && files.length) void project.importAssetFiles(folderPath, files)
        }} />
      </div>
      <nav aria-label="Content Library location" className={styles.location}>
        <button type="button" className="desktop-project-button" aria-label="Previous folder" title="Previous folder" disabled={back === undefined}
          onClick={() => { if (back !== undefined) showFolder(navigation.entries[back], back) }}><WelcomeIcon name="arrow" size={14} style={{ transform: 'rotate(180deg)' }} /></button>
        <button type="button" className="desktop-project-button" aria-label="Next folder" title="Next folder" disabled={forward === undefined}
          onClick={() => { if (forward !== undefined) showFolder(navigation.entries[forward], forward) }}><WelcomeIcon name="arrow" size={14} /></button>
        <ol>{crumbs.map(crumb => <li key={crumb.id}>
          <button type="button" aria-current={crumb.id === folder.id ? 'location' : undefined} title={crumb.name}
            onClick={() => showFolder(crumb.id)}>{crumb.name}</button>
        </li>)}</ol>
      </nav>
      <div className={styles.filters}>
        <label className={styles.search}><WelcomeIcon name="search" size={14} />
          <input type="search" placeholder="Search assets" aria-label="Search library assets" value={query}
            onChange={event => setQuery(event.currentTarget.value)} onKeyDown={event => event.stopPropagation()} />
        </label>
        <select aria-label="Asset type filter" value={type} onChange={event => setType(event.currentTarget.value as typeof type)}>
          <option value="all">All types</option>
          {Object.entries(GAME_LIBRARY_KIND).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          <optgroup label="Media">
            {Object.entries(GAME_LIBRARY_ASSET_TYPES).map(([type, label]) => <option key={type} value={`media/${type}`}>{label}</option>)}
          </optgroup>
        </select>
      </div>
      <GameLibrarySettings settings={settings} onChange={setSettings} />
    </div>
    <div className={styles.browser} data-sources={settings.showSources}>
      {settings.showSources && <GameLibrarySources catalog={catalog} folder={folder.id} showEmpty={settings.showEmpty}
        expanded={expanded} onNavigate={showFolder} onExpand={id => setExpanded(previous => {
          const next = new Set(previous)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })} />}
      <GameLibraryCards items={items} catalog={catalog} active={selected?.id} view={settings.view} thumbnailSize={settings.thumbnailSize}
        projectKey={project?.project?.key} onSelect={select} onOpen={open}
        getDragType={item => locked ? undefined : item.kind === 'composition' ? GAME_COMPOSITION_DRAG_TYPE
          : item.model && onPlaceModel ? GAME_MODEL_DRAG_TYPE
          : canPlaceGameSprite(item.asset) && onPlaceSprite ? GAME_SPRITE_DRAG_TYPE
          : item.kind === 'prefab' && onPlacePrefab ? GAME_PREFAB_DRAG_TYPE
          : item.kind === 'definition' && onPlaceDefinition ? GAME_DEFINITION_DRAG_TYPE : undefined}
        getDragValue={item => item.model ? gameModelKey(item.model) : item.sourceId}
        empty={query || type !== 'all' ? 'No matching assets.' : 'This folder is empty.'} />
    </div>
    {created && !items.some(item => item.id === created.id) && <div className={styles.toolbar} role="status">
      <span>{created.name} was created.</span>
      <button type="button" className="desktop-project-button" onClick={() => {
        setQuery('')
        setType('all')
        showFolder(created.folder)
      }}>Reveal asset</button>
    </div>}
    {selected && <div className={styles.toolbar} role="group" aria-label="Selected asset actions">
      {canOpen && <button type="button" className="desktop-project-button" disabled={locked && selected.kind !== 'behavior' && !selectedAnimation}
        onClick={event => open(selected, event.currentTarget)}>{selected.kind === 'ui-screen' ? 'Open UI Screen'
          : selectedAnimation ? 'Open Controller' : selectedImage ? 'Open in Texture Edit'
            : selectedAtlas ? 'Preview' : selected.kind === 'tile-map' ? 'Open TileMap' : 'Open source'}</button>}
      {selectedAtlas && !selectedAtlas.texture && onEdit && <button type="button" className="desktop-project-button" disabled={locked}
        onClick={() => setAtlasRequest({ documentId, request: { kind: 'reimport', atlas: selectedAtlas } })}>Reimport…</button>}
      {selectedAtlas?.texture && atlasTexture && host?.onOpenImage &&
        <button type="button" className="desktop-project-button" disabled={locked || readingTextureAtlas}
          onClick={() => host.onOpenImage?.(atlasTexture)}>Open Texture Source</button>}
      {selectedAtlas?.texture && atlasTexture && onEdit &&
        <button type="button" className="desktop-project-button" disabled={locked || readingTextureAtlas}
          onClick={() => { void useTextureAtlas(atlasTexture, selectedAtlas.kind, selectedAtlas) }}>Refresh from Texture</button>}
      {selectedAtlas?.texture && !atlasTexture && <span role="status">Texture source unavailable. Using the saved atlas revision.</span>}
      {atlasIssue && selected?.asset?.type === 'spriteSheet' && selected.asset.editableImage && source && onEdit &&
        <p role="status" className="text-xs text-amber-200">{atlasIssue}</p>}
      {selectedTextureAtlas && source && onEdit && <>
        <button type="button" className="desktop-project-button" disabled={locked || readingTextureAtlas}
          onClick={() => { void useTextureAtlas(selectedTextureAtlas, 'sprite-sheet') }}>Use as Sprite Sheet</button>
        <button type="button" className="desktop-project-button" disabled={locked || readingTextureAtlas}
          onClick={() => { void useTextureAtlas(selectedTextureAtlas, 'tileset') }}>Use as Tileset</button>
      </>}
      {readingTextureAtlas && <span role="status">Reading Texture output…</span>}
      {selectedAtlas?.kind === 'tileset' && onCreateTileMap && <button type="button" className="desktop-project-button" disabled={locked}
        onClick={() => onCreateTileMap(selectedAtlas.id)}>Create TileMap</button>}
      {selectedAnimation && onOpenAnimationSource && <button type="button" className="desktop-project-button" disabled={locked}
        onClick={() => {
          if (selectedAnimation.compositionId && selectedAnimation.sourceId) onOpenAnimationSource(selectedAnimation.compositionId, selectedAnimation.sourceId)
        }}>Open 2D Source</button>}
      {source && onEdit && placement && selected.folder !== compositionGameFolder &&
        <button type="button" className="desktop-project-button" disabled={locked} onClick={importComposition}>
          {compositionGameFolder ? 'Reveal in Game' : 'Import to Game'}
        </button>}
      {source && onEdit && selectedMotionLayer && <button type="button" className="desktop-project-button" disabled={locked}
        onClick={importMotionLayer}>Import to Game</button>}
      {motionIssue && <span role="alert">{motionIssue}</span>}
      {placement && <button type="button" className="desktop-project-button" disabled={locked} onClick={() => onPlaceComposition(placement)}>Place in level</button>}
      {onPlaceSprite && canPlaceGameSprite(selected.asset) && selected.sourceId &&
        <button type="button" className="desktop-project-button" disabled={locked}
          onClick={() => { if (selected.sourceId) onPlaceSprite(selected.sourceId) }}>Use as Sprite</button>}
      {onPlaceModel && selected.model && <button type="button" className="desktop-project-button" disabled={locked}
        onClick={() => { if (selected.model) onPlaceModel(selected.model) }}>Place as 3D Actor</button>}
      {canReimport && <button type="button" className="desktop-project-button" disabled={locked || host?.reimportBusy}
        onClick={() => host?.onReimport?.(reimportAsset)}>Reimport…</button>}
      {placement?.externalFileName && host?.onReimportComposition && <button type="button" className="desktop-project-button"
        disabled={locked || host.reimportBusy} title={`Replace source from ${placement.externalFileName}`}
        onClick={() => host.onReimportComposition?.(placement.id)}>Reimport…</button>}
      {onEdit && selectedUse && <button type="button" className="desktop-project-button" disabled={locked}
        onClick={() => { setRepairMessage(undefined); setRelink(selectedUse) }}>Relink…</button>}
      {placeAsset && selected.sourceId && <button type="button" className="desktop-project-button"
        disabled={locked} onClick={() => { if (selected.sourceId) placeAsset(selected.sourceId) }}>Place in level</button>}
      {selected.path && project?.project && <button type="button" className="desktop-project-button" disabled={project.busy}
        onClick={() => { if (selected.path) project.reveal(selected.path) }}>Reveal in Finder</button>}
      <button type="button" className="desktop-project-button" aria-pressed={favorites.includes(selected.id)}
        onClick={() => toggleFavorite(selected)}>{favorites.includes(selected.id) ? 'Remove favorite' : 'Add to favorites'}</button>
    </div>}
    {repairMessage && <p role="status" className={styles.empty}>{repairMessage}</p>}
    {relink && <GameRelinkSourceDialog source={relink} disabled={locked}
      options={linkOptions.filter(option => option.link.kind === relink.link.kind && gameVisualLinkKey(option.link) !== gameVisualLinkKey(relink.link))}
      onClose={() => setRelink(undefined)} onApply={replacement => {
        try {
          if (!onEdit || !source || locked) return 'The Game project is busy.'
          if (replacement.kind === 'layer') {
            const composition = sourceCompositions.get(replacement.compositionId)
            if (!composition) return 'The replacement composition is unavailable.'
            prepareGameLayerArtwork(composition, replacement.layerId)
          }
          const result = onEdit('Relink source', current => {
            if (!current) throw new Error('The Game project is missing.')
            return relinkGameVisuals(current, relink.link, replacement)
          })
          if (result === false) return 'The source reference could not be updated.'
          setRepairMessage('Linked source updated.')
        } catch (error) { return error instanceof Error ? error.message : String(error) }
      }} />}
    {project?.error && !folderRequest && <p role="alert" className={styles.empty}>{project.error}</p>}
    <details className={styles.section}>
      <summary><WelcomeIcon name="chevron" size={13} />Favorites</summary>
      {favoriteItems.length ? <ul className={styles.favorites}>
        {favoriteItems.map(item => <li key={item.id}>
          <button type="button" className={styles.sourceName} title={item.name} onClick={() => {
            showFolder(item.folder, undefined, item); setQuery(''); setType('all')
          }}
            onDoubleClick={event => open(item, event.currentTarget)}><WelcomeIcon name={libraryIcon(item)} size={14} /><span>{item.name}</span></button>
        </li>)}
      </ul> : <p className={styles.empty}>No favorites yet.</p>}
    </details>
    {menu.state && !locked && <ContextMenu {...menu.state} autoFocus label="Add library content" items={addItems}
      onClose={() => { menu.close(); addTrigger.current?.focus({ preventScroll: true }) }} />}
    {atlasRequest && <GameTileAtlasDialog request={atlasRequest} disabled={locked} onApply={commitAtlas}
      onClose={() => setAtlasRequest(undefined)} />}
    {folderRequest && project && <ProjectAssetFolderDialog
      request={{ kind: 'create', path: folderRequest, name: '' }} tree={[]} error={project.error}
      onClose={() => setFolderRequest(undefined)} onSubmit={project.changeAssetFolder} />}
    {sourceRequest && <ProjectSceneNameDialog kind={sourceRequest.kind} rename={false}
      initialName={sourceRequest.kind === 'game-level' ? `Level ${(source?.levels.length ?? 0) + 1}`
        : sourceRequest.kind === 'game-behavior' ? 'Behavior Graph' : sourceRequest.kind === 'game-code' ? 'Code Component'
          : sourceRequest.kind === 'game-setup-flow' ? 'Setup Flow' : 'Object Definition'}
      onClose={() => {
        setSourceRequest(undefined)
        const graphId = createdBehavior.current
        createdBehavior.current = undefined
        if (graphId) onOpenBehavior({ graphId, opener: addTrigger.current, preferLibraryCard: true })
        if (createdSetupFlow.current) {
          setSetupFlowId(createdSetupFlow.current)
          createdSetupFlow.current = undefined
        }
      }} onSubmit={name => {
        if (locked) return 'Stop the preview before editing.'
        if (sourceRequest.kind === 'game-level') return onCreateLevel(name, sourceRequest.folder)
        if (sourceRequest.kind === 'game-behavior') return createGraph(name, sourceRequest.folder)
        if (sourceRequest.kind === 'game-code') return createGraph(name, sourceRequest.folder, true)
        if (sourceRequest.kind === 'game-setup-flow') {
          try {
            const id = crypto.randomUUID()
            if (!onEdit || onEdit('Create Setup Flow', current => {
              if (!current) throw new Error('The Game project is missing.')
              return createGameSetupFlow(current, id, validGameName(name), sourceRequest.folder)
            }) === false) return 'The Setup Flow could not be created.'
            showFolder(sourceRequest.folder ?? GAME_SETUP_FLOW_FOLDER)
            setCreatedId(`setup-flow/${id}`)
            createdSetupFlow.current = id
            return
          } catch (error) { return (error as Error).message }
        }
        const result = onCreateDefinition?.(name, sourceRequest.folder)
        if (!result) return 'Object definition creation is unavailable.'
        if ('error' in result) return result.error
        showFolder(sourceRequest.folder ?? 'game/game-objects')
        setCreatedId('definition/' + result.id)
      }} />}
    {openSetupFlow && onEdit && <GameSetupFlowEditor flow={openSetupFlow} compositions={compositions} disabled={locked}
      onEdit={onEdit} onClose={() => setSetupFlowId(undefined)} />}
  </section>
}
