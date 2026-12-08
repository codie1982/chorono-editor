import type { ChronoScene } from '../../types'
import { assertPlaybackCompatibility } from '../../player/PlaybackCompatibility'
import { gameHudTimeMs } from '../hud/gameHudPresentation'
import type { GameFrame } from '../runtime'
import type { GameHudSignal } from '../ui-screen/motionHudBindings'
import { motionGamePortAddress, type MotionGameEventInput } from '../../animation/gameInterface'
import type { EntityDefinition } from '../types'
import {
  gameUiScreenActionEnabled, gameUiScreenFill, gameUiScreenParameterValues, gameUiScreenText, resolveGameUiScreenLayout,
  sampleGameUiScreenValues, type GameUiScreenActionAvailability, type GameUiScreenV1,
} from '../ui-screen'
import type { GameDisplaySize } from './gameDisplayTransform'
import { drawGameShape2D } from './gameShape2D'
import { sampleGameUiComposition } from './gameUiComposition'
import { resolveGameUiScreenArtwork } from './gameUiScreenArtwork'
import { gameVisualCanvasPixels } from './gameVisualBudget'
import type { GameLevelHud } from '../ui-screen/hudComposition'
import { describeGameHudIssue } from '../hud/describeGameHudIssue'
import { createGameVisualPlayback } from './GameVisualPlayback'

interface UiVisual extends NonNullable<ReturnType<typeof resolveGameUiScreenArtwork>> {
  readonly canvas: HTMLCanvasElement
  readonly playback: ReturnType<typeof createGameVisualPlayback>
  timeMs?: number
  parameterValue?: number
  data?: GameFrame['data']
  signals?: GameFrame['hudSignals']
  world?: object
  appliedSignals?: WeakSet<GameHudSignal>
}

/** Count each visible link as a separate playback instance and enforce the shared
 * Game composition limit before preparing any offscreen surfaces. */
export function gameUiScreenCanvasPixels(screen: GameUiScreenV1, sources: ReadonlyMap<string, ChronoScene>, pixels = 0,
  definitions?: readonly EntityDefinition[]): number {
  for (const layer of screen.elements) {
    if (!layer.visible) continue
    const owner = `UI Screen ${screen.name} / ${layer.name}`
    let artwork: ReturnType<typeof resolveGameUiScreenArtwork>
    try {
      artwork = resolveGameUiScreenArtwork(layer, sources, definitions)
      if (artwork) assertPlaybackCompatibility(artwork.scene)
    } catch (error) { throw new Error(`${owner}: ${error instanceof Error ? error.message : String(error)}`) }
    if (artwork) pixels = gameVisualCanvasPixels(artwork.scene, owner, pixels)
  }
  return pixels
}

/** Validate one Level HUD against the same linked visual budget used by the
 * canvas. Different levels reserve their own HUD, including the legacy art. */
export function gameLevelHudCanvasPixels(hud: GameLevelHud, sources: ReadonlyMap<string, ChronoScene>, pixels = 0,
  definitions?: readonly EntityDefinition[]): number {
  if (hud.screen) return gameUiScreenCanvasPixels(hud.screen, sources, pixels, definitions)
  const issue = describeGameHudIssue(hud.legacy, sources)
  if (issue) throw new Error(issue)
  const id = hud.legacy?.compositionId
  return id ? gameVisualCanvasPixels(sources.get(id)!, 'Health HUD', pixels) : pixels
}

/** Paint one authored screen independently of the world camera. One instance
 * owns linked visual resources, sampled time and value caches. Dispose it
 * when the pinned screen or Play session changes. Resource callbacks run
 * only after a linked adapter redraws its current evaluated frame. */
export class GameUiScreenPainter {
  readonly pixels: number
  private readonly visuals = new Map<string, UiVisual>()

  constructor(private readonly screen: GameUiScreenV1, sources: ReadonlyMap<string, ChronoScene>, owner: Document,
    onResourceRedraw?: () => void, definitions?: readonly EntityDefinition[], previousSignals?: readonly GameHudSignal[]) {
    this.pixels = gameUiScreenCanvasPixels(screen, sources, 0, definitions)
    try {
      for (const layer of screen.elements) {
        if (!layer.visible) continue
        const artwork = resolveGameUiScreenArtwork(layer, sources, definitions)
        if (!artwork) continue
        const { scene } = artwork
        const canvas = owner.createElement('canvas')
        canvas.width = scene.composition.width
        canvas.height = scene.composition.height
        const playback = createGameVisualPlayback(canvas, scene, onResourceRedraw)
        this.visuals.set(layer.id, { ...artwork, canvas, playback,
          ...(previousSignals?.length && { appliedSignals: new WeakSet(previousSignals) }) })
      }
    } catch (cause) {
      this.dispose()
      throw cause
    }
  }

