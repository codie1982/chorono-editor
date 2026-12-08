import type { ChronoScene } from '../../types'
import { resolveGameHudLayout, type GameHudSourceV1 } from '../hud/gameHud'
import {
  gameHudColors, gameHudFont, gameHudFontWeight, gameHudHealth, gameHudHealthDisplay, gameHudPanelMetrics, gameHudTimeMs,
} from '../hud/gameHudPresentation'
import type { GameFrame } from '../runtime'
import { DEFAULT_GAME_SETTINGS, type GameDisplaySettings } from '../setup/gameSettings'
import type { EntityDefinition } from '../types'
import { isGameTileMapVisualId } from '../tilemap/tileMapWorld'
import { sampleGameUiScreenValues, type GameUiScreenActionAvailability, type GameUiScreenV1 } from '../ui-screen'
import { gameActorFallbackAppearance } from './gameActorFallbackAppearance'
import { gameCamera2DWorldToDesign } from './gameCamera2D'
import { gameDisplayTransform } from './gameDisplayTransform'
import { drawGamePointLights, sampleGamePointLights } from './gamePointLights'
import { drawGameShape2D } from './gameShape2D'
import { createGameVisualPlayback } from './GameVisualPlayback'
import { prepareGameLayerArtwork } from './gameLayerVisual'
import { GameUiScreenPainter, gameUiScreenCanvasPixels } from './GameUiScreenPainter'
import { gameVisualCanvasPixels } from './gameVisualBudget'
import { interpolateGameActorPose } from './interpolateGameActorPose'
import { sampleGameCamera2D } from './sampleGameCamera2D'
import type { GameLevelHud } from '../ui-screen/hudComposition'

interface CompositionVisual {
  canvas: HTMLCanvasElement
  playback: ReturnType<typeof createGameVisualPlayback>
  centerX: number
  centerY: number
}

interface ActorVisual extends CompositionVisual {
  tick: number
}

type DisplaySize = Readonly<{ width: number; height: number }>

/** Present fixed-step Game snapshots on a borrowed 2D canvas. Replace world
 * visuals and any changed HUD together at Level admission. */
export class WebGameCanvas {
  private readonly context: CanvasRenderingContext2D
  private readonly players = new Map<string, ActorVisual>()
  private hudVisual?: CompositionVisual & { timeMs: number }
  private uiPainter?: GameUiScreenPainter
  private pausePainter?: GameUiScreenPainter
  private flowPainter?: { readonly id: string; readonly painter: GameUiScreenPainter }
  private pauseTimeMs?: number
  private lastFrame?: GameFrame

