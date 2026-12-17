import type { Layer } from '../../types'
import type { ParticleEmitterData } from '../types'

/** Scale about the existing local anchor, retaining reflection and aspect.
 * Placement and emission timing do not change. Factors must be positive. */
export function scaleEmitter(layer: Layer, factor: number): Layer {
  if (!Number.isFinite(factor) || factor <= 0 || factor === 1) return layer
  const { scaleX, scaleY } = layer.transform
  if (![scaleX * factor, scaleY * factor].every(Number.isFinite)) return layer
  return { ...layer, transform: { ...layer.transform, scaleX: scaleX * factor, scaleY: scaleY * factor } }
}

/** Resize all drift endpoints in pixels by the same positive ratio. Clamp
 * the common ratio at the inspector limit to keep directions and asymmetry. */
export function spreadEmitter(layer: Layer, factor: number): Layer {
  const cfg = layer.particleEmitter, position = cfg?.animation.positionOffset
  if (!cfg || !position || !Number.isFinite(factor) || factor <= 0) return layer
  const extent = Math.max(...[position.x.min, position.x.max, position.y.min, position.y.max].map(Math.abs))
  if (!extent || extent > 500) return layer
  const ratio = Math.min(factor, 500 / extent)
  const scaled = ({ min, max }: typeof position.x) => ({ min: min * ratio, max: max * ratio })
  return { ...layer, particleEmitter: { ...cfg, animation: { ...cfg.animation,
    positionOffset: { ...position, x: scaled(position.x), y: scaled(position.y) } } } }
}

/** Born-area size in local px. A rectangle stores full width and height.
 * Point sources still have a stable selection guide before the first birth. */
export function emitterGuide(cfg: ParticleEmitterData) {
  const { shape, area } = cfg.emitter
  const offset = cfg.animation.positionOffset
  const x = shape === 'circle' ? area?.radius ?? 50 : shape === 'rectangle' ? (area?.width ?? 100) / 2 : 0
  const y = shape === 'circle' ? x : shape === 'rectangle' ? (area?.height ?? 100) / 2 : 0
  const padding = Math.max(20, cfg.particle.size.max / 2 + 12)
  const extent = (range?: { min: number; max: number }) => range ? Math.max(Math.abs(range.min), Math.abs(range.max)) : 0
  return { x, y, width: x + padding + extent(offset?.x), height: y + padding + extent(offset?.y) }
}

/** One axis at a time in source pixels, with the same limits as the schema. */
export function resizeEmission(layer: Layer, key: 'radius' | 'width' | 'height', pixels: number): Layer {
  const cfg = layer.particleEmitter
  if (!cfg || !Number.isFinite(pixels)) return layer
  const value = Math.max(0, Math.min(key === 'radius' ? 500 : 1000, pixels))
  return { ...layer, particleEmitter: { ...cfg, emitter: { ...cfg.emitter, area: { ...cfg.emitter.area, [key]: value } } } }
}
