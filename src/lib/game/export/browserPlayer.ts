import { BoundedBinaryReader } from '../../resources/io'
import { isChoronoScene } from '../../format/scene/sceneRecognition'
import { canonicalJson } from '../../hash/CanonicalRecordHash'
import { createGameActorAnimator } from '../animation/GameActorAnimator'
import { compileGameBehaviorProgram } from '../behavior/compiler'
import type { GameBehaviorExecutable } from '../behavior/engine'
import { GAME_BEHAVIOR_PROGRAM_VERSION, GAME_BEHAVIOR_REGISTRY_VERSION } from '../behavior/program'
import { GAME_BEHAVIOR_WASM_FILE, GAME_BEHAVIOR_WASM_INTEGRITY, loadGameBehaviorEngine } from '../behavior/wasm/artifact'
import { GAME_BEHAVIOR_WASM_ABI } from '../behavior/wasm/engine'
import { describeGameHudIssue } from '../hud/describeGameHudIssue'
import { gameHudHealth } from '../hud/gameHudPresentation'
import { pollGamepad } from '../input/browserGamepad'
import { gameInputHelp, gameTouchControls } from '../input/inputPresentation'
import { assertGameProject } from '../validation'
import { GameAudioPlayback } from '../render/GameAudioPlayback'
import { createGameHandPoseSampler } from '../render/GameHandPoseSampler'
import { WebGameCanvas } from '../render/WebGameCanvas'
import { gameUiScreenCanvasPixels } from '../render/GameUiScreenPainter'
import { GameUiScreenControls } from '../render/GameUiScreenControls'
import { gameVisualCanvasPixels } from '../render/gameVisualBudget'
import { resolveGameHudForRun, resolveGameLoadingScreenForRun, resolveGameMainMenuScreenForRun, resolveGamePauseScreenForRun,
  resolveGameResultScreenForRun, type GameUiScreenAction, type GameUiScreenV1 } from '../ui-screen'
import { GameRun, type GameFrame } from '../runtime'
import type { GameFlowTransportAction } from '../setup/gameFlowTransport'
import { resolveGameLaunch } from '../setup/gameLaunch'
import { resolveGameTileMapScenes } from '../tilemap/tileMapVisual'
import { GAME_PACKAGE_BYTES, GAME_PACKAGE_VISUAL_LIMIT, GAME_PLAYER_VERSION, type GamePackageContent, type GamePackageManifest } from './packageFormat'
import { createGameCheckpointStorage, GAME_CHECKPOINT_SLOTS, GameCheckpointStore, type GameCheckpointSnapshot } from '../save'
import { GamePlayerCheckpointSlots } from './GamePlayerCheckpointSlots'