  /** Map design pixels through the selected device scaling and then through
   * backing resolution. Fill clips the authored shape from its leading edge.
   * The caller owns clearing and the presentation surface. */
  draw(ctx: CanvasRenderingContext2D, device: GameDisplaySize, backing: GameDisplaySize,
    frame?: GameFrame, menuTimeMs?: number, availability?: GameUiScreenActionAvailability): void {
    const { placement, elements } = resolveGameUiScreenLayout(this.screen, device)
    const sx = backing.width / device.width, sy = backing.height / device.height
    const timeMs = menuTimeMs ?? (frame ? gameHudTimeMs(frame) : 0)
    const values = sampleGameUiScreenValues(frame)
    ctx.save()
    try {
      ctx.setTransform(sx * placement.a, 0, 0, sy * placement.d, sx * placement.e, sy * placement.f)
      ctx.beginPath()
      ctx.rect(0, 0, this.screen.display.width, this.screen.display.height)
      ctx.clip()
      for (const { element, bounds } of elements) {
        if (!element.visible || element.kind === 'button' && element.hudCommandId) continue
        const { x, y, width, height } = bounds
        ctx.save()
        try {
          ctx.translate(x, y)
          ctx.beginPath()
          ctx.rect(0, 0, element.kind === 'shape' ? width * gameUiScreenFill(element, values) : width, height)
          ctx.clip()
          if (element.kind === 'button' && element.action && !gameUiScreenActionEnabled(element.action, availability)) ctx.globalAlpha = 0.45
          const visual = this.visuals.get(element.id)
          if (visual) {
            const link = element.kind === 'composition' ? element : undefined
            const parameter = link?.parameterBinding ? values.healthRatio : undefined
            if (visual.timeMs !== timeMs || visual.parameterValue !== parameter || visual.data !== values.data
              || visual.signals !== frame?.hudSignals || visual.world !== frame?.hudWorld) {
              const parameters = link && gameUiScreenParameterValues(link, values)
              if (link && (link.eventBindings?.length || visual.scene.gameInterface && visual.scene.stateMachines?.length)) {
                const applied = visual.appliedSignals ??= new WeakSet()
                const events: MotionGameEventInput[] = []
                for (const signal of frame?.hudSignals ?? []) {
                  if (applied.has(signal)) continue
                  applied.add(signal)
                  for (const binding of link.eventBindings ?? []) {
                    if (binding.source === 'visualCode' ? signal.kind === 'hudSignal'
                      && signal.portId === motionGamePortAddress(link.compositionId, binding.portId)
                      : signal.kind === 'gameData' && signal.fieldId === binding.fieldId) {
                      const event = visual.scene.gameInterface?.events.find(port => port.id === binding.portId)
                      if (event) events.push(event)
                    }
                  }
                }
                visual.playback.renderHud(timeMs, parameters, events, frame?.hudWorld)
              } else visual.playback.renderSample(sampleGameUiComposition(visual.scene, timeMs, parameters))
              visual.timeMs = timeMs
              visual.parameterValue = parameter
              visual.data = values.data
              visual.signals = frame?.hudSignals
              visual.world = frame?.hudWorld
            }
            const crop = visual.crop
            if (crop) ctx.drawImage(visual.canvas, crop.x, crop.y, crop.width, crop.height, 0, 0, width, height)
            else ctx.drawImage(visual.canvas, 0, 0, width, height)
          }
          if (element.kind === 'text') {
            ctx.font = `${element.fontSize}px system-ui, sans-serif`
            ctx.fillStyle = element.color
            ctx.textAlign = 'left'
            ctx.textBaseline = 'top'
            drawScreenText(ctx, gameUiScreenText(element, values), width, height, element.fontSize * 1.2)
          } else if (element.kind === 'shape') {
            ctx.translate(width / 2, height / 2)
            drawGameShape2D(ctx, { kind: element.shape, width, height, color: element.color })
          } else if (element.kind === 'button') {
            if (!visual) {
              ctx.fillStyle = element.color
              ctx.fillRect(0, 0, width, height)
            }
            ctx.font = `600 ${element.fontSize}px system-ui, sans-serif`
            ctx.fillStyle = element.textColor
            ctx.textAlign = 'center'
            ctx.textBaseline = 'top'
            const inset = Math.min(12, width / 8)
            const lineHeight = element.fontSize * 1.2
            drawScreenText(ctx, element.text, width - inset * 2, height, lineHeight, width / 2)
          }
        } finally { ctx.restore() }
      }
    } finally { ctx.restore() }
  }

  /** Release all linked resource consumers. Pending media redraws are canceled by their adapters. */
  dispose(): void {
    this.visuals.forEach(visual => visual.playback.dispose())
    this.visuals.clear()
  }
}

/** Wrap explicit lines at word boundaries and split oversized words to keep
 * authored text readable in its clipped box. A center coordinate centers the
 * whole visible block within its height. No scaling is applied to glyphs. */
function drawScreenText(ctx: CanvasRenderingContext2D, text: string, width: number, height: number, lineHeight: number,
  center?: number): void {
  const lines: string[] = []
  const limit = Math.ceil(height / lineHeight)
  paragraphs:
  for (const paragraph of text.split('\n')) {
    let pending = ''
    for (const word of paragraph.match(/[^\s]+|\s+/g) ?? []) {
      if (lines.length >= limit) break paragraphs
      if (ctx.measureText(pending + word).width <= width) { pending += word; continue }
      if (pending) { lines.push(pending.trimEnd()); pending = '' }
      if (!word.trim()) continue
      for (const character of word) {
        if (lines.length >= limit) break paragraphs
        if (pending && ctx.measureText(pending + character).width > width) { lines.push(pending); pending = '' }
        pending += character
      }
    }
    if (lines.length >= limit) break
    lines.push(pending)
  }
  const top = center === undefined ? 0 : Math.max(0, (height - lines.length * lineHeight) / 2)
  lines.forEach((line, index) => ctx.fillText(line, center ?? 0, top + index * lineHeight))
}
