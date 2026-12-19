import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { fakeEditor } from '../__tests__/support/fakeEditor'
import { planDelivery } from '../videoDelivery'

const bounds = { fps: 24, startTimeMs: 2000, endTimeMs: 5000 }
const bytes = 72 * 320 * 180 * 4
it('preflights the selected interval in both MCP entry points before opening a canvas or file', async () => {
  const app = fakeEditor()
  try {
    const scene = emptyScene()
    Object.assign(scene.composition, { width: 320, height: 180, durationMs: 30000 })
    app.replaceDocument(scene)
    for (const tool of ['export_sequence', 'render_2d']) {
      const args = { ...bounds, ...(tool === 'render_2d' ? { backend: 'builtin', intent: 'video' } : {}) }
      const plan = await app.call(tool, { ...args, previewOnly: true, maxRawBytes: bytes })
      expect(plan).toMatchObject({ ...bounds, frameCount: 72, totalRawBytes: bytes, maxFileBytes: 24 * 1024 ** 2 })
      expect(plan.lastTimeMs).toBeCloseTo(4958.333333333, 6)
      expect(plan.path).toBeUndefined()
      expect(plan.data).toBeUndefined()
      await expect(app.call(tool, { ...args, endTimeMs: 2000 })).rejects.toThrow(/end must follow/)
      await expect(app.call(tool, { ...args, endTimeMs: 30001 })).rejects.toThrow(/inside/)
      await expect(app.call(tool, { ...args, endTimeMs: 30000 })).rejects.toThrow(/300-frame/)
      await expect(app.call(tool, { ...args, maxRawBytes: bytes - 1 })).rejects.toThrow(/maxRawBytes/)
    }
    expect(app.historyLength()).toBe(0)
  } finally { await app.close() }
})

it('estimates WAV and RGBA separately, preserves legacy rounding, and includes a partial final frame once', () => {
  expect(planDelivery(bounds, 5000, 24, 320, 180, { sampleRate: 48000 }).summary)
    .toMatchObject({ audioBytes: 576044, totalRawBytes: bytes + 576044 })
  expect(planDelivery({}, 1010, 24, 320, 180).summary.frameCount).toBe(24)
  expect(planDelivery({ endTimeMs: 1010 }, 1010, 24, 320, 180).summary.frameCount).toBe(25)
  expect(() => planDelivery(bounds, 5000, 24, 4096, 4096)).toThrow(/pixel/)
})
