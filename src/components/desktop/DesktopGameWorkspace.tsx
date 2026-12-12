'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import { gameEditorStartupPreference } from '@/lib/editor/session/GameWorkspace'
import { placeGameAssembly } from '@/lib/game/assembly'
import type { GameBehaviorEngine } from '@/lib/game/behavior/engine'
import { GAME_BEHAVIOR_WASM_URL, loadGameBehaviorEngine } from '@/lib/game/behavior/wasm/artifact'
import { assignGameObjectDefinition } from '@/lib/game/componentAuthoring'
import { resolveGameLevelProfile } from '@/lib/game/levelProfile'
import { describeGameEmitterIssue } from '@/lib/game/particles/gameParticleEmitter'
import { describeLevelIssues, reparentGameEntity, resolveGameComponents, resolveLevelEntities } from '@/lib/game/project'
import { createGameCamera2D } from '@/lib/game/render/gameCamera2D'
import { createGameLevelEntrySession, createGameLevelSession } from '@/lib/game/runtime/createGameLevelSession'
import type { GameSession } from '@/lib/game/runtime'
import { createGameHandPoseSampler } from '@/lib/game/render/GameHandPoseSampler'
import { gameLevelHudCanvasPixels, gameUiScreenCanvasPixels } from '@/lib/game/render/GameUiScreenPainter'
import { assertGameWorldVisualBudget } from '@/lib/game/render/gameVisualBudget'
import { resolveGameLevelHud } from '@/lib/game/ui-screen/hudComposition'
import { prepareGameLayerArtwork } from '@/lib/game/render/gameLayerVisual'
import { createGameActorAnimator } from '@/lib/game/animation/GameActorAnimator'
import type { GameTransformTarget } from '@/lib/game/sceneTransforms'
import { withGameLibraryFolder } from '@/lib/game/libraryFolders'
import { createGamePrefab, placeGamePrefab } from '@/lib/game/prefab'
import { newGameTileMap, putGameTileMap } from '@/lib/game/tilemap/authoring'
import type { GameTileMapDraft, GameTileMapV1, GameTilePaintLayer, GameTilePaintTool } from '@/lib/game/tilemap/types'
import { canPlaceGameSprite, collectGameSpriteVisuals } from '@/lib/game/sprite/gameSpriteSource'
import { gameModelKey } from '@/lib/game/model/gameModelLink'
import { collectGameModelVisuals, resolveGameModel } from '@/lib/game/model/gameModelSources'
import type { GameModelLink } from '@/lib/game/types'
import { gameEntryLevelId } from '@/lib/game/setup/gameEntryFlow'
import { planGameLevelProfile } from '@/lib/game/setup/gameLevelProfile'
import { resolveGameLaunch } from '@/lib/game/setup/gameLaunch'
import { applyGameSettings, createConfiguredGame, gameDefaultLevelProfile, gameEditorStartupLevel, gameSettingsFor, type GameSetupRequest } from '@/lib/game/setup/gameSettings'
import type { GameAnimationBinding, GameLevelProfile, GameProjectSourceV1, Level, SceneEntity } from '@/lib/game/types'
import type { ChronoScene } from '@/lib/types'
import { GameAnimationDocument, type GameAnimationDocumentRequest } from './game/GameAnimationDocument'
import type { GameAnimationAuthoringEdit } from '@/lib/game/animation/animationAuthoring'
import { GameBehaviorDocument, type GameBehaviorDocumentRequest } from './game/GameBehaviorDocument'
import { GameBehaviorDebugBridge } from './game/gameBehaviorDebugBridge'
import { GameExplorer } from './game/GameExplorer'
import { GameContentLibrary, type GameLibraryHost } from './game/GameContentLibrary'
import { gameAnimationLibraryItemId, type GameLibraryItem } from './game/gameLibraryCatalog'
import { GameDockLayout, type GameEntityCreateAction, type useGameDock } from './game/GameDock'
import { GameInspector } from './game/GameInspector'
import { editorAnalytics } from '@/lib/editor/analytics'
import { sameLayerSelection } from '@/lib/selection/layerSelection'
import { emptyGameActorSelection, gameActorRows, retainGameSceneSelection, selectGameSceneActor,
  type GameActorSelectionModifiers, type GameDefinitionInspection, type GameInspectionMemory, type GameSceneSelection } from './game/gameInspection'
import { gameOutputPanels, type GameBuildOutput } from './game/GameOutputPanels'
import { GamePreview } from './game/GamePreview'
import { GameParticleEmitterDialog } from './game/GameParticleEmitterDialog'
import { GameLevelProfileDialog, GameSceneAuthoringBar } from './game/GameSceneAuthoringBar'
import { GameSceneTools, defaultGamePlacementRequest } from './game/GameSceneTools'
import { GameSettingsDialog } from './game/GameSettingsDialog'
import { GameSetupDialog } from './game/GameSetupDialog'
import { GameTileMapCreateDialog } from './game/GameTileMapCreateDialog'
import { GameTileMapDocument } from './game/GameTileMapDocument'
import { GameUiScreenCreateDialog } from './game/GameUiScreenCreateDialog'
import { GameUiScreenDocument } from './game/GameUiScreenDocument'
import { assertMotionHudCommandDestination } from '@/lib/game/ui-screen/motionHudControls'
import { createGameUiScreen, putGameUiScreen, resolveGameLoadingScreenForRun, resolveGameMainMenuScreenForRun,
  resolveGamePauseScreenForRun, resolveGameResultScreenForRun,
  type GameUiScreenRole, type GameUiScreenV1 } from '@/lib/game/ui-screen'
import type { GameVisualRenderer } from './game/GameViewport'
import type { GamePreviewFactory } from './game/useGamePreview'
import { useGamePlacement } from './game/useGamePlacement'
import { useGameSceneTransform } from './game/useGameSceneTransform'
import { duplicateGameLevel, duplicateGameObject } from './game/cloneGameRecords'
import { addGameLevel, createGameEntity, createGameLevel, createGameStarterLevel, deleteGameEntity, deleteGameLevel, editGameLevel, relinkGameActorEmitter, validGameName,
  type GameCompositionOption, type GameEntityPreset, type GamePlacement, type GameSourceEdit } from './game/gameAuthoring'
import { ProjectSceneNameDialog } from './ProjectSceneNameDialog'
import styles from './game/gameWorkspace.module.css'

const emptyHudSources: ReadonlyMap<string, ChronoScene> = new Map()

export interface DesktopGameWorkspaceProps {
  documentId: string
  source?: GameProjectSourceV1
  dock: ReturnType<typeof useGameDock>
  activeGameId?: string
  activeLevelId?: string
  editorStartupLevels?: Readonly<Record<string, string>>
  onSelectLevel(id: string, gameId?: string): void
  onEdit: GameSourceEdit
  onUndo(): void
  onRedo(): void
  canUndo: boolean
  canRedo: boolean
  compositions: readonly GameCompositionOption[]
  onOpenComposition(id: string): void
  onOpenEmitterSource?(compositionId: string, layerId: string): void
  onOpenAnimationSource?(compositionId: string, machineId: string, timelineId?: string): void
  onEditAnimationSource?(request: GameAnimationDocumentRequest, compositionId: string, edit: GameAnimationAuthoringEdit, speedParameterId?: string): boolean
  onCreateAnimationSource?(compositionId: string, edit: Extract<GameAnimationAuthoringEdit, { kind: 'create' }>): GameAnimationBinding
  library?: GameLibraryHost
  timelineSources?: ReadonlyMap<string, ChronoScene>
  visualSources?: ReadonlyMap<string, ChronoScene>
  buildOutput?: GameBuildOutput
  onSaveGameSettings?(): boolean | void | Promise<boolean | void>
  renderVisual?: GameVisualRenderer
  onPreviewActiveChange?(active: boolean): void
  onExport?(gameId: string): void
}

/** When a layout rebuild unmounts a preview, its local session stops and its
 * parent must release the editor's source lock in the same lifecycle.
 */
