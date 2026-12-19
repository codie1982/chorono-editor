import { inkSettings, focusSettings, compositable, deliveredPasses, type RenderPass } from './renderPasses'

/** Serializable edit of completed Render jobs. Capture and output indices are
 * zero-based, source ranges are half-open, and layers are ordered top-first. */
export interface RenderComposition {
  version: 1
  fps: number
  layers: RenderCompositionLayer[]
}

export interface RenderCompositionLayer {
  id: string
  name: string
  visible: boolean
  clips: RenderCompositionClip[]
}

export type RenderFocus = Parameters<typeof focusSettings>[0]
export type RenderInk = Parameters<typeof inkSettings>[0]
export type FrameVariant = 'maskCoverage' | 'dof' | 'outline' | 'clean' | { focus?: RenderFocus; ink?: RenderInk }

export interface RenderCompositionClip {
  id: string
  jobId: string
  focus?: RenderFocus
  ink?: RenderInk
  pass?: RenderPass
  opacity?: number
  blend?: 'source-over' | 'screen' | 'multiply'
  maskClipId?: string
  invertMask?: boolean
  start: number
  inFrame: number
  outFrame: number
  hold: number
}

export interface RenderCompositionSource {
  id: string
  frameCount: number
  fps: number
  startMs: number
  settings?: { device: string }
  passes?: readonly RenderPass[]
  target?: { mode: string }
}

export const MAX_COMPOSITION_FRAMES = 1800

/** A new still holds for two seconds in composition frames. */
export function defaultStillHold(fps: number): number {
  return Math.round(2 * fps)
}

/** Resize a still against the previous/next clip on its own layer. The edge
 * opposite the handle stays fixed. All times are composition frame indices. */
export function resizeRenderStill(clip: RenderCompositionClip, layer: RenderCompositionLayer,
  sources: ReadonlyMap<string, RenderCompositionSource>, fps: number, edge: 'start' | 'end', delta: number) {
  const end = clip.start + clip.hold
  let minStart = 0, maxEnd = MAX_COMPOSITION_FRAMES
  for (const other of layer.clips) {
    if (other.id === clip.id) continue
    if (other.start < clip.start) minStart = Math.max(minStart, other.start + renderClipLength(other, sources.get(other.jobId), fps))
    else maxEnd = Math.min(maxEnd, other.start)
  }
  if (edge === 'start') {
    const start = Math.min(end - 1, Math.max(minStart, clip.start + delta))
    return { start, hold: end - start }
  }
  return { start: clip.start, hold: Math.max(1, Math.min(maxEnd, end + delta) - clip.start) }
}

/** Return how many composition frames a clip occupies, holding stills. */
export function renderClipLength(clip: RenderCompositionClip, source: RenderCompositionSource | undefined, fps: number): number {
  if (!source || source.frameCount === 1) return clip.hold
  return Math.ceil((clip.outFrame - clip.inFrame) * fps / source.fps)
}

/** Include hidden layers in duration so a visibility toggle keeps edit time stable. */
export function renderCompositionLength(composition: RenderComposition, sources: ReadonlyMap<string, RenderCompositionSource>): number {
  return Math.max(0, ...composition.layers.flatMap(layer =>
    layer.clips.map(clip => clip.start + renderClipLength(clip, sources.get(clip.jobId), composition.fps))))
}

/** Reject invalid ranges, unresolved outputs and overlap inside one track. Tracks
 * may overlap each other, and adjacent clips share a half-open boundary. */
