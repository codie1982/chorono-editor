import type { Timeline, Track, EasingDefinition, EasingType, AnimatableValue, Vec2 } from '../../types'
import type { ApiContext } from './LayerHandle'
import { LayerHandle } from './LayerHandle'
import { nextModifierId, makeAddCurveModifierCmd, makeBakeTrackToKeyframesCmd } from '../../editor/commands-track'
import type { CurveModifier } from '../../animation/modifiers/types'
import { copyScriptData } from './scriptData'
import { ensureLayerInTimeline } from '../../timeline/keyframeOps'
import { assertTimelineEditTarget } from '../../timeline/authoring/timelinePropertyScope'
import { assertFollowPathOffsetKey } from '../../timeline/authoring/followPathKeys'
import { timelineItemCommand } from '../../timeline/authoring/timelineItem'
import { prepareTimelineKeyEdit, type TimelineKeyEdit } from '../../timeline/authoring/editTimelineKeys'
import { prepareLayerPositionOffset } from '../../editor/viewportTransformEdits'

export class TimelineHandle {
  constructor(public readonly id: string, private readonly ctx: ApiContext) {}

  get data(): Timeline {
    const timeline = this.ctx.host.getScene().timelines.find(t => t.id === this.id)
    if (!timeline) throw new Error(`Timeline '${this.id}' not found`)
    return copyScriptData(timeline)
  }

  set(patch: Partial<Omit<Timeline, 'id' | 'tracks'>>): this {
    if (this.ctx.timelineContext?.kind === 'content') throw new Error('Inner clip lifecycle editing requires the scoped detail Timeline host.')
    const prev = this.data
    const prevComposition = this.ctx.host.getScene().composition
    const next = { ...prev, ...patch, id: this.id, tracks: prev.tracks }
    this.ctx.host.applyCommand({
      label: `Update timeline ${this.id}`,
      execute: scene => ({ ...scene, composition: { ...scene.composition, durationMs: Math.max(scene.composition.durationMs, next.durationMs) }, timelines: scene.timelines.map(t => t.id === this.id ? next : t) }),
      undo: scene => ({ ...scene, composition: prevComposition, timelines: scene.timelines.map(t => t.id === this.id ? prev : t) }),
    })
    return this
  }

  key(layer: LayerHandle | string, property: string, timeMs: number, value: AnimatableValue, easing?: EasingType | EasingDefinition): this {
    const handle = new LayerHandle(typeof layer === 'string' ? layer : layer.id, { ...this.ctx, resolveTimelineId: () => this.id })
    handle.key(property, timeMs, value, easing)
    return this
  }

  /** Edit one stable marker or event without replacing sibling entries. */
  editItem(edit: unknown): this {
    if (this.ctx.timelineContext?.kind === 'content') throw new Error('Item editing requires an outer timeline.')
    this.ctx.host.applyCommand(timelineItemCommand(this.ctx.host.getScene(), this.id, edit))
    return this
  }

  /** Edit existing key IDs simultaneously or toggle one exact local time. */
  editKeys(edit: TimelineKeyEdit): this {
    this.ctx.host.applyCommand(prepareTimelineKeyEdit(this.ctx.host.getScene(), this.id, edit, this.ctx.timelineContext))
    return this
  }

  /** Shift the source transform and its existing X/Y keys by one parent-space delta. */
  offsetLayerPosition(layerId: string, delta: Vec2): this {
    if (this.ctx.timelineContext?.kind === 'content') throw new Error('Layer position offset requires the outer scene Timeline.')
    this.ctx.host.applyCommand(prepareLayerPositionOffset(this.ctx.host.getScene(), this.id, layerId, delta))
    return this
  }

  /** Shallowly configure one full target path; supplied arrays/objects replace
   * that field. Existing layer owners enter explicit timeline membership in
   * the same command. Feature-owned internal targets are rejected in the 2D
   * authoring scope. Replaced Follow Path offset keys obey the same binding
   * and finite-pixel rules as individual keys. Undo restores the original timeline. */
  track(target: string, patch: Partial<Omit<Track, 'target'>>): this {
    const prev = this.data
    const existing = prev.tracks.find(t => t.target === target)
    const next = { target, keyframes: [], ...existing, ...patch }
    this.ctx.host.applyCommand({
      label: `Update track ${target}`,
      execute: scene => {
        assertTimelineEditTarget(scene, this.id, target, this.ctx.timelineContext)
        if (patch.keyframes && target.includes('.followPath.offset'))
          for (const key of patch.keyframes) assertFollowPathOffsetKey(scene, target, key.value)
        const updated = { ...scene, timelines: scene.timelines.map(t => t.id !== this.id ? t : { ...t, tracks: existing ? t.tracks.map(tr => tr.target === target ? next : tr) : [...t.tracks, next] }) }
        const layerId = /^layers\.([^.]+)\./.exec(target)?.[1]
        return layerId && scene.layers.some(layer => layer.id === layerId) ? ensureLayerInTimeline(updated, this.id, layerId) : updated
      },
      undo: scene => ({ ...scene, timelines: scene.timelines.map(t => t.id === this.id ? prev : t) }),
    })
    return this
  }

  /** Remove one outer track; isolated internal source survives 2D operations. */
  removeTrack(target: string): this {
    const prev = this.data
    this.ctx.host.applyCommand({ label: 'Remove track', execute: scene => { assertTimelineEditTarget(scene, this.id, target, this.ctx.timelineContext); return { ...scene, timelines: scene.timelines.map(t => t.id !== this.id ? t : { ...t, tracks: t.tracks.filter(tr => tr.target !== target) }) } }, undo: scene => ({ ...scene, timelines: scene.timelines.map(t => t.id === this.id ? prev : t) }) })
    return this
  }

  modifier(target: string, config: Partial<CurveModifier> & Pick<CurveModifier, 'type'>): this {
    assertTimelineEditTarget(this.ctx.host.getScene(), this.id, target, this.ctx.timelineContext)
    if (!this.data.tracks.some(t => t.target === target)) this.track(target, {})
    this.ctx.host.applyCommand(makeAddCurveModifierCmd(this.id, { kind: 'track', target }, {
      id: nextModifierId(), enabled: true, blendMode: 'add', weight: 1, parameters: {}, ...config,
    }, this.ctx.timelineContext))
    return this
  }

  /** Convert a numeric source signal in local ms. The optional window defaults
   * to the full timeline; keys outside it remain but signal processors are
   * removed globally. One stale-checked command restores the original on undo. */
  bake(target: string, fps = 60, tolerance = 0.005, range: { startMs?: number; endMs?: number } = {}): this {
    assertTimelineEditTarget(this.ctx.host.getScene(), this.id, target, this.ctx.timelineContext)
    const track = this.data.tracks.find(t => t.target === target)
    if (!track) throw new Error(`Track '${target}' not found`)
    this.ctx.host.applyCommand(makeBakeTrackToKeyframesCmd(this.id, target, track, { startMs: range.startMs ?? 0, endMs: range.endMs ?? this.data.durationMs, fps, tolerance }, this.ctx.timelineContext))
    return this
  }
}
