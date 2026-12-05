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
import { resolveGameHudForRun, resolveGameMainMenuScreenForRun, resolveGamePauseScreenForRun, type GameUiScreenAction } from '../ui-screen'
import { GameRun, type GameFrame } from '../runtime'
import type { GameFlowTransportAction } from '../setup/gameFlowTransport'
import { resolveGameLaunch } from '../setup/gameLaunch'
import { GAME_PACKAGE_BYTES, GAME_PACKAGE_VISUAL_LIMIT, GAME_PLAYER_VERSION, type GamePackageContent, type GamePackageManifest } from './packageFormat'
import { GameCheckpointStore, IndexedDbGameCheckpointStorage, type GameCheckpointLoadResult, type GameCheckpointSnapshot } from '../save'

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
    const launch = resolveGameLaunch(payload.project, { gameId: payload.id })
    const { definitions, uiScreens } = payload.project
    const hudScreen = resolveGameHudForRun(launch.game.settings, uiScreens, compositionSources, definitions)
    const pauseScreen = resolveGamePauseScreenForRun(launch.game.settings?.pauseScreenId, uiScreens, compositionSources, definitions)
    const mainMenu = resolveGameMainMenuScreenForRun(launch.game.settings?.mainMenuScreenId, uiScreens, compositionSources, definitions)
    let reserved = 0
    if (hudScreen) reserved = gameUiScreenCanvasPixels(hudScreen, compositionSources, reserved, definitions)
    else {
      const hud = launch.game.settings?.hud
      const hudIssue = describeGameHudIssue(hud, compositionSources)
      if (hudIssue) throw new Error(hudIssue)
      if ((pauseScreen || mainMenu) && hud?.compositionId) reserved = gameVisualCanvasPixels(compositionSources.get(hud.compositionId)!, 'Health HUD')
    }
    if (pauseScreen) reserved = gameUiScreenCanvasPixels(pauseScreen, compositionSources, reserved, definitions)
    if (mainMenu) gameUiScreenCanvasPixels(mainMenu, compositionSources, reserved, definitions)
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
    return { content: payload, launch, compositionSources, behavior, hudScreen, pauseScreen, mainMenu }
  } finally { content.release() }
}

/** Bind DOM input and animation frames to the shared Game run. Blur or
 * backgrounding clears held input and resets the next wall-time origin. */
