import { hasDynamicMeshPlayback } from '../mesh2d/surfaceMask/dynamicMask'
import { hasSpatial25D } from '../depth25d/SpatialFrame'
import { SpatialCardRenderer } from './depth25d/SpatialCardRenderer'
import { compositeSurfaceInk } from './surfaceInk2d/SurfaceInkRenderer'
// ── CanvasRenderer ────────────────────────────────────────────────────────────
//
// Registry-driven scene renderer. Successor to the monolithic renderScene()
// in renderer.ts — each layer kind is dispatched via LayerRendererRegistry
// instead of a hard-coded switch.
//
// Architecture:
//   - CanvasRenderer owns the per-frame orchestration (clear, background,
//     solo-layer filter, ordering, selection outline)
//   - Per-layer setup (transform, opacity, blend mode, motion path) is shared
//     here — plugins draw in LAYER-LOCAL coordinates after setup
//   - Plugins (LayerRendererPlugin) own only the per-kind draw logic
//
// This is the file every new layer kind will eventually hit. Adding kinds
// no longer requires editing this dispatcher.

import type { ChronoScene, Layer } from '@/lib/types'
import { buildEffectsFilter } from '@/lib/types'
import { getLayerValue, type OverrideMap } from '@/lib/evaluator'
import type { AssetElementMap } from '@/lib/renderer'
import { layerRegistry, rendererRegistry } from '@/lib/registry'
import type { EditorOverlayPreferences } from '@/lib/registry/LayerRendererRegistry'
import type { RenderContext, ParamValueMap, RenderMode } from './RenderContext'
import { LayerSurfacePipeline } from './resources/LayerSurfacePipeline'
import { planLayerSurfaceRegion } from './resources/planLayerSurfaceRegion'
import { resolveFilmLights } from '@/lib/effects/film/lightPosition'
import { effectRegistry } from '@/lib/effects'
import { renderSurfacePool, type CanvasSurfaceProvider } from './resources/CanvasSurfacePool'
import { resolveDisplayTransform } from './resolveDisplayTransform'
import { renderMotionBlurTrails } from './renderMotionBlurTrails'
import { renderMotionBlurAccumulated } from './renderMotionBlurAccumulated'
import { drawViewportGrid } from './drawViewportGrid'
import { drawCompositionBackground } from './drawCompositionBackground'
import { GroupLodFrame, type GroupLodOptions } from './lod/GroupLodFrame'
import { StaticGroupLodCache, staticGroupLodCache } from './lod/StaticGroupLodCache'
import { resolveLayerWorldBounds, createLayerWorldBoundsResolver, type LayerWorldBoundsResolver } from '@/lib/geometry/resolveLayerWorldBounds'
import { resolveLayerWorldMatrix } from '@/lib/geometry/resolveLayerWorldMatrix'
import { projectJointLinks } from '../model3d/animation/jointLink'
import { modelResourceLookup } from '../model3d/inspection/modelResourceLookup'
import { prepareRenderFrame } from './prepareRenderFrame'
import { projectFrameFonts, projectFrameFontOverrides } from './media/projectFrameFonts'
import { LayerDrawVisibility, layerDrawActive } from './visibility/LayerDrawVisibility'
import { canvasMemoryTracker } from '@/lib/resources/memory/CanvasMemoryTracker'
import { LayerIndex, type LayerLookup, type LayerRelations } from '@/lib/scene/LayerIndex'

import { PaintFrame, directPaint, type PaintStatistics } from './visibility/PaintFrame'
import type { PathBounds } from '@/lib/geometry/computePathBounds'
import type { RenderBacking } from './RenderBacking'


