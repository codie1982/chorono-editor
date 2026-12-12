'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { editorAnalytics } from '@/lib/editor/analytics'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import DropdownButton from '@/components/TopToolbar/DropdownButton'
import type { GameBehaviorDebugVisit } from '@/lib/game/behavior/debugger'
import type { GameHudSourceV1 } from '@/lib/game/hud/gameHud'
import {
  allowsGameInputDevice, GAME_INPUT_SOURCE_LABELS, gameInputHelp, gameTouchControls,
} from '@/lib/game/input/inputPresentation'
import { resolveGameLevelProfile } from '@/lib/game/levelProfile'
import { GAME_STEP_HZ } from '@/lib/game/runtime/GameClock'
import type { GameBehaviorEvent } from '@/lib/game/runtime'
import { GAME_CHECKPOINT_SLOTS, type GameCheckpointSnapshot } from '@/lib/game/save'
import type { GameDisplaySettings } from '@/lib/game/setup/gameSettings'
import type { GameLevelProfile, GameModelLink, Level } from '@/lib/game/types'
import type { GameUiScreenAction, GameUiScreenV1 } from '@/lib/game/ui-screen'
import type { ChronoScene } from '@/lib/types'
import { GameViewport, type GameVisualRenderer } from './GameViewport'
import { GameSpatialViewport } from './GameSpatialViewport'
import { GameInputTraceTable } from './GameInputTraceTable'
import { GameViewportSettings, gameViewportDisplay, useGameViewportPreferences } from './GameViewportSettings'
import type { GameCompositionOption, GamePlacement } from './gameAuthoring'
import { DEFAULT_GAME_EDITOR_CAMERA, zoomGameEditorCamera } from './gameViewportGeometry'
import { useGamePreview, type GameBehaviorPreviewIssue, type GamePreviewEntry, type GamePreviewFactory } from './useGamePreview'
import { useGamePreviewCheckpoint, type GamePreviewCheckpointScope } from './useGamePreviewCheckpoint'
import { useGamePreviewLoading } from './useGamePreviewLoading'
import type { GameBehaviorDebugBridge } from './gameBehaviorDebugBridge'
import { useGameViewportFps } from './useGameViewportFps'
import { useLiveGameHud, type GamePreviewHudResolver } from './useLiveGameHud'
import viewportStyles from './gameViewportSettings.module.css'
import styles from './gameWorkspace.module.css'

const directions = [
  { name: 'up', glyph: '↑', x: 0, y: -1 },
  { name: 'left', glyph: '←', x: -1, y: 0 },
  { name: 'down', glyph: '↓', x: 0, y: 1 },
  { name: 'right', glyph: '→', x: 1, y: 0 },
] as const
const noIssues: readonly string[] = []

interface SavedGameEntry {
  levelId: string
  start(): GamePreviewEntry
  pin(): void
  gamepadAllowed: boolean
  checkpoint?: GamePreviewCheckpointScope
}

/** Expose preview transport, game input, local viewport preferences, and
 * optional diagnostic lines for the editor console. The design display is
 * sourced from the active game; legacy levels preview at their own ratio. */
