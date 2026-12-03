import type { ChronoScene } from '../../types'
import type { GameFrame } from '../runtime'
import { createGameVisualPlayback } from './GameVisualPlayback'

interface ActorVisual {
  canvas: HTMLCanvasElement
  playback: ReturnType<typeof createGameVisualPlayback>
  tick: number
}

/** Present fixed-step Game snapshots on a borrowed 2D canvas. Visual clocks and
 * media are owned by each mounted actor and disposed on world replacement. */
export class WebGameCanvas {
  private readonly context: CanvasRenderingContext2D
  private readonly players = new Map<string, ActorVisual>()

  constructor(private readonly canvas: HTMLCanvasElement, private readonly sources: ReadonlyMap<string, ChronoScene>) {
    const context = canvas.getContext('2d')
    if (!context) throw new Error('A 2D game canvas is unavailable.')
    this.context = context
  }

  /** Replace the visual set as one operation. A failed visual leaves the previous
   * world drawable and releases any resources prepared for the candidate. */
  load(frame: GameFrame): void {
    const candidate = new Map<string, ActorVisual>()
    let pixels = 0
    try {
      for (const actor of frame.actors) {
        if (!actor.compositionId) continue
        const scene = this.sources.get(actor.compositionId)
        if (!scene) throw new Error(`Missing composition for ${actor.name}.`)
        const { width, height } = scene.composition
        pixels += width * height
        if (![width, height].every(Number.isSafeInteger) || width < 1 || height < 1 || width > 4096 || height > 4096 || pixels > 16_777_216) {
          throw new Error('Game composition canvas budget exceeded.')
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const playback = createGameVisualPlayback(canvas, scene)
        candidate.set(actor.id, { canvas, playback, tick: -1 })
      }
    } catch (error) {
      candidate.forEach(visual => visual.playback.dispose())
      throw error
    }
    this.dispose()
    candidate.forEach((visual, id) => this.players.set(id, visual))
    const scale = Math.min(1, 1600 / frame.width, 900 / frame.height)
    this.canvas.width = Math.max(1, Math.round(frame.width * scale))
    this.canvas.height = Math.max(1, Math.round(frame.height * scale))
  }

  /** Draw interpolated world poses. The existing 2D player samples once per tick
   * and may redraw its own media independently of gameplay. */
  draw(frame: GameFrame): void {
    const ctx = this.context
    ctx.setTransform(this.canvas.width / frame.width, 0, 0, this.canvas.height / frame.height, 0, 0)
    ctx.fillStyle = '#171f2d'
    ctx.fillRect(0, 0, frame.width, frame.height)
    frame.actors.forEach((actor, index) => {
      if (actor.hidden) return
      const old = frame.previousActors[index] ?? actor
      const x = old.x + (actor.x - old.x) * frame.alpha
      const y = old.y + (actor.y - old.y) * frame.alpha
      const visual = this.players.get(actor.id)
      ctx.save()
      ctx.translate(x, y)
      if (visual) {
        if (visual.tick !== frame.tick) {
          visual.playback.sample(frame.tick * 1000 / 60)
          visual.tick = frame.tick
        }
        ctx.rotate((actor.rotation + (actor.doorAngleDegrees ?? 0)) * Math.PI / 180)
        ctx.scale(actor.scaleX, actor.scaleY)
        ctx.drawImage(visual.canvas, -visual.canvas.width / 2, -visual.canvas.height / 2)
      } else {
        const shape = actor.trigger ?? actor.collider
        const width = shape?.width ?? 20, height = shape?.height ?? 20
        if (actor.doorAngleDegrees) ctx.rotate(actor.doorAngleDegrees * Math.PI / 180)
        ctx.fillStyle = actor.isPlayer ? '#86d3ff' : actor.trigger ? '#1d6b68' : '#58799f'
        ctx.fillRect(-width / 2, -height / 2, width, height)
        ctx.strokeStyle = actor.isPlayer ? '#d7f4ff' : '#91aecd'
        ctx.strokeRect(-width / 2, -height / 2, width, height)
      }
      ctx.restore()
    })
  }

  /** Release every actor visual and its media pins; repeat teardown is safe. */
  dispose(): void {
    this.players.forEach(visual => visual.playback.dispose())
    this.players.clear()
  }
}