export interface CanvasRenderOptions {
  /** Explicit viewport LOD only; exports and renderSingleLayer leave this absent. */
  lod?: GroupLodOptions
  /** Resource prefetch only, in backing pixels/composition ms; never changes paint clipping. */
  mediaPadding?: number
  mediaPrefetchMs?: number
  /** Visible backing-pixel rectangle (CSS viewport clipping). Omit for full output. */
  visibleArea?: PathBounds
  /** Internal reference-render switch; never persisted or exposed as project data. */
  optimizePaint?: boolean
  /** Optional pre-computed override map (for runtime preview). */
  overrides?:   OverrideMap
  /** Parameter values for text / colour resolution. */
  paramValues?: ParamValueMap
  /** Editor-only grid in composition pixels. inFront defaults to true for
   * existing callers; false draws after the background and before layers. */
  grid?:        { size: number; inFront?: boolean; color?: string }
  /** Multi-selection set — when present, EVERY id gets a selection outline. */
  selectedLayerIds?: Set<string>
  /** False when the editor's DOM overlay owns the selection frame. Plugins
   * still receive isSelected; only the duplicate canvas outline is disabled. */
  selectionOutline?: boolean
  /** Transient selected-layer diagnostics. Omitted flags default to hidden. */
  editorOverlays?: EditorOverlayPreferences
  /**
   * BL-66 — 'editor' (default) draws selection outlines + grid; 'preview'
   * draws content only (used during playback and the export pipeline so
   * frames are free of editor chrome).
   */
  renderMode?: RenderMode
  /**
   * BL-80 — background fill control for the raster export pipeline.
   *   'scene'       → composition.backgroundColor (default, on-screen look)
   *   'transparent' → skip the fill so exported PNG/WEBP keeps alpha
   *   { color }     → explicit solid colour override
   */
  background?: 'scene' | 'transparent' | { color: string }
  /** Preview mode is also used in-editor; only output hosts apply export visibility. */
  output?: boolean
  /** Full composition at a different backing size. The caller installs the
   * logical-to-backing scale before preparing media and calling render. */
  backing?: RenderBacking
}

/**
 * Mutable synchronous scene-draw orchestrator. Resource owners and converters
 * are injected/delegated; no font face or source pin is owned by this instance.
 * A frame borrows media/font bindings only for the duration of drawing. The
 * existing large traversal is migrated incrementally: font projection lives in
 * render/media, preserving public draw contracts without an unrelated rewrite.
 * Further extraction belongs at frame preparation vs traversal boundaries.
 */
export class CanvasRenderer {
  /** Tracks layers currently being rendered as motion blur trails — prevents
   *  recursive trail rendering when renderSingleLayer calls renderLayer. */
  private readonly _mbRenderingSet = new Set<string>()
  private _renderedLayerCount = 0
  private paintStatistics: PaintStatistics | null = null
  private readonly spatialRenderer: SpatialCardRenderer
  private readonly surfacePipeline: LayerSurfacePipeline

  /** Shares one bounded scratch provider across host, native effects and masks;
   * stores no frame. Region opt-out is a reference/debug path for pixel QA. */
  constructor(private readonly surfaces: CanvasSurfaceProvider = renderSurfacePool,
    private readonly lodCache: StaticGroupLodCache = staticGroupLodCache,
    private readonly optimizeSurfaceRegions = true) {
    this.surfacePipeline = new LayerSurfacePipeline(surfaces)
    this.spatialRenderer = new SpatialCardRenderer(surfaces)
  }

  /**
   * Diagnostic visit count for the last render/renderSingleLayer invocation,
   * including group/repeater/mask/temporal child visits and budget-rejected
   * attempts. It is not visible objects, Canvas commands or GPU draw calls.
   */
  getLastLayerVisitCount(): number { return this._renderedLayerCount }

  /** Detached main-frame counters; renderSingleLayer/ghost passes do not overwrite them. */
  getLastPaintStatistics(): PaintStatistics | null { return this.paintStatistics ? { ...this.paintStatistics } : null }

