import { BoundedBinaryReader } from '../../resources/io'
import { isChoronoScene } from '../../format/scene/sceneRecognition'
import { assertGameProject } from '../validation'
import { WebGameCanvas } from '../render/WebGameCanvas'
import { resolveGameLaunch } from '../setup/gameLaunch'
import { GAME_PACKAGE_BYTES, GAME_PLAYER_VERSION, type GamePackageContent, type GamePackageManifest } from './packageFormat'
import { GameCheckpointStore, IndexedDbGameCheckpointStorage, type GameCheckpointSnapshot } from '../save'
import { WebGameRun } from './WebGameRun'

/** Read and integrity-check the package through relative, bounded inputs. */
async function readPackage(): Promise<GamePackageContent> {
  const manifestReader = new BoundedBinaryReader({ maxBytes: 4096 })
  const manifestBytes = await manifestReader.readResponse(await fetch('./manifest.json'))
  let manifest: GamePackageManifest
  try { manifest = JSON.parse(new TextDecoder().decode(manifestBytes.buffer)) as GamePackageManifest }
  finally { manifestBytes.release() }
  if (manifest.version !== 1 || manifest.runtimeVersion !== GAME_PLAYER_VERSION
    || !/^sha256-[A-Za-z0-9+/]{43}=$/.test(manifest.contentIntegrity)) throw new Error('Unsupported Game package manifest.')
  const reader = new BoundedBinaryReader({ maxBytes: GAME_PACKAGE_BYTES })
  const content = await reader.readResponse(await fetch('./game.json', { integrity: manifest.contentIntegrity }))
  try {
    const payload = JSON.parse(new TextDecoder().decode(content.buffer)) as GamePackageContent
    if (payload.version !== 1 || !Array.isArray(payload.visuals) || payload.visuals.length > 128
      || !Array.isArray(payload.audio) || payload.audio.length > 512
      || payload.audio.some(asset => asset?.type !== 'audio' || !asset.url.startsWith('data:'))) throw new Error('Invalid Game package content.')
    assertGameProject(payload.project)
    for (const item of payload.visuals) {
      const scene: unknown = item?.scene
      if (!isChoronoScene(scene, true) || scene.assets.some(asset => typeof asset?.url !== 'string' || !asset.url.startsWith('data:'))) {
        throw new Error('Invalid packaged Game composition.')
      }
    }
    if (new Set(payload.visuals.map(item => item.id)).size !== payload.visuals.length) throw new Error('Duplicate Game composition.')
    return payload
  } finally { content.release() }
}

/** Bind DOM input and animation frames to the shared GameSession. Blur or
 * backgrounding clears held input and resets the next wall-time origin. */
async function mountGame(): Promise<void> {
  const status = document.querySelector('#status') as HTMLParagraphElement
  const viewport = document.querySelector('#viewport') as HTMLCanvasElement
  const content = await readPackage()
  const { game, level, display } = resolveGameLaunch(content.project, { gameId: content.id })
  if (level.id !== content.entryLevelId) throw new Error('The packaged Game entry level is inconsistent.')
  // TODO(Game Setup GS-3D-03–05): Select the spatial runtime and renderer from the verified package capability.
  const canvas = new WebGameCanvas(viewport, new Map(content.visuals.map(item => [item.id, item.scene])), display)
  const report = (message: string) => { status.textContent = message }
  const run = new WebGameRun(content, canvas, report)
  const start = document.querySelector('#start') as HTMLButtonElement
  const resume = document.querySelector('#continue') as HTMLButtonElement
  const save = document.querySelector('#save') as HTMLButtonElement
  const lifetime = new AbortController()
  const options = { signal: lifetime.signal }
  const storage = window.isSecureContext && window.indexedDB ? new IndexedDbGameCheckpointStorage(window.indexedDB) : undefined
  const checkpoints = storage ? new GameCheckpointStore(storage, { namespace: 'player', projectId: content.id, gameId: content.id }, content.project) : undefined
  let generation = 0
  let checkpoint: GameCheckpointSnapshot | undefined
  let saving = false
  let handle = 0, previous: number | undefined
  document.querySelector('#title')!.textContent = game.name
  document.querySelector<HTMLElement>('#controls')!.hidden = false
  document.querySelector<HTMLElement>('#help')!.hidden = false
  report('Ready. Select Start to play.')
  if (checkpoints) void checkpoints.load('main', lifetime.signal).then(value => {
    generation = value.generation
    if (value.status === 'ready' || value.status === 'recovered') {
      checkpoint = value.snapshot
      resume.hidden = false
    }
  }).catch(error => { if (!lifetime.signal.aborted) report(String(error)) })
  const present = (now: number) => {
    try {
      if (document.hidden) {
        previous = undefined
        handle = requestAnimationFrame(present)
        return
      }
      run.advance(previous === undefined ? 0 : now - previous)
      previous = now
      save.disabled = !checkpoints || saving || !run.canCheckpoint
      handle = requestAnimationFrame(present)
    } catch (error) {
      run.session?.pause()
      report(String(error))
    }
  }
  const begin = (snapshot?: GameCheckpointSnapshot) => {
    try {
      run.start(snapshot)
      viewport.hidden = false
      viewport.focus()
      start.disabled = true
      resume.disabled = true
      handle = requestAnimationFrame(present)
    } catch (error) { report(String(error)) }
  }
  start.addEventListener('click', () => begin(), options)
  resume.addEventListener('click', () => { if (checkpoint) begin(checkpoint) }, options)
  save.addEventListener('click', () => {
    const snapshot = run.checkpoint()
    if (!snapshot || !checkpoints || saving) return
    saving = true
    void checkpoints.save('main', snapshot, generation, lifetime.signal).then(result => {
      if (result.status === 'saved') generation = result.generation
      report(result.status === 'saved' ? 'Checkpoint saved.' : `Checkpoint ${result.status}.`)
    }).catch(error => { if (!lifetime.signal.aborted) report(String(error)) }).finally(() => { saving = false })
  }, options)
  viewport.addEventListener('keydown', event => { if (run.session?.input.press(event.code)) event.preventDefault() }, options)
  window.addEventListener('keyup', event => { run.session?.input.release(event.code) }, options)
  viewport.addEventListener('blur', () => run.session?.input.clear(), options)
  window.addEventListener('blur', () => run.session?.input.clear(), options)
  document.addEventListener('visibilitychange', () => { run.session?.input.clear(); previous = undefined }, options)
  for (const button of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-move]'))) {
    const [x, y] = button.dataset.move!.split(',').map(Number)
    button.addEventListener('pointerdown', event => {
      if (!start.disabled) return
      event.preventDefault()
      button.setPointerCapture(event.pointerId)
      run.session?.input.setTouchMove(x, y)
    }, options)
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, () => run.session?.input.setTouchMove(0, 0), options)
    }
  }
  document.querySelector('#interact')!.addEventListener('click', () => {
    if (start.disabled) run.session?.input.pressInteract()
    viewport.focus()
  }, options)
  window.addEventListener('pagehide', event => {
    run.session?.pause()
    cancelAnimationFrame(handle)
    if (event.persisted) return
    lifetime.abort()
    run.dispose()
    storage?.close()
  }, options)
  window.addEventListener('pageshow', event => {
    if (!event.persisted || !start.disabled) return
    previous = undefined
    run.session?.play()
    handle = requestAnimationFrame(present)
  }, options)
}

void mountGame().catch(error => { document.querySelector('#status')!.textContent = String(error) })
