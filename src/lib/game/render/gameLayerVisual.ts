import { createLayerWorldBoundsResolver } from '../../geometry/resolveLayerWorldBounds'
import type { ChronoScene } from '../../types'
import { requireGameLayerSource } from '../gameLayerSource'

interface GameLayerArtwork {
  readonly scene: ChronoScene
  readonly width: number
  readonly height: number
  readonly centerX: number
  readonly centerY: number
}

/** A Layer remains editable at its source. Prepared drawing views belong to
 * an immutable composition revision and are collected with that revision. */
const artworks = new WeakMap<ChronoScene, Map<string, GameLayerArtwork>>()

/** Draw a single subtree through the renderer's existing Solo scope. Other
 * layers remain addressable as masks, instances, paths and animation inputs.
 * The frame-zero geometric center gives the Actor a stable local origin. The
 * renderer keeps the original source canvas so animation/effects can extend
 * beyond the reference dimensions, which are also used for collision fitting.
 * Missing, unsupported or empty sources fail with their source location. */
export function prepareGameLayerArtwork(source: ChronoScene, layerId: string): GameLayerArtwork {
  let cached = artworks.get(source)
  const existing = cached?.get(layerId)
  if (existing) return existing
  const layer = requireGameLayerSource(source, layerId)
  const layers = source.layers.map(item => Boolean(item.solo) === (item.id === layerId) ? item
    : { ...item, solo: item.id === layerId })
  const scene = { ...source, layers }
  const bounds = createLayerWorldBoundsResolver(scene)(layer)
  if (!bounds || ![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) {
    throw new Error(`2D Motion ${source.composition.id}/${layerId}: no visible reference geometry at the start of the composition.`)
  }
  const artwork: GameLayerArtwork = { scene, width: Math.max(1, bounds.width), height: Math.max(1, bounds.height),
    centerX: bounds.x + bounds.width / 2, centerY: bounds.y + bounds.height / 2 }
  if (!cached) { cached = new Map(); artworks.set(source, cached) }
  cached.set(layerId, artwork)
  return artwork
}

/** Read an optional linked visual without throwing during interactive drawing.
 * Authoring and runtime admission report the same failure through diagnostics. */
export function findGameLayerArtwork(source: ChronoScene | undefined, layerId: string): GameLayerArtwork | undefined {
  if (!source) return
  try { return prepareGameLayerArtwork(source, layerId) } catch { return undefined }
}