function ManagedGamePreview(props: ComponentProps<typeof GamePreview>) {
  const { onActiveChange } = props
  useEffect(() => () => onActiveChange(false), [onActiveChange])
  return <GamePreview {...props} />
}

/** Orchestrate desktop Game authoring. Source changes use editor commands; preview and selection are local. */
export function DesktopGameWorkspace({ documentId, source, dock, activeGameId, activeLevelId, editorStartupLevels, onSelectLevel, onEdit, onUndo, onRedo, canUndo, canRedo,
  compositions, onOpenComposition, onOpenEmitterSource, onOpenAnimationSource, onEditAnimationSource, onCreateAnimationSource, library, timelineSources, visualSources, buildOutput, onSaveGameSettings,
  renderVisual, onPreviewActiveChange, onExport }: DesktopGameWorkspaceProps) {
  const game = source?.games.find(item => item.id === activeGameId)
    ?? source?.games.find(item => activeLevelId && item.levelIds.includes(activeLevelId)) ?? source?.games[0]
  const editorStartup = game && gameEditorStartupPreference(editorStartupLevels, game.id)
  const fallbackLevelId = source && game ? gameEditorStartupLevel(game, source.levels, editorStartup) : undefined
  const level = source?.levels.find(item => item.id === activeLevelId && (!game || game.levelIds.includes(item.id)))
    ?? source?.levels.find(item => item.id === fallbackLevelId) ?? source?.levels[0]
  const { inspectionMemory } = dock
  const playSources = visualSources ?? timelineSources
  const viewportCompositions = useMemo(() => [...compositions, ...Array.from(visualSources ?? [])
    .filter(([id]) => !timelineSources?.has(id))
    .map(([id, scene]) => ({ id, name: scene.composition.id, width: scene.composition.width, height: scene.composition.height }))],
  [compositions, timelineSources, visualSources])
  const remembered = inspectionMemory.current?.documentId === documentId ? inspectionMemory.current : undefined
  const [selection, setSelection] = useState<GameSceneSelection | undefined>(() => remembered?.selection)
  const [definitionInspection, setDefinitionInspection] = useState<GameDefinitionInspection | undefined>(() => remembered?.definition)
  const [component, setComponent] = useState<GameInspectionMemory['component']>(() => remembered?.component)
  const [focusActorComponent, setFocusActorComponent] = useState(false)
  const [definitionFocus, setDefinitionFocus] = useState(0)
  const libraryOpener = useRef<HTMLButtonElement>()
  const libraryPanel = useRef<HTMLElement>(null)
  const [locked, setLocked] = useState(false)
  const [emitterDialog, setEmitterDialog] = useState<{
    levelId: string
    current?: { actorId: string; compositionId: string; emitterLayerId: string }
  }>()
  const previewSources = useRef<{ project: GameProjectSourceV1; scenes?: ReadonlyMap<string, ChronoScene>;
    motionSourceIds: ReadonlySet<string>; options: readonly GameCompositionOption[]; gameId?: string }>()
  const workspaceRoot = useRef<HTMLElement>(null)
  const debug = useMemo(() => new GameBehaviorDebugBridge(), [documentId])
  const [behaviorDocument, setBehaviorDocument] = useState<GameBehaviorDocumentRequest>()
  const [animationDocument, setAnimationDocument] = useState<GameAnimationDocumentRequest>()
  const [uiScreenRequest, setUiScreenRequest] = useState<
    { kind: 'create'; folder?: string; opener: HTMLElement }
    | { kind: 'open'; id: string; opener: HTMLElement; reveal?: boolean }
  >()
  const [behaviorEngine, setBehaviorEngine] = useState<GameBehaviorEngine>()
  const [behaviorEngineError, setBehaviorEngineError] = useState<string>()
  const hasGame = !!game
  useEffect(() => {
    if (!hasGame) return
    const request = new AbortController()
    void loadGameBehaviorEngine(GAME_BEHAVIOR_WASM_URL, request.signal).then(engine => {
      if (!request.signal.aborted) { setBehaviorEngine(engine); setBehaviorEngineError(undefined) }
    }, reason => {
      if (!request.signal.aborted) setBehaviorEngineError(`Could not load the Game behavior engine. ${String(reason)}`)
    })
    return () => request.abort()
  }, [hasGame])
  const [viewportView, setViewportView] = useState<'scene' | 'spatial' | 'preview'>(() => remembered?.viewportView ?? 'scene')
  const [profileChange, setProfileChange] = useState<{
    source: GameProjectSourceV1; levelId: string; profile: GameLevelProfile; candidate?: GameProjectSourceV1; issue?: string
  }>()
  const [setupOpen, setSetupOpen] = useState(() => !source?.games.length)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [playFlowRequested, setPlayFlowRequested] = useState(false)
  const [initialNameOpen, setInitialNameOpen] = useState(false)
  const [shellPreset, setShellPreset] = useState<GameEntityCreateAction>()
  const [prefabRequest, setPrefabRequest] = useState<{ levelId: string; rootId: string; name: string; folder?: string }>()
  const [prefabRevealId, setPrefabRevealId] = useState<string>()
  const [tileMapRequest, setTileMapRequest] = useState<{ kind: 'create'; levelId: string; atlasId?: string; folder?: string }
    | { kind: 'open'; levelId: string; mapId: string }>()
  const [tileMapRevealId, setTileMapRevealId] = useState<string>()
  const [asset, setAsset] = useState<GameLibraryItem>()
  const [diagnostics, setDiagnostics] = useState<readonly string[]>([])
  const selectionForLevel = useMemo(() => retainGameSceneSelection(selection, level), [selection, level])
  const actorSelection = selectionForLevel?.kind === 'entity' ? selectionForLevel.actors : emptyGameActorSelection
  const selected = level?.entities.find(entity => entity.id === actorSelection.primaryId)
  const rows = useMemo(() => gameActorRows(level?.entities ?? []), [level?.entities])
  const actorOrder = useMemo(() => rows.map(row => row.entity.id), [rows])
  const actorIds = useMemo(() => Array.from(actorSelection.selectedIds), [actorSelection])
  const canCreatePrefab = actorIds.length === 1 && selected && !selected.prefabMember && !selected.assemblyMember
  const target = useMemo<GameTransformTarget | undefined>(() => {
    if (!actorSelection.primaryId || definitionInspection) return
    return actorIds.length === 1 ? actorSelection.primaryId : { ids: actorIds, primaryId: actorSelection.primaryId }
  }, [actorIds, actorSelection.primaryId, definitionInspection])
  const toolsEditable = !locked && viewportView === 'scene'
  const placement = useGamePlacement({ source, levelId: level?.id, target, editable: toolsEditable, onEdit,
    onSelect: id => { if (level) setSelection(selectGameSceneActor(level.id, undefined, actorOrder, id)) } })
  const transform = useGameSceneTransform({ source, level, target, editable: toolsEditable, onEdit })
  const initialComponent = component?.entityId === selected?.id && component?.levelId === level?.id ? component : undefined
  const cameraSelected = selectionForLevel?.kind === 'camera' && level?.camera2d?.id === selectionForLevel.id
  const spawnSelectedId = selectionForLevel?.kind === 'spawn' ? selectionForLevel.id : undefined
  const display = game && gameSettingsFor(game).display
  const pinnedGame = previewSources.current?.project.games.find(item => item.id === previewSources.current?.gameId)
  const previewGame = previewSources.current ? pinnedGame : game
  const previewSettings = previewGame?.settings
  const hudSources = (previewSources.current ? previewSources.current.scenes : playSources) ?? emptyHudSources
  const previewProject = previewSources.current?.project ?? source
  const hudScreens = previewProject?.uiScreens
  const uiDefinitions = previewProject?.definitions
  const resolveHud = useCallback((id: string, sources: ReadonlyMap<string, ChronoScene>) => {
    const admitted = previewProject?.levels.find(level => level.id === id)
    return resolveGameLevelHud(admitted ?? { id }, previewSettings, hudScreens, sources, uiDefinitions)
  }, [previewProject, previewSettings, hudScreens, uiDefinitions])
  const { mainMenuScreen, loadingScreen, resultScreen, mainMenuIssue } = useMemo(() => {
    try {
      const mainMenuScreen = resolveGameMainMenuScreenForRun(previewSettings?.mainMenuScreenId, hudScreens, hudSources, uiDefinitions)
      const loadingScreen = resolveGameLoadingScreenForRun(previewSettings?.loadingScreenId, hudScreens, hudSources, uiDefinitions)
      const resultScreen = resolveGameResultScreenForRun(previewSettings?.resultScreenId, hudScreens, hudSources, uiDefinitions)
      for (const screen of [mainMenuScreen, loadingScreen, resultScreen]) {
        if (screen) gameUiScreenCanvasPixels(screen, hudSources, 0, uiDefinitions)
      }
      return { mainMenuScreen, loadingScreen, resultScreen }
    } catch (error) { return { mainMenuIssue: error instanceof Error ? error.message : String(error) } }
  }, [previewSettings?.mainMenuScreenId, previewSettings?.loadingScreenId, previewSettings?.resultScreenId, hudScreens, hudSources, uiDefinitions])
  const { pauseScreen, pausePixels, pauseIssue } = useMemo(() => {
    try {
      const pauseScreen = resolveGamePauseScreenForRun(previewSettings?.pauseScreenId, hudScreens, hudSources, uiDefinitions)
      return { pauseScreen, pausePixels: pauseScreen ? gameUiScreenCanvasPixels(pauseScreen, hudSources, 0, uiDefinitions) : 0 }
    } catch (error) { return { pauseIssue: error instanceof Error ? error.message : String(error) } }
  }, [previewSettings?.pauseScreenId, hudScreens, hudSources, uiDefinitions])
  const { hud, hudScreen, screenIssue } = useMemo(() => {
    if (!level) return {}
    try {
      const presentation = resolveHud(level.id, hudSources)
      gameLevelHudCanvasPixels(presentation, hudSources, pausePixels, uiDefinitions)
      return { hud: presentation.legacy, hudScreen: presentation.screen }
    } catch (error) { return { screenIssue: error instanceof Error ? error.message : String(error) } }
  }, [level, resolveHud, hudSources, uiDefinitions, pausePixels])
  const scene = useMemo(() => {
    if (!level || !source) return
    try { return resolveLevelEntities(source, level) } catch { return level }
  }, [level, source])
  const resolvedSelection = scene?.entities.find(entity => entity.id === selected?.id)
  const audioAssetIds = useMemo(() => timelineSources && Array.from(new Set(Array.from(timelineSources.values())
    .flatMap(project => project.assets.filter(item => item.type === 'audio').map(item => item.id)))), [timelineSources])
  const compositionIds = useMemo(() => new Set(viewportCompositions.map(composition => composition.id)), [viewportCompositions])
  const hudIssue = pauseIssue ?? screenIssue
  const issues = useMemo(() => {
    const levelIssues = level && source ? describeLevelIssues(source, level, compositionIds, playSources) : []
    return hudIssue ? [...levelIssues, hudIssue] : levelIssues
  }, [level, source, compositionIds, playSources, hudIssue])
  const profileDraft = toolsEditable && profileChange?.levelId === level?.id && profileChange?.source === source ? profileChange : undefined
  useEffect(() => { if (profileChange && !profileDraft) setProfileChange(undefined) }, [profileChange, profileDraft])
  useLayoutEffect(() => {
    if (selection !== selectionForLevel) setSelection(selectionForLevel)
    inspectionMemory.current = { documentId, selection: selectionForLevel, definition: definitionInspection, component, viewportView }
  }, [inspectionMemory, documentId, selection, selectionForLevel, definitionInspection, component, viewportView])
  useEffect(() => {
    dock.requestCreate.current = action => {
      if (action === 'setup') setSetupOpen(true)
      else if (action === 'settings') setSettingsOpen(true)
      else if (action === 'level') setInitialNameOpen(true)
      else setShellPreset(action)
    }
    return () => { dock.requestCreate.current = null }
  }, [dock.requestCreate])

  /** Lock authoring during preview while preserving the separate editor and runtime histories. */
  const changePreview = useCallback((active: boolean) => {
    if (!active) previewSources.current = undefined
    setLocked(active)
    onPreviewActiveChange?.(active)
  }, [onPreviewActiveChange])
  const clearFlowRequest = useCallback(() => setPlayFlowRequested(false), [])

  /** Create and select a new level with one editor command. */
  const createLevel = (name: string, folder?: string): string | undefined => {
    try {
      const created = createGameLevel(source?.levels.length ?? 0, name, {
        design: display, profile: gameDefaultLevelProfile(game), physics2d: gameSettingsFor(game).defaultPhysics2d,
      })
      if (onEdit('Create level', current => withGameLibraryFolder(addGameLevel(current, created, level?.id, game?.id),
        'level', created.id, folder)) === false) return 'The level could not be created.'
      editorAnalytics.milestone('game_level_created', 'game')
      setSelection(undefined)
      setDefinitionInspection(undefined)
      setViewportView('scene')
      onSelectLevel(created.id, game?.id)
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }

  /** Run the selected starter template as a single change to this project. */
  const createGame = (request: GameSetupRequest) => {
    if (locked) return false
    const starter = createGameStarterLevel(source?.levels.length ?? 0, request)
    const gameId = crypto.randomUUID()
    if (onEdit('Create game', current => createConfiguredGame(current, request, starter, gameId)) === false) return false
    editorAnalytics.milestone('game_created', 'game')
    setSelection(undefined)
    setDefinitionInspection(undefined)
    setViewportView('scene')
    onSelectLevel(starter.id, gameId)
    return true
  }
  const setup = setupOpen && <GameSetupDialog onCreate={createGame} onClose={() => setSetupOpen(false)} />

  if (!source || !level || !scene) return <section className={`${styles.workspace} ${styles.start}`} aria-label="Game workspace">
    <div className={styles.startContent}>
      <WelcomeIcon name="game" size={36} />
      <h1>Create a game</h1>
      <p>Choose a template and set up your first level.</p>
      <button type="button" className="desktop-project-button desktop-primary" onClick={() => setSetupOpen(true)}>
        <WelcomeIcon name="plus" size={15} /> New Game…
      </button>
    </div>
    {setup}
  </section>

  /** Route an edit to the displayed level and preserve any unrelated source state. */
  const editLevel = (label: string, update: (level: Level) => Level) => !locked && onEdit(label, current => editGameLevel(current, level.id, update))

  /** Stage a projection for review after checking the active level and its resources. */
  const requestProfile = (profile: GameLevelProfile) => {
    if (!toolsEditable || profile === resolveGameLevelProfile(level)) return
    const draft = { source, levelId: level.id, profile }
    try {
      setProfileChange({ ...draft, candidate: planGameLevelProfile(source, level.id, profile,
        new Set(compositions.map(composition => composition.id))) })
    } catch (error) {
      setProfileChange({ ...draft, issue: error instanceof Error ? error.message : String(error) })
    }
  }

  /** Replace the validated source in one Undo command, guarded against stale dialogs. */
  const applyProfile = (): string | undefined => {
    const candidate = profileDraft?.candidate
    if (!candidate) return 'The profile change is no longer available.'
    if (onEdit('Change Level Profile', current => {
      if (current !== profileDraft.source) throw new Error('The level changed. Review the profile again.')
      return candidate
    }) === false) return 'The profile change could not be applied.'
    placement.cancel()
    transform.cancel()
    setProfileChange(undefined)
  }

  /** Record one shared Explorer/viewport selection against the active Level. */
  const select = (id?: string, modifiers?: GameActorSelectionModifiers) => {
    if (locked) return
    setDefinitionInspection(undefined)
    setFocusActorComponent(false)
    const next = selectGameSceneActor(level.id, selectionForLevel, actorOrder, id, modifiers)
    setSelection(next)
    if (next?.kind === 'entity' && !sameLayerSelection(actorSelection, next.actors))
      editorAnalytics.selected('game_actor', 'game', 'user')
  }
  /** Inspect the shared source without changing scene selection or issuing an Undo command. */
  const openDefinition = (id: string, componentId?: string, opener?: HTMLButtonElement) => {
    if (locked) return
    libraryOpener.current = opener
    setFocusActorComponent(false)
    setDefinitionInspection({ id, componentId, returnToLibrary: !!opener })
    setDefinitionFocus(request => request + 1)
    dock.revealInspector()
  }
  /** Return to the same Actor stack or to the Library control that launched source inspection. */
  const closeDefinition = () => {
    setDefinitionInspection(undefined)
    const original = libraryOpener.current
    const opener = original?.isConnected ? original : definitionInspection?.returnToLibrary
      ? Array.from(libraryPanel.current?.querySelectorAll<HTMLButtonElement>('[data-library-item]') ?? [])
        .find(button => button.dataset.libraryItem === `definition/${definitionInspection.id}`)
      : undefined
    libraryOpener.current = undefined
    if (!selected && opener?.isConnected) {
      opener.ownerDocument.defaultView?.focus()
      opener.ownerDocument.defaultView?.requestAnimationFrame(() => {
        if (opener.isConnected) opener.focus()
      })
    } else if (selected) setFocusActorComponent(true)
  }
  /** Open the library source in place. Only the currently selected matching
   * Actor supplies a runtime instance for the Controller's live trace. */
  const openLibraryAnimation = (compositionId: string, machineId: string, opener: HTMLButtonElement) => {
    const project = previewSources.current?.project ?? source
    const actor = project.levels.find(item => item.id === level.id)?.entities.find(item => item.id === selected?.id)
    const definition = project.definitions.find(item => item.id === actor?.definitionId)
    const components = actor ? resolveGameComponents(actor, definition) : []
    const visual = components.find(item => item.type === 'visual2d')
    const binding = components.find(item => item.type === 'animationController2d')
    setAnimationDocument({ kind: 'source', compositionId, machineId, opener,
      actor: actor && visual?.compositionId === compositionId && binding?.stateMachineId === machineId
        ? { actorId: actor.id, levelId: level.id } : undefined })
  }
  const openedAnimationId = animationDocument?.kind === 'source'
    ? gameAnimationLibraryItemId(animationDocument.compositionId, animationDocument.machineId) : undefined
  const createLibraryAnimation = onCreateAnimationSource && animationDocument?.kind === 'create-source'
    ? (compositionId: string, edit: Extract<GameAnimationAuthoringEdit, { kind: 'create' }>) => {
      if (locked) return false
      const binding = onCreateAnimationSource(compositionId, edit)
      setAnimationDocument({ kind: 'source', compositionId, machineId: binding.stateMachineId,
        opener: animationDocument.opener, preferLibraryCard: true })
      return true
    } : undefined
  /** Find a replacement card after docking remounts the lower library panel. */
  const libraryAnimationOpener = (compositionId: string, machineId: string) => {
    const id = gameAnimationLibraryItemId(compositionId, machineId)
    return Array.from(libraryPanel.current?.querySelectorAll<HTMLButtonElement>('[data-library-item]') ?? [])
      .find(button => button.dataset.libraryItem === id)
  }
  const uiScreenId = uiScreenRequest?.kind === 'open' ? uiScreenRequest.id : undefined
  /** Create a blank source in the active project's history, then open its workbench. */
  const createUiScreen = (name: string, role: GameUiScreenRole): boolean | string => {
    if (locked || uiScreenRequest?.kind !== 'create') return false
    const { folder, opener } = uiScreenRequest
    try {
      const screen = createGameUiScreen(crypto.randomUUID(), validGameName(name), role, display)
      if (onEdit('Create UI Screen', current => {
        if (!current) throw new Error('The Game project is missing.')
        return putGameUiScreen(current, screen, folder)
      }) === false) return false
      setUiScreenRequest({ kind: 'open', id: screen.id, opener, reveal: true })
      return true
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }
  /** Apply edits against the live screen identity so Undo restores the same asset. */
  const editUiScreen = (label: string, update: (screen: GameUiScreenV1) => GameUiScreenV1) => {
    if (locked || !uiScreenId) return false
    return onEdit(label, current => {
      const screen = current?.uiScreens?.find(item => item.id === uiScreenId)
      if (!current || !screen) throw new Error('The UI Screen is no longer in this project.')
      return putGameUiScreen(current, update(screen))
    }) !== false
  }
  /** Find the current card even when the Content Library was moved to another dock. */
  const libraryUiScreenOpener = () => Array.from(libraryPanel.current?.querySelectorAll<HTMLButtonElement>('[data-library-item]') ?? [])
    .find(button => button.dataset.libraryItem === `ui-screen/${uiScreenId}`)
  /** Open the camera Inspector without adding a scene entity to the level. */
  const selectCamera = (id = level.camera2d?.id) => {
    if (!locked && id) {
      setDefinitionInspection(undefined)
      setSelection({ levelId: level.id, kind: 'camera', id })
      setViewportView('scene')
      dock.revealInspector()
    }
  }
  /** Focus an authored Level spawn by its ID without moving the entry point. */
  const selectSpawn = (id: string) => {
    if (locked || !level.spawns.some(spawn => spawn.id === id)) return
    setDefinitionInspection(undefined)
    setSelection({ levelId: level.id, kind: 'spawn', id })
    setViewportView('scene')
    dock.revealInspector()
  }
  /** Route a Scene icon or outline to the same Actor component stack as the Inspector. */
  const selectRole = (entityId: string, role: 'light2d' | 'boxCollider2d' | 'trigger2d',
    components = scene.entities.find(entity => entity.id === entityId)?.components) => {
    const item = components?.find(candidate => candidate.type === role)
    if (locked || !item) return
    select(entityId)
    setComponent({ levelId: level.id, entityId, id: item.id, role })
    setFocusActorComponent(true)
    dock.revealInspector()
  }
  /** Materialize the current full-level default for legacy levels on explicit request. */
  const addCamera = () => {
    if (locked || level.camera2d) return
    const camera = createGameCamera2D(crypto.randomUUID(), level, display ?? level)
    if (editLevel('Add Camera2D', current => current.camera2d ? current : { ...current, camera2d: camera }) !== false) {
      selectCamera(camera.id)
    }
  }

  /** Clear instance selection when either dock opens another level. */
  const selectLevel = (id: string, ownerId?: string) => {
    select(); setViewportView('scene')
    onSelectLevel(id, ownerId ?? (game?.levelIds.includes(id) ? game.id : undefined))
  }

  /** Switch Game ownership even when both Games share the displayed Level. */
  const selectGame = (id: string) => {
    const next = source.games.find(item => item.id === id)
    if (!next || locked) return
    const chosen = gameEditorStartupLevel(next, source.levels, gameEditorStartupPreference(editorStartupLevels, id))
    if (chosen) selectLevel(chosen, id)
  }

  /** Create an empty reusable definition in the selected Game folder. */
  const createDefinition = (value: string, folder?: string): { id: string } | { error: string } => {
    if (locked) return { error: 'Stop the preview before editing.' }
    try {
      const definition = { id: crypto.randomUUID(), name: validGameName(value), revision: 1, components: [] }
      if (onEdit('Create object definition', current => {
        if (!current) throw new Error('The game source is no longer available.')
        return withGameLibraryFolder({ ...current, definitions: [...current.definitions, definition] }, 'definition', definition.id, folder)
      }) === false) return { error: 'The object definition could not be created.' }
      return { id: definition.id }
    } catch (error) { return { error: error instanceof Error ? error.message : String(error) } }
  }

  /** Capture the initiating Actor so navigation cannot retarget the saved subtree. */
  const requestPrefab = (folder?: string) => {
    if (locked || !canCreatePrefab) return
    setPrefabRequest({ levelId: level.id, rootId: selected.id, name: selected.name, folder })
  }

  /** Save the prefab and its optional Library location in the same history entry. */
  const capturePrefab = (name: string): string | undefined => {
    if (locked || !prefabRequest) return 'The Game project is busy.'
    let id: string | undefined
    try {
      const label = validGameName(name)
      if (onEdit('Create prefab', current => {
        if (!current) throw new Error('The Game project is missing.')
        const created = createGamePrefab(current, prefabRequest.levelId, prefabRequest.rootId, label)
        id = created.prefabId
        return withGameLibraryFolder(created.source, 'prefab', id, prefabRequest.folder)
      }) === false || !id) return 'The prefab could not be created.'
      setPrefabRevealId(`prefab/${id}`)
      dock.revealLibrary()
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }

  /** Open the editable source Actor. A surviving linked root is a valid
   * editing surface when the previous source Actor has been removed. */
  const openPrefabSource = (id: string): boolean => {
    if (locked) return false
    const prefab = source.prefabs?.find(item => item.id === id)
    if (!prefab) return false
    const candidates = source.levels.flatMap(current => current.entities.flatMap(actor =>
      actor.prefabMember?.prefabId === id && actor.prefabMember.rootId === actor.id ? [{ level: current, actor }] : []))
    const destination = candidates.find(item => item.level.id === prefab.sourceLevelId && item.actor.id === prefab.sourceRootId)
      ?? candidates[0]
    if (!destination) return false
    const ownerId = game?.levelIds.includes(destination.level.id) ? game.id
      : source.games.find(item => item.levelIds.includes(destination.level.id))?.id
    setDefinitionInspection(undefined)
    setFocusActorComponent(false)
    setViewportView('scene')
    onSelectLevel(destination.level.id, ownerId)
    setSelection(selectGameSceneActor(destination.level.id, undefined, [], destination.actor.id))
    dock.revealInspector()
    return true
  }

  /** Place a whole hierarchy from its saved prefab and select the new root. */
  const placePrefab = (id: string, point?: GamePlacement) => {
    if (locked) return
    let rootId: string | undefined
    const result = onEdit('Place prefab', current => {
      const active = current?.levels.find(item => item.id === level.id)
      if (!current || !active) throw new Error('The Game level is missing.')
      const placed = placeGamePrefab(current, active.id, id, point ?? { x: active.width / 2, y: active.height / 2 })
      rootId = placed.entityId
      return placed.source
    })
    if (result !== false && rootId) select(rootId)
  }

  const tileMapLevel = source.levels.find(item => item.id === tileMapRequest?.levelId)
  const tileMap = tileMapRequest?.kind === 'open' ? tileMapLevel?.tileMaps?.find(item => item.id === tileMapRequest.mapId) : undefined
  const tileAtlas = source.tileAtlases?.find(item => item.id === tileMap?.atlasId)

  /** Capture the active Level for creation before the native dialog opens. */
  const requestTileMap = (atlasId?: string, folder?: string) => {
    if (!locked) setTileMapRequest({ kind: 'create', levelId: level.id, atlasId, folder })
  }

  /** Open the map in its owning Level even when launched from another Level's Library. */
  const openTileMap = (levelId: string, id: string) => {
    if (locked || !source.levels.some(item => item.id === levelId && item.tileMaps?.some(map => map.id === id))) return
    if (level.id !== levelId) selectLevel(levelId, source.games.find(item => item.levelIds.includes(levelId))?.id)
    setTileMapRequest({ kind: 'open', levelId, mapId: id })
  }

  /** Publish the new map and Library location in one Game history entry. */
  const createTileMap = (atlasId: string, draft: GameTileMapDraft) => {
    if (locked || tileMapRequest?.kind !== 'create') throw new Error('The Game project is busy.')
    const request = tileMapRequest
    const id = crypto.randomUUID()
    let rejection: unknown
    const accepted = onEdit('Create TileMap', current => {
      try {
        const atlas = current?.tileAtlases?.find(item => item.id === atlasId)
        if (!current || !atlas) throw new Error('The Tileset is unavailable.')
        return withGameLibraryFolder(putGameTileMap(current, request.levelId, newGameTileMap(atlas, draft, id)), 'tile-map', id, request.folder)
      } catch (error) { rejection = error; throw error }
    })
    if (accepted === false) throw rejection ?? new Error('The TileMap could not be created.')
    setTileMapRequest({ kind: 'open', levelId: request.levelId, mapId: id })
    setTileMapRevealId(`tile-map/${id}`)
    dock.revealLibrary()
  }

  /** Commit a full stroke against the map snapshot from pointer-down. */
  const paintTileMap = (previous: GameTileMapV1, next: GameTileMapV1, layer: GameTilePaintLayer, tool: GameTilePaintTool): boolean => {
    if (locked || tileMapRequest?.kind !== 'open' || tileMapRequest.mapId !== previous.id) return false
    const levelId = tileMapRequest.levelId
    const label = `${tool[0].toUpperCase()}${tool.slice(1)} ${layer === 'collision' ? 'TileMap collision' : 'TileMap'}`
    return onEdit(label, current => {
      if (!current) throw new Error('The Game project is missing.')
      return putGameTileMap(current, levelId, next, previous)
    }) !== false
  }

  /** Place a stable definition reference after checking the active level's player role. */
  const placeDefinition = (id: string, placement?: GamePlacement) => {
    if (locked) return
    let entityId: string | undefined
    const result = onEdit('Place object definition', current => {
      const definition = current?.definitions.find(item => item.id === id)
      const authoredLevel = current?.levels.find(item => item.id === level.id)
      if (!current || !definition || !authoredLevel) throw new Error('The level or object definition is missing.')
      const visual = definition.components.find(component => component.type === 'visual2d')
      if (visual?.sourceLayerId) {
        const source = timelineSources?.get(visual.compositionId)
        if (!source) throw new Error(`Missing 2D composition ${visual.compositionId}.`)
        prepareGameLayerArtwork(source, visual.sourceLayerId)
      }
      const entity = createGameEntity(authoredLevel, 'empty', placement, definition.name)
      entityId = entity.id
      if (definition.assembly) return placeGameAssembly(current, level.id, { ...entity, definitionId: id }, () => crypto.randomUUID())
      const placed = editGameLevel(current, level.id, next => ({ ...next, entities: [...next.entities, entity] }))
      return assignGameObjectDefinition(placed, level.id, entity.id, id)
    })
    if (result !== false && entityId) select(entityId)
  }

  /** Add any supported starter entity through the same command path as composition placement. */
  const add = (kind: GameEntityPreset, placement?: GamePlacement, name?: string): string | undefined => {
    if (locked) return 'Stop the preview before editing.'
    try {
      if (kind === 'player' && scene.entities.some(entity => entity.components.some(component => component.type === 'player2d'))) {
        return 'This level already has a player.'
      }
      const entity = createGameEntity(level, kind, placement, name)
      if (editLevel(`Add ${entity.name}`, current => ({ ...current, entities: [...current.entities, entity] })) === false) {
        return 'The object could not be added.'
      }
      if (kind === 'light2d') selectRole(entity.id, kind, entity.components)
      else select(entity.id)
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }

  /** Place a separate Actor with an image-backed Visual2D. Shared image
   * identity and footprint reuse keep repeated placements on one draw source. */
  const placeSprite = (id: string, placement?: GamePlacement) => {
    const image = library?.scene.assets.find(asset => asset.id === id)
    if (locked || !canPlaceGameSprite(image)) return
    let actorId: string | undefined
    const result = onEdit('Place sprite', current => {
      if (!current) throw new Error('The Game project is missing.')
      const linked = collectGameSpriteVisuals(current).find(visual => visual.sprite.assetId === id)
      const visual = linked ?? { type: 'visual2d' as const, compositionId: `sprite_${crypto.randomUUID()}`,
        sprite: { assetId: id, width: image.width, height: image.height } }
      return editGameLevel(current, level.id, live => {
        const actor = createGameEntity(live, 'empty', placement, image.name.trim().slice(0, 80) || 'Sprite')
        actorId = actor.id
        return { ...live, entities: [...live.entities, { ...actor, components: [{ ...visual, id: crypto.randomUUID() }] }] }
      })
    })
    if (result !== false && actorId) { setViewportView('scene'); select(actorId) }
  }

  /** Place a Game Actor without writing into Modeling. A source refresh can
   * only change its derived visual, while this command owns the Actor pose. */
  const placeModel = (model: GameModelLink, placement?: GamePlacement) => {
    const item = resolveGameModel(library?.scene.projectModelScenes ?? [], model)
    if (locked || !item) return
    let actorId: string | undefined
    const result = onEdit('Place 3D Actor', current => {
      if (!current) throw new Error('The Game project is missing.')
      const linked = collectGameModelVisuals(current).find(visual => gameModelKey(visual.model) === gameModelKey(model))
      const compositionId = linked?.compositionId ?? `model_${crypto.randomUUID()}`
      return editGameLevel(current, level.id, live => {
        const actor = createGameEntity(live, 'empty', placement, item.name.trim().slice(0, 80) || '3D Actor')
        actorId = actor.id
        return { ...live, entities: [...live.entities, { ...actor, components: [{ id: crypto.randomUUID(), type: 'visual2d', compositionId, model }] }] }
      })
    })
    if (result !== false && actorId) { setViewportView('spatial'); select(actorId); dock.revealInspector() }
  }

  /** Admit the selected composition before applying a placement or relink. */
  const applyEmitter = (composition: GameCompositionOption, layerId: string): string | undefined => {
    if (!emitterDialog || emitterDialog.levelId !== level.id || locked) return 'The Scene is no longer available.'
    const link = { type: 'visual2d' as const, compositionId: composition.id, emitterLayerId: layerId }
    const issue = describeGameEmitterIssue(link, timelineSources?.get(composition.id))
    if (issue) return issue
    const current = emitterDialog.current
    if (current) {
      try {
        const result = onEdit('Relink Particle Emitter', project => {
          if (!project) throw new Error('The Game project is no longer available.')
          return relinkGameActorEmitter(project, level.id, current, link)
        })
        if (result === false) return 'The Particle Emitter could not be relinked.'
      } catch (error) { return error instanceof Error ? error.message : String(error) }
    } else {
      const error = add({ ...composition, emitterLayerId: layerId })
      if (error) return error
    }
    setEmitterDialog(undefined)
  }

  /** Rename a level or an object without changing its stable identity. */
  const rename = ({ kind, id }: { kind: 'level' | 'object'; id: string }, value: string): string | undefined => {
    if (locked) return 'Stop the preview before editing.'
    try {
      const name = validGameName(value)
      const result = kind === 'level'
        ? onEdit('Rename level', current => editGameLevel(current, id, old => old.name === name ? old : { ...old, name }))
        : editLevel('Rename object', current => ({
          ...current, entities: current.entities.map(entity => entity.id === id ? { ...entity, name } : entity),
        }))
      if (result === false) return 'The name could not be changed.'
    } catch (error) { return error instanceof Error ? error.message : String(error) }
  }

  /** Delete a row's source record. The selection retains surviving IDs. */
  const remove = ({ kind, id }: { kind: 'level' | 'object'; id: string }) => {
    if (locked) return
    if (kind === 'object') {
      editLevel('Delete object', current => deleteGameEntity(current, id))
      return
    }
    if (onEdit('Delete level', current => current ? deleteGameLevel(current, id) : source) !== false && level.id === id) {
      const next = source.levels.find(item => item.id !== id)
      if (next) onSelectLevel(next.id)
      select()
    }
  }

  /** Allocate and wire independent copies inside the current command. */
  const duplicate = ({ kind, id }: { kind: 'level' | 'object'; id: string }) => {
    if (locked) return
    let copiedId: string | undefined
    const result = onEdit(kind === 'level' ? 'Duplicate level' : 'Duplicate object', current => {
      if (!current) throw new Error('The game source is no longer available.')
      if (kind === 'level') {
        const copy = duplicateGameLevel(current, id, game?.levelIds.includes(id) ? game.id : undefined)
        copiedId = copy.levelId
        return copy.source
      }
      const copy = duplicateGameObject(current, level.id, id)
      copiedId = copy.entityId
      return copy.source
    })
    if (result === false || !copiedId) return
    if (kind === 'object') select(copiedId)
    else selectLevel(copiedId, game?.levelIds.includes(id) ? game.id : undefined)
  }

  /** Pin one source for the menu and subsequent worlds in the same preview. */
  const pinPreview = () => {
    previewSources.current ??= { project: source, scenes: playSources, motionSourceIds: new Set(timelineSources?.keys()),
      options: viewportCompositions, gameId: game?.id }
  }

  /** Draw from the same admitted source as the fixed sampler if a separate
   * editor session changes this project's 2D composition during Play. */
  const admitPreview = (session: GameSession, levelId: string) => {
    try {
      if (pauseIssue) throw new Error(pauseIssue)
      const presentation = resolveHud(levelId, hudSources)
      assertMotionHudCommandDestination(presentation.screen, session.acceptsHudCommands)
      if (presentation.screen || presentation.legacy || pauseScreen) assertGameWorldVisualBudget(session.frame, hudSources,
        gameLevelHudCanvasPixels(presentation, hudSources, pausePixels, uiDefinitions))
    } catch (error) { session.stop(); throw error }
    pinPreview()
    return session
  }
  /** Refuse to start a runtime session if source references or supported geometry are invalid. */
  const prepare: GamePreviewFactory = (id, start) => {
    if (!behaviorEngine) throw new Error(behaviorEngineError ?? 'The Game behavior engine is loading.')
    const pinned = previewSources.current
    const project = pinned?.project ?? source
    const owner = pinned ? project.games.find(item => item.id === pinned.gameId) : game
    const settings = gameSettingsFor(owner)
    return admitPreview(createGameLevelSession(project, id, start, { engine: behaviorEngine, audioAssetIds,
      compositionSources: pinned ? pinned.scenes : playSources, createHandSampler: createGameHandPoseSampler,
      createAnimator: createGameActorAnimator }, settings.input, settings.display, settings.data), id)
  }
  const savedEntry = previewGame && previewProject && {
    levelId: gameEntryLevelId(previewGame),
    pin: pinPreview,
    gamepadAllowed: previewSettings?.input?.devices.gamepad ?? true,
    checkpoint: { projectId: documentId, gameId: previewGame.id, project: previewProject },
    start: () => {
      const { level: entryLevel, spawnId } = resolveGameLaunch(previewProject, { gameId: previewGame.id })
      const entryIssues = describeLevelIssues(previewProject, entryLevel, compositionIds, hudSources)
      if (pauseIssue) entryIssues.push(pauseIssue)
      if (entryIssues.length) throw new Error(entryIssues.join('\n'))
      if (!behaviorEngine) throw new Error(behaviorEngineError ?? 'The Game behavior engine is loading.')
      const entry = createGameLevelEntrySession(previewProject, entryLevel.id, { engine: behaviorEngine, audioAssetIds, compositionSources: hudSources,
        createHandSampler: createGameHandPoseSampler, createAnimator: createGameActorAnimator }, previewSettings?.input, display, spawnId, previewSettings?.data)
      return { session: admitPreview(entry.session, entryLevel.id), spawnId: entry.spawnId }
    },
  }
  const multipleActors = actorIds.length > 1
  const primaryRoot = level.entities.find(actor => actor.id === transform.overlay?.frame.primaryRootId)
  const transformActorName = multipleActors
    ? transform.fieldState?.request.kind === 'pivot'
      ? `Active root · ${primaryRoot?.name ?? selected?.name ?? 'Actor'}`
      : `${actorIds.length} Actors · ${transform.overlay?.frame.rootIds.length ?? actorIds.length} roots`
    : selected?.name

  return <section ref={workspaceRoot} tabIndex={-1} className={styles.workspace} aria-label="Game workspace" onKeyDown={event => {
    if (event.defaultPrevented || event.altKey || (!event.metaKey && !event.ctrlKey) || event.key.toLowerCase() !== 'z') return
    const target = event.target as Node
    if (target.nodeType === 1 && (target as Element).closest('input,textarea,select,[contenteditable="true"]')) return
    event.preventDefault()
    event.stopPropagation()
    if (!locked && (event.shiftKey ? canRedo : canUndo)) (event.shiftKey ? onRedo : onUndo)()
  }}>
    <GameDockLayout dock={dock} onViewportMove={debug.releaseInput}
      sceneTools={<GameSceneTools editable={toolsEditable} hasActor={Boolean(target)} multipleActors={multipleActors}
        placement={placement.request && selected && { request: placement.request, actorName: multipleActors ? `${actorIds.length} Actors` : selected.name,
          summary: placement.summary, error: placement.error }}
        transform={transform.fieldState && transformActorName && { ...transform.fieldState, actorName: transformActorName } || undefined}
        onSelect={() => { placement.cancel(); transform.cancel() }}
        onOpen={kind => { transform.cancel(); placement.open(defaultGamePlacementRequest(kind)) }}
        onChange={placement.change} onApply={placement.apply} onCancel={placement.cancel}
        onOpenTransform={kind => { placement.cancel(); transform.open(kind) }}
        onChangeTransform={request => transform.change({ request })}
        onChangeTransformSnap={snap => transform.change({ snap })}
        onToggleTransformOptions={() => transform.change({ optionsOpen: !transform.fieldState?.optionsOpen })}
        onApplyTransform={transform.apply} onCancelTransform={transform.cancel} />}
      explorer={<GameExplorer level={level} levels={source.levels} rows={rows} actorSelection={actorSelection}
        games={source.games} gameId={game?.id} onSelectGame={selectGame}
        selected={selected} cameraSelected={cameraSelected} spawnSelectedId={spawnSelectedId} onSelectSpawn={selectSpawn} locked={locked}
        playerId={scene.entities.find(entity => entity.components.some(component => component.type === 'player2d'))?.id}
        hasPlayer={scene.entities.some(entity => entity.components.some(component => component.type === 'player2d'))}
        canUndo={canUndo} canRedo={canRedo} onUndo={onUndo} onRedo={onRedo} onCreateLevel={createLevel}
        onSelectLevel={id => selectLevel(id)} onSelect={select} onSelectCamera={() => selectCamera()} onAdd={add} onDelete={remove} onDuplicate={duplicate}
        onRename={rename} onCreateObject={name => add('empty', undefined, name)}
        onReparent={(entityId, parentId) => {
          if (editLevel('Reparent object', current => reparentGameEntity(current, entityId, parentId)) !== false
            && !actorSelection.selectedIds.has(entityId)) select(entityId)
        }} />}
      viewport={<ManagedGamePreview key={level.id} level={scene} levels={source.levels} prepare={prepare} savedEntry={savedEntry}
        behaviorEngineReady={!!behaviorEngine} behaviorEngineError={behaviorEngineError} debug={debug}
        onInspectBreakpoint={(hit, runtimeLevelId, opener) => setBehaviorDocument(previous => ({
          graphId: hit.graphId, levelId: runtimeLevelId, actorId: hit.entityId, opener,
          focusNodeId: hit.nodeId, focusRequest: (previous?.focusRequest ?? 0) + 1,
        }))}
        onInspectBehaviorFailure={(issue, opener) => {
          if (!source.behaviorGraphs?.some(graph => graph.id === issue.graphId)) return
          const bound = source.levels.find(item => item.id === issue.levelId)?.behaviors?.filter(item => item.graphId === issue.graphId)
          setBehaviorDocument(previous => ({
            graphId: issue.graphId, levelId: issue.levelId, actorId: bound?.length === 1 ? bound[0].entityId : undefined, opener,
            focusNodeId: issue.nodeId, focusRequest: (previous?.focusRequest ?? 0) + 1,
            admissionDiagnostic: { source, message: issue.message, nodeId: issue.nodeId, pinId: issue.pinId },
          }))
        }}
        onActiveChange={changePreview} actorSelection={actorSelection}
        modelSources={library && visualSources} onPlaceModel={placeModel}
        editorView={viewportView} onEditorView={setViewportView} placement={placement.plan ?? transform.preview} transform={transform.overlay}
        sceneAuthoring={<GameSceneAuthoringBar profile={resolveGameLevelProfile(level)} disabled={!toolsEditable}
          onProfile={requestProfile} onCreate={add} onPlaceEmitter={() => setEmitterDialog({ levelId: level.id })} />}
        profilePreview={profileDraft?.candidate && profileDraft.profile}
        playFlowRequested={playFlowRequested} onPlayFlowHandled={clearFlowRequest} cameraSelected={cameraSelected}
        display={display} hud={hud} hudScreen={hudScreen} pauseScreen={pauseScreen} hudSources={hudSources}
        resolveHud={resolveHud} liveMotionSources={timelineSources} motionSourceIds={previewSources.current?.motionSourceIds}
        hudReservedPixels={pausePixels} onOpenHudSource={onOpenComposition}
        uiDefinitions={uiDefinitions} mainMenuScreen={mainMenuScreen} loadingScreen={loadingScreen} resultScreen={resultScreen} mainMenuIssue={mainMenuIssue}
        onDiagnostics={setDiagnostics} onPlaceDefinition={placeDefinition} onPlaceSprite={placeSprite} onPlacePrefab={placePrefab}
        emitterSources={timelineSources}
        compositions={previewSources.current?.options ?? viewportCompositions}
        renderVisual={renderVisual && ((id, timeMs, sample, visualSource, layerId) =>
          renderVisual(id, timeMs, sample, visualSource ?? previewSources.current?.scenes?.get(id), layerId))}
        issues={issues} onSelect={select} onSelectCamera={() => selectCamera()} onSelectSpawn={selectSpawn}
        onSelectRole={selectRole} spawnSelectedId={spawnSelectedId} onPlaceVisual={add}
        onExport={onExport && game && (() => onExport(game.id))} />}
      inspector={<GameInspector source={source} level={level} entity={selected} resolvedEntity={resolvedSelection}
        selectedEntityIds={actorIds}
        definitionInspection={definitionInspection} definitionFocus={definitionFocus}
        initialComponentId={initialComponent?.id} initialComponentRole={initialComponent?.role} focusActorComponent={focusActorComponent}
        onComponentSelect={(id, role) => { if (selected) setComponent({ levelId: level.id, entityId: selected.id, id, role }) }}
        onDefinitionComponentSelect={id => setDefinitionInspection(current => current?.componentId === id || !current
          ? current : { ...current, componentId: id })}
        onOpenDefinition={openDefinition} onCloseDefinition={closeDefinition}
        onCreatePrefab={canCreatePrefab ? requestPrefab : undefined} onOpenPrefabSource={openPrefabSource}
        onCreateTileMap={() => requestTileMap()} onOpenTileMap={id => openTileMap(level.id, id)}
        cameraSelected={cameraSelected} spawnSelectedId={spawnSelectedId} cameraActors={scene.entities}
        display={display ?? level} onSelectCamera={() => selectCamera()}
        onCreateCamera={addCamera} onSelectLevel={() => select()}
        disabled={locked} compositions={compositions} renderVisual={renderVisual} onOpenComposition={onOpenComposition} onEdit={onEdit}
        onOpenMotionLayer={library?.onOpenMotionLayer}
        textureAssets={library?.scene.assets} onOpenTexture={library?.onOpenImage}
        modelScenes={library?.scene.projectModelScenes} onOpenModel={library?.onEditGameModel}
        onOpenEmitterSource={onOpenEmitterSource}
        onRelinkEmitter={(actorId, compositionId, emitterLayerId) =>
          setEmitterDialog({ levelId: level.id, current: { actorId, compositionId, emitterLayerId } })}
        onOpenBehavior={setBehaviorDocument}
        compositionSources={timelineSources} onOpenAnimationController={setAnimationDocument} canCreateAnimationController={!!onEditAnimationSource}
        onCreateComposition={library?.onNewComposition}
        onEditLevel={editLevel} onEditEntity={(id, label, update) => editLevel(label, current => ({ ...current,
          entities: current.entities.map(entity => entity.id === id ? update(entity) : entity),
        }))} />}
      library={<GameContentLibrary key={library?.project.project?.id ?? source.games[0]?.id} documentId={documentId}
        viewMemory={dock.libraryViewMemory} panelRef={libraryPanel} source={source}
        host={library && { ...library, onInspect: item => { setAsset(item); library.onInspect?.(item) } }}
        compositions={compositions} locked={locked} onOpenLevel={selectLevel} onPlaceComposition={add} onPlaceSprite={placeSprite} onPlaceModel={placeModel}
        onOpenDefinition={(id, opener) => openDefinition(id, undefined, opener)}
        onOpenPrefabSource={openPrefabSource} onPlacePrefab={placePrefab}
        onCreatePrefab={canCreatePrefab ? requestPrefab : undefined}
        onCreateTileMap={requestTileMap} onOpenTileMap={openTileMap}
        animationSources={timelineSources}
        onOpenAnimationController={openLibraryAnimation} onOpenAnimationSource={onOpenAnimationSource}
        onCreateAnimationController={onCreateAnimationSource && ((opener, compositionId) =>
          setAnimationDocument({ kind: 'create-source', compositionId, opener }))}
        revealedSourceId={uiScreenRequest?.kind === 'open' && uiScreenRequest.reveal ? `ui-screen/${uiScreenRequest.id}`
          : animationDocument?.kind === 'source' && animationDocument.preferLibraryCard ? openedAnimationId : prefabRevealId ?? tileMapRevealId}
        onSourceRevealed={id => {
          if (id === prefabRevealId) setPrefabRevealId(undefined)
          if (id === tileMapRevealId) setTileMapRevealId(undefined)
        }}
        onCreateUiScreen={(opener, folder) => setUiScreenRequest({ kind: 'create', opener, folder })}
        onOpenUiScreen={(id, opener) => setUiScreenRequest({ kind: 'open', id, opener })}
        onPlaceDefinition={placeDefinition} onCreateLevel={createLevel} onCreateDefinition={createDefinition} onEdit={onEdit}
        openedBehaviorId={behaviorDocument?.graphId} onOpenBehavior={setBehaviorDocument} />}
      output={gameOutputPanels({ scene, timelines: timelineSources, openComposition: locked ? undefined : onOpenComposition,
        diagnostics: Array.from(new Set([...issues, ...diagnostics])), asset, build: buildOutput })} />
    {behaviorDocument && <GameBehaviorDocument key={behaviorDocument.graphId} request={behaviorDocument} source={source}
      workspace={workspaceRoot} compositions={timelineSources} gameId={game?.id} locked={locked} debug={debug} onEdit={onEdit} onClose={() => setBehaviorDocument(undefined)} />}
    {animationDocument && <GameAnimationDocument key={animationDocument.kind === 'source' ? openedAnimationId
      : animationDocument.kind === 'create-source' ? 'library-animation-create'
        : JSON.stringify([animationDocument.levelId, animationDocument.actorId, animationDocument.mode])}
      request={animationDocument} source={previewSources.current?.project ?? source} workspace={workspaceRoot}
      compositions={previewSources.current?.scenes ?? timelineSources} debug={debug}
      locked={locked} onEdit={onEditAnimationSource} onCreateSource={createLibraryAnimation}
      getLibraryOpener={libraryAnimationOpener} onOpenSource={onOpenAnimationSource} onClose={() => setAnimationDocument(undefined)} />}
    {uiScreenRequest?.kind === 'create' && <GameUiScreenCreateDialog workspace={workspaceRoot} opener={uiScreenRequest.opener}
      locked={locked} onCreate={createUiScreen} onClose={() => setUiScreenRequest(undefined)} />}
    {uiScreenRequest?.kind === 'open' && <GameUiScreenDocument key={uiScreenId} workspace={workspaceRoot}
      screen={source.uiScreens?.find(item => item.id === uiScreenId)} opener={uiScreenRequest.opener}
      compositions={compositions} compositionSources={timelineSources} definitions={source.definitions} dataFields={game?.settings?.data ?? []}
      onOpenComposition={locked ? undefined : id => { setUiScreenRequest(undefined); onOpenComposition(id) }}
      locked={locked} onEdit={editUiScreen} onUndo={onUndo} onRedo={onRedo} canUndo={canUndo} canRedo={canRedo}
      getLibraryOpener={libraryUiScreenOpener} onClose={() => setUiScreenRequest(undefined)} />}
    {tileMapRequest?.kind === 'create' && <GameTileMapCreateDialog atlases={source.tileAtlases ?? []}
      initialAtlasId={tileMapRequest.atlasId} levelName={tileMapLevel?.name ?? 'Level'} disabled={locked || !tileMapLevel}
      onCreate={createTileMap} onClose={() => setTileMapRequest(undefined)} />}
    {tileMapRequest?.kind === 'open' && <GameTileMapDocument key={tileMapRequest.mapId} map={tileMap} atlas={tileAtlas}
      levelName={tileMapLevel?.name ?? 'Level'} disabled={locked} canUndo={canUndo} canRedo={canRedo}
      onPaint={paintTileMap} onUndo={onUndo} onRedo={onRedo} onClose={() => setTileMapRequest(undefined)} />}
    {setup}
    {profileDraft && <GameLevelProfileDialog levelName={level.name} current={resolveGameLevelProfile(level)}
      requested={profileDraft.profile} issue={profileDraft.issue} onApply={applyProfile}
      onCancel={() => setProfileChange(undefined)} />}
    {game && settingsOpen && <GameSettingsDialog key={game.id} game={game} levels={source.levels} editorStartupLevelId={editorStartup}
      uiScreens={source.uiScreens} uiScreenSources={timelineSources} uiDefinitions={source.definitions}
      onOpenUiScreen={locked ? undefined : (id, opener) => {
        setSettingsOpen(false)
        setUiScreenRequest({ kind: 'open', id, opener, reveal: true })
      }}
      activeLevel={level} cameraActors={scene.entities} hudCompositions={compositions} renderHudComposition={renderVisual}
      onOpenHudComposition={locked ? undefined : id => {
        setSettingsOpen(false)
        onOpenComposition(id)
      }} onOpenCamera={locked ? undefined : () => {
        setSettingsOpen(false)
        if (level.camera2d) selectCamera()
        else addCamera()
      }}
      onPlayFlow={locked ? undefined : () => { setSettingsOpen(false); setPlayFlowRequested(true) }}
      onApply={(draft, startupLevelId) => onEdit('Update Game Settings', current => {
        if (!current) throw new Error('The game source is no longer available.')
        return applyGameSettings(current, game.id, draft)
      }, { gameId: game.id, levelId: startupLevelId })} onSave={onSaveGameSettings} onClose={() => setSettingsOpen(false)} />}
    {prefabRequest && <ProjectSceneNameDialog kind="game-prefab" initialName={prefabRequest.name} rename={false}
      onClose={() => setPrefabRequest(undefined)} onSubmit={capturePrefab} />}
    {initialNameOpen && <ProjectSceneNameDialog kind="game-level" initialName={`Level ${source.levels.length + 1}`} rename={false}
      onClose={() => setInitialNameOpen(false)} onSubmit={createLevel} />}
    {emitterDialog?.levelId === level.id && !locked && <GameParticleEmitterDialog compositions={compositions} current={emitterDialog.current}
      onApply={applyEmitter} onCancel={() => setEmitterDialog(undefined)} />}
    {shellPreset && <ProjectSceneNameDialog kind="game-object"
      initialName={shellPreset === 'empty' ? 'Object' : shellPreset[0].toUpperCase() + shellPreset.slice(1)} rename={false}
      onClose={() => setShellPreset(undefined)} onSubmit={name => add(shellPreset, undefined, name)} />}
  </section>
}
