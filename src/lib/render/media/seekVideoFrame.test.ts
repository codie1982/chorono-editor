import { describe, expect, it } from 'vitest'
import { seekVideoFrame } from './withMediaFrame'
import { sameVideoTime } from '../../asset/visual/videoFrameTime'

/** A real EventTarget with a controlled native seek completion. */
function decoder() {
  const element = Object.assign(new EventTarget(), { currentTime: 0, seeking: false, readyState: 1, pause() {} })
  const complete = (reported: number) => {
    element.currentTime = reported
    element.readyState = 4
    element.dispatchEvent(new Event('seeked'))
  }
  return { element: element as unknown as HTMLVideoElement, complete }
}

describe('native frame clock', () => {
  it('accepts the observed double truncation on frame 98 but never an adjacent frame', async () => {
    const { element, complete } = decoder()
    const time = 98 / 24
    const result = seekVideoFrame(element, time)
    expect(element.currentTime).toBe(time)
    complete(4.083332)
    await result
    expect(sameVideoTime(4.083330, time)).toBe(false)
    expect(sameVideoTime(97 / 24, time)).toBe(false)
    expect(sameVideoTime(99 / 24, time)).toBe(false)
  })

  it('waits through earlier samples and rejects immediately on cancellation', async () => {
    const { element, complete } = decoder()
    const controller = new AbortController()
    const pending = seekVideoFrame(element, 44 / 24, controller.signal)
    complete(43 / 24)
    controller.abort()
    await expect(pending).rejects.toBeInstanceOf(Error)
    await expect(seekVideoFrame(element, 43 / 24, controller.signal)).rejects.toBeInstanceOf(Error)
  })
})