async function mountGame(): Promise<void> {
  const status = document.querySelector('#status') as HTMLParagraphElement
  const viewport = document.querySelector('#viewport') as HTMLCanvasElement
  const viewportFrame = document.querySelector('#viewport-frame') as HTMLDivElement
  const { content, behavior, launch: { game, level, display }, compositionSources, hudScreen, pauseScreen, mainMenu } = await readPackage()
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
    report,
  })
  const start = document.querySelector('#start') as HTMLButtonElement
  const resume = document.querySelector('#continue') as HTMLButtonElement
  const save = document.querySelector('#save') as HTMLButtonElement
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
  const storage = window.isSecureContext && window.indexedDB ? new IndexedDbGameCheckpointStorage(window.indexedDB) : undefined
  const checkpoints = storage ? new GameCheckpointStore(storage, { namespace: 'player', projectId: content.id, gameId: content.id }, content.project) : undefined
  let generation = 0
  let checkpoint: GameCheckpointSnapshot | undefined
  let checking = !!checkpoints
  let starting = false
  let saving = false
  let handle = 0, previous: number | undefined
  let mainMenuTimeMs = 0
  let pauseTimeMs: number | undefined
  let pausedByBehavior = false
  let sideScroller: boolean | undefined
  let renderedState: typeof run.state | undefined
  let wasPlayingBeforePageHide = false
  let worldInput = run.input
  const uiControls = new GameUiScreenControls(document.querySelector<HTMLElement>('#ui-screen-controls')!,
    () => viewport, action => { requestUiAction(action) })
  const actionAvailability = () => ({ canContinue: !!checkpoint, busy: starting })
  /** Align native actions with the CSS extent used to paint the current screen. */
  const syncUiScreen = () => {
    const size = { width: viewport.clientWidth, height: viewport.clientHeight }
    const screen = run.state === 'ready' ? mainMenu : pauseTimeMs !== undefined ? pauseScreen : run.state === 'playing' ? hudScreen : undefined
    const gamepadAllowed = (run.input?.map ?? game.settings?.input)?.devices.gamepad ?? true
    const visibleActions = uiControls.update(screen, size, size, gamepadAllowed, actionAvailability())
    if (screen?.role === 'pause') pause.hidden = visibleActions
  }
  const screenResize = new ResizeObserver(syncUiScreen)
  screenResize.observe(viewport)
  document.querySelector('#title')!.textContent = game.name
  document.querySelector<HTMLElement>('#controls')!.hidden = false
  start.hidden = !!mainMenu
  help.hidden = !!mainMenu
  save.hidden = !!mainMenu
  if (mainMenu) {
    viewportFrame.hidden = false
    viewport.hidden = false
    canvas.drawMainMenu(mainMenu, mainMenuTimeMs, actionAvailability())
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
    if (sideScroller === canJump && renderedState === state) return
    sideScroller = canJump
    renderedState = state
    const map = worldInput?.map ?? game.settings?.input
    const touch = gameTouchControls(map, canJump)
    const playing = state === 'playing'
    const authoredPause = pauseTimeMs !== undefined
    const authoredMenu = state === 'ready' && !!mainMenu
    const focused = document.activeElement
    pause.hidden = authoredPause || !map && !pausedByBehavior || state === 'ready' || state === 'disposed'
    pause.textContent = playing ? 'Pause' : 'Resume'
    touchControls.hidden = authoredMenu || authoredPause || !Object.values(touch).some(Boolean)
    jump.hidden = !touch.jump
    interact.hidden = !touch.interact
    touchPause.hidden = !touch.pause || pause.hidden
    touchPause.textContent = playing ? 'Menu' : 'Resume'
    touchPause.setAttribute('aria-label', playing ? 'Pause with touch' : 'Resume with touch')
    for (const button of [jump, interact, ...moves]) button.disabled = !playing
    for (const button of moves) button.hidden = !touch.movement || canJump && button.dataset.move?.startsWith('0,') === true
    if (focused instanceof HTMLButtonElement && inputTargets.has(focused) && (focused.hidden || focused.disabled)) viewport.focus()
    help.textContent = gameInputHelp(map, canJump)
    syncUiScreen()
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
    if (!run.requestFlowAction(action)) return false
    presentFlowAction(action)
    return true
  }
  /** Startup actions can run before GameRun owns a world. Pause and Resume
   * keep using the loaded-world transport. */
  const requestUiAction = (action: GameUiScreenAction) => {
    if (action === 'startGame' || action === 'continueGame') {
      void begin(action === 'continueGame')
    } else requestFlowAction(action)
  }
  /** Gameplay inputs request transport before presentation advances the clock. */
  const consumePause = () => {
    if (!run.input?.takePause(run.frame?.tick) || pauseTimeMs !== undefined) return false
    return requestFlowAction(run.state === 'paused' ? 'resume' : 'pause')
  }
  /** Refresh availability from verified storage, keeping the observed slot
   * generation for checkpoint save CAS. Failed reads clear stale availability. */
  const refreshCheckpoint = async () => {
    if (!checkpoints) return
    checking = true
    try {
      const value = await checkpoints.load('main', lifetime.signal)
      if (lifetime.signal.aborted) return
      generation = value.generation
      checkpoint = value.status === 'ready' || value.status === 'recovered' ? value.snapshot : undefined
      resume.hidden = !!mainMenu || !checkpoint
      if (mainMenu && run.state === 'ready') report(checkpointMessage(value.status))
    } catch (error) {
      if (lifetime.signal.aborted) return
      checkpoint = undefined
      resume.hidden = true
      if (run.state === 'ready') report(mainMenu ? 'Saved game storage is unavailable.' : String(error))
    } finally {
      checking = false
      if (!lifetime.signal.aborted) syncUiScreen()
    }
  }
  const present = (now: number) => {
    try {
      if (document.hidden) {
        previous = undefined
        handle = requestAnimationFrame(present)
        return
      }
      const focused = document.activeElement
      const input = run.input
      const playing = run.state === 'playing'
      if (input && pauseTimeMs === undefined && (playing || input.map)) {
        const hasGameFocus = focused && (inputTargets.has(focused) || viewportFrame.contains(focused))
        pollGamepad(input, document.hasFocus() && hasGameFocus ? window.navigator : undefined, !playing)
      }
      if (!consumePause()) {
        const elapsed = previous === undefined ? 0 : now - previous
        if (mainMenu && run.state === 'ready') {
          mainMenuTimeMs += Math.max(0, elapsed)
          canvas.drawMainMenu(mainMenu, mainMenuTimeMs, actionAvailability())
        } else if (pauseTimeMs !== undefined && run.frame) {
          pauseTimeMs += Math.max(0, elapsed)
          canvas.setPausePresentation(pauseTimeMs)
          canvas.draw(run.frame)
        } else {
          const flow = run.advance(elapsed)
          if (flow) presentFlowAction(flow.action, true)
        }
        previous = now
      }
      syncControls()
      save.disabled = !checkpoints || checking || saving || !run.canCheckpoint
      handle = requestAnimationFrame(present)
    } catch (error) {
      if (run.state === 'playing') run.pause()
      syncControls()
      report(String(error))
    }
  }
  /** Admit one startup action. Continue revalidates the checkpoint in storage
   * before creating a world, including changes since the first menu read. */
  const begin = async (useCheckpoint = false) => {
    if (run.state !== 'ready' || starting || useCheckpoint && (!checkpoint || checking)) return
    starting = true
    if (useCheckpoint) syncUiScreen()
    try {
      if (useCheckpoint) {
        await refreshCheckpoint()
        if (!checkpoint || lifetime.signal.aborted) return
      }
      run.load(useCheckpoint ? checkpoint : undefined)
      run.resume()
      viewport.hidden = false
      viewportFrame.hidden = false
      help.hidden = false
      save.hidden = false
      previous = undefined
      syncControls()
      viewport.focus()
      start.disabled = true
      resume.disabled = true
      if (!mainMenu) handle = requestAnimationFrame(present)
    } catch (error) { report(String(error)) }
    finally {
      starting = false
      if (!lifetime.signal.aborted) syncUiScreen()
    }
  }
  syncControls()
  report(mainMenu ? checkpoints ? 'Checking for a saved game…' : 'Saved game storage is unavailable.' : 'Ready. Select Start to play.')
  void refreshCheckpoint()
  if (mainMenu) handle = requestAnimationFrame(present)
  start.addEventListener('click', () => { void begin() }, options)
  resume.addEventListener('click', () => { void begin(true) }, options)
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
    if (!snapshot || !checkpoints || saving) return
    saving = true
    void checkpoints.save('main', snapshot, generation, lifetime.signal).then(result => {
      if (result.status === 'saved') generation = result.generation
      report(result.status === 'saved' ? 'Checkpoint saved.' : `Checkpoint ${result.status}.`)
    }).catch(error => { if (!lifetime.signal.aborted) report(String(error)) }).finally(() => { saving = false })
  }, options)
  viewport.addEventListener('keydown', event => {
    const input = run.input
    if (pauseTimeMs !== undefined || !input || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey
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
    if (run.state !== 'playing') return
    let x = 0, y = 0
    heldDirections.forEach(value => { x += value.x; y += value.y })
    run.input?.setTouchMove(Math.sign(x), Math.sign(y))
  }
  moves.forEach((button, index) => {
    const [x, y] = button.dataset.move!.split(',').map(Number)
    button.addEventListener('pointerdown', event => {
      if (run.state !== 'playing' || event.button !== 0) return
      event.preventDefault()
      button.setPointerCapture(event.pointerId)
      setDirection(event.pointerId, { x, y })
    }, options)
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => setDirection((event as PointerEvent).pointerId), options)
    }
    button.addEventListener('keydown', event => {
      if (run.state !== 'playing' || (event.key !== ' ' && event.key !== 'Enter')) return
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
    if (run.state !== 'playing') return
    run.input?.touchJump()
    if (event.detail > 0) viewport.focus()
  }, options)
  interact.addEventListener('click', event => {
    if (run.state !== 'playing') return
    run.input?.touchInteract()
    if (event.detail > 0) viewport.focus()
  }, options)
  window.addEventListener('pagehide', event => {
    wasPlayingBeforePageHide = run.state === 'playing'
    if (wasPlayingBeforePageHide) run.pause()
    releaseInput()
    cancelAnimationFrame(handle)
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
    handle = requestAnimationFrame(present)
  }, options)
}

/** Describe checkpoint admission while the authored Main Menu is visible. */
function checkpointMessage(status: GameCheckpointLoadResult['status']): string {
  switch (status) {
    case 'ready': return 'Continue is available.'
    case 'recovered': return 'Continue is available from the last verified save.'
    case 'empty': return 'No saved game.'
    case 'corrupt': return 'The saved game is damaged.'
    case 'incompatible': return 'The saved game no longer matches this project.'
    case 'unsupported': return 'The saved game requires a newer player.'
  }
}

void mountGame().catch(error => { document.querySelector('#status')!.textContent = String(error) })
