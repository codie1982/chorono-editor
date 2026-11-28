// ── RuntimeValidator ──────────────────────────────────────────────────────────
//
// Pre-export sanity check. Returns errors (must fix to export) and warnings
// (non-fatal). Catches:
//   - Missing assets (image / video / audio references)
//   - Cyclic group/mask references
//   - Excessive layer counts (host runtime may struggle)
//   - Empty / invalid composition

import { layerPaintAssetIds, imagePaintAssetIds, compositionFill, compositionForOutput } from '../paint/paintSource'
import { assertScenePaint } from '../paint/validatePaint'
import type { ChronoScene, Layer } from '../types'
import type { RuntimeValidationResult, RuntimeError, RuntimeWarning } from '../types/runtime'
import { assertScenePropertyExpressions } from '../expression/properties/PropertyExpression'

export interface ValidatorOptions {
  /** Warn if scene has more than this many layers. Default 500. */
  maxLayers?: number
}

export class RuntimeValidator {
  constructor(private opts: ValidatorOptions = {}) {}

  /** Check declared references before packaging. Font families can resolve to
   * installed or host-provided fonts; only explicit asset IDs are mandatory. */
  validate(scene: ChronoScene): RuntimeValidationResult {
    const errors:   RuntimeError[]   = []
    const warnings: RuntimeWarning[] = []
    try { assertScenePropertyExpressions(scene) } catch (error) {
      errors.push({ code: 'INVALID_EXPRESSION', message: error instanceof Error ? error.message : String(error) })
    }

    try { assertScenePaint(scene) } catch (error) {
      errors.push({ code: 'INVALID_PAINT', message: error instanceof Error ? error.message : String(error) })
    }

    // ── Composition sanity ──────────────────────────────────────────────────
    if (!scene.composition || scene.composition.width <= 0 || scene.composition.height <= 0) {
      errors.push({
        code: 'INVALID_COMPOSITION',
        message: 'Composition width/height must be positive numbers',
      })
    }
    if (scene.layers.length === 0) {
      warnings.push({ code: 'EXCESSIVE_LAYERS', message: 'Scene has no layers' })
    }

    // ── Asset references ────────────────────────────────────────────────────
    const assetIds = new Set(scene.assets.map(a => a.id))
    const layerIds = new Set(scene.layers.map(layer => layer.id))
    for (const layer of scene.layers) {
      if (Object.keys(layer.propertyExpressions?.fields ?? {}).length) warnings.push({
        code: 'REQUIRES_LIVE_EXPRESSIONS', layerId: layer.id,
        message: 'Live property expressions require the current Chorono Web runtime. Bake to keyframes for basic/native players or animated SVG.',
      })
      if (layer.particleEmitter?.mode === 'simulation') errors.push({ code: 'UNSUPPORTED_PARTICLE_SIMULATION', layerId: layer.id, message: 'This basic runtime does not support the stateful SI particle profile; use portable editor source or prepared raster output.' })
      if (layer.type === 'model3d') errors.push({ code: 'UNSUPPORTED_3D', layerId: layer.id, message: 'Boxed 3D requires the editor raster pipeline; basic runtime export is unsupported.' })
      const refs: { kind: string; id?: string }[] = [
        { kind: 'model3d', id: layer.model3d?.assetId },
        { kind: 'image', id: layer.image?.assetId },
        ...layerPaintAssetIds(layer).map(id => ({ kind: 'image paint', id })),
        { kind: 'video', id: layer.video?.assetId },
        { kind: 'audio', id: layer.audio?.assetId },
        { kind: 'sprite sheet', id: layer.frameSequence?.assetId },
        { kind: 'particle playback', id: layer.particleEmitter?.playback?.assetId },
        { kind: 'mesh deformation', id: layer.mesh2d?.deformation?.assetId },
      ]
      for (const r of refs) {
        if (r.id && !assetIds.has(r.id)) {
          errors.push({
            code: 'MISSING_ASSET',
            message: `Layer "${layer.name}" references missing ${r.kind} asset "${r.id}"`,
            layerId: layer.id,
          })
        }
      }
      const layerRefs = [layer.parentId, layer.instanceOf, ...layer.masks?.map(mask => mask.maskLayerId) ?? []]
      for (const id of layerRefs) if (id && !layerIds.has(id)) errors.push({
        code: 'MISSING_LAYER', layerId: layer.id,
        message: `Layer "${layer.name}" references missing layer "${id}"`,
      })
    }

    for (const id of imagePaintAssetIds(compositionFill(compositionForOutput(scene.composition)))) if (!assetIds.has(id)) errors.push({ code: 'MISSING_ASSET', message: `Composition background references missing image asset "${id}"` })

    // ── Cyclic group references ────────────────────────────────────────────
    const cycles = this.findGroupCycles(scene.layers)
    for (const cycle of cycles) {
      errors.push({
        code: 'CYCLIC_REFERENCE',
        message: `Group cycle detected: ${cycle.join(' → ')}`,
      })
    }

    // ── Layer count budget ─────────────────────────────────────────────────
    const limit = this.opts.maxLayers ?? 500
    if (scene.layers.length > limit) {
      warnings.push({
        code: 'EXCESSIVE_LAYERS',
        message: `Scene has ${scene.layers.length} layers (recommended ≤ ${limit})`,
      })
    }

    return { errors, warnings }
  }

  private findGroupCycles(layers: Layer[]): string[][] {
    const cycles: string[][] = []
    for (const l of layers) {
      if (!l.parentId) continue
      // Walk up parent chain; if we revisit l.id → cycle.
      const visited = new Set<string>()
      let cur: string | undefined = l.parentId
      const chain: string[] = [l.id]
      while (cur) {
        chain.push(cur)
        if (visited.has(cur) || cur === l.id) {
          cycles.push(chain)
          break
        }
        visited.add(cur)
        const parent = layers.find(p => p.id === cur)
        cur = parent?.parentId
      }
    }
    return cycles
  }
}

export const defaultRuntimeValidator = new RuntimeValidator()
