import { describe, expect, it } from 'vitest'
import { anchoredTimelineScroll, clampTimelineScroll, clampTimelineZoom, timelineRulerTicks, timelineRangeViewport, timelineFrameSeek, visibleTimelineLineLeft } from '../viewport'
import { clientXToMs, msToPixel } from '../coordinates'

describe('timeline viewport after zoom and resize', () => {
  it('keeps keys visible after zooming out from a far-scrolled position', () => {
    const scroll = clampTimelineScroll(4000, 500, 1)
    expect(scroll).toBe(0)
    expect(msToPixel(500, 1000, 1, 500) - scroll).toBe(250)
    expect(clientXToMs(250, 0, scroll, 1000, 1, 500)).toBe(500)
  })

  it('clamps when the measured track width shrinks', () => {
    expect(clampTimelineScroll(4000, 200, 10)).toBe(1800)
  })

  it('handles sub-fit zoom, invalid input and zoom limits', () => {
    expect(clampTimelineScroll(100, 500, 0.5)).toBe(0)
    expect(clampTimelineScroll(NaN, 500, 2)).toBe(0)
    expect(clampTimelineZoom(0)).toBe(0.25)
    expect(clampTimelineZoom(100)).toBe(20)
    expect(clampTimelineZoom(NaN)).toBe(1)
  })

  it('keeps the same time under the cursor through consecutive zoom changes', () => {
    const nextScroll = anchoredTimelineScroll(300, 500, 2, 4, 125)
    const finalScroll = anchoredTimelineScroll(nextScroll, 500, 4, 5, 125)
    expect(nextScroll).toBe(725)
    expect(clientXToMs(125, 0, finalScroll, 1000, 5, 500)).toBeCloseTo(425)
    expect(anchoredTimelineScroll(finalScroll, 500, 5, 1, 125)).toBe(0)
  })

  it('switches to readable frame intervals at 2x zoom', () => {
    expect(timelineRulerTicks(1000, 1000, 1000, 0, 30)[0]).toEqual({ timeMs: 0 })
    expect(timelineRulerTicks(10_000, 2000, 500, 0, 30)[0]).toEqual({ timeMs: 0, frame: 0 })
    const ticks = timelineRulerTicks(1000, 2000, 500, 1000, 29.97)
    expect(ticks[0]?.frame).toBe(15)
    expect(ticks[0]?.timeMs).toBeCloseTo(500.5005005)
    expect(ticks.at(-1)?.frame).toBe(22)
  })
})


it('resizes either overview edge without moving the opposite time boundary', () => {
  const start = timelineRangeViewport(.25, .75, 600)
  expect(start).toEqual({ zoomFactor: 2, rawScrollLeftPx: 300 })
  const left = timelineRangeViewport(.5, .75, 600)
  expect(left).toEqual({ zoomFactor: 4, rawScrollLeftPx: 1200 })
  expect((left.rawScrollLeftPx + 600) / (600 * left.zoomFactor)).toBe(.75)
  const right = timelineRangeViewport(.25, .5, 600)
  expect(right.rawScrollLeftPx / (600 * right.zoomFactor)).toBe(.25)
  expect(timelineRangeViewport(0, 1, 600)).toEqual({ zoomFactor: 1, rawScrollLeftPx: 0 })
  expect(timelineRangeViewport(.25, .251, 600).zoomFactor).toBe(20)
})

it('seeks exact composition frames at integer and fractional FPS without crossing the duration', () => {
  expect(timelineFrameSeek(321, 1200, 30)).toBeCloseTo(1000 / 3)
  expect(timelineFrameSeek(333.8, 1200, 29.97)).toBeCloseTo(10000 / 29.97)
  expect(timelineFrameSeek(1199, 1200, 29.97)).toBeCloseTo(35000 / 29.97)
  expect(timelineFrameSeek(-10, 1200, 30)).toBe(0)
  expect(timelineFrameSeek(321, 1200, 0)).toBe(321)
})

it('includes the rightmost instant without drawing an offscreen playhead', () => {
  expect(visibleTimelineLineLeft(300, 300)).toBe(298)
  expect(visibleTimelineLineLeft(300.1, 300)).toBeNull()
  expect(visibleTimelineLineLeft(-1, 300)).toBeNull()
  expect(visibleTimelineLineLeft(0, 1)).toBe(0)
})