/** Read and integrity-check the package through relative, bounded inputs. */
async function readPackage() {
  const manifestReader = new BoundedBinaryReader({ maxBytes: 4096 })
  const manifestBytes = await manifestReader.readResponse(await fetch('./manifest.json'))
  let manifest: GamePackageManifest
  try { manifest = JSON.parse(new TextDecoder().decode(manifestBytes.buffer)) as GamePackageManifest }
  finally { manifestBytes.release() }
  if (manifest?.version !== 1 || manifest.runtimeVersion !== GAME_PLAYER_VERSION
    || !/^sha256-[A-Za-z0-9+/]{43}=$/.test(manifest.contentIntegrity)
    || manifest.behavior?.programVersion !== GAME_BEHAVIOR_PROGRAM_VERSION
    || manifest.behavior.registryVersion !== GAME_BEHAVIOR_REGISTRY_VERSION
    || manifest.behavior.abiVersion !== GAME_BEHAVIOR_WASM_ABI) throw new Error('Unsupported Game package manifest.')
  if (manifest.behavior.wasmIntegrity !== GAME_BEHAVIOR_WASM_INTEGRITY) throw new Error('Game behavior WASM integrity check failed.')
  const reader = new BoundedBinaryReader({ maxBytes: GAME_PACKAGE_BYTES })
  const content = await reader.readResponse(await fetch('./game.json', { integrity: manifest.contentIntegrity }))
  try {
    const payload = JSON.parse(new TextDecoder().decode(content.buffer)) as GamePackageContent
    if (payload.version !== 1 || !Array.isArray(payload.visuals) || payload.visuals.length > GAME_PACKAGE_VISUAL_LIMIT
      || !Array.isArray(payload.audio) || payload.audio.length > 512
      || payload.audio.some(asset => asset?.type !== 'audio' || !asset.url.startsWith('data:'))) throw new Error('Invalid Game package content.')
    assertGameProject(payload.project)
    for (const item of payload.visuals) {
      const scene: unknown = item?.scene
      if (!isChoronoScene(scene, true) || scene.assets.some(asset => typeof asset?.url !== 'string' || !asset.url.startsWith('data:'))) {
        throw new Error('Invalid packaged Game composition.')
      }
    }
    const compositionSources = new Map(payload.visuals.map(item => [item.id, item.scene] as const))
    if (compositionSources.size !== payload.visuals.length) throw new Error('Duplicate Game composition.')
    const tileSources = resolveGameTileMapScenes(payload.project)
    if (compositionSources.size + tileSources.size > GAME_PACKAGE_VISUAL_LIMIT) throw new Error('Too many Game compositions.')
    for (const [id, scene] of Array.from(tileSources)) {
      if (compositionSources.has(id)) throw new Error(`Duplicate Game TileMap composition ${id}.`)
      compositionSources.set(id, scene)
    }
    const launch = resolveGameLaunch(payload.project, { gameId: payload.id })
    const { definitions, uiScreens } = payload.project
    const hudScreen = resolveGameHudForRun(launch.game.settings, uiScreens, compositionSources, definitions)
    const pauseScreen = resolveGamePauseScreenForRun(launch.game.settings?.pauseScreenId, uiScreens, compositionSources, definitions)
    const mainMenu = resolveGameMainMenuScreenForRun(launch.game.settings?.mainMenuScreenId, uiScreens, compositionSources, definitions)
    const loading = resolveGameLoadingScreenForRun(launch.game.settings?.loadingScreenId, uiScreens, compositionSources, definitions)
    const result = resolveGameResultScreenForRun(launch.game.settings?.resultScreenId, uiScreens, compositionSources, definitions)
    let reserved = 0
    if (hudScreen) reserved = gameUiScreenCanvasPixels(hudScreen, compositionSources, reserved, definitions)
    else {
      const hud = launch.game.settings?.hud
      const hudIssue = describeGameHudIssue(hud, compositionSources)
      if (hudIssue) throw new Error(hudIssue)
      if ((pauseScreen || mainMenu || loading || result) && hud?.compositionId) {
        reserved = gameVisualCanvasPixels(compositionSources.get(hud.compositionId)!, 'Health HUD')
      }
    }
    for (const screen of [pauseScreen, mainMenu, loading, result]) {
      if (screen) reserved = gameUiScreenCanvasPixels(screen, compositionSources, reserved, definitions)
    }
    const graphs = payload.project.behaviorGraphs ?? []
    if (!Array.isArray(payload.behaviorPrograms) || payload.behaviorPrograms.length !== graphs.length) {
      throw new Error('Invalid Game behavior program catalog.')
    }
    const programs = new Map(payload.behaviorPrograms.map((program, index) => {
      const graph = graphs[index]
      if (canonicalJson(program) !== canonicalJson(compileGameBehaviorProgram(graph))) {
        throw new Error(`${graph.id}: cooked behavior program does not match its source.`)
      }
      return [program.id, program] as const
    }))
    const engine = await loadGameBehaviorEngine(`./${GAME_BEHAVIOR_WASM_FILE}`).catch(cause => {
      throw new Error(`Could not load the verified Game behavior module. ${String(cause)}`)
    })
    const behavior: GameBehaviorExecutable = { engine, programs, compositionSources, createHandSampler: createGameHandPoseSampler,
      createAnimator: createGameActorAnimator, audioAssetIds: payload.audio.map(asset => asset.id) }
    return { content: payload, launch, compositionSources, behavior, hudScreen, pauseScreen, mainMenu, loading, result }
  } finally { content.release() }
}

