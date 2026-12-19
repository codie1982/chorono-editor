import type { EffectEdit, MaskEdit } from '../../editor/appearance/appearanceCommands'
import type { SplineDimensionValue } from '../../editor/spline/splineDimensions'
import { scriptGeometry2D } from './geometry2d'
import { scriptRig2D, type ScriptRigAction, type ScriptRigOptions } from './rig2d'
import { makeScriptPatchCommand } from '../validation/ScriptPatchCommand'
// ── LayerHandle (BL-76) ───────────────────────────────────────────────────────
// Script-facing wrapper around a single layer id. Property setters translate to
// makeUpdateLayerCmd; key() translates to makeAddKfCmd. All mutations flow through
// the ScriptHost so they get batched into one undo step.

import type {
  Layer, Keyframe, AnimatableValue, EasingType, EasingDefinition, ChronoScene,
  FontWeight, FontStyle, TextAlign, ShapeParams, DragConfig, DragAxis,
} from '../../types'
import type { ParticleEmitterData } from '../../particles/types'
import type { ScriptHost } from '../types'
import type { EditorCommand } from '../../editor/commands-keyframe'
import { makeAssignMotionPathCmd, type AssignMotionPathOptions } from '../../editor/commands-motion-path'
import { makeUpdateLayerCmd } from '../../editor/commands-layer'
import { upsertKeyframe, ensureLayerInTimeline } from '../../timeline/keyframeOps'
import { nextKfId } from '../../defaults'
import { assertGradientKey } from '../../paint/gradientChannels'
import { copyScriptData, mergeScriptData, readScriptPath, type DeepPartial } from './scriptData'
import { assertTimelineEditTarget } from '../../timeline/authoring/timelinePropertyScope'
import type { TimelineAuthoringContext } from '../../timeline/authoring/TimelineAuthoringContext'
import { dbToGain } from '../../audio/audioClip'
import { makePatchAudioClipCmd, makeMoveAudioClipCmd, makeTrimAudioClipCmd, makeSplitAudioClipCmd, makeSetAudioGainKeyCmd, type AudioClipCommandOptions } from '../../editor/commands-audio'
import { ParticleHandle } from './ParticleHandle'
import { SplineHandle } from './SplineHandle'

let splitSequence = 0

const VALID_EASINGS: ReadonlySet<EasingType> = new Set<EasingType>([
  'linear', 'hold', 'easeIn', 'easeOut', 'easeInOut',
])

/** Internal context shared by SceneAPI + handles. */
export interface ApiContext {
  host: ScriptHost
  /** Trusted native composition only; scripts cannot supply this capability. */
  readonly nativeCommandAdapter?: boolean
  /** Internal host scope for isolated draft commands, never a script argument.
   * Public MCP/QuickJS hosts omit it and retain outer scene authoring. */
  timelineContext?: TimelineAuthoringContext
  /** Resolve the timeline a keyframe should be written to (first timeline). */
  resolveTimelineId(): string | undefined
}

/** Script facade for one stable layer id. Borrows a per-run context, resolves
 * fresh source for every read/write, and retains no evaluated/runtime data.
 * Static writes use the shared 2D ownership/validation command; keys keep their
 * native upsert semantics. Trusted native tool composition is host-owned. */
export class LayerHandle {
  constructor(
    public readonly id: string,
    private readonly ctx: ApiContext,
  ) {}

  // ── Identity ────────────────────────────────────────────────────────────────

  private _layer(): Layer {
    const layer = this.ctx.host.getScene().layers.find((l) => l.id === this.id)
    if (!layer) throw new Error(`Layer '${this.id}' no longer exists`)
    return layer
  }