  constructor(private readonly canvas: HTMLCanvasElement, private readonly sources: ReadonlyMap<string, ChronoScene>,
    private readonly display?: GameDisplaySettings, private hud?: GameHudSourceV1,
    private hudScreen?: GameUiScreenV1, private readonly pauseScreen?: GameUiScreenV1,
    private readonly definitions?: readonly EntityDefinition[]) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('A 2D game canvas is unavailable.')
    this.context = context
  }

  /** Replace the visual set as one operation. A failed visual leaves the previous
   * world drawable and releases any resources prepared for the candidate. */
  load(frame: GameFrame, hud: GameLevelHud = { legacy: this.hud, screen: this.hudScreen }): void {
    const candidate = new Map<string, ActorVisual>()
    let hudVisual = hud.legacy === this.hud ? this.hudVisual : undefined
    let uiPainter = hud.screen === this.hudScreen ? this.uiPainter : undefined
    let pausePainter = this.pausePainter
    let pixels = (hudVisual ? hudVisual.canvas.width * hudVisual.canvas.height : uiPainter?.pixels ?? 0)
      + (pausePainter?.pixels ?? 0) + (this.flowPainter?.painter.pixels ?? 0)
    const prepare = (id: string, owner: string, sourceLayerId?: string): CompositionVisual => {
      const scene = this.sources.get(id)
      if (!scene) throw new Error(`Missing composition for ${owner}.`)
      const { width, height } = scene.composition
      pixels = gameVisualCanvasPixels(scene, owner, pixels)
      const canvas = this.canvas.ownerDocument.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const artwork = sourceLayerId ? prepareGameLayerArtwork(scene, sourceLayerId) : undefined
      const repaint = isGameTileMapVisualId(id) ? () => { if (this.lastFrame && !this.flowPainter) this.draw(this.lastFrame) } : undefined
      return { canvas, playback: createGameVisualPlayback(canvas, artwork?.scene ?? scene, repaint),
        centerX: artwork?.centerX ?? width / 2, centerY: artwork?.centerY ?? height / 2 }
    }
    try {
      if (!uiPainter && hud.screen) {
        pixels = gameUiScreenCanvasPixels(hud.screen, this.sources, pixels, this.definitions)
        uiPainter = new GameUiScreenPainter(hud.screen, this.sources, this.canvas.ownerDocument, () => {
          if (this.lastFrame) this.draw(this.lastFrame)
        }, this.definitions)
      }
      if (!hudVisual && hud.legacy?.compositionId) hudVisual = { ...prepare(hud.legacy.compositionId, 'the Health HUD'), timeMs: -1 }
      if (!pausePainter && this.pauseScreen) {
        pixels = gameUiScreenCanvasPixels(this.pauseScreen, this.sources, pixels, this.definitions)
        pausePainter = new GameUiScreenPainter(this.pauseScreen, this.sources, this.canvas.ownerDocument, () => {
          if (this.pauseTimeMs !== undefined && this.lastFrame) this.draw(this.lastFrame)
        }, this.definitions)
      }
      for (const actor of frame.actors) {
        if (!actor.compositionId) continue
        candidate.set(actor.id, { ...prepare(actor.compositionId, actor.name, actor.sourceLayerId), tick: -1 })
      }
    } catch (error) {
      candidate.forEach(visual => visual.playback.dispose())
      if (hudVisual !== this.hudVisual) hudVisual?.playback.dispose()
      if (uiPainter !== this.uiPainter) uiPainter?.dispose()
      if (pausePainter !== this.pausePainter) pausePainter?.dispose()
      throw error
    }
    this.releaseWorldVisuals()
    this.releaseFlowVisuals()
    candidate.forEach((visual, id) => this.players.set(id, visual))
    if (hudVisual !== this.hudVisual) this.hudVisual?.playback.dispose()
    if (uiPainter !== this.uiPainter) this.uiPainter?.dispose()
    this.hud = hud.legacy
    this.hudScreen = hud.screen
    this.hudVisual = hudVisual
    this.uiPainter = uiPainter
    this.pausePainter = pausePainter
    this.lastFrame = undefined
    if (this.hudScreen) this.canvas.dataset.gameUiScreen = this.hudScreen.id
    else delete this.canvas.dataset.gameUiScreen
    this.canvas.dataset.gameLevelProfile = frame.profile
    const display = this.frameDisplay(frame)
    if (display) this.canvas.dataset.gameDisplay = display.scaling
    else {
      delete this.canvas.dataset.gameDisplay
      this.resizeBacking(frame, 1)
    }
  }

  /** Select the Pause layer and its UI-only time independently of simulation. */
  setPausePresentation(timeMs?: number): void {
    this.pauseTimeMs = timeMs
  }

  /** Paint a pinned full-screen Flow surface on its UI clock. A Result can
   * read the completed frame while Loading and Main Menu draw without it. */
  drawFlowScreen(screen: GameUiScreenV1, timeMs: number, availability: GameUiScreenActionAvailability, frame?: GameFrame): void {
    if (this.flowPainter?.id !== screen.id) {
      this.releaseFlowVisuals()
      this.flowPainter = { id: screen.id,
        painter: new GameUiScreenPainter(screen, this.sources, this.canvas.ownerDocument, undefined, this.definitions) }
    }
    this.canvas.dataset.gameDisplay = screen.display.scaling
    this.canvas.dataset.gameUiScreen = screen.id
    const device = { width: this.canvas.clientWidth, height: this.canvas.clientHeight }
    if (!device.width || !device.height) return
    this.resizeBacking(device, this.canvas.ownerDocument.defaultView?.devicePixelRatio || 1)
    const ctx = this.context
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#10151e'
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
    this.flowPainter.painter.draw(ctx, device, this.canvas, frame, timeMs, availability)
  }

  /** Retain the legacy linear canvas for camera-free 2D releases. Authored
   * 2.5D always projects into a design frame, including its automatic camera. */
  private frameDisplay(frame: GameFrame): GameDisplaySettings | undefined {
    if (frame.cameraDesign) return { ...frame.cameraDesign, scaling: this.display?.scaling ?? DEFAULT_GAME_SETTINGS.display.scaling }
    if (!this.display && (this.hud || this.hudScreen || this.pauseScreen)) return { width: frame.width, height: frame.height, scaling: 'fit' }
    return this.display ?? (frame.camera2d || frame.profile === '2.5d' ? DEFAULT_GAME_SETTINGS.display : undefined)
  }

  /** Fit the canvas backing into the existing pixel budget. Authored Integer
   * scaling is evaluated in CSS pixels, independently of backing downsampling. */
  private resizeBacking(size: Readonly<{ width: number; height: number }>, pixelRatio: number): void {
    const scale = Math.min(pixelRatio, 1600 / size.width, 900 / size.height)
    const width = Math.max(1, Math.round(size.width * scale))
    const height = Math.max(1, Math.round(size.height * scale))
    if (this.canvas.width !== width) this.canvas.width = width
    if (this.canvas.height !== height) this.canvas.height = height
  }

  /** Set device scaling and the design clip. The caller restores the saved
   * context after both the camera world and screen-space HUD are drawn. */
  private frameTransform(frame: GameFrame, display: GameDisplaySettings | undefined, deviceSize: DisplaySize): boolean {
    const ctx = this.context
    if (!display) {
      ctx.save()
      ctx.setTransform(this.canvas.width / frame.width, 0, 0, this.canvas.height / frame.height, 0, 0)
      return true
    }
    const { width, height } = deviceSize
    if (!width || !height) return false
    this.resizeBacking({ width, height }, this.canvas.ownerDocument.defaultView?.devicePixelRatio || 1)
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.fillStyle = '#10151e'
    ctx.fillRect(0, 0, this.canvas.width, this.canvas.height)
    const device = gameDisplayTransform(display, { width, height }, display.scaling)
    const x = this.canvas.width / width, y = this.canvas.height / height
    ctx.save()
    ctx.setTransform(device.a * x, 0, 0, device.d * y, device.e * x, device.f * y)
    ctx.beginPath()
    ctx.rect(0, 0, display.width, display.height)
    ctx.clip()
    ctx.fillStyle = '#171f2d'
    ctx.fillRect(0, 0, display.width, display.height)
    return true
  }

  /** Draw the interpolated world and legacy HUD in their design clip, then
   * composite the authored UI Screen through its own device transform. */
  draw(frame: GameFrame): void {
    const ctx = this.context
    const display = this.frameDisplay(frame)
    if (this.flowPainter) {
      this.releaseFlowVisuals()
      if (this.hudScreen) this.canvas.dataset.gameUiScreen = this.hudScreen.id
      else delete this.canvas.dataset.gameUiScreen
      if (display) this.canvas.dataset.gameDisplay = display.scaling
      else delete this.canvas.dataset.gameDisplay
    }
    const deviceSize = { width: this.canvas.clientWidth, height: this.canvas.clientHeight }
    if (!this.frameTransform(frame, display, deviceSize)) return
    try {
      ctx.save()
      try {
        if (display) gameCamera2DWorldToDesign(frame, display, sampleGameCamera2D(frame)).applyToCanvas(ctx)
        this.drawWorld(frame)
        drawGamePointLights(ctx, sampleGamePointLights(frame.actors, frame.previousActors, frame.alpha))
      } finally { ctx.restore() }
      if (display) this.drawHud(frame, display, deviceSize)
    } finally { ctx.restore() }
    this.lastFrame = frame
    this.canvas.dataset.gameTick = String(frame.tick)
    const player = frame.actors.find(actor => actor.isPlayer)
    if (player) {
      this.canvas.dataset.gamePlayerX = String(player.x)
      this.canvas.dataset.gamePlayerY = String(player.y)
    } else {
      delete this.canvas.dataset.gamePlayerX
      delete this.canvas.dataset.gamePlayerY
    }
    if (this.uiPainter) {
      this.uiPainter.draw(ctx, deviceSize, this.canvas, frame)
      const { health } = sampleGameUiScreenValues(frame)
      if (health === undefined) delete this.canvas.dataset.gameUiHealth
      else if (this.canvas.dataset.gameUiHealth !== String(health)) this.canvas.dataset.gameUiHealth = String(health)
    }
    if (this.pauseTimeMs !== undefined) this.pausePainter?.draw(ctx, deviceSize, this.canvas, frame, this.pauseTimeMs)
  }

  /** The actors share the world transform and their own composition players. */
  private drawWorld(frame: GameFrame): void {
    const ctx = this.context
    ctx.fillStyle = '#171f2d'
    ctx.fillRect(0, 0, frame.width, frame.height)
    frame.actors.forEach((actor, index) => {
      if (actor.hidden) return
      const { x, y, rotation: poseRotation } = interpolateGameActorPose(actor, frame.previousActors[index], frame.alpha)
      const visual = this.players.get(actor.id)
      const fallback = actor.shape || visual ? undefined : gameActorFallbackAppearance(actor)
      if (!actor.shape && !visual && !fallback) return
      ctx.save()
      ctx.translate(x, y)
      if (visual || actor.shape) {
        ctx.rotate((poseRotation + (actor.doorAngleDegrees ?? 0)) * Math.PI / 180)
        ctx.scale(actor.scaleX, actor.scaleY)
      }
      if (actor.shape) {
        drawGameShape2D(ctx, actor.shape)
      } else if (visual) {
        const tileMap = isGameTileMapVisualId(actor.id)
        if (visual.tick < 0 || (!tileMap && visual.tick !== frame.tick)) {
          if (actor.animation) visual.playback.renderSample(actor.animation)
          else visual.playback.sample(frame.tick * 1000 / 60)
          visual.tick = frame.tick
        }
        if (tileMap) ctx.imageSmoothingEnabled = false
        ctx.drawImage(visual.canvas, -visual.centerX, -visual.centerY)
      } else if (fallback) {
        const { width, height, fill, stroke, rotation } = fallback
        if (rotation) ctx.rotate(rotation * Math.PI / 180)
        ctx.fillStyle = fill
        ctx.fillRect(-width / 2, -height / 2, width, height)
        ctx.strokeStyle = stroke
        ctx.strokeRect(-width / 2, -height / 2, width, height)
      }
      ctx.restore()
    })
  }

  /** Draw the Health HUD in design pixels, outside the camera transform. */
  private drawHud(frame: GameFrame, display: GameDisplaySettings, device: DisplaySize): void {
    const hud = this.hud
    const health = hud && gameHudHealth(frame)
    if (!hud || health === undefined) return
    const { health: box } = resolveGameHudLayout(hud, display, device, display.scaling)
    if (!box.width || !box.height) return
    const { inset, innerWidth, border, radius, fontSize, barHeight } = gameHudPanelMetrics(box.width, box.height)
    const { value, fraction } = gameHudHealthDisplay(health)
    const ctx = this.context
    ctx.save()
    try {
      ctx.translate(box.x, box.y)
      ctx.beginPath()
      ctx.roundRect(0, 0, box.width, box.height, radius)
      ctx.fillStyle = gameHudColors.panel
      ctx.fill()
      ctx.clip()
      const artwork = this.hudVisual
      if (artwork) {
        const timeMs = gameHudTimeMs(frame)
        if (artwork.timeMs !== timeMs) {
          artwork.playback.sample(timeMs)
          artwork.timeMs = timeMs
        }
        ctx.drawImage(artwork.canvas, 0, 0, box.width, box.height)
        ctx.fillStyle = gameHudColors.scrim
        ctx.fillRect(0, 0, box.width, box.height)
      }
      ctx.strokeStyle = gameHudColors.border
      ctx.lineWidth = border * 2
      ctx.stroke()
      ctx.fillStyle = gameHudColors.text
      ctx.font = `${gameHudFontWeight} ${fontSize}px ${gameHudFont}`
      ctx.textBaseline = 'top'
      ctx.textAlign = 'right'
      ctx.fillText(value, box.width - inset, inset)
      const labelWidth = innerWidth - ctx.measureText(value).width - inset / 2
      ctx.textAlign = 'left'
      if (labelWidth > 0) ctx.fillText(hud.health.label, inset, inset, labelWidth)
      const barTop = box.height - inset - barHeight
      ctx.fillStyle = gameHudColors.track
      ctx.fillRect(inset, barTop, innerWidth, barHeight)
      ctx.fillStyle = gameHudColors.fill
      ctx.fillRect(inset, barTop, innerWidth * fraction, barHeight)
    } finally { ctx.restore() }
  }

  /** Release visual players and their media pins when leaving a world. */
  private releaseWorldVisuals(): void {
    this.players.forEach(visual => visual.playback.dispose())
    this.players.clear()
  }

  /** Release the previously visible Flow artwork when the active route changes. */
  private releaseFlowVisuals(): void {
    if (!this.flowPainter) return
    this.flowPainter.painter.dispose()
    this.flowPainter = undefined
    delete this.canvas.dataset.gameUiScreen
  }

  /** Release both world- and Game-owned visuals. Repeat teardown is safe. */
  dispose(): void {
    this.releaseWorldVisuals()
    this.releaseFlowVisuals()
    this.hudVisual?.playback.dispose()
    this.hudVisual = undefined
    this.lastFrame = undefined
    this.uiPainter?.dispose()
    this.uiPainter = undefined
    this.pausePainter?.dispose()
    this.pausePainter = undefined
    this.pauseTimeMs = undefined
    delete this.canvas.dataset.gameUiScreen
    delete this.canvas.dataset.gameUiHealth
    delete this.canvas.dataset.gameTick
    delete this.canvas.dataset.gamePlayerX
    delete this.canvas.dataset.gamePlayerY
  }
}
