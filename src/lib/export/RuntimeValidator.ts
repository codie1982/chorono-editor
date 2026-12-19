import { needsTypedWirePlayback } from '../wiring/helpers'
import { hasDynamicMeshPlayback } from '../mesh2d/surfaceMask/dynamicMask'
import { hasSpatialMesh,assertSceneSpatialMeshes } from '../mesh2d/spatial25d/validation'
import { assertSceneStrands } from '../rig2d/strand2d/validation'
import { assertSceneSurfaceInk } from '../animation/surfaceInk2d'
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
import { inspectMeshSkin } from '../mesh2d/skin2d'
import { projectModifierLayer } from '../modifiers'
import { assertDepth25DScene } from '../depth25d'
import { assertSceneContacts } from '../rig2d/contact2d/validation'

export interface ValidatorOptions {
  /** Warn if scene has more than this many layers. Default 500. */
  maxLayers?: number
}

export class RuntimeValidator {
  constructor(private opts: ValidatorOptions = {}) {}

  /** Check declared references before packaging. Only explicit font asset IDs
   * are mandatory. Zero layers yields a non-fatal EMPTY_SCENE warning even
   * when the editor has helpers, which are omitted from runtime output. */
  validate(scene: ChronoScene): RuntimeValidationResult {
    const errors:   RuntimeError[]   = []
    const warnings: RuntimeWarning[] = []
    try{assertSceneSpatialMeshes(scene)}catch(error){errors.push({code:'INVALID_VERTEX_DEPTH',message:String(error)})}
    if(scene.layers.some(hasSpatialMesh))warnings.push({code:'REQUIRES_VERTEX_DEPTH',message:'Vertex Z and spatial Bend/Twist require the independent v2 2.5D renderer; use editor raster output.'})
    try{assertSceneStrands(scene)}catch(error){errors.push({code:'INVALID_STRAND',message:String(error)})}
    if(scene.layers.some(l=>l.strand2d?.enabled))warnings.push({code:'REQUIRES_STRAND',message:'Automatic strands require the updated editor evaluator. Use raster output or bake bone motion for older players.'})
    try{assertSceneSurfaceInk(scene)}catch(error){errors.push({code:'INVALID_SURFACE_INK',message:String(error)})}
    if(scene.layers.some(l=>l.surfaceMask2d?.enabled||hasDynamicMeshPlayback(l)))warnings.push({code:'REQUIRES_SURFACE_INK',message:'Baked Mesh2D surface masks require the flat raster renderer.'})
    if(scene.layers.some(l=>l.surfaceInk2d?.enabled))warnings.push({code:'REQUIRES_SURFACE_INK',message:'Dynamic surface coverage requires the editor raster renderer; older players and SVG output are unsupported.'})
    try{assertSceneContacts(scene)}catch(error){errors.push({code:'INVALID_FOOT_CONTACT',message:String(error)})}
    if(scene.layers.some(l=>l.footContact2d?.plants.length))warnings.push({code:'REQUIRES_FOOT_CONTACT',message:'Foot contacts require the updated scene evaluator; use raster output or a validated motion bake for older players.'})
    try { assertDepth25DScene(scene) } catch (error) {
      errors.push({ code: 'INVALID_DEPTH25D', message: error instanceof Error ? error.message : String(error) })
    }
    if (scene.composition.depth25d?.enabled) warnings.push({ code: 'REQUIRES_DEPTH25D',
      message: 'The 2.5D perspective camera requires the updated scene renderer. Basic runtime/SVG output is unsupported; raster output is available.' })
    try { assertScenePropertyExpressions(scene) } catch (error) {
      errors.push({ code: 'INVALID_EXPRESSION', message: error instanceof Error ? error.message : String(error) })
    }

    try { assertScenePaint(scene) } catch (error) {
      errors.push({ code: 'INVALID_PAINT', message: error instanceof Error ? error.message : String(error) })
    }

    if (scene.parameterWires?.some(needsTypedWirePlayback)) warnings.push({
      code: 'REQUIRES_TYPED_WIRES',
      message: 'Typed Wires and stable-ID effect slots require the updated editor evaluator. Use raster output for published Player and SDK versions.',
    })

    // ── Composition sanity ──────────────────────────────────────────────────
    if (!scene.composition || scene.composition.width <= 0 || scene.composition.height <= 0) {
      errors.push({
        code: 'INVALID_COMPOSITION',
        message: 'Composition width/height must be positive numbers',
      })
    }
    if (scene.layers.length === 0) {
      warnings.push({ code: 'EMPTY_SCENE', message: 'Scene has no layers' })
    }

    // ── Asset references ────────────────────────────────────────────────────
    const assetIds = new Set(scene.assets.map(a => a.id))
    const layerIds = new Set(scene.layers.map(layer => layer.id))
    for (const layer of scene.layers) {
      if (layer.mesh2d?.skin) {
        const diagnostic = inspectMeshSkin(projectModifierLayer(layer), scene.layers)
        if (diagnostic.status !== 'ready') errors.push({ code: 'INVALID_MESH_SKIN', layerId: layer.id,
          message: diagnostic.message ?? 'Invalid weighted skin binding.' })
        else warnings.push({ code: 'REQUIRES_MESH_SKIN', layerId: layer.id,
          message: 'Weighted skin requires the updated scene renderer; basic/native runtime export is unsupported. Use raster output.' })
      }
      if (Object.keys(layer.propertyExpressions?.fields ?? {}).length) warnings.push({
        code: 'REQUIRES_LIVE_EXPRESSIONS', layerId: layer.id,
        message: 'Live property expressions require the current Chorono Web runtime. Bake to keyframes for basic/native players or animated SVG.',
      })
      if (layer.particleEmitter?.mode === 'simulation') errors.push({ code: 'UNSUPPORTED_PARTICLE_SIMULATION', layerId: layer.id, message: 'This basic runtime does not support the stateful SI particle profile; use portable editor source or prepared raster output.' })
      if (layer.fluidPlayback) errors.push({ code: 'UNSUPPORTED_LIQUID_PLAYBACK', layerId: layer.id, message: 'This basic runtime does not support Liquid playback. Use portable editor source or prepared raster output.' })
      if (layer.gasPlayback) errors.push({ code: 'UNSUPPORTED_GAS_PLAYBACK', layerId: layer.id, message: 'This basic runtime does not support Smoke playback. Use portable editor source or prepared raster output.' })
      if (layer.type === 'model3d') errors.push({ code: 'UNSUPPORTED_3D', layerId: layer.id, message: 'Boxed 3D requires the editor raster pipeline; basic runtime export is unsupported.' })
      const refs: { kind: string; id?: string }[] = [
        { kind: 'model3d', id: layer.model3d?.assetId },
        { kind: 'image', id: layer.image?.assetId },
        ...layerPaintAssetIds(layer).map(id => ({ kind: 'image paint', id })),
        { kind: 'video', id: layer.video?.assetId },
        { kind: 'audio', id: layer.audio?.assetId },
        { kind: 'sprite sheet', id: layer.frameSequence?.assetId },
        { kind: 'particle playback', id: layer.particleEmitter?.playback?.assetId },
        { kind: 'Liquid playback', id: layer.fluidPlayback?.assetId },
        { kind: 'Smoke playback', id: layer.gasPlayback?.assetId },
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
