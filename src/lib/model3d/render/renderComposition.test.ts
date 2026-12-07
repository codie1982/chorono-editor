import { describe, expect, it } from 'vitest'
import {
  defaultStillHold, renderCompositionFrame, renderCompositionLength, resizeRenderStill, validateRenderComposition,
  type RenderComposition,
} from './renderComposition'

const sources = new Map([
  ['base', { id: 'base', fps: 30, frameCount: 30, startMs: 0 }],
  ['motion', { id: 'motion', fps: 60, frameCount: 60, startMs: 0 }],
  ['object', { id: 'object', fps: 30, frameCount: 1, startMs: 0 }],
])

const composition: RenderComposition = { version: 1, fps: 30, layers: [
  { id: 'top', name: 'Object', visible: true, clips: [
    { id: 'cutout', jobId: 'object', start: 0, inFrame: 0, outFrame: 1, hold: 30 },
  ] },
  { id: 'bottom', name: 'Base', visible: true, clips: [
    { id: 'scene', jobId: 'base', start: 0, inFrame: 0, outFrame: 30, hold: 1 },
    { id: 'next', jobId: 'motion', start: 30, inFrame: 0, outFrame: 60, hold: 1 },
  ] },
] }

describe('render composition', () => {
  it('paints the base before the held cutout, and cuts once at a mixed-fps boundary', () => {
    validateRenderComposition(composition, sources)
    expect(renderCompositionLength(composition, sources)).toBe(60)
    expect(renderCompositionFrame(composition, sources, 29)).toEqual([{ jobId: 'base', index: 29 }, { jobId: 'object', index: 0 }])
    expect(renderCompositionFrame(composition, sources, 30)).toEqual([{ jobId: 'motion', index: 0 }])
    expect(renderCompositionFrame(composition, sources, 59)).toEqual([{ jobId: 'motion', index: 58 }])
  })

  it('keeps output duration stable when a layer is hidden', () => {
    const hidden = structuredClone(composition)
    hidden.layers[1].visible = false
    expect(renderCompositionLength(hidden, sources)).toBe(60)
    expect(renderCompositionFrame(hidden, sources, 0)).toEqual([{ jobId: 'object', index: 0 }])
    expect(renderCompositionFrame(hidden, sources, 59)).toEqual([])
  })

  it('reports missing jobs, out-of-range trims and ambiguous overlap', () => {
    const invalid = structuredClone(composition)
    invalid.layers[1].clips[1].start = 29
    expect(() => validateRenderComposition(invalid, sources)).toThrow('free range')
    invalid.layers[1].clips[1].start = 30
    invalid.layers[1].clips[1].outFrame = 61
    expect(() => validateRenderComposition(invalid, sources)).toThrow('source frame range')
    expect(() => validateRenderComposition(composition, new Map())).toThrow('unavailable')
  })

  it('holds a new still for two seconds and trims against its neighbors', () => {
    expect(defaultStillHold(30)).toBe(60)
    expect(defaultStillHold(24)).toBe(48)
    const still = { id: 'cutout', jobId: 'object', start: 12, inFrame: 0, outFrame: 1, hold: 60 }
    const layer = { ...composition.layers[0], clips: [
      { ...still, id: 'before', start: 0, hold: 8 },
      still,
      { ...still, id: 'after', start: 75 },
    ] }
    expect(resizeRenderStill(still, layer, sources, 30, 'start', -10)).toEqual({ start: 8, hold: 64 })
    expect(resizeRenderStill(still, layer, sources, 30, 'end', 10)).toEqual({ start: 12, hold: 63 })
  })
})