  get name(): string { return this._layer().name }
  get type(): string { return this._layer().type }
  get data(): Layer { return copyScriptData(this._layer()) }
  get(path: string): unknown { return readScriptPath(this._layer(), path) }
  get particles(): ParticleHandle { return new ParticleHandle(this.id, this.ctx) }
  /** Execute a registered 2D geometry command on this source and return its result layer ID. */
  geometry2d(operation: string, settings?: Record<string, unknown>) { return scriptGeometry2D(this.ctx, this.id, operation, settings) }
  /** Edit a visual effect by its stable source ID; returns this layer. */
  editEffect(operation: EffectEdit): this { this.geometry2d('edit_2d_effect_stack', { operation }); return this }
  /** Edit a silhouette mask using the same command and validation as MCP. */
  editMask(operation: MaskEdit): this { this.geometry2d('edit_2d_masks', { operation }); return this }
  /** Bind an existing static image asset without importing bytes or creating a layer. */
  assignImage(assetId: string): this { this.geometry2d('assign_layer_image', { assetId }); return this }
  /** Update one supported dimension with the same units and guard as the viewport. */
  setSplineDimension(input: SplineDimensionValue): this { this.geometry2d('set_spline_dimension', { ...input }); return this }
  /** Apply a native 2D rig action or query this chain at an authored frame. */
  rig2d(action: ScriptRigAction, options?: ScriptRigOptions) { return scriptRig2D(this.ctx, this.id, action, options) }
  get spline(): SplineHandle { return new SplineHandle(this.id, this.ctx) }

  // ── Generic patch ─────────────────────────────────────────────────────────────

  /** Apply a raw Partial<Layer> patch (escape hatch for advanced edits). */
  set(patch: Partial<Layer>): this {
    const prev = this._layer()
    this._write(patch)
    return this
  }

  /** Recursive record merge; arrays replace. Preserves unspecified siblings and
   * rejects locked/driven/invalid edits before dispatch. Returns this handle. */
  patch(patch: DeepPartial<Omit<Layer, 'id' | 'type'>>): this {
    if ('id' in patch || 'type' in patch) throw new Error('Cannot change layer id or type.')
    const prev = this._layer()
    this.ctx.host.applyCommand(this.ctx.nativeCommandAdapter
      ? makeUpdateLayerCmd(this.id, mergeScriptData<Layer>(prev, patch as DeepPartial<Layer>), prev)
      : makeScriptPatchCommand(this.ctx.host.getScene(), this.id, patch, true))
    return this
  }

  /** Static setters share validated 2D source ownership; native adapters keep their explicit command boundary. */
  private _write(patch: Partial<Layer>): void {
    this.ctx.host.applyCommand(this.ctx.nativeCommandAdapter
      ? makeUpdateLayerCmd(this.id, patch, this._layer())
      : makeScriptPatchCommand(this.ctx.host.getScene(), this.id, patch))
  }

  private _audioTimeline(options: AudioClipCommandOptions): AudioClipCommandOptions {
    return { timelineId: options.timelineId ?? this._layer().audio?.timelineId ?? this.ctx.resolveTimelineId() }
  }

  audioGain(gainDb: number, options: AudioClipCommandOptions & { timeMs?: number } = {}): this {
    const scene = this.ctx.host.getScene()
    const target = `layers.${this.id}.audio.volume`
    const value = dbToGain(gainDb)
    if (options.timeMs === undefined && scene.timelines.some(timeline => timeline.tracks.some(track => track.target === target))) throw new Error('Animated gain requires a timeMs; key its value instead of changing the static base gain.')
    this.ctx.host.applyCommand(options.timeMs === undefined
      ? makePatchAudioClipCmd(this.id, { volume: value }, this._audioTimeline(options))
      : makeSetAudioGainKeyCmd(this.id, options.timeMs, value, this._audioTimeline(options)))
    return this
  }

  audioFades(config: { fadeInMs?: number; fadeOutMs?: number }): this {
    if (config.fadeInMs === undefined && config.fadeOutMs === undefined) throw new Error('Supply a fade duration.')
    this.ctx.host.applyCommand(makePatchAudioClipCmd(this.id, config))
    return this
  }

  moveAudio(startMs: number, options: AudioClipCommandOptions = {}): this {
    this.ctx.host.applyCommand(makeMoveAudioClipCmd(this.id, startMs, this._audioTimeline(options)))
    return this
  }

  trimAudio(bounds: { startMs?: number; endMs?: number }, options: AudioClipCommandOptions = {}): this {
    this.ctx.host.applyCommand(makeTrimAudioClipCmd(this.id, bounds, this._audioTimeline(options)))
    return this
  }