  render(
    ctx:             CanvasRenderingContext2D,
    scene:           ChronoScene,
    timeMs:          number,
    selectedLayerId: string | null,
    assets:          AssetElementMap,
    options:         CanvasRenderOptions = {},
  ): void {
    this.paintStatistics = null
    canvasMemoryTracker.track(ctx.canvas)
    this._renderedLayerCount = 0
    const prepared = prepareRenderFrame(scene, timeMs, options.overrides, options.paramValues)
    const { sourceScene } = prepared
    const projected=projectJointLinks(prepared.scene,prepared.timeMs,prepared.overrides,modelResourceLookup(assets),!!assets.finalOutput)
    const overrides = projectFrameFontOverrides(projected.scene, projected.overrides, assets.fonts)
    scene = projectFrameFonts(projected.scene,assets.fonts)
    const layerIndex=scene===prepared.scene?prepared.index:new LayerIndex(scene.layers)
    const { composition, layers } = scene
    const paramValues = options.paramValues ?? new Map()
    // BL-66 — In 'preview' mode (playback + export) we skip all editor chrome
    // (selection outlines, grid) so the rendered frame is pure content.
    const renderMode   = options.renderMode ?? 'editor'
    const editorChrome = renderMode === 'editor'
    const previewedSourceId = editorChrome && !options.output ? options.editorOverlays?.previewedSourceId : undefined
    const boundsForFrame = editorChrome && options.selectionOutline !== false
      && (selectedLayerId || options.selectedLayerIds?.size)
      ? createLayerWorldBoundsResolver(scene, timeMs, overrides, {
        meshDeformations: assets.meshDeformations,
        particleFrames: assets.particleFrames,
      }) : undefined

    // Unknown caller state can expand paint or modify destination outside bounds.
    const safeCaller = (!ctx.filter || ctx.filter === 'none')
      && (!ctx.globalCompositeOperation || ctx.globalCompositeOperation === 'source-over')
      && (!ctx.shadowColor || ['transparent', 'rgba(0, 0, 0, 0)', '#00000000'].includes(ctx.shadowColor))
    const area = options.visibleArea ?? { x: 0, y: 0, width: ctx.canvas?.width ?? composition.width, height: ctx.canvas?.height ?? composition.height }
    const validArea = Object.values(area).every(Number.isFinite) && area.width >= 0 && area.height >= 0
    const selected = editorChrome ? new Set([...Array.from(options.selectedLayerIds ?? []), ...(selectedLayerId ? [selectedLayerId] : [])]) : []
    const paint = new PaintFrame(layers.length, layerIndex, l => rendererRegistry.find(l),
      options.optimizePaint !== false && safeCaller && validArea ? area : null, selected,
      effect => effectRegistry.get(effect.type)?.alphaSafe === true)
    const lod = options.lod && !scene.layers.some(l=>l.surfaceInk2d?.enabled||l.surfaceMask2d?.enabled||hasDynamicMeshPlayback(l)||l.strand2d?.enabled) && !scene.composition.depth25d?.enabled && safeCaller && validArea ? new GroupLodFrame(sourceScene, layerIndex, overrides, timeMs,
      new Set([...Array.from(options.selectedLayerIds ?? []), ...(selectedLayerId ? [selectedLayerId] : []), ...(previewedSourceId ? [previewedSourceId] : [])]),
      rendererRegistry, this.lodCache, options.lod, area, paint) : undefined
    let completed = false
    try {
    drawCompositionBackground(ctx, composition, options.background ?? 'scene', assets, options.output === true, options.backing)
    if (editorChrome && options.grid?.inFront === false) drawViewportGrid(ctx, composition.width, composition.height, options.grid.size, options.grid.color)

    const visibility = new LayerDrawVisibility(layers, timeMs, layerIndex, previewedSourceId)
    assets.media?.request({ frame: prepared, context: ctx, area: options.visibleArea,
      includeBackground: (options.background ?? 'scene') === 'scene' && !(options.output && composition.backgroundInExport === false),
      padding: options.mediaPadding, prefetchMs: options.mediaPrefetchMs,
      selected: new Set([...Array.from(options.selectedLayerIds ?? []), ...(selectedLayerId ? [selectedLayerId] : [])]) })

    // ── Scene-graph walk: render ROOT layers (no parentId).
    //    Group renderer recursively walks its children. ─────────────────────
    // BL-66 — selection outlines suppressed entirely in preview mode.
    const isSelected = (id: string): boolean =>
      editorChrome && (id === selectedLayerId || !!options.selectedLayerIds?.has(id))
    if (hasSpatial25D(scene)) this.spatialRenderer.draw(ctx,scene,overrides,timeMs, (target,layer,flat) => this.renderSingleLayer(target,layer,flat,assets,{overrides,timeMs,paramValues}),assets)
    else for (const layer of layerIndex.roots) {
      if (!visibility.root(layer)) continue
      this.renderLayer(ctx, layer, overrides, paramValues, assets, scene, layerIndex, timeMs, isSelected(layer.id), renderMode, options.selectionOutline ?? true, options.editorOverlays ?? {}, boundsForFrame, sourceScene, paint, true, lod, visibility, options.backing, options.output)
    }

    // A mask source is omitted from the final composition. Show its ink faintly
    // only while selected in the editor so the author can position the text.
    const selectedMask = editorChrome && selectedLayerId ? layerIndex.get(selectedLayerId) : undefined
    if (!hasSpatial25D(scene) && selectedMask && !selectedMask.parentId && visibility.active(selectedMask)
        && layers.some(layer => layer.masks?.some(mask => mask.maskLayerId === selectedMask.id))) {
      ctx.save()
      try {
        ctx.globalAlpha *= 0.35
        this.renderLayer(ctx, selectedMask, overrides, paramValues, assets, scene, layerIndex, timeMs,
          true, renderMode, options.selectionOutline ?? true, options.editorOverlays ?? {}, boundsForFrame, sourceScene, paint, true, lod)
      } finally { ctx.restore() }
    }

    // ── Optional grid overlay (editor only) ───────────────────────────────
    if (editorChrome && options.grid && options.grid.inFront !== false) drawViewportGrid(ctx, composition.width, composition.height, options.grid.size, options.grid.color)
    completed = this._renderedLayerCount <= 100000
    } finally { this.paintStatistics = paint.snapshot(completed) }
  }

