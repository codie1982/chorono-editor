import type { ParticleEmitterData } from '@/lib/particles/types'
import type { ParticleInstance } from '@/lib/particles/runtime/ParticleInstance'
import { colorToCss } from '@/lib/particles/animation/LifeGradient'
import type { PaintParticlePrototype } from './particlePrototypePaint'

// ── Shape drawing helpers ─────────────────────────────────────────────────────
// All draw in layer-local coords with origin at particle currentPosition.
// Canvas is pre-translated to currentPosition before calling.

function drawCircle(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
}

function drawSoftCircle(ctx: CanvasRenderingContext2D, r: number): void {
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
  grad.addColorStop(0,   ctx.fillStyle as string)
  grad.addColorStop(0.6, ctx.fillStyle as string)
  grad.addColorStop(1,   'rgba(0,0,0,0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  ctx.arc(0, 0, r, 0, Math.PI * 2)
  ctx.fill()
}

function drawRect(ctx: CanvasRenderingContext2D, r: number): void {
  const hw = r, hh = r * 0.6
  ctx.fillRect(-hw, -hh, hw * 2, hh * 2)
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, r: number): void {
  const hw = r, hh = r * 0.6, cr = r * 0.3
  ctx.beginPath()
  ctx.roundRect(-hw, -hh, hw * 2, hh * 2, cr)
  ctx.fill()
}

function drawLine(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath()
  ctx.moveTo(0, -r)
  ctx.lineTo(0,  r)
  ctx.lineWidth = 2
  ctx.strokeStyle = ctx.fillStyle as string
  ctx.stroke()
}

function drawTriangle(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath()
  ctx.moveTo(0, -r)
  ctx.lineTo(r * 0.866, r * 0.5)
  ctx.lineTo(-r * 0.866, r * 0.5)
  ctx.closePath()
  ctx.fill()
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  r: number,
  points: number,
  innerRatio: number,
): void {
  ctx.beginPath()
  const step = Math.PI / points
  for (let i = 0; i < points * 2; i++) {
    const angle = i * step - Math.PI / 2
    const radius = i % 2 === 0 ? r : r * innerRatio
    const x = Math.cos(angle) * radius
    const y = Math.sin(angle) * radius
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)
  }
  ctx.closePath()
  ctx.fill()
}

function drawSmokePuff(ctx: CanvasRenderingContext2D, r: number): void {
  // Soft blob — radial gradient fades at edge
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r)
  grad.addColorStop(0,   ctx.fillStyle as string)
  grad.addColorStop(0.5, ctx.fillStyle as string)
  grad.addColorStop(1,   'rgba(0,0,0,0)')
  ctx.fillStyle = grad
  ctx.beginPath()
  // Slightly irregular ellipse
  ctx.ellipse(0, 0, r, r * 0.8, 0, 0, Math.PI * 2)
  ctx.fill()
}

function drawFlameBlob(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath()
  // teardrop shape pointing up
  ctx.moveTo(0, -r)
  ctx.bezierCurveTo(r * 0.6, -r * 0.3, r * 0.5, r * 0.5, 0, r * 0.5)
  ctx.bezierCurveTo(-r * 0.5, r * 0.5, -r * 0.6, -r * 0.3, 0, -r)
  ctx.closePath()
  ctx.fill()
}

/** Shared shape/blend painter. Borrows evaluated draw records; prepare may skip/evaluate a record without changing painter semantics. */
export function paintParticleBatch(canvas: CanvasRenderingContext2D, cfg: ParticleEmitterData, instances: readonly ParticleInstance[],
  prepare?: (particle: ParticleInstance) => boolean, prototype?: PaintParticlePrototype): void {
  // Apply blend mode
  const prevComposite = canvas.globalCompositeOperation
  if (cfg.rendering.blendMode === 'screen')        canvas.globalCompositeOperation = 'screen'
  else if (cfg.rendering.blendMode === 'additive') canvas.globalCompositeOperation = 'lighter'
  else if (cfg.rendering.blendMode === 'multiply') canvas.globalCompositeOperation = 'multiply'

  // Capture the layer's accumulated globalAlpha so per-particle opacity
  // multiplies it rather than overwriting it (layer opacity must be respected).
  const layerAlpha = canvas.globalAlpha

  for (const p of instances) {
    if (prepare && !prepare(p)) continue

    canvas.save()

    // Transform: translate to position, rotate, scale
    canvas.translate(p.currentPosition.x, p.currentPosition.y)
    canvas.rotate((p.currentRotation * Math.PI) / 180)
    canvas.scale(p.currentScale, p.currentScale)
    // Multiply by layerAlpha so a semi-transparent layer dims all particles
    canvas.globalAlpha = layerAlpha * Math.max(0, Math.min(1, p.currentOpacity))

    const r       = p.baseSize / 2
    if (prototype) {
      try { prototype(r) } catch (error) {
        canvas.restore()
        canvas.globalCompositeOperation = prevComposite
        throw error
      }
      canvas.restore()
      continue
    }
    const cssColor = colorToCss(p.currentColor)
    canvas.fillStyle = cssColor

    // Draw by shape
    switch (p.shape) {
      case 'circle':      drawCircle(canvas, r);      break
      case 'softCircle':  drawSoftCircle(canvas, r);  break
      case 'rect':        drawRect(canvas, r);         break
      case 'roundedRect': drawRoundedRect(canvas, r);  break
      case 'line':        drawLine(canvas, r);         break
      case 'triangle':    drawTriangle(canvas, r);     break
      case 'star':
        drawStar(
          canvas, r,
          cfg.particle.starPoints    ?? 5,
          cfg.particle.starInnerRatio ?? 0.4,
        )
        break
      case 'smokePuff':   drawSmokePuff(canvas, r);   break
      case 'flameBlob':   drawFlameBlob(canvas, r);   break
      default:            drawCircle(canvas, r);
    }

    canvas.restore()
  }

  // Restore composite
  canvas.globalCompositeOperation = prevComposite
}