  splitAudio(timeMs: number, options: AudioClipCommandOptions & { rightLayerId?: string } = {}): LayerHandle {
    const rightLayerId = options.rightLayerId ?? `audio_split_${Date.now()}_${++splitSequence}`
    this.ctx.host.applyCommand(makeSplitAudioClipCmd(this.id, timeMs, { ...this._audioTimeline(options), rightLayerId }))
    return new LayerHandle(rightLayerId, this.ctx)
  }

  private _patchTransform(delta: Partial<Layer['transform']>): void {
    const prev = this._layer()
    this._write({ transform: { ...prev.transform, ...delta } })
  }

  // ── Position ────────────────────────────────────────────────────────────────

  get pos(): [number, number] {
    const t = this._layer().transform
    return [t.x, t.y]
  }
  set pos(xy: [number, number]) {
    this._patchTransform({ x: xy[0], y: xy[1] })
  }

  // ── Opacity ─────────────────────────────────────────────────────────────────

  get opacity(): number { return this._layer().opacity }
  set opacity(v: number) {
    this._write({ opacity: v })
  }

  // ── Rotation (degrees) ────────────────────────────────────────────────────────

  get rotation(): number { return this._layer().transform.rotationDeg }
  set rotation(deg: number) { this._patchTransform({ rotationDeg: deg }) }

  // ── Scale ───────────────────────────────────────────────────────────────────

  get scale(): [number, number] {
    const t = this._layer().transform
    return [t.scaleX, t.scaleY]
  }
  set scale(s: [number, number]) {
    this._patchTransform({ scaleX: s[0], scaleY: s[1] })
  }

  // ── Size ────────────────────────────────────────────────────────────────────

  get size(): [number, number] {
    const sz = this._layer().size
    return sz ? [sz.width, sz.height] : [0, 0]
  }
  set size(s: [number, number]) {
    this._write({ size: { width: s[0], height: s[1] } })
  }

  // ── Fill colour ───────────────────────────────────────────────────────────────

  get fill(): string | undefined {
    return this._layer().style?.fill?.color
  }
  set fill(color: string | undefined) {
    if (color == null) return
    const prev = this._layer()
    const style = {
      ...prev.style,
      fill: { ...(prev.style?.fill ?? { type: 'solid' as const }), type: 'solid' as const, color },
    }
    this._write({ style })
  }

  // ── Text ────────────────────────────────────────────────────────────────────

  get text(): string { return this._layer().text?.value ?? '' }
  set text(content: string) {
    const prev = this._layer()
    const text = { fontSize: 24, color: '#FFFFFF', ...prev.text, value: content }
    this._write({ text })
  }

  /** Typography options: handle.font({ family: 'Inter', weight: '700', size: 48 }). */
  font(opts: {
    family?: string; weight?: FontWeight; style?: FontStyle; size?: number
    align?: TextAlign; letterSpacing?: number; uppercase?: boolean
    underline?: boolean; color?: string
  }): this {
    const prev = this._layer()
    const text = {
      value: '', fontSize: 24, color: '#FFFFFF', ...prev.text,
      ...(opts.family        != null ? { fontFamily:    opts.family }        : {}),
      ...(opts.weight        != null ? { fontWeight:    opts.weight }        : {}),
      ...(opts.style         != null ? { fontStyle:     opts.style }         : {}),
      ...(opts.size          != null ? { fontSize:      opts.size }          : {}),
      ...(opts.align         != null ? { textAlign:     opts.align }         : {}),
      ...(opts.letterSpacing != null ? { letterSpacing: opts.letterSpacing } : {}),
      ...(opts.uppercase     != null ? { uppercase:     opts.uppercase }     : {}),
      ...(opts.underline     != null ? { underline:     opts.underline }     : {}),
      ...(opts.color         != null ? { color:         opts.color }         : {}),
    }
    this._write({ text })
    return this
  }

  // ── Stroke ──────────────────────────────────────────────────────────────────