export function validateRenderComposition(composition: RenderComposition, sources: ReadonlyMap<string, RenderCompositionSource>): void {
  if (composition.layers.length > 16) throw new Error('Use at most 16 timeline layers.')
  const clips = new Map(composition.layers.flatMap(layer => layer.clips.map(clip => [clip.id, clip] as const)))
  if (renderCompositionLength(composition, sources) > MAX_COMPOSITION_FRAMES)
    throw new Error(`The composition is limited to ${MAX_COMPOSITION_FRAMES} frames.`)
  for (const layer of composition.layers) {
    let end = 0
    for (const clip of [...layer.clips].sort((a, b) => a.start - b.start)) {
      const source = sources.get(clip.jobId)
      if (!source) throw new Error('A render in this timeline is unavailable.')
      if (clip.pass && clip.pass !== 'beauty' &&
        (!compositable(clip.pass) || !source.settings || !deliveredPasses({ ...source, settings: source.settings }).includes(clip.pass)))
        throw new Error('This channel was not rendered.')
      if (clip.ink !== undefined) {
        inkSettings(clip.ink)
        const channels=source.settings && deliveredPasses({...source,settings:source.settings})
        if ((clip.pass??'beauty')!=='beauty'|| !channels?.includes('clean') || !channels.includes('outline'))
          throw Error('To edit ink, select Beauty with retained Clean and Outline.')
      }
      if (clip.focus !== undefined) {
        if ((clip.pass ?? 'beauty') !== 'beauty' || !source.settings ||
          !deliveredPasses({ ...source, settings: source.settings }).includes('depth'))
          throw Error('Post focus requires Beauty with retained Depth.')
        focusSettings(clip.focus)
      }
      if (clip.opacity !== undefined && (!Number.isFinite(clip.opacity) || clip.opacity < 0 || clip.opacity > 1) ||
        clip.blend !== undefined && !['source-over', 'screen', 'multiply'].includes(clip.blend))
        throw new Error('Invalid clip opacity or blend mode.')
      if (clip.maskClipId) {
        const mask = clips.get(clip.maskClipId)
        if (!mask || !['alpha', 'mask', 'visibleMask'].includes(mask.pass ?? '') || (mask.jobId === clip.jobId && mask.pass !== 'visibleMask') ||
            clip.pass && !['beauty','dof','clean','outline'].includes(clip.pass)) throw new Error('Choose a coverage clip from another output or detach the mask first.')
      }
      if (clip.inFrame < 0 || clip.outFrame > source.frameCount || clip.outFrame <= clip.inFrame || clip.hold < 1)
        throw new Error('Choose a valid source frame range.')
      if (clip.start < end) throw new Error('Place the clip in a free range or on another layer.')
      end = clip.start + renderClipLength(clip, source, composition.fps)
    }
  }
}

type Sample = { jobId: string; index: number }
export type RenderSample = Sample & Pick<RenderCompositionClip, 'ink' | 'focus' | 'pass' | 'opacity' | 'blend'> & { mask?: Sample & { invert: boolean; pass?: 'visibleMask' } }

/** Resolve one half-open clip in composition time. A bound data clip is
 * sampled even when its own grayscale preview layer is hidden. */
function sample(clip: RenderCompositionClip, source: RenderCompositionSource | undefined, fps: number, index: number) {
  if (!source) throw new Error('A render in this timeline is unavailable.')
  if (index < clip.start || index >= clip.start + renderClipLength(clip, source, fps)) return
  const offset = Math.floor((index - clip.start) * source.fps / fps)
  return { jobId: source.id, index: Math.min(clip.outFrame - 1, clip.inFrame + offset) }
}

/** Find the visible sample in each layer, in painter order. The last source
 * sample at or before the requested instant is used at mixed frame rates. */
export function renderCompositionFrame(composition: RenderComposition, sources: ReadonlyMap<string, RenderCompositionSource>, index: number) {
  const result: RenderSample[] = []
  for (const layer of [...composition.layers].reverse()) {
    if (!layer.visible) continue
    const clip = layer.clips.find(clip => index >= clip.start && index < clip.start + renderClipLength(clip, sources.get(clip.jobId), composition.fps))
    if (!clip) continue
    const frame: RenderSample = sample(clip, sources.get(clip.jobId), composition.fps, index)!
    if (clip.ink) frame.ink = clip.ink
    if (clip.focus) frame.focus = clip.focus
    if (clip.pass) frame.pass = clip.pass
    if (clip.opacity !== undefined) frame.opacity = clip.opacity
    if (clip.blend) frame.blend = clip.blend
    if (clip.maskClipId) {
      const mask = composition.layers.flatMap(layer => layer.clips).find(other => other.id === clip.maskClipId)
      if (!mask) throw new Error('The mask clip is unavailable.')
      const matte = sample(mask, sources.get(mask.jobId), composition.fps, index)
      if (!matte && !clip.invertMask) continue
      if (matte) frame.mask = { ...matte, ...(mask.pass === 'visibleMask' && { pass: mask.pass }), invert: !!clip.invertMask }
    }
    result.push(frame)
  }
  return result
}
