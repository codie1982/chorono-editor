import type { Asset, Layer } from '../../../types'
import { frameAtTime } from '../../../frameSequence/frameMath'
import { modelRenderShotSample, type ModelRenderShotOutput } from '../modelRenderSequence'
import type { RenderPass } from '../renderPasses'

export type CoveragePass = Extract<RenderPass, 'alpha' | 'mask'>
export interface SequenceView {
  kind: 'sequence'
  assetId: string
  mask?: { assetId: string; pass: CoveragePass; invert?: boolean }
}

export interface SequenceClock {
  fps: number
  frameCount: number
  startMs: number
  cameraId?: string
  shots?: readonly ModelRenderShotOutput[]
}

/** One immutable encoded source. All offsets address the same project-owned
 * blob. The PNG alpha stores declared coverage, never another color layer. */
export interface SequenceManifest extends SequenceClock {
  version: 1
  ownerId: string
  jobId: string
  sourceHash: string
  passes: readonly RenderPass[]
  entries: readonly { offset: number; length: number; sha256: string }[]
}

const checked = new WeakSet<SequenceManifest>()
const matched = new WeakMap<SequenceManifest,SequenceManifest>()

/** Validate the entire output clock, including every shot, before any reads.
 * A shared last frame may have been assigned to the next shot. */
export function assertSequenceClock(clock: SequenceClock) {
  const { frameCount, fps, shots, startMs } = clock
  if (!Number.isInteger(frameCount) || frameCount < 2 || frameCount > 1800 ||
      !Number.isFinite(fps) || fps < 1 || fps > 120 || !Number.isFinite(startMs) || startMs < 0)
    throw new Error('Choose a sequence of 2–1800 frames at 1–120 fps.')
  if (shots === undefined) {
    if (!clock.cameraId) throw new Error('A sequence requires a camera.')
    return
  }
  if (!Array.isArray(shots) || shots.length > 64 || shots.some(s => !s.cameraId || !Number.isSafeInteger(s.firstFrame)
      || s.firstFrame < 0 || !Number.isInteger(s.frameCount) || s.frameCount < 1 ||
      ![s.firstFrame + s.frameCount - 1, s.firstFrame + s.frameCount].includes(s.lastFrame))
      || shots.reduce((sum,s) => sum + s.frameCount, 0) !== frameCount)
    throw new Error('Incomplete camera sequence.')
}

/** Check continuity once per immutable manifest. Readers also check the digest
 * of each requested PNG so a truncated or replaced file never falls back. */
export function sequenceManifest(asset?: Asset): SequenceManifest {
  const m = asset?.metadata?.modelSequence
  if (!asset?.url || asset.type !== 'modelRenderSequence' || !m || m.version !== 1)
    throw new Error('Render sequence unavailable. Reconnect or render it again.')
  if (!checked.has(m)) {
    assertSequenceClock(m)
    if (!m.ownerId || !m.jobId || !m.sourceHash || !Array.isArray(m.entries) || m.entries.length !== m.frameCount ||
        !Array.isArray(m.passes) || m.passes[0] !== 'beauty' || m.passes.some(p => !['beauty','alpha','mask'].includes(p)))
      throw new Error('Incomplete sequence manifest.')
    let offset = 0
    for (const item of m.entries) {
      if (item.offset !== offset || !Number.isSafeInteger(item.length) || item.length < 33 ||
          item.length > 96 * 1024 ** 2 || !/^[0-9a-f]{64}$/.test(item.sha256))
        throw new Error('Invalid or missing sequence frame.')
      offset += item.length
    }
    checked.add(m)
  }
  if (asset.metadata?.filesize !== m.entries.at(-1)!.offset + m.entries.at(-1)!.length)
    throw new Error('Incomplete sequence bytes.')
  return m
}

/** Output runs once from the 2D layer's start and holds its final sample.
 * startMs on the job is source time, not a second placement offset. Snap
 * only sub-nanosecond arithmetic error at exact fractional frame boundaries. */
export function sequenceIndex(clock: SequenceClock, layer: Pick<Layer,'startMs'>, timeMs: number) {
  return frameAtTime(timeMs - (layer.startMs ?? 0) + 1e-7, 0, {fps:clock.fps, frameCount:clock.frameCount, loop:false})
}

/** Source identity for a zero-based delivery sample, independent of the order
 * of camera cuts and of any seek that preceded this read. */
export function sequenceSource(clock: SequenceClock, index: number) {
  if (!Number.isInteger(index) || index < 0 || index >= clock.frameCount) throw new Error('Sequence frame out of range.')
  const shot = modelRenderShotSample(clock.shots,index)
  return {cameraId: shot?.cameraId ?? clock.cameraId, timeMs: shot
    ? shot.sourceFrame * 1000 / clock.fps : clock.startMs + index * 1000 / clock.fps}
}

/** A matte can come from another isolated render of the same source, but
 * never from a different camera, frame order or subframe. Tolerance is in ms. */
export function assertMatchingClock(color: SequenceClock, mask: SequenceClock) {
  if (color.fps !== mask.fps || color.frameCount !== mask.frameCount) throw new Error('Mask frame count or FPS differs.')
  for (let i=0; i<color.frameCount; i++) {
    const a=sequenceSource(color,i), b=sequenceSource(mask,i)
    if (a.cameraId !== b.cameraId || Math.abs(a.timeMs-b.timeMs) > 1e-6)
      throw new Error('Mask camera or source time differs at frame ' + (i+1) + '.')
  }
}

/** Resolve immutable project dependencies, never a desktop queue or file path. */
export function sequenceAssets(view: SequenceView, assets: readonly Asset[]) {
  const color = assets.find(a => a.id === view.assetId)
  const source = sequenceManifest(color)
  const mask = view.mask && assets.find(a => a.id === view.mask!.assetId)
  if (view.mask) {
    const matte = sequenceManifest(mask)
    if (!matte.passes.includes(view.mask.pass) || matte.sourceHash !== source.sourceHash || matte.ownerId !== source.ownerId ||
      color?.width !== mask?.width || color?.height !== mask?.height) throw new Error('Missing or incompatible mask sequence.')
    if (mask !== color && matched.get(source) !== matte) {
      assertMatchingClock(source,matte)
      matched.set(source,matte)
    }
  }
  return {color: color!, mask, source}
}

/** Scope a borrowed decoded picture to one sample, including simultaneous
 * copies of the same box at different times. */
export function sequenceElementId(id:string, index:number) {
  return JSON.stringify(['modelRenderSequence',id,index])
}

const sourceKeys = new WeakMap<Asset,number>()
let generation = 0

/** Demand keys include source generation even after reconnect with the same
 * project ID. Never stringify an entire embedded URL at playback frequency. */
export function sequenceRequestKey(asset:Asset,index:number) {
  if (!sourceKeys.has(asset)) sourceKeys.set(asset,++generation)
  return 'sequence:'+sourceKeys.get(asset)+':'+index
}