  /**
   * Sets up per-layer canvas state (translate, rotate, scale around anchor,
   * opacity, blend mode, motion path override), then dispatches to the
   * matching plugin via the renderer registry.
   */
  private renderLayer(
    ctx:          CanvasRenderingContext2D,
    layer:        Layer,
    overrides:    OverrideMap,
    paramValues:  ParamValueMap,
    assets:       AssetElementMap,
    scene:        ChronoScene,
    layerIndex:   LayerRelations,
    timeMs:       number,
    isSelected:   boolean,
    renderMode:   RenderMode = 'editor',
    selectionOutline = true,
    editorOverlays: EditorOverlayPreferences = {},
    boundsForFrame?: LayerWorldBoundsResolver,
    sourceScene: ChronoScene = scene,
    paint?: PaintFrame,
    allowCulling = true,
    lod?: GroupLodFrame,
    visibility?: LayerDrawVisibility,
    backing?: RenderBacking,
    output = false,
  ): void {
    // Nested repeaters/groups remain bounded even when animated counts exceed
    // the static scene's workload. No authored data is changed by this budget.
    paint?.visit()
    if (++this._renderedLayerCount > 100000) return
    // ── Motion Blur pre-render ────────────────────────────────────────────
    // Render trailing copies BEFORE the main layer so they appear behind it.
    // _mbRenderingSet prevents infinite recursion when renderSingleLayer
    // calls back into renderLayer for the trail frames.
    if (layer.motionBlur?.enabled && !layer.motionBlur.baked
        && !this._mbRenderingSet.has(layer.id)) {
      paint?.dispatch(layer)
      this._mbRenderingSet.add(layer.id)
      let mbHandled = false
      try {
        // Prefer GPU accumulation (After Effects-quality smooth smear). Falls
        // back to the CPU opacity-decay trails when GPU is unavailable.
        mbHandled = renderMotionBlurAccumulated(
          this, ctx, layer, overrides, paramValues, assets, sourceScene, timeMs, this._mbRenderingSet, backing, output,
        )
        if (!mbHandled) {
          renderMotionBlurTrails(
            this, ctx, layer, overrides, paramValues, assets, sourceScene, timeMs, this._mbRenderingSet, backing, output,
          )
        }
      } finally {
        this._mbRenderingSet.delete(layer.id)
      }
      // GPU drew the full averaged smear — skip the normal sharp render so we
      // don't paint a crisp copy on top of the blur.
      if (mbHandled) return
    }

    const opacity = getLayerValue(overrides, layer.id, 'opacity', layer.opacity)
    const dt = resolveDisplayTransform(layer, scene, timeMs, overrides, undefined, layerIndex)
    const x = dt.x
    const y = dt.y
    const rot = dt.rotationDeg
    const scaleX = dt.scaleX
    const scaleY = dt.scaleY

    ctx.save()
    let layerContextSaved = true
    try {
      // BL-55 — Frozen layers render translucent so the user can see they're
      // present but inactive. Half-opacity is the 3ds Max default.
      const frozenMultiplier = layer.frozen && !output ? 0.4 : 1
      const pixelScale = backing ? (backing.scaleX + backing.scaleY) / 2 : 1
      ctx.globalAlpha             *= Math.max(0, Math.min(1, opacity)) * frozenMultiplier
      ctx.globalCompositeOperation = (layer.blendMode as GlobalCompositeOperation) ?? 'source-over'
      ctx.filter                   = buildEffectsFilter(layer.effects, pixelScale)

      const { anchorX, anchorY } = layer.transform
      ctx.translate(x + anchorX, y + anchorY)
      if (rot   !== 0)                   ctx.rotate((rot * Math.PI) / 180)
      if (scaleX !== 1 || scaleY !== 1)  ctx.scale(scaleX, scaleY)
      ctx.translate(-anchorX, -anchorY)

      if (paint?.reject(layer, ctx, allowCulling)) return
      const plugin = rendererRegistry.find(layer)
      if (plugin) paint?.dispatch(layer)

      // ── Dispatch via registry ─────────────────────────────────────────────
      const renderContextFor = (canvas: CanvasRenderingContext2D, childCulling = allowCulling && directPaint(layer) && plugin?.paint?.sceneChildren === true, diagnostics = true, sceneVisibility: LayerDrawVisibility | null | undefined = visibility): RenderContext => ({
        canvas,
        scene,
        sourceScene,
        layerIndex,
        overrides,
        paramValues,
        assets,
        timeMs,
        isSelected:      (id) => id === layer.id && isSelected,
        displayScale:    (scaleX + scaleY) / 2,
        renderMode,
        registry:        layerRegistry,
        rendererRegistry,
        // GroupRenderer uses this to render its children inside the group's
        // already-transformed canvas context.
        renderLayerById: (id: string) => {
          const child = layerIndex.get(id)
          if (!child) return
          if (!layerDrawActive(child, timeMs)) return
          const childVisibility = plugin?.paint?.sceneChildren ? sceneVisibility ?? undefined : undefined
          if (childVisibility && !childVisibility.sceneChild(child)) return
          this.renderLayer(canvas, child, overrides, paramValues, assets, scene, layerIndex, timeMs, false, renderMode, selectionOutline, editorOverlays, boundsForFrame, sourceScene, diagnostics ? paint : undefined, childCulling, diagnostics && childCulling ? lod : undefined, childVisibility, backing, output)
        },
      })
      const renderContext = renderContextFor(ctx)
      const editorView = isSelected && renderMode === 'editor' && !output ? editorOverlays : undefined

      if (plugin) {
        const hasEffectsChain = (layer.effectsChain?.filter(e => e.enabled).length ?? 0) > 0
        const hasMasks        = (layer.masks?.length ?? 0) > 0
        const needsOffscreen  = hasEffectsChain || hasMasks || !!layer.surfaceMask2d?.enabled || !!(layer.surfaceInk2d?.enabled&&layer.surfaceInk2d.strength)

        if (needsOffscreen) {
          // ── Offscreen pipeline ───────────────────────────────────────────
          // 1. Render the layer's content to an offscreen canvas
          // 2. Apply effect chain
          // 3. Apply mask compositing
          // 4. Draw final result to main canvas
          ctx.restore()                                  // exit per-layer xform
          layerContextSaved = false
          const compW = backing?.width ?? scene.composition.width
          const compH = backing?.height ?? scene.composition.height

          // Helper to render any layer in the proper transformed offscreen
          const renderLayerToCanvas = (target: Layer, offCtx: CanvasRenderingContext2D) => {
            offCtx.save()
            try {
              if (backing) offCtx.scale(backing.scaleX, backing.scaleY)
              resolveLayerWorldMatrix(target, scene, timeMs, overrides, layerIndex).applyToCanvas(offCtx)
              offCtx.globalAlpha *= Math.max(0, Math.min(1, target.opacity))
              const p = rendererRegistry.find(target)
              if (p) { paint?.dispatch(target); p.render(renderContextFor(offCtx, false, true, null), target) }
            } finally { offCtx.restore() }
          }

          const rows=resolveFilmLights(layer.effectsChain??[],scene,timeMs,overrides,layerIndex)
          this.surfacePipeline.render({
            width: compW, height: compH, layer,
            region: !backing && this.optimizeSurfaceRegions ? planLayerSurfaceRegion({ layer, scene, index: layerIndex, overrides, timeMs,
              context: ctx, find: item => rendererRegistry.find(item), effects: effectRegistry }) ?? undefined : undefined,
            effects: backing ? rows.map(effect => effectRegistry.get(effect.type)?.toBacking?.(effect, backing) ?? effect) : rows,
            masks: backing ? (layer.masks ?? []).map(mask => ({ ...mask, feather: (mask.feather ?? 0) * pixelScale })) : layer.masks ?? [],
            drawContent: cctx => {
              cctx.globalAlpha = Math.max(0, Math.min(1, opacity))*frozenMultiplier
              cctx.globalCompositeOperation = (layer.blendMode as GlobalCompositeOperation) ?? 'source-over'
              cctx.filter = buildEffectsFilter(layer.effects, pixelScale)
              if (backing) cctx.scale(backing.scaleX, backing.scaleY)
              resolveLayerWorldMatrix(layer, scene, timeMs, overrides, layerIndex).applyToCanvas(cctx)
              plugin.render(renderContextFor(cctx, false), layer, editorView)
              compositeSurfaceInk(cctx,scene,layer,timeMs,this.surfaces)
            },
            drawMask: renderLayerToCanvas, getLayer: id => layerIndex.get(id),
            composite: (contentCanvas, region) => {
              ctx.save()
              try {
                // Exit only the parent transform, retaining viewport/export scale.
                const parent = layer.parentId ? layerIndex.get(layer.parentId) : undefined
                if (parent) {
                  const matrix = resolveLayerWorldMatrix(parent, scene, timeMs, overrides, layerIndex)
                  if (Math.abs(matrix.determinant()) >= 1e-9) matrix.invert().applyToCanvas(ctx)
                }
                if (backing) ctx.scale(1 / backing.scaleX, 1 / backing.scaleY)
                ctx.drawImage(contentCanvas, region.x, region.y)
              } finally { ctx.restore() }
            },
          })

          // Selection outline in original transformed space
          ctx.save()
          try {
            ctx.translate(x + anchorX, y + anchorY)
            if (rot   !== 0)                   ctx.rotate((rot * Math.PI) / 180)
            if (scaleX !== 1 || scaleY !== 1)  ctx.scale(scaleX, scaleY)
            ctx.translate(-anchorX, -anchorY)
            if ((isSelected || editorOverlays.meshUVCheckerLayerId === layer.id) && renderMode === 'editor') plugin.renderEditorOverlay?.(renderContextFor(ctx), layer, editorOverlays)
            if (isSelected && selectionOutline) this.drawSelection(ctx, layer, scene, timeMs, overrides, boundsForFrame, layerIndex)
          } finally { ctx.restore() }
          return
        }

        if (!lod?.draw(layer, ctx, target => plugin.render(renderContextFor(target, false, false), layer), 100000 - this._renderedLayerCount)) {
          plugin.render(renderContext, layer, editorView)
        }
        if ((isSelected || editorOverlays.meshUVCheckerLayerId === layer.id) && renderMode === 'editor') plugin.renderEditorOverlay?.(renderContext, layer, editorOverlays)
      }

      // ── Selection outline ─────────────────────────────────────────────────
      if (isSelected && selectionOutline) this.drawSelection(ctx, layer, scene, timeMs, overrides, boundsForFrame, layerIndex)

    } finally { if (layerContextSaved) ctx.restore() }
  }

