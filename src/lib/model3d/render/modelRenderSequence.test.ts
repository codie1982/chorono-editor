import { describe, expect, it } from 'vitest'
import { modelRenderShotFrame, modelRenderShotSample, planModelRenderSequence } from './modelRenderSequence'

const cameras = new Map([['a', 'Camera 1'], ['b', 'Camera 2']])
const wide = { cameraId: 'a', firstFrame: 0, lastFrame: 10 }
const close = { cameraId: 'b', firstFrame: 10, lastFrame: 20 }

describe('camera sequence output', () => {
  it('delivers a shared boundary once and includes the final source frame', () => {
    const plan = planModelRenderSequence([wide, close], cameras, 29)
    expect(plan.error).toBe('')
    expect(plan.frameCount).toBe(21)
    expect(modelRenderShotFrame(plan.items, 9)).toEqual({ cameraName: 'Camera 1', sourceFrame: 9 })
    expect(modelRenderShotFrame(plan.items, 10)).toEqual({ cameraName: 'Camera 2', sourceFrame: 10 })
    expect(modelRenderShotSample(plan.items, 10)).toEqual({ cameraId: 'b', cameraName: 'Camera 2', sourceFrame: 10 })
    expect(modelRenderShotSample(plan.items, -1)).toBeUndefined()
    expect(modelRenderShotFrame(plan.items, 20)).toEqual({ cameraName: 'Camera 2', sourceFrame: 20 })
    expect(modelRenderShotFrame(plan.items, 21)).toBeUndefined()
  })

  it('preserves the camera ranges after changing the output order', () => {
    const plan = planModelRenderSequence([close, wide], cameras, 29)
    expect(plan.frameCount).toBe(21)
    expect(modelRenderShotFrame(plan.items, 0)).toEqual({ cameraName: 'Camera 2', sourceFrame: 10 })
    expect(modelRenderShotFrame(plan.items, 20)).toEqual({ cameraName: 'Camera 1', sourceFrame: 9 })
  })

  it('rejects unavailable cameras, invalid ranges and oversized deliveries', () => {
    expect(planModelRenderSequence([wide], new Map(), 29).error).toMatch(/camera/)
    expect(planModelRenderSequence([wide], cameras, 9).error).toMatch(/range/)
    expect(planModelRenderSequence([{ ...wide, lastFrame: 1800 }], cameras, 2000).error).toMatch(/1800/)
  })
})