export function GamePreview({ level, levels, prepare, savedEntry, behaviorEngineReady, behaviorEngineError, debug, onInspectBreakpoint, onInspectBehaviorFailure,
  playFlowRequested, onPlayFlowHandled, actorSelection, cameraSelected, spawnSelectedId, compositions,
  renderVisual, issues, display, editorView, onEditorView, onSelect, onSelectCamera, onSelectSpawn, onSelectRole,
  onPlaceVisual, onPlaceSprite, onPlaceModel, modelSources, onPlaceDefinition, onPlacePrefab, onDiagnostics, onActiveChange, onExport,
  placement, transform, sceneAuthoring, profilePreview, hud: fallbackHud, hudScreen: fallbackHudScreen, pauseScreen, hudSources, uiDefinitions,
  resolveHud, liveMotionSources, motionSourceIds, hudReservedPixels, onOpenHudSource, mainMenuScreen, loadingScreen, resultScreen, mainMenuIssue, emitterSources }: {
  level: Level; levels: readonly Level[]; prepare: GamePreviewFactory; savedEntry?: SavedGameEntry
  behaviorEngineReady: boolean; behaviorEngineError?: string
  debug?: GameBehaviorDebugBridge
  onInspectBreakpoint?(visit: GameBehaviorDebugVisit, levelId: string, opener: HTMLButtonElement): void
  onInspectBehaviorFailure?(issue: GameBehaviorPreviewIssue, opener: HTMLButtonElement): void
  actorSelection: ComponentProps<typeof GameViewport>['actorSelection']
  playFlowRequested?: boolean; onPlayFlowHandled?(): void; cameraSelected: boolean; spawnSelectedId?: string
  compositions: readonly GameCompositionOption[]; renderVisual?: GameVisualRenderer
  issues: readonly string[]; display?: GameDisplaySettings; onExport?(): void
  editorView: 'scene' | 'spatial' | 'preview'; onEditorView(view: 'scene' | 'spatial' | 'preview'): void
  onSelect: ComponentProps<typeof GameViewport>['onSelect']
  onPlaceVisual(composition: GameCompositionOption, placement: GamePlacement): void; onActiveChange(active: boolean): void
  onPlaceSprite?: ComponentProps<typeof GameViewport>['onPlaceSprite']
  modelSources?: ReadonlyMap<string, ChronoScene>
  onPlaceModel?(link: GameModelLink, placement: GamePlacement): void
  onSelectCamera(): void
  onSelectSpawn?: ComponentProps<typeof GameViewport>['onSelectSpawn']
  onSelectRole?: ComponentProps<typeof GameViewport>['onSelectRole']
  onPlaceDefinition?(id: string, placement: GamePlacement): void; onDiagnostics?(lines: readonly string[]): void
  onPlacePrefab?: ComponentProps<typeof GameViewport>['onPlacePrefab']
  placement?: ComponentProps<typeof GameViewport>['placement']
  transform?: ComponentProps<typeof GameViewport>['transform']
  sceneAuthoring?: ReactNode
  profilePreview?: GameLevelProfile
  hud?: GameHudSourceV1
  hudScreen?: ComponentProps<typeof GameViewport>['hudScreen']
  pauseScreen?: ComponentProps<typeof GameViewport>['pauseScreen']
  hudSources?: ComponentProps<typeof GameViewport>['hudSources']
  resolveHud?: GamePreviewHudResolver
  liveMotionSources?: ReadonlyMap<string, ChronoScene>
  motionSourceIds?: ReadonlySet<string>
  hudReservedPixels?: number
  onOpenHudSource?(id: string): void
  uiDefinitions?: ComponentProps<typeof GameViewport>['uiDefinitions']
  mainMenuScreen?: GameUiScreenV1
  loadingScreen?: GameUiScreenV1
  resultScreen?: GameUiScreenV1
  mainMenuIssue?: string
  emitterSources?: ReadonlyMap<string, ChronoScene>
}) {
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const viewport = useRef<HTMLDivElement>(null)
  const resetTouches = useCallback(() => touches.current.clear(), [])
  const { preferences, setPreferences } = useGameViewportPreferences()
  const inputSource = preferences.inputSource
  const preview = useGamePreview(onActiveChange, debug, resetTouches, viewport, inputSource, !!pauseScreen, true)
  const liveHud = useLiveGameHud({ levelId: preview.levelId ?? level.id, frame: preview.frame, resolve: resolveHud,
    fallback: { legacy: fallbackHud, screen: fallbackHudScreen }, pinned: hudSources, motionSourceIds,
    live: liveMotionSources, definitions: uiDefinitions, reservedPixels: hudReservedPixels })
  const { legacy: hud, screen: hudScreen } = liveHud.hud
  const loading = useGamePreviewLoading(viewport)
  const transport = useRef<HTMLButtonElement>(null)
  const gameTransport = useRef<HTMLButtonElement>(null)
  const diagnostics = useRef<readonly string[]>()
  const [settings, setSettings] = useState<'viewport' | 'preview'>()
  const [showInputTrace, setShowInputTrace] = useState(false)
  const [camera, setCamera] = useState(DEFAULT_GAME_EDITOR_CAMERA)
  const [mainMenuOpen, setMainMenuOpen] = useState(false)
  const menuScreen = mainMenuOpen ? mainMenuScreen : undefined
  const loadingLevel = levels.find(item => item.id === preview.pendingLevel?.levelId)
  const loadingLabel = loading.load?.label ?? (preview.pendingLevel && (loadingLevel?.name ?? preview.pendingLevel.levelId))
  const inFlow = !!loadingLabel || !!preview.outcome || mainMenuOpen
  const checkpointScope = savedEntry?.checkpoint
  const checkpoint = useGamePreviewCheckpoint(checkpointScope, mainMenuOpen)
  const authoredDesign: GameDisplaySettings = display ?? { width: level.width, height: level.height, scaling: 'fit' }
  const cameraDesign = preview.frame?.cameraDesign
  const design = cameraDesign ? { ...authoredDesign, ...cameraDesign } : authoredDesign
  const device = gameViewportDisplay(preferences, design)
  const active = inFlow || preview.mode !== 'stopped'
  const visibleIssues = active && preview.levelId !== level.id ? noIssues : issues
  const running = preview.mode === 'playing' && !inFlow
  const input = preview.session.current?.input
  const inputMap = input?.map
  const jumpEnabled = input?.supportsJump === true
  const movement = input?.movement
  const touch = gameTouchControls(inputMap, jumpEnabled)
  const deviceInUse = inputSource === 'auto' ? input?.activeDevice : inputSource
  const admittedKeyboard = allowsGameInputDevice(inputSource, 'keyboard', inputMap, jumpEnabled)
  const admittedTouch = allowsGameInputDevice(inputSource, 'touch', inputMap, jumpEnabled)
  const helpSource = deviceInUse ?? 'auto'
  const inputHelp = useMemo(() => gameInputHelp(inputMap, jumpEnabled, helpSource), [inputMap, jumpEnabled, helpSource])
  const inputStatus = inFlow ? loadingLabel ? 'Loading' : preview.outcome ? 'Result' : 'Main Menu'
    : !active ? 'Play to capture'
    : deviceInUse && !allowsGameInputDevice(inputSource, deviceInUse, inputMap, jumpEnabled) ? 'Unavailable for this Game'
      : !running ? 'Paused'
        : !preview.inputCapture.focused ? 'Focus viewport to capture'
          : deviceInUse === 'gamepad' && !preview.inputCapture.gamepadConnected ? 'No standard controller' : 'Capturing'
  const sourceLabel = inputSource === 'auto' && deviceInUse
    ? `Auto · ${GAME_INPUT_SOURCE_LABELS[deviceInUse]}` : GAME_INPUT_SOURCE_LABELS[inputSource]
  const moveX = inputMap || jumpEnabled ? Number((movement?.x ?? 0).toFixed(2)) : Math.sign(movement?.x ?? 0)
  const moveY = inputMap ? Number((movement?.y ?? 0).toFixed(2)) : Math.sign(movement?.y ?? 0)
  const view = active ? 'preview' : editorView
  const canNavigate = view === 'scene'
  const spatial = view === 'spatial' && !!modelSources && !!onPlaceModel
  const profile = preview.frame?.profile ?? resolveGameLevelProfile(level)
  const compositionProfile = canNavigate ? profilePreview ?? profile : profile
  const projection = canNavigate && !profilePreview && preferences.projection !== 'profile' ? preferences.projection : compositionProfile
  const realtimeEdit = !active && preferences.realtime
  const presentationClock = running ? 'playing' : realtimeEdit && !spatial ? 'editing' : undefined
  const { fps, onPresented } = useGameViewportFps(preferences.showFps ? presentationClock : undefined)
  const target = preview.frame?.actors.find(actor => actor.id === preview.frame?.targetId)
  const player = preview.frame?.actors.find(actor => actor.isPlayer)
  const lastEvent = preview.lastEvent
  const eventTarget = preview.frame?.actors.find(actor => actor.id === lastEvent?.targetId)
  const tick = preview.frame?.tick ?? 0
  const trackedCamera = cameraDesign ? preview.frame?.camera2d : undefined
  const cameraWidth = cameraDesign && trackedCamera ? trackedCamera.viewHeight * cameraDesign.width / cameraDesign.height : undefined
  const activeLevel = levels.find(item => item.id === preview.levelId) ?? level
  const hint = preview.trace.findLast(item => item.levelId === preview.levelId && item.event.kind === 'hint' && tick - item.event.tick <= 150)?.event

  /** Pin the menu and its eventual world to one project revision. */
  const openMainMenu = () => {
    if (!savedEntry || mainMenuIssue) return
    preview.clearError()
    savedEntry.pin()
    setMainMenuOpen(true)
    onActiveChange(true)
  }

  /** Stage a verified checkpoint or the authored entry before closing the current screen. */
  const begin = (entryLevelId: string, enter?: () => GamePreviewEntry, snapshot?: GameCheckpointSnapshot) => {
    const candidate = snapshot ? () => ({
      session: prepare(snapshot.levelId, { spawnId: snapshot.spawnId,
        health: typeof snapshot.progress.health === 'number' ? snapshot.progress.health : undefined, consumed: snapshot.consumed }),
      spawnId: snapshot.spawnId, tick: snapshot.tick, consumed: snapshot.consumed,
    }) : enter
    if (preview.start(snapshot?.levelId ?? entryLevelId, prepare, candidate, mainMenuOpen || !!preview.outcome)) {
      editorAnalytics.previewStarted('game')
      setMainMenuOpen(false)
      viewport.current?.focus({ preventScroll: true })
    }
  }

  /** Defer preparation until the Loading screen has painted. */
  const requestEntry = (continueGame = false) => {
    if (!savedEntry) return
    const selected = checkpoint.slots[checkpoint.slotId]
    const target = continueGame && selected && 'snapshot' in selected ? selected.snapshot.levelId : savedEntry.levelId
    preview.clearError()
    loading.queue({ label: levels.find(item => item.id === target)?.name ?? target,
      async admit(signal) {
        const snapshot = continueGame ? await checkpoint.read() : undefined
        if (!signal.aborted && (!continueGame || snapshot)) begin(savedEntry.levelId, savedEntry.start, snapshot)
      },
      cancel() {
        checkpoint.cancel()
        if (!mainMenuOpen && !preview.outcome) onActiveChange(false)
      },
    })
  }

  /** Start the same saved route from the transport or the Startup & Flow panel. */
  const playSaved = () => {
    if (active || !savedEntry || !behaviorEngineReady || mainMenuIssue) return
    if (mainMenuScreen) openMainMenu()
    else { savedEntry.pin(); onActiveChange(true); requestEntry() }
  }

  /** Route startup, terminal and in-world UI actions through their lifecycle. */
  const activateScreen = (action: GameUiScreenAction, commandId?: string) => {
    if (action === 'cancelLoad') { loading.cancel(); preview.completeTransition(false); return }
    if (loadingLabel) return
    if (action === 'hudCommand') {
      if (!mainMenuOpen && !preview.outcome && commandId) preview.session.current?.enqueueHudCommand(commandId)
      return
    }
    if (action === 'pause' || action === 'resume') { preview.requestFlowAction(action); return }
    if (preview.outcome) {
      if (action === 'retryGame') {
        if (preview.fromSavedEntry) requestEntry()
        else loading.queue({ label: activeLevel.name, admit: () => begin(activeLevel.id) })
      } else if (action === 'mainMenu') { preview.stop(); openMainMenu() }
    } else if (mainMenuOpen) {
      if (action === 'startGame') requestEntry()
      else if (action === 'continueGame' && checkpoint.canContinue && !checkpoint.saving) requestEntry(true)
    }
  }

  useEffect(() => {
    if (!preview.pendingLevel) return
    loading.queue({ label: loadingLevel?.name ?? preview.pendingLevel.levelId,
      admit() { preview.completeTransition(true); viewport.current?.focus({ preventScroll: true }) },
      cancel() { preview.completeTransition(false); viewport.current?.focus({ preventScroll: true }) },
    })
    // The job belongs only to this committed level request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preview.pendingLevel])

  useEffect(() => {
    if (!playFlowRequested || !behaviorEngineReady && !behaviorEngineError) return
    playSaved()
    onPlayFlowHandled?.()
    // Play Flow requests are consumed once from the current authored entry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playFlowRequested, behaviorEngineReady, behaviorEngineError])

  /** Keep per-pointer direction so multi-touch controls can produce diagonals. */
  const setTouch = (id: number, direction?: { x: number; y: number }) => {
    const session = preview.session.current
    if (!session || session.isPaused || !admittedTouch) return
    if (direction) touches.current.set(id, direction)
    else touches.current.delete(id)
    let x = 0, y = 0
    touches.current.forEach(touch => { x += touch.x; y += touch.y })
    session.input.setTouchMove(Math.sign(x), Math.sign(y))
  }

  /** Handle the editor-facing Stop action and return focus to the repeatable Play button. */
  const stop = () => {
    const previous = inFlow || preview.fromSavedEntry ? gameTransport.current : transport.current
    loading.cancel()
    checkpoint.cancel()
    setMainMenuOpen(false)
    preview.stop()
    requestAnimationFrame(() => previous?.focus({ preventScroll: true }))
  }

  useEffect(() => {
    const doc = viewport.current?.ownerDocument
    const view = doc?.defaultView
    if (!active || !doc || !view) return
    /** Hidden tabs can miss keyboard and pointer release events. */
    const onVisibility = () => { if (doc.hidden) preview.releaseInput('Preview hidden') }
    const onWindowBlur = () => { preview.releaseInput('Preview window lost focus') }
    // A child control can consume keyup after a key was pressed on the viewport.
    const releaseKey = (event: KeyboardEvent) => { preview.session.current?.input.release(event.code) }
    view.addEventListener('blur', onWindowBlur)
    view.addEventListener('keyup', releaseKey, true)
    doc.addEventListener('visibilitychange', onVisibility)
    return () => {
      view.removeEventListener('blur', onWindowBlur)
      view.removeEventListener('keyup', releaseKey, true)
      doc.removeEventListener('visibilitychange', onVisibility)
    }
    // Session input is read through a ref and remains current across animation frames.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active])

  useEffect(() => {
    if (!onDiagnostics) return
    const lines = [...visibleIssues, ...(preview.error ? [preview.error] : []), ...preview.trace.map(({ event, entityName }) =>
      `Tick ${event.tick} · ${entityName} · ${behaviorLabel(event)}`)]
    if (diagnostics.current?.length === lines.length && diagnostics.current.every((line, index) => line === lines[index])) return
    diagnostics.current = lines
    onDiagnostics(lines)
  }, [visibleIssues, onDiagnostics, preview.error, preview.trace])

  /** Zoom around the center of the design screen for keyboard and button controls. */
  const zoomFromCenter = (factor: number) => setCamera(current => zoomGameEditorCamera(current, factor, { x: 0, y: 0 }))

  const outcomeLabel = preview.outcome === 'won' ? 'Game won' : 'Game lost'
  const flowScreen: ComponentProps<typeof GameViewport>['flowScreen'] = loadingLabel ? {
    screen: loadingScreen, availability: { busy: true, canCancelLoad: true },
    fallback: !loadingScreen && <div className={styles.flowFallback} role="group" aria-label="Loading screen">
      <strong>Loading</strong><span>{loadingLabel}</span>
      <button type="button" className="desktop-project-button" onClick={() => activateScreen('cancelLoad')}>Cancel load</button>
    </div>,
  } : preview.outcome ? {
    screen: resultScreen,
    fallback: !resultScreen && <div className={styles.flowFallback} role="group" aria-label="Result screen">
      <strong>{outcomeLabel}</strong>
      <div className={styles.transport}>
        <button type="button" className="desktop-project-button desktop-primary" onClick={() => activateScreen('retryGame')}>Retry</button>
        {savedEntry && <button type="button" className="desktop-project-button" onClick={() => activateScreen('mainMenu')}>Main Menu</button>}
      </div>
    </div>,
  } : mainMenuOpen ? {
    screen: menuScreen, availability: { canContinue: checkpoint.canContinue && !checkpoint.saving },
    fallback: !menuScreen && <div className={styles.flowFallback} role="group" aria-label="Main Menu">
      <strong>Main Menu</strong>
      <div className={styles.transport}>
        <button type="button" className="desktop-project-button desktop-primary" onClick={() => activateScreen('startGame')}>Start Game</button>
        <button type="button" className="desktop-project-button" disabled={!checkpoint.canContinue || checkpoint.saving}
          onClick={() => activateScreen('continueGame')}>Continue</button>
      </div>
    </div>,
  } : undefined

  return <section className={`${styles.center} ${viewportStyles.panel}`} aria-label="Game viewport">
    <header className={styles.viewportHeader}>
      <div className={viewportStyles.views} role="group" aria-label="Game viewport views">
        <button type="button" className="desktop-project-button" disabled={active}
          aria-pressed={view === 'scene'} onClick={() => onEditorView('scene')}>Scene</button>
        {modelSources && onPlaceModel && <button type="button" className="desktop-project-button" disabled={active}
          aria-pressed={view === 'spatial'} onClick={() => onEditorView('spatial')}>3D Scene</button>}
        <button type="button" className="desktop-project-button" disabled={active}
          aria-pressed={view === 'preview'} onClick={() => onEditorView('preview')}>Game Preview</button>
      </div>
      <div className={styles.viewportTitle}>
        <WelcomeIcon name="viewport" size={15} />
        <span title={flowScreen?.screen?.name ?? activeLevel.name}>{flowScreen?.screen?.name ?? activeLevel.name}</span>
      </div>
      <div className={styles.transport} role="group" aria-label="Game preview controls">
        <button type="button" ref={transport} className="desktop-project-button desktop-primary"
          title={active ? undefined : 'Play current level'} onClick={() => {
          if (running) { preview.pause(); return }
          if (active) preview.resume()
          else if (preview.start(level.id, prepare)) editorAnalytics.previewStarted('game')
          viewport.current?.focus({ preventScroll: true })
        }} disabled={inFlow || !active && (!behaviorEngineReady || issues.length > 0)}><WelcomeIcon name={running ? 'pause' : 'play'} size={14} />{running ? 'Pause' : preview.mode === 'paused' ? 'Resume' : 'Play'}</button>
        <button type="button" className="desktop-project-button" disabled={inFlow || preview.mode !== 'paused' || preview.menuOpen}
          onClick={preview.step}><WelcomeIcon name="stepForward" size={14} />Step</button>
        <button type="button" className="desktop-project-button" disabled={!active}
          onClick={stop}><WelcomeIcon name="stop" size={14} />Stop</button>
        {onOpenHudSource && active && !inFlow && liveHud.motionIds.length > 0 && <DropdownButton
          label="Edit HUD Source" appearance="desktop-menu" sections={[{ label: '2D Motion', items: liveHud.motionIds.map(id => ({
            kind: 'action', label: liveMotionSources?.get(id)?.composition.id ?? id, onSelect: () => onOpenHudSource(id),
          })) }]} />}
        {savedEntry && <button type="button" ref={gameTransport} className="desktop-project-button" disabled={active || !behaviorEngineReady || !!mainMenuIssue}
          title="Play from the saved runtime entry" onClick={playSaved}>Play Game</button>}
        {savedEntry && !mainMenuScreen && !active && <button type="button" className="desktop-project-button"
          onClick={openMainMenu} disabled={!behaviorEngineReady || !!mainMenuIssue}>Checkpoints…</button>}
        {loadingLabel && loadingScreen && <button type="button" className="desktop-project-button"
          onClick={() => activateScreen('cancelLoad')}>Cancel Loading</button>}
        {checkpointScope && preview.canCheckpoint && !inFlow && <button type="button" className="desktop-project-button"
          disabled={checkpoint.saving || !checkpoint.storageReady} title="Save a checkpoint for editor preview"
          onClick={() => {
            const snapshot = preview.checkpoint(checkpointScope.gameId)
            if (snapshot) void checkpoint.write(snapshot)
          }}>Save Checkpoint</button>}
      </div>
      <div className={viewportStyles.controls} role="group" aria-label="Viewport camera">
        <button type="button" className="desktop-project-button" data-icon-only disabled={!canNavigate || camera.zoom <= 0.25}
          aria-label="Zoom out" title="Zoom out" onClick={() => zoomFromCenter(0.8)}><WelcomeIcon name="minus" size={14} /></button>
        <button type="button" className="desktop-project-button" data-icon-only disabled={!canNavigate || camera.zoom >= 8}
          aria-label="Zoom in" title="Zoom in" onClick={() => zoomFromCenter(1.25)}><WelcomeIcon name="plus" size={14} /></button>
        <button type="button" className="desktop-project-button" data-icon-only disabled={!canNavigate} aria-label="Frame level"
          title="Frame level" onClick={() => setCamera(DEFAULT_GAME_EDITOR_CAMERA)}><WelcomeIcon name="fit" size={14} /></button>
      </div>
      <div className={viewportStyles.controls} role="group" aria-label="Viewport display controls">
        <button type="button" className="desktop-project-button" aria-haspopup="dialog" aria-label="Viewport Settings" title="Viewport Settings"
          onClick={() => setSettings('viewport')}><WelcomeIcon name="settings" size={14} /><span data-compact-hide>Viewport Settings</span></button>
        <button type="button" className="desktop-project-button" aria-haspopup="dialog" aria-label="Preview device" title="Preview device"
          onClick={() => { if (!active) onEditorView('preview'); setSettings('preview') }}>
          <WelcomeIcon name="viewport" size={14} /><span data-compact-hide>Preview device</span></button>
      </div>
      {onExport && <button type="button" className="desktop-project-button" disabled={active}
        onClick={onExport}>Export Web Game…</button>}
    </header>
    {checkpointScope && !loadingLabel && (mainMenuOpen || preview.canCheckpoint) && <div className={styles.checkpointBar} role="group" aria-label="Checkpoint slots">
      <label>Checkpoint slot
        <select value={checkpoint.slotId} disabled={checkpoint.saving} onChange={event => checkpoint.selectSlot(event.currentTarget.value)}>
          {GAME_CHECKPOINT_SLOTS.map(({ id, label }) => {
            const record = checkpoint.slots[id]
            if (!record) return <option key={id} value={id}>{label}</option>
            const snapshot = 'snapshot' in record ? record.snapshot : undefined
            const savedLevel = snapshot && levels.find(item => item.id === snapshot.levelId)
            const savedSpawn = snapshot && savedLevel?.spawns.find(item => item.id === snapshot.spawnId)
            const detail = snapshot ? `${savedLevel?.name ?? snapshot.levelId} / ${savedSpawn?.name ?? snapshot.spawnId} · Tick ${snapshot.tick}` : record.status
            return <option key={id} value={id}>{label} · {detail}{record.status === 'recovered' ? ' · recoverable' : ''}</option>
          })}
        </select>
      </label>
      {mainMenuOpen && checkpoint.canRecover && <button type="button" className="desktop-project-button"
        disabled={checkpoint.saving} onClick={() => void checkpoint.write()}>Recover Previous</button>}
    </div>}
    {canNavigate && sceneAuthoring}
    {settings && <GameViewportSettings pane={settings} preferences={preferences} display={design} projection={projection} spatial={spatial}
      onChange={setPreferences} onClose={() => setSettings(undefined)} />}
    {(preview.error || behaviorEngineError || mainMenuIssue || visibleIssues.length > 0) &&
      <p role="alert" className={styles.error}>{preview.error ?? behaviorEngineError ?? mainMenuIssue ?? visibleIssues.join('\n')}</p>}
    {preview.errorLocation && onInspectBehaviorFailure &&
      <button type="button" className="desktop-project-button" onClick={event =>
        onInspectBehaviorFailure(preview.errorLocation!, event.currentTarget)}>Open failed node</button>}
    <div ref={viewport} className={styles.interactionArea} data-spatial={!!spatial} tabIndex={0} role="group" aria-label="Game input viewport"
      aria-busy={loadingLabel ? true : undefined}
      data-game-tick={preview.frame ? tick : undefined} data-game-player-x={player?.x} data-game-player-y={player?.y}
      title={canNavigate ? 'Middle drag or Alt + arrow keys to pan. Scroll to zoom.' : undefined}
      aria-describedby={active && !inFlow && !preview.menuOpen ? 'game-preview-input-help' : undefined} onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) preview.releaseInput('Viewport lost focus')
      }} onKeyDown={event => {
        if (inFlow && event.key === 'Escape' && !event.defaultPrevented) {
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) { if (loadingLabel) activateScreen('cancelLoad'); else stop() }
          return
        }
        if (canNavigate && event.altKey && !event.ctrlKey && !event.metaKey && event.target === event.currentTarget && event.code.startsWith('Arrow')) {
          const direction = editorPanDirection(event.code)
          if (direction) {
            event.preventDefault(); event.stopPropagation()
            const distance = Math.min(event.currentTarget.clientWidth, event.currentTarget.clientHeight) / 20
            setCamera(current => ({ ...current, x: current.x - direction.x * distance, y: current.y - direction.y * distance }))
            return
          }
        }
        if (!active || inFlow || preview.menuOpen || event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return
        const session = preview.session.current
        if (!session) return
        if (!session.input.map && event.key === 'Escape') {
          event.preventDefault()
          event.stopPropagation()
          if (!event.repeat) {
            if (pauseScreen && running) preview.requestFlowAction('pause')
            else stop()
          }
          return
        }
        if (!admittedKeyboard || event.target !== event.currentTarget || session.isPaused && !session.input.acceptsPauseKey(event.code)) return
        if (session.input.press(event.code, event.repeat)) {
          event.preventDefault(); event.stopPropagation()
          preview.consumeInputPause()
        }
      }} onKeyUp={event => {
        if (admittedKeyboard && preview.session.current?.input.release(event.code) && event.target === event.currentTarget) {
          event.preventDefault(); event.stopPropagation()
        }
      }}>
      {view === 'spatial' && modelSources && onPlaceModel ? <GameSpatialViewport level={level} visuals={modelSources}
        selected={actorSelection.selectedIds} showGrid={preferences.showGrid} showColliders={preferences.showColliders}
        onPlace={onPlaceModel} onSelect={onSelect} /> :
      <GameViewport level={level} frame={preview.frame} actorSelection={actorSelection} cameraSelected={cameraSelected} view={view === 'spatial' ? 'scene' : view}
        hud={hud} hudScreen={hudScreen} hudSources={hudSources} activeHudSources={liveHud.sources} previousHudSignals={liveHud.previousSignals}
        pauseScreen={preview.menuOpen ? pauseScreen : undefined}
        uiDefinitions={uiDefinitions} flowScreen={flowScreen}
        uiActions={active && (flowScreen?.screen || hudScreen || pauseScreen) ? {
          active: running,
          gamepadAllowed: (inputSource === 'auto' || inputSource === 'gamepad')
            && (inputMap?.devices.gamepad ?? savedEntry?.gamepadAllowed ?? true),
          focusFallback: () => viewport.current,
          onAction: activateScreen,
        } : undefined}
        showDebug={canNavigate && preferences.showColliders} showGrid={canNavigate && preferences.showGrid}
        showCameraFrame={preferences.showCameraFrame} showEmitterGizmos={preferences.showEmitterGizmos} emitterSources={emitterSources}
        showActorGizmos={preferences.showActorGizmos} showCameraGizmos={preferences.showCameraGizmos} showLightGizmos={preferences.showLightGizmos}
        spawnSelectedId={spawnSelectedId}
        realtimeEdit={realtimeEdit} display={device.display} device={device.preview} projection={projection} profile={compositionProfile}
        camera={canNavigate ? camera : DEFAULT_GAME_EDITOR_CAMERA} onCamera={canNavigate ? setCamera : undefined} onPresented={onPresented}
        timeMs={(tick - (running && tick > 0 ? 1 - (preview.frame?.alpha ?? 0) : 0)) * (1000 / GAME_STEP_HZ)} interpolate={running}
        compositions={compositions} renderVisual={renderVisual} onSelect={onSelect} onSelectCamera={onSelectCamera}
        onSelectSpawn={onSelectSpawn} onSelectRole={onSelectRole}
        onPlaceVisual={onPlaceVisual} onPlaceSprite={onPlaceSprite} onPlaceDefinition={onPlaceDefinition} onPlacePrefab={onPlacePrefab}
        placement={canNavigate ? placement : undefined} transform={canNavigate ? transform : undefined} />}
      {liveHud.notice && active && <small role="status">{liveHud.notice.message}</small>}
      {active && !inFlow && !preview.menuOpen && <div className={styles.inputControls}>
        {hint?.kind === 'hint' && <p className={styles.hint} role="status">{hint.text}</p>}
        <span id="game-preview-input-help">{inputHelp}</span>
        {admittedTouch && Object.values(touch).some(Boolean) && <div className={styles.touchPad} role="group" aria-label="Touch controls">
          {touch.movement && directions.filter(direction => !jumpEnabled || direction.y === 0).map((direction, index) => <button type="button"
            key={direction.name} aria-label={`Move ${direction.name}`} disabled={!running} data-gameplay-control
            data-moving={running && isMovementDirection(direction, movement) ? '' : undefined}
            className="desktop-project-button" onPointerDown={event => {
              if (event.button !== 0) return
              event.preventDefault()
              event.currentTarget.setPointerCapture?.(event.pointerId)
              setTouch(event.pointerId, direction)
            }} onPointerUp={event => setTouch(event.pointerId)} onPointerCancel={event => setTouch(event.pointerId)}
            onLostPointerCapture={event => setTouch(event.pointerId)}
            onKeyDown={event => {
              if (event.key !== ' ' && event.key !== 'Enter') return
              event.preventDefault(); event.stopPropagation()
              if (!event.repeat) setTouch(-1 - index, direction)
            }} onKeyUp={event => {
              if (event.key !== ' ' && event.key !== 'Enter') return
              event.preventDefault(); event.stopPropagation(); setTouch(-1 - index)
            }} onBlur={() => setTouch(-1 - index)}><span aria-hidden="true">{direction.glyph}</span></button>)}
          {touch.jump && <button type="button" className="desktop-project-button" disabled={!running} data-gameplay-control onKeyDown={event => {
            if (event.repeat && (event.key === ' ' || event.key === 'Enter')) event.preventDefault()
          }} onClick={() => {
            const session = preview.session.current
            if (session && !session.isPaused) session.input.touchJump()
          }}>Jump</button>}
          {touch.interact && <button type="button" className="desktop-project-button" disabled={!running} data-gameplay-control onKeyDown={event => {
            if (event.repeat && (event.key === ' ' || event.key === 'Enter')) event.preventDefault()
          }} onClick={() => {
            const session = preview.session.current
            if (session && !session.isPaused) session.input.touchInteract()
          }}>Interact</button>}
          {touch.pause && <button type="button" className="desktop-project-button"
            aria-label={running ? 'Pause with touch' : 'Resume with touch'} onKeyDown={event => {
              if (event.repeat && (event.key === ' ' || event.key === 'Enter')) event.preventDefault()
            }} onClick={() => {
              preview.session.current?.input.touchPause()
              preview.consumeInputPause()
            }}>{running ? 'Menu' : 'Resume'}</button>}
        </div>}
      </div>}
    </div>
    {active && <details className={styles.inputTrace} open={showInputTrace}
      onToggle={event => setShowInputTrace(event.currentTarget.open)}>
      <summary>Input trace</summary>
      {showInputTrace && <GameInputTraceTable rows={preview.inputTrace} />}
    </details>}
    {active && preview.trace.length > 0 && <details className={styles.trace}>
      <summary>Behavior trace</summary>
      <ol aria-label="Recent behavior events">
        {preview.trace.map(({ event, entityName, levelId }, index) => <li key={`${levelId}-${event.tick}-${event.kind}-${index}`}>
          <span>Tick {event.tick}</span> <span>{entityName}</span> <span>{behaviorLabel(event)}</span>
        </li>)}
      </ol>
    </details>}
    <footer className={styles.status} aria-label="Game preview status">
      {active && !inFlow && <span>Running instance</span>}
      <span role={loadingLabel || preview.outcome ? 'status' : undefined}>{loadingLabel ? `Loading · ${loadingLabel}` : preview.outcome ? `Result · ${outcomeLabel}` : mainMenuOpen ? 'Main Menu' : running ? 'Running' : active ? 'Paused' : 'Editing'}</span>
      <span>{spatial ? '3D Scene' : projection === '2d' ? '2D' : '2.5D'}</span>
      {!spatial && <span title={canNavigate ? 'Design resolution' : 'Preview resolution'}>
        {canNavigate ? `${design.width} × ${design.height}` : `${device.preview.width} × ${device.preview.height}`}
      </span>}
      {preferences.showFps && !spatial && <span title="Measured viewport frames per second">{fps ?? '—'} FPS</span>}
      {active && !inFlow && <span>Simulation {GAME_STEP_HZ} Hz</span>}
      {mainMenuOpen && <span role="status" aria-label="Preview checkpoint status">{checkpoint.message}</span>}
      {checkpoint.saveStatus && <span role="status">{checkpoint.saveStatus}</span>}
      {view === 'preview' && <span role="status" aria-label="Preview input status">Input · {sourceLabel} · {inputStatus}</span>}
      {preview.frame && <>
        <span>Tick {tick}</span><span>Move {moveX}, {moveY}</span>
        {trackedCamera && <span aria-label="Runtime Camera2D"
          data-game-camera-x={trackedCamera.x} data-game-camera-y={trackedCamera.y}
          data-game-camera-width={cameraWidth} data-game-camera-height={trackedCamera.viewHeight}>
          Camera · {Number(trackedCamera.x.toFixed(2))}, {Number(trackedCamera.y.toFixed(2))}
        </span>}
        {preview.frame.breakpoint && <span aria-label="Breakpoint hit">
          Breakpoint · tick {preview.frame.breakpoint.tick}
          {onInspectBreakpoint && <button type="button" className="desktop-project-button" onClick={event => {
            if (preview.frame?.breakpoint) onInspectBreakpoint(preview.frame.breakpoint, activeLevel.id, event.currentTarget)
          }}>Inspect breakpoint</button>}
        </span>}
        {!hud && !hudScreen && preview.frame.health !== undefined && <span>Health {preview.frame.health}</span>}
        {preview.frame.droppedMs > 0 && <span>Dropped {Math.round(preview.frame.droppedMs)} ms</span>}
        {target && <span>Target {target.name}</span>}
        {lastEvent && <span className={styles.lastEvent} aria-live="polite">{lastEvent.type} {eventTarget?.name ?? lastEvent.targetId} · tick {lastEvent.tick}</span>}
      </>}
    </footer>
  </section>
}

/** Format runtime events with actionable diagnostics for rejected graph instructions. */
function behaviorLabel(event: GameBehaviorEvent): string {
  switch (event.kind) {
    case 'gameData': return `Game Data ${event.fieldId} · ${event.value}`
    case 'hudSignal': return `HUD Event · ${event.portId}`
    case 'parameter': return `Parameter ${event.parameterId} · ${event.value ?? 'None'}`
    case 'switch': return event.value ? 'Dial on' : 'Dial off'
    case 'doorStarted': return 'Door motion started'
    case 'doorOpened': return 'Door opened'
    case 'doorClosed': return 'Door closed'
    case 'hint': return event.text
    case 'heal': return `Healed ${event.amount} · health ${event.health}`
    case 'sound': return 'Sound requested'
    case 'levelRequest': return 'Level transition requested'
    case 'flowRequest': return event.action === 'finish' ? `Game finished · ${event.outcome}` : 'Pause Game requested'
    case 'fault': return `${event.graphId}/${event.nodeId}: ${event.message}`
  }
}

/** Match the pad to the runtime vector, including remapped or analog Move. */
function isMovementDirection(direction: { x: number; y: number }, movement?: { x: number; y: number }): boolean {
  if (!movement) return false
  return direction.x !== 0 ? Math.sign(movement.x) === direction.x : Math.sign(movement.y) === direction.y
}

/** Resolve fixed Scene camera shortcuts. Play input comes from the admitted map. */
function editorPanDirection(code: string) {
  if (code === 'ArrowUp') return directions[0]
  if (code === 'ArrowLeft') return directions[1]
  if (code === 'ArrowDown') return directions[2]
  if (code === 'ArrowRight') return directions[3]
}