  /** Set the shape stroke: handle.stroke({ color: '#000', width: 2 }). */
  stroke(opts: { color?: string; width?: number; opacity?: number }): this {
    const prev = this._layer()
    const style = {
      ...prev.style,
      stroke: {
        color: '#000000', width: 1, ...prev.style?.stroke,
        ...(opts.color   != null ? { color:   opts.color }   : {}),
        ...(opts.width   != null ? { width:   opts.width }   : {}),
        ...(opts.opacity != null ? { opacity: opts.opacity } : {}),
      },
    }
    this._write({ style })
    return this
  }

  // ── Corner radius ─────────────────────────────────────────────────────────────

  get cornerRadius(): number { return this._layer().style?.cornerRadius ?? 0 }
  set cornerRadius(r: number) {
    const prev = this._layer()
    const style = { ...prev.style, cornerRadius: r }
    this._write({ style })
  }

  // ── Shape params ──────────────────────────────────────────────────────────────

  /** Set a shape geometry param: handle.shapeParam('sides', 6). */
  shapeParam(name: keyof Omit<ShapeParams, 'kind'>, value: number): this {
    const prev = this._layer()
    const kind = prev.shapeParams?.kind ?? prev.shapeKind ?? 'rect'
    const shapeParams = { kind, ...prev.shapeParams, [name]: value } as ShapeParams
    this._write({ shapeParams })
    return this
  }

  // ── Blend mode ────────────────────────────────────────────────────────────────

  get blendMode(): GlobalCompositeOperation {
    return this._layer().blendMode ?? 'source-over'
  }
  set blendMode(mode: GlobalCompositeOperation) {
    this._write({ blendMode: mode })
  }

  // ── Parent (scene graph) ──────────────────────────────────────────────────────

  /** Reparent under a group: handle.parent(groupHandle) or handle.parent(null) to detach. */
  parent(p: LayerHandle | string | null): this {
    const parentId = p == null ? undefined : (typeof p === 'string' ? p : p.id)
    this._write({ parentId })
    return this
  }

  // ── Interactivity ─────────────────────────────────────────────────────────────

  /**
   * Make this layer interactive: handle.interactive({ tappable: true }) or
   * handle.interactive({ draggable: true, axis: 'x', setsParameter: 'angle' }).
   */
  interactive(opts: {
    tappable?: boolean; draggable?: boolean
    axis?: DragAxis; range?: number; followCursor?: boolean
    setsParameter?: string; scrubsTimeline?: string
  }): this {
    const prev = this._layer()
    const patch: Partial<Layer> = {}
    if (opts.tappable  != null) patch.tappable  = opts.tappable
    if (opts.draggable != null) patch.draggable = opts.draggable
    const drag: DragConfig = {
      ...prev.dragConfig,
      ...(opts.axis          != null ? { axis:           opts.axis }          : {}),
      ...(opts.range         != null ? { range:          opts.range }         : {}),
      ...(opts.followCursor  != null ? { followCursor:   opts.followCursor }  : {}),
      ...(opts.setsParameter != null ? { setsParameter:  opts.setsParameter } : {}),
      ...(opts.scrubsTimeline!= null ? { scrubsTimeline: opts.scrubsTimeline }: {}),
    }
    if (Object.keys(drag).length) patch.dragConfig = drag
    this._write(patch)
    return this
  }

  // ── Motion path ───────────────────────────────────────────────────────────────

  /** Bind a Path, Spline or Path Stroke by ID. New or changed bindings follow
   * at the pivot. Reusing an old guide preserves legacy origin placement.
   * Finite offsetX/Y displace only this follower in composition pixels
   * (+right, +down). orientToNormal enables normal alignment, and disabling
   * orientToPath clears both flags. Omitted settings stay intact.
   * seedIfEmpty uses the explicit or script-selected Timeline and
   * leaves existing keys unchanged. Invalid assignments throw before dispatch. */
  followPath(pathLayerId: string, opts: AssignMotionPathOptions = {}): this {
    const timelineId = opts.timelineId ?? this.ctx.resolveTimelineId()
    this.ctx.host.applyCommand(makeAssignMotionPathCmd(this.ctx.host.getScene(), this.id, pathLayerId, { ...opts, timelineId }))
    return this
  }