interface PlayerPreparation {
  readonly cancellation: AbortController
  readonly cancel: () => void
  admit?: () => void
  presented: boolean
}

/** Bind DOM input and animation frames to the shared Game run. Blur or
 * backgrounding clears held input and resets the next wall-time origin. */
async function mountGame(): Promise<void> {
  const status = document.querySelector('#status') as HTMLParagraphElement
  const viewport = document.querySelector('#viewport') as HTMLCanvasElement
  const viewportFrame = document.querySelector('#viewport-frame') as HTMLDivElement
  const { content, behavior, launch: { game, level, display }, compositionSources, hudScreen, pauseScreen, mainMenu,
    loading: loadingScreen, result: resultScreen } = await readPackage()
  if (level.id !== content.entryLevelId) throw new Error('The packaged Game entry level is inconsistent.')
  const hud = hudScreen ? undefined : game.settings?.hud
  // TODO(Game Setup GS-3D-03–05): Select the spatial runtime and renderer from the verified package capability.
  const canvas = new WebGameCanvas(viewport, compositionSources, display, hud, hudScreen, pauseScreen, content.project.definitions)
  const meter = document.querySelector('#hud-health') as HTMLMeterElement
  const linkedHealth = hudScreen?.elements.some(element => element.visible && (element.kind === 'text' ? !!element.textBinding
    : element.kind === 'shape' ? !!element.fillBinding : element.kind === 'composition' && !!element.parameterBinding))
  const healthLabel = linkedHealth ? `${hudScreen!.name} health` : hud?.health.label
  if (healthLabel) meter.setAttribute('aria-label', healthLabel)
  /** Mirror the drawn value for assistive technology without taking focus. */
  const updateHealthMeter = (frame?: GameFrame) => {
    if (!healthLabel) return
    const health = gameHudHealth(frame)
    if (meter.hidden !== (health === undefined)) meter.hidden = health === undefined
    if (health !== undefined && meter.value !== health) meter.value = health
  }
  const report = (message: string) => { status.textContent = message }
  const run = new GameRun(content.project, content.id, {
    behavior,
    renderer: {
      load: frame => { canvas.load(frame); updateHealthMeter(frame) },
      draw: frame => { canvas.draw(frame); updateHealthMeter(frame) },
      clear: () => { canvas.dispose(); updateHealthMeter() },
    },
    createAudio: () => new GameAudioPlayback(content.audio),
    deferLevelTransition: true,
    report,
  })
  const start = document.querySelector('#start') as HTMLButtonElement
  const resume = document.querySelector('#continue') as HTMLButtonElement
  const save = document.querySelector('#save') as HTMLButtonElement
  const checkpointControls = document.querySelector('#checkpoint-controls') as HTMLDivElement
  const checkpointSlot = document.querySelector('#checkpoint-slot') as HTMLSelectElement
  const checkpointDetail = document.querySelector('#checkpoint-detail') as HTMLSpanElement
  const recoverCheckpoint = document.querySelector('#recover-checkpoint') as HTMLButtonElement
  const flowControls = document.querySelector('#flow-controls') as HTMLDivElement
  const cancelLoad = document.querySelector('#cancel-load') as HTMLButtonElement
  const retryGame = document.querySelector('#retry-game') as HTMLButtonElement
  const mainMenuButton = document.querySelector('#return-main-menu') as HTMLButtonElement
  const pause = document.querySelector('#pause-playback') as HTMLButtonElement
  const touchControls = document.querySelector('#touch-controls') as HTMLDivElement
  const jump = document.querySelector('#jump') as HTMLButtonElement
  const interact = document.querySelector('#interact') as HTMLButtonElement
  const touchPause = document.querySelector('#touch-pause') as HTMLButtonElement
  const help = document.querySelector('#help') as HTMLParagraphElement
  const moves = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-move]'))
  const inputTargets = new Set<EventTarget>([viewport, jump, interact, touchPause, ...moves])
  const heldDirections = new Map<number, { x: number; y: number }>()
  const lifetime = new AbortController()
  const options = { signal: lifetime.signal }
  const storage = window.isSecureContext ? createGameCheckpointStorage() : undefined
  const store = storage && new GameCheckpointStore(storage, { namespace: 'player', projectId: content.id, gameId: content.id }, content.project)
  const checkpoints = new GamePlayerCheckpointSlots(store, lifetime.signal, () => syncCheckpoints())
  const levelById = new Map(content.project.levels.map(item => [item.id, item] as const))
  let preparation: PlayerPreparation | undefined
  let handle: number | undefined, previous: number | undefined
  let activeFlowScreen: GameUiScreenV1 | undefined, flowTimeMs = 0
  let pauseTimeMs: number | undefined
  let pausedByBehavior = false
  let sideScroller: boolean | undefined
  let renderedState: typeof run.state | undefined
  let renderedPhase: string | undefined
  let wasPlayingBeforePageHide = false
  let worldInput = run.input
  const uiControls = new GameUiScreenControls(document.querySelector<HTMLElement>('#ui-screen-controls')!,
    () => viewport, action => { requestUiAction(action) }, false)
  const actionAvailability = () => ({ canContinue: !!checkpoints.snapshot && !checkpoints.busy,
    busy: !!preparation, canCancelLoad: !!preparation })
  const fullScreen = () => preparation ? loadingScreen : run.outcome ? resultScreen : run.state === 'ready' ? mainMenu : undefined
  const phase = () => preparation ? 'loading' : run.outcome ? 'result' : run.state === 'ready' ? 'menu' : 'world'
  /** Align native actions with the CSS extent used to paint the current screen. */
  const syncUiScreen = () => {
    const size = { width: viewport.clientWidth, height: viewport.clientHeight }
    const current = phase()
    const screen = fullScreen() ?? (current === 'world'
      ? pauseTimeMs !== undefined ? pauseScreen : run.state === 'playing' ? hudScreen : undefined : undefined)
    const gamepadAllowed = (run.input?.map ?? game.settings?.input)?.devices.gamepad ?? true
    const visibleActions = uiControls.update(screen, size, size, gamepadAllowed, actionAvailability())
    if (screen?.role === 'pause') pause.hidden = visibleActions
    cancelLoad.hidden = current !== 'loading' || visibleActions
    retryGame.hidden = current !== 'result' || visibleActions
    mainMenuButton.hidden = retryGame.hidden
    flowControls.hidden = cancelLoad.hidden && retryGame.hidden && mainMenuButton.hidden
  }
  /** Keep the native slot selection visible and keyboard reachable beside
   * the authored controls, with progress read from the verified record. */
  const syncCheckpoints = () => {
    const selected = checkpoints.snapshot ?? checkpoints.previousSnapshot
    const savedLevel = selected && levelById.get(selected.levelId)
    const savedSpawn = savedLevel?.spawns.find(item => item.id === selected?.spawnId)
    const detail = selected && savedLevel && savedSpawn
      ? `${savedLevel.name} · ${savedSpawn.name} · Tick ${selected.tick}${checkpoints.previousSnapshot ? ` · ${checkpoints.message}` : ''}`
      : checkpoints.message
    if (checkpointDetail.textContent !== detail) checkpointDetail.textContent = detail
    recoverCheckpoint.hidden = !checkpoints.previousSnapshot
    recoverCheckpoint.disabled = checkpoints.busy || !!preparation
    checkpointSlot.disabled = !!preparation || !checkpoints.canChangeSlot
    checkpointSlot.value = checkpoints.slot
    resume.hidden = !!mainMenu || !checkpoints.snapshot || phase() !== 'menu'
    resume.disabled = checkpoints.busy
    save.disabled = !run.canCheckpoint || !checkpoints.canSave || !!preparation
    if (phase() === 'menu' && mainMenu && !checkpoints.busy) report(checkpoints.message)
    syncUiScreen()
  }
  const screenResize = new ResizeObserver(syncUiScreen)
  screenResize.observe(viewport)
  document.querySelector('#title')!.textContent = game.name
  document.querySelector<HTMLElement>('#controls')!.hidden = false
  checkpointControls.hidden = !checkpoints.available
  for (const slot of GAME_CHECKPOINT_SLOTS) {
    const option = document.createElement('option')
    option.value = slot.id
    option.text = slot.label
    checkpointSlot.add(option)
  }
  /** Reconcile input when changing levels or restoring a checkpoint. Each
   * world owns its own bindings and starts without held buttons. */
  const syncControls = () => {
    if (run.input !== worldInput) {
      worldInput = run.input
      heldDirections.clear()
    }
    const canJump = worldInput?.supportsJump ?? (level.physics2d !== undefined)
    const state = run.state
    const current = phase()
    if (sideScroller === canJump && renderedState === state && renderedPhase === current) return
    const phaseChanged = renderedPhase !== current
    sideScroller = canJump
    renderedState = state
    renderedPhase = current
    const map = worldInput?.map ?? game.settings?.input
    const touch = gameTouchControls(map, canJump)
    const worldActive = current === 'world' && (state === 'playing' || state === 'paused')
    const playing = worldActive && state === 'playing'
    const authoredPause = pauseTimeMs !== undefined
    const focused = document.activeElement
    start.hidden = current !== 'menu' || !!mainMenu
    save.hidden = !worldActive
    help.hidden = !worldActive
    viewportFrame.hidden = current === 'menu' && !mainMenu
    viewport.hidden = viewportFrame.hidden
    pause.hidden = !worldActive || authoredPause || !map && !pausedByBehavior
    pause.textContent = playing ? 'Pause' : 'Resume'
    touchControls.hidden = !worldActive || authoredPause || !Object.values(touch).some(Boolean)
    jump.hidden = !touch.jump
    interact.hidden = !touch.interact
    touchPause.hidden = !touch.pause || pause.hidden
    touchPause.textContent = playing ? 'Menu' : 'Resume'
    touchPause.setAttribute('aria-label', playing ? 'Pause with touch' : 'Resume with touch')
    for (const button of [jump, interact, ...moves]) button.disabled = !playing
    for (const button of moves) button.hidden = !touch.movement || canJump && button.dataset.move?.startsWith('0,') === true
    if (focused instanceof HTMLButtonElement && inputTargets.has(focused) && (focused.hidden || focused.disabled)) viewport.focus()
    help.textContent = gameInputHelp(map, canJump)
    syncCheckpoints()
    if (phaseChanged && !cancelLoad.hidden) cancelLoad.focus({ preventScroll: true })
    if (phaseChanged && !retryGame.hidden) retryGame.focus({ preventScroll: true })
  }
  /** Match presentation to committed transport. The runtime can also freeze
   * between keyboard input and rendering when Visual Code requests Pause. */
  const presentFlowAction = (action: GameFlowTransportAction, fromBehavior = false) => {
    const focusFallback = fromBehavior && !pauseScreen && viewportFrame.contains(document.activeElement)
    pausedByBehavior = action === 'pause' && fromBehavior
    pauseTimeMs = action === 'pause' && pauseScreen ? 0 : undefined
    canvas.setPausePresentation(pauseTimeMs)
    if (run.frame) canvas.draw(run.frame)
    heldDirections.clear()
    previous = undefined
    syncControls()
    if (focusFallback) pause.focus({ preventScroll: true })
  }
  /** Route an authored or mapped action to the current run. */
  const requestFlowAction = (action: GameFlowTransportAction) => {
    if (phase() !== 'world' || !run.requestFlowAction(action)) return false
    presentFlowAction(action)
    return true
  }
  /** Route approved actions from authored controls and their native fallbacks. */
  const requestUiAction = (action: GameUiScreenAction) => {
    switch (action) {
      case 'startGame': begin(); break
      case 'continueGame': begin(true); break
      case 'retryGame': begin(false, true); break
      case 'mainMenu':
        if (run.outcome && !preparation) {
          run.stop()
          previous = undefined
          syncControls()
          if (mainMenu) void checkpoints.refresh()
          else { report('Ready. Select Start to play.'); start.focus() }
        }
        break
      case 'cancelLoad': cancelPreparation(); break
      default: requestFlowAction(action)
    }
  }
  /** Gameplay inputs request transport before presentation advances the clock. */
  const consumePause = () => {
    if (phase() !== 'world' || !run.input?.takePause(run.frame?.tick) || pauseTimeMs !== undefined) return false
    return requestFlowAction(run.state === 'paused' ? 'resume' : 'pause')
  }
  const schedulePresentation = () => {
    if (handle === undefined) handle = requestAnimationFrame(present)
  }
  /** Lock one candidate and give the Loading UI a visible paint before doing
   * world preparation. Until admission, cancel leaves the old world in place. */
  const showPreparing = (name: string, cancel: () => void): PlayerPreparation => {
    const pending = { cancellation: new AbortController(), presented: false, cancel }
    preparation = pending
    previous = undefined
    heldDirections.clear()
    run.input?.clear()
    syncControls()
    report(`Loading ${name}…`)
    schedulePresentation()
    return pending
  }
  /** Leave the loading phase. A cancelled or failed candidate republishes the
   * previously committed frame or menu without applying a simulation tick. */
  const settlePreparation = (pending: PlayerPreparation, admit?: () => void) => {
    if (preparation !== pending) return
    preparation = undefined
    pending.cancellation.abort()
    previous = undefined
    if (admit) admit()
    else {
      pending.cancel()
      if (run.frame && !run.outcome) canvas.draw(run.frame)
    }
    syncControls()
  }
  const cancelPreparation = () => {
    if (!preparation) return
    settlePreparation(preparation)
    if (run.outcome) report(run.outcome === 'won' ? 'Game completed.' : 'Game over.')
    else if (run.frame) report('Level loading cancelled.')
    else if (!mainMenu) report('Ready. Select Start to play.')
  }
  const present = (now: number) => {
    handle = undefined
    try {
      if (document.hidden) {
        previous = undefined
        schedulePresentation()
        return
      }
      const current = phase()
      const focused = document.activeElement
      const input = run.input
      const playing = current === 'world' && run.state === 'playing'
      if (current === 'world' && input && pauseTimeMs === undefined && (playing || input.map)) {
        const hasGameFocus = focused && (inputTargets.has(focused) || viewportFrame.contains(focused))
        pollGamepad(input, document.hasFocus() && hasGameFocus ? window.navigator : undefined, !playing)
      }
      if (!consumePause()) {
        const elapsed = previous === undefined ? 0 : now - previous
        const screen = fullScreen()
        if (screen !== activeFlowScreen) { activeFlowScreen = screen; flowTimeMs = 0 }
        if (screen) {
          flowTimeMs += Math.max(0, elapsed)
          canvas.drawFlowScreen(screen, flowTimeMs, actionAvailability(), current === 'result' ? run.frame : undefined)
        } else if (current === 'world') {
          if (pauseTimeMs !== undefined && run.frame) {
            pauseTimeMs += Math.max(0, elapsed)
            canvas.setPausePresentation(pauseTimeMs)
            canvas.draw(run.frame)
          } else {
            const flow = run.advance(elapsed)
            if (flow?.action === 'pause') presentFlowAction('pause', true)
            if (run.outcome) {
              heldDirections.clear()
              pauseTimeMs = undefined
              report(run.outcome === 'won' ? 'Game completed.' : 'Game over.')
            }
          }
        }
        previous = now
        if (preparation) {
          const pending = preparation
          if (pending.presented && pending.admit) settlePreparation(pending, pending.admit)
          else pending.presented = true
        } else if (run.pendingLevel) {
          const next = run.pendingLevel
          const pending = showPreparing(levelById.get(next.levelId)?.name ?? 'level', () => run.cancelLevelTransition())
          pending.admit = () => {
            run.completeLevelTransition()
            if (run.frame) canvas.draw(run.frame)
            viewport.focus({ preventScroll: true })
          }
        }
      }
      syncControls()
      if (phase() !== 'menu' || mainMenu) schedulePresentation()
    } catch (error) {
      if (preparation) settlePreparation(preparation)
      if (run.state === 'playing') run.pause()
      syncControls()
      report(String(error))
    }
  }
  /** Admit one startup action. Continue revalidates the chosen slot, while
   * Retry prepares the authored entry without dropping the previous Result. */
  const begin = (useCheckpoint = false, retry = false) => {
    if (preparation || (retry ? !run.outcome : run.state !== 'ready')
      || useCheckpoint && (!checkpoints.snapshot || checkpoints.busy)) return
    const admit = (snapshot?: GameCheckpointSnapshot) => {
      try {
        if (retry) run.retry()
        else run.load(snapshot)
        run.resume()
        previous = undefined
        syncControls()
        viewport.focus({ preventScroll: true })
        schedulePresentation()
      } catch (error) { syncControls(); report(String(error)) }
    }
    const pending = showPreparing(useCheckpoint ? levelById.get(checkpoints.snapshot!.levelId)?.name ?? 'checkpoint' : level.name, () => {})
    if (!useCheckpoint) {
      pending.admit = () => admit()
      return
    }
    const signal = AbortSignal.any([lifetime.signal, pending.cancellation.signal])
    void checkpoints.refresh(signal).then(() => {
      if (signal.aborted) return
      const snapshot = checkpoints.snapshot
      if (snapshot) pending.admit = () => admit(snapshot)
      else {
        settlePreparation(pending)
        report(checkpoints.message)
      }
    })
  }
  syncControls()
  report(mainMenu ? checkpoints.message : 'Ready. Select Start to play.')
  void checkpoints.refresh()
  if (mainMenu) schedulePresentation()
  start.addEventListener('click', () => begin(), options)
  resume.addEventListener('click', () => begin(true), options)
  cancelLoad.addEventListener('click', () => requestUiAction('cancelLoad'), options)
  retryGame.addEventListener('click', () => requestUiAction('retryGame'), options)
  mainMenuButton.addEventListener('click', () => requestUiAction('mainMenu'), options)
  checkpointSlot.addEventListener('change', () => { void checkpoints.select(checkpointSlot.value) }, options)
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !preparation) return
    event.preventDefault()
    if (!event.repeat) cancelPreparation()
  }, options)
  recoverCheckpoint.addEventListener('click', () => {
    void checkpoints.recover().then(message => { if (message) report(message) })
      .catch(error => { if (!lifetime.signal.aborted) report(String(error)) })
  }, options)
  pause.addEventListener('click', () => {
    requestFlowAction(run.state === 'playing' ? 'pause' : 'resume')
    if (run.state === 'playing') viewport.focus()
  }, options)
  touchPause.addEventListener('click', () => {
    run.input?.touchPause()
    consumePause()
  }, options)
  save.addEventListener('click', () => {
    const snapshot = run.checkpoint()
    if (!snapshot) return
    void checkpoints.save(snapshot).then(message => { if (message) report(message) })
      .catch(error => { if (!lifetime.signal.aborted) report(String(error)) })
  }, options)
  viewport.addEventListener('keydown', event => {
    const input = run.input
    if (phase() !== 'world' || pauseTimeMs !== undefined || !input || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey
      || run.state !== 'playing' && !input.acceptsPauseKey(event.code)) return
    if (!input.map && pauseScreen && event.key === 'Escape' && run.state === 'playing') {
      event.preventDefault()
      if (!event.repeat) requestFlowAction('pause')
      return
    }
    if (input.press(event.code, event.repeat)) {
      event.preventDefault()
      consumePause()
    }
  }, options)
  window.addEventListener('keyup', event => { run.input?.release(event.code) }, { ...options, capture: true })
  const releaseInput = () => { heldDirections.clear(); run.input?.clear() }
  inputTargets.forEach(target => target.addEventListener('blur', event => {
    const next = (event as FocusEvent).relatedTarget
    if (!next || !inputTargets.has(next)) releaseInput()
  }, options))
  window.addEventListener('blur', releaseInput, options)
  document.addEventListener('visibilitychange', () => { releaseInput(); previous = undefined }, options)
  /** Resolve held controls together so tapping Jump leaves movement held. */
  const setDirection = (id: number, direction?: { x: number; y: number }) => {
    if (direction) heldDirections.set(id, direction)
    else heldDirections.delete(id)
    if (phase() !== 'world' || run.state !== 'playing') return
    let x = 0, y = 0
    heldDirections.forEach(value => { x += value.x; y += value.y })
    run.input?.setTouchMove(Math.sign(x), Math.sign(y))
  }
  moves.forEach((button, index) => {
    const [x, y] = button.dataset.move!.split(',').map(Number)
    button.addEventListener('pointerdown', event => {
      if (phase() !== 'world' || run.state !== 'playing' || event.button !== 0) return
      event.preventDefault()
      button.setPointerCapture(event.pointerId)
      setDirection(event.pointerId, { x, y })
    }, options)
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => setDirection((event as PointerEvent).pointerId), options)
    }
    button.addEventListener('keydown', event => {
      if (phase() !== 'world' || run.state !== 'playing' || (event.key !== ' ' && event.key !== 'Enter')) return
      event.preventDefault()
      if (!event.repeat) setDirection(-1 - index, { x, y })
    }, options)
    button.addEventListener('keyup', event => {
      if (event.key === ' ' || event.key === 'Enter') setDirection(-1 - index)
    }, options)
    button.addEventListener('blur', () => setDirection(-1 - index), options)
  })
  const suppressRepeat = (event: KeyboardEvent) => {
    if (event.repeat && (event.key === ' ' || event.key === 'Enter')) event.preventDefault()
  }
  for (const button of [pause, jump, interact, touchPause]) button.addEventListener('keydown', suppressRepeat, options)
  jump.addEventListener('click', event => {
    if (phase() !== 'world' || run.state !== 'playing') return
    run.input?.touchJump()
    if (event.detail > 0) viewport.focus()
  }, options)
  interact.addEventListener('click', event => {
    if (phase() !== 'world' || run.state !== 'playing') return
    run.input?.touchInteract()
    if (event.detail > 0) viewport.focus()
  }, options)
  window.addEventListener('pagehide', event => {
    if (preparation) cancelPreparation()
    wasPlayingBeforePageHide = run.state === 'playing'
    if (wasPlayingBeforePageHide) run.pause()
    releaseInput()
    if (handle !== undefined) cancelAnimationFrame(handle)
    handle = undefined
    if (event.persisted) return
    screenResize.disconnect()
    uiControls.dispose()
    lifetime.abort()
    run.dispose()
    canvas.dispose()
    storage?.close()
  }, options)
  window.addEventListener('pageshow', event => {
    if (!event.persisted) return
    previous = undefined
    if (wasPlayingBeforePageHide && run.state === 'paused') run.resume()
    if (run.state === 'ready' && !mainMenu) return
    syncControls()
    schedulePresentation()
  }, options)
}

void mountGame().catch(error => { document.querySelector('#status')!.textContent = String(error) })