  private drawSelection(
    ctx: CanvasRenderingContext2D, layer: Layer, scene: ChronoScene,
    timeMs: number, overrides: OverrideMap,
    boundsForFrame?: LayerWorldBoundsResolver,
    layerIndex?: LayerLookup,
  ): void {
    const bounds = boundsForFrame ? boundsForFrame(layer) : resolveLayerWorldBounds(layer, scene, timeMs, overrides)
    if (!bounds) return
    const matrix = resolveLayerWorldMatrix(layer, scene, timeMs, overrides, layerIndex)
    if (Math.abs(matrix.determinant()) < 1e-9) return
    ctx.save()
    try {
      // Exit the complete layer/parent transform, keeping the caller's canvas
      // scale (e.g. raster export). Bounds already describe the displayed frame.
      matrix.invert().applyToCanvas(ctx)
      ctx.filter      = 'none'
      ctx.strokeStyle = '#60A5FA'
      ctx.lineWidth   = 1.5
      ctx.setLineDash([4, 3])
      ctx.strokeRect(bounds.x - 2, bounds.y - 2, bounds.width + 4, bounds.height + 4)
    } finally { ctx.restore() }
  }

  /**
   * BL-56 — Render a SINGLE layer at the given overrides, used for ghost /
   * onion-skin frames. Bypasses the scene-wide solo/hidden filter so the
   * caller fully controls which layer is drawn.
   *
   * Caller is responsible for ctx.save() / ctx.restore() and globalAlpha
   * adjustments (typically a multiplier for the ghost opacity).
   */
  renderSingleLayer(
    ctx:        CanvasRenderingContext2D,
    layer:      Layer,
    scene:      ChronoScene,
    assets:     AssetElementMap,
    options: {
      overrides?:   OverrideMap
      paramValues?: ParamValueMap
      timeMs:       number
      backing?:     RenderBacking
      output?:      boolean
    },
  ): void {
    if (this._mbRenderingSet.size === 0) this._renderedLayerCount = 0
    const prepared = prepareRenderFrame(scene, options.timeMs, options.overrides, options.paramValues)
    const { sourceScene } = prepared
    const projected=projectJointLinks(prepared.scene,prepared.timeMs,prepared.overrides,modelResourceLookup(assets),!!assets.finalOutput)
    const overrides = projectFrameFontOverrides(projected.scene, projected.overrides, assets.fonts)
    scene = projectFrameFonts(projected.scene,assets.fonts)
    // Temporal renders always restart from the authored layer, not the
    // previously materialized current frame supplied by a motion-blur caller.
    // Lexical ownership keeps recursive temporal calls from replacing the
    // outer frame's evaluated relationships.
    const layerIndex = scene===prepared.scene?prepared.index:new LayerIndex(scene.layers)
    assets.media?.request({ frame: prepared, context: ctx, rootIds: [layer.id] }, 'extend')
    const snapshot = layerIndex.get(layer.id)
    // Accumulation callers request source-over sampling, independently of the
    // authored layer's final scene blend. Keep that explicit call-site option.
    const frameLayer = snapshot && { ...snapshot, blendMode: layer.blendMode }
    if (!frameLayer) return
    this.renderLayer(
      ctx,
      frameLayer,
      overrides,
      options.paramValues ?? new Map(),
      assets,
      scene,
      layerIndex,
      options.timeMs,
      false,       // never show selection outline on ghost frames
      'preview',   // BL-66 — ghost frames are pure content (no anchors/chrome)
      false,
      {},
      undefined,
      sourceScene,
      undefined, true, undefined, undefined, options.backing, options.output,
    )
  }
}

/** Default app-wide instance — SceneCanvas uses this. */
export const canvasRenderer = new CanvasRenderer()