  // ── Particles ─────────────────────────────────────────────────────────────────

  /**
   * Patch the particle emitter config (only valid on a particleEmitter layer).
   * Recursively merges validated native particle configuration:
   *   handle.configureParticles({ emitter: { maxParticles: 200, loop: true } }).
   */
  configureParticles(config: DeepPartial<ParticleEmitterData>): this {
    this.particles.patch(config)
    return this
  }

  // ── Keyframe ──────────────────────────────────────────────────────────────────

  /**
   * Add a keyframe: handle.key('opacity', 600, 1, 'easeInOut').
   * `prop` is the dot-path within the layer (e.g. 'opacity', 'transform.x').
   * Writes to the explicitly active timeline, otherwise the first timeline.
   * New keys default to linear easing. An exact-time update preserves identity,
   * tangents and existing easing unless easing is explicitly supplied; nearby
   * keys remain separate. The command owns an exact source snapshot for undo,
   * including any timeline creation, membership and duration extension.
   */
  key(prop: string, timeMs: number, value: AnimatableValue, easing?: EasingType | EasingDefinition): this {
    if (prop.includes('.gradient.')) assertGradientKey(this._layer(), prop, value)
    if (!Number.isFinite(timeMs) || timeMs < 0) throw new Error('Keyframe time must be a non-negative finite number')
    const easingDef: EasingDefinition = typeof easing === 'object' ? structuredClone(easing) : { type: easing && VALID_EASINGS.has(easing) ? easing : 'linear' }
    // Fall back to a deterministic 'main' timeline so key() works even when no
    // timeline was created yet (BL-78 ordering fix: previously this threw and
    // aborted the whole script — common when the AI orders run_script before
    // create_timeline). The command below auto-creates the timeline if missing.
    const timelineId = this.ctx.resolveTimelineId() ?? 'main'
    const target = `layers.${this.id}.${prop}`
    const kf: Keyframe = {
      id: nextKfId(),
      timeMs,
      value,
      easing: easingDef,
    }
    // Ensure timeline AND track exist before upsert (mirrors autoKeyframe.ts).
    let before: ChronoScene | undefined
    const cmd: EditorCommand = {
      label: 'Script Keyframe',
      execute: (scene) => {
        assertTimelineEditTarget(scene, timelineId, target, this.ctx.timelineContext)
        before = scene
        let s = scene
        // 1. Ensure the timeline exists (auto-create a sensible default).
        if (!s.timelines.some((t) => t.id === timelineId)) {
          s = {
            ...s,
            timelines: [
              ...s.timelines,
              {
                id: timelineId, mode: '2danimation',
                durationMs: Math.max(1000, Math.ceil(timeMs / 1000) * 1000),
                autoplay: true, loop: false, tracks: [], layerIds: [],
              },
            ],
          }
        } else if (timeMs > 0) {
          // Grow duration to cover late keyframes on the existing default tl.
          s = {
            ...s,
            timelines: s.timelines.map((t) =>
              t.id === timelineId && timeMs > t.durationMs
                ? { ...t, durationMs: Math.ceil(timeMs / 1000) * 1000 }
                : t,
            ),
          }
        }
        // 2. Ensure the track exists.
        const tl = s.timelines.find((t) => t.id === timelineId)!
        if (!tl.tracks.some((t) => t.target === target)) {
          s = {
            ...s,
            timelines: s.timelines.map((t) =>
              t.id !== timelineId ? t : { ...t, tracks: [...t.tracks, { target, keyframes: [] }] },
            ),
          }
        }
        // 3. Ensure the layer shows in the dope sheet (B4).
        s = ensureLayerInTimeline(s, timelineId, this.id)
        // 4. Upsert the keyframe.
        const next = upsertKeyframe(s, timelineId, target, kf, { updateEasing: easing !== undefined, context: this.ctx.timelineContext })
        return { ...next, composition: { ...next.composition, durationMs: Math.max(next.composition.durationMs, timeMs) } }
      },
      undo: (scene) => before ? { ...scene, timelines: before.timelines, composition: before.composition } : scene,
    }
    this.ctx.host.applyCommand(cmd)
    return this
  }
}
