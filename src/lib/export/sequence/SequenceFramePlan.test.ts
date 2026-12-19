import { describe, expect, it } from 'vitest'
import { resolveSequenceFramePlan, sequenceFrameTimeMs, videoDurationWarning } from './SequenceFramePlan'

describe('sequence frame planning', () => {
  it('preserves full-composition sampling from zero', () => {
    const plan = resolveSequenceFramePlan(1000, 24)
    expect(plan).toEqual({ fps: 24, startTimeMs: 0, frameCount: 24 })
    expect(sequenceFrameTimeMs(plan, 23)).toBeCloseTo(958.333)
  })

  it('supports an exact current-frame range without shifting the playhead', () => {
    const plan = resolveSequenceFramePlan(5000, 30, { startTimeMs: 2345, frameCount: 1 })
    expect(sequenceFrameTimeMs(plan, 0)).toBe(2345)
  })

  it.each([24,25,30,60])('samples the exclusive work-area end at %i FPS',fps=>{
    const startTimeMs=250,endTimeMs=1250
    const plan=resolveSequenceFramePlan(2000,fps,{startTimeMs,endTimeMs})
    expect(plan.frameCount).toBe(fps)
    expect(sequenceFrameTimeMs(plan,fps-1)).toBeLessThan(endTimeMs)
    expect(resolveSequenceFramePlan(2000,fps,{startTimeMs,endTimeMs:endTimeMs+1}).frameCount).toBe(fps+1)
  })

  it('reports partial frame duration without accumulating rounding drift',()=>{
    expect(videoDurationWarning(3000,90,30000/1001)).toContain('3 ms')
    expect(videoDurationWarning(3003,90,30000/1001)).toBeUndefined()
    expect(videoDurationWarning(8000,192,24)).toBeUndefined()
    expect(videoDurationWarning(1249,30,24)).toContain('1 ms')
  })

  it('rejects invalid ranges before allocating output resources', () => {
    expect(() => resolveSequenceFramePlan(1000, 30, { startTimeMs: -1, frameCount: 1 })).toThrow('start time')
    expect(() => resolveSequenceFramePlan(1000, 30, { frameCount: 4097 })).toThrow('4096-frame')
    expect(() => resolveSequenceFramePlan(1000, 30, { frameCount: 1.5 })).toThrow('4096-frame')
  })
})
